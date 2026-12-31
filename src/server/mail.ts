// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import { env } from './env';

/** Sends letters through the mailbox of whoever runs the server. A small SMTP client on purpose: one kind of letter, one server, nothing to install. The connection is always encrypted, except to this very computer (tests). */
export interface Letter {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export const canMail = () => !!env.mail;

/** Words outside plain English letters have to be wrapped, in pieces no longer than 75 characters. */
const word = (s: string) => {
  const one = s.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7e]*$/.test(one)) return one;
  const out: string[] = [];
  let part = '';
  for (const ch of one) {
    if (Buffer.byteLength(part + ch) > 42) {
      out.push(part);
      part = '';
    }
    part += ch;
  }
  if (part) out.push(part);
  return out.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
};
const lines = (s: string) => Buffer.from(s.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n');
export function raw(l: Letter, from: { name: string; address: string }): string {
  const b = 'b' + randomBytes(12).toString('hex');
  const part = (type: string, s: string) =>
    `--${b}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(s)}\r\n`;
  return [
    `From: ${/[^\x20-\x7e]/.test(from.name) ? word(from.name) : `"${from.name.replace(/["\\]/g, '')}"`} <${from.address}>`,
    `To: <${l.to}>`,
    `Subject: ${word(l.subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${from.address.split('@')[1]}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${b}"`,
    '',
    part('text/plain', l.text) + part('text/html', l.html) + `--${b}--`,
    '',
  ].join('\r\n');
}
const plain = (a: string) => /^[^\s<>"(),:;@\\\x00-\x1f\x7f]+@[a-z0-9.-]+$/i.test(a);

async function talk(l: Letter): Promise<void> {
  const m = env.mail!;
  if (!plain(l.to)) throw new Error('bad address');
  const here = /^(localhost|127\.0\.0\.1)$/.test(m.host);
  const name = (() => {
    try {
      return new URL(env.base).hostname;
    } catch {
      return 'localhost';
    }
  })();
  let s: net.Socket =
    m.port === 465 ? tls.connect({ host: m.host, port: m.port, servername: m.host }) : net.connect(m.port, m.host);
  let buf = '',
    give: ((v: string) => void) | null = null,
    stop: ((e: Error) => void) | null = null,
    dead: Error | null = null;
  const fail = (e: Error) => {
    dead = e;
    stop?.(e);
  };
  const hear = (x: net.Socket) => {
    x.setTimeout(20e3, () => {
      x.destroy();
      fail(new Error('timeout'));
    });
    x.on('error', fail);
    x.on('close', () => fail(new Error('closed')));
    x.on('data', (d) => {
      buf += d;
      const end = /^\d{3}(?: .*)?\r?\n$/m.exec(buf);
      if (end && /(^|\n)\d{3}(?: [^\n]*)?\n$/.test(buf)) {
        const v = buf;
        buf = '';
        give?.(v);
      }
    });
  };
  hear(s);
  const answer = (want: number) =>
    new Promise<string>((y, n) => {
      if (dead) return n(dead);
      stop = n;
      give = (v) => {
        give = stop = null;
        const code = +v.trim().split('\n').at(-1)!.slice(0, 3);
        if (Math.floor(code / 100) === want) y(v);
        else n(new Error('refused ' + v.trim().slice(0, 160)));
      };
    });
  const say = (line: string, want = 2) => {
    const a = answer(want);
    s.write(line + '\r\n');
    return a;
  };
  try {
    await answer(2);
    let can = await say('EHLO ' + name);
    if (m.port !== 465 && !here) {
      if (!/STARTTLS/i.test(can)) throw new Error('no encryption');
      await say('STARTTLS');
      const old = s;
      old.removeAllListeners();
      s = await new Promise<net.Socket>((y, n) => {
        const t = tls.connect({ socket: old, servername: m.host }, () => y(t));
        t.once('error', n);
      });
      buf = '';
      hear(s);
      can = await say('EHLO ' + name);
    }
    if (m.user) await say('AUTH PLAIN ' + Buffer.from(`\0${m.user}\0${m.pass}`).toString('base64'));
    await say(`MAIL FROM:<${m.from}>`);
    await say(`RCPT TO:<${l.to}>`);
    await say('DATA', 3);
    await say(raw(l, { name: env.name, address: m.from }) + '\r\n.');
    s.write('QUIT\r\n');
  } finally {
    dead ??= new Error('done');
    s.end();
    setTimeout(() => s.destroy(), 1000).unref();
  }
}
let last: Promise<unknown> = Promise.resolve();
/** One letter at a time. A stumble of the network gets a second try; a refusal does not. The address never goes to the log. */
export function send(l: Letter): Promise<void> {
  const go = async () => {
    try {
      await talk(l);
    } catch (e) {
      if (/^refused 5|bad address/.test((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, 1500));
      await talk(l);
    }
  };
  const p = last.then(go, go);
  last = p.catch(() => {});
  return p.catch((e) => {
    console.error('A letter was not sent:', (e as Error).message.replace(/[^\s<>]+@[^\s<>]+/g, '…'));
    throw e;
  });
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** One look for every letter: a green band with the name, a white sheet, one button. Tables and styles in place, because mail programs know little else. No pictures from the network, so opening a letter tells nobody anything. */
export function letter(o: {
  lang: string;
  title: string;
  lead: string;
  body: string[];
  button?: { text: string; url: string };
  facts?: [string, string][];
  under?: string;
  foot: string[];
}): { text: string; html: string } {
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
    p = (s: string, st = '') =>
      `<p style="margin:0 0 16px;${font};font-size:16px;line-height:1.55;color:#24312c;${st}">${esc(s)}</p>`;
  const html = `<!doctype html><html lang="${esc(o.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f0"><div style="display:none;max-height:0;overflow:hidden;color:#eef2f0">${esc(o.lead)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#17463a;padding:20px 28px;border-radius:8px 8px 0 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="30" height="30" align="center" style="width:30px;height:30px;background:#ffdc2e;border-radius:3px;${font};font-size:17px;line-height:30px;color:#0e2b20">&#9998;</td><td style="padding-left:12px;${font};font-size:18px;font-weight:700;color:#ffffff">${esc(env.name)}</td></tr></table></td></tr>
<tr><td style="background:#ffffff;padding:30px 28px 14px"><h1 style="margin:0 0 14px;${font};font-size:24px;line-height:1.25;font-weight:700;color:#17241f">${esc(o.title)}</h1>${p(o.lead)}${o.body.map((s) => p(s)).join('')}
${o.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="background:#ffdc2e;border:2px solid #0e2b20;border-bottom-width:5px;border-radius:8px"><a href="${esc(o.button.url)}" style="display:inline-block;padding:12px 24px;${font};font-size:16px;font-weight:700;color:#0e2b20;text-decoration:none">${esc(o.button.text)}</a></td></tr></table>` : ''}
${o.facts?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-top:1px solid #d8e0dc">${o.facts.map(([a, b]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid #d8e0dc;${font};font-size:14px;line-height:1.4;color:#55645e">${esc(a)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #d8e0dc;${font};font-size:14px;line-height:1.4;font-weight:700;color:#24312c">${esc(b)}</td></tr>`).join('')}</table>` : ''}
${o.under ? p(o.under, 'font-size:14px;color:#55645e;') : ''}${o.button ? p(o.button.url, 'font-size:12px;color:#55645e;word-break:break-all;') : ''}</td></tr>
<tr><td style="background:#ffffff;border-top:1px solid #d8e0dc;padding:16px 28px 22px;border-radius:0 0 8px 8px">${o.foot.map((s) => `<p style="margin:0 0 6px;${font};font-size:13px;line-height:1.5;color:#55645e">${esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,]/g, (u) => `<a href="${u}" style="color:#0b655f">${u.replace(/^https?:\/\//, '')}</a>`)}</p>`).join('')}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    o.title,
    '',
    o.lead,
    ...o.body.flatMap((s) => ['', s]),
    ...(o.button ? ['', o.button.text + ':', o.button.url] : []),
    ...(o.facts?.length ? ['', ...o.facts.map(([a, b]) => `${a}: ${b}`)] : []),
    ...(o.under ? ['', o.under] : []),
    '',
    '--',
    ...o.foot,
  ].join('\n');
  return { text, html };
}
