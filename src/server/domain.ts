// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { DATA } from './env';
import { setSetting, setting } from './auth';
import { leash } from './leash';

/**
 * A permanent address in the owner's own domain at Cloudflare, without a terminal. The owner gives the address and agrees once on Cloudflare's own page; the app then makes a tunnel with a name, points the address to it, and starts that tunnel by itself from then on.
 * cloudflared works in a folder of its own here, so whatever the person set up for it elsewhere is neither read nor changed. The consent (cert.pem) could change every address of the domain: it is deleted as soon as the address is made, and also when the work is given up, fails, waits too long for an answer, or the program closes. What stays is the key of this one tunnel.
 * An address that works stays as it is until the new one works: the key of the new tunnel waits in a file of its own (NEW) and takes the place of the old one at the very end.
 */
const HOME = path.join(DATA, 'cloudflare'),
  CERT = path.join(HOME, '.cloudflared', 'cert.pem'),
  CRED = path.join(HOME, 'tunnel.json'),
  NEW = path.join(HOME, 'tunnel.new.json'),
  /** How long the question "this address leads somewhere else, change it?" may wait with the consent on the disk. */
  ANSWER = +(process.env.DOMAIN_ANSWER_MS || 15 * 60e3);
export interface Domain {
  host: string;
  name: string;
}
export type Step = 'asking' | 'making' | 'taken' | 'failed';
interface Job {
  host: string;
  name: string;
  step: Step;
  url: string | null;
  error: string | null;
  p: ChildProcess | null;
  made: boolean;
  wait?: NodeJS.Timeout;
}
let job: Job | null = null;
/** The work that was started last, to its very end, cleaning up included. A new address waits for it, so two of them never mix on the disk. */
let last: Promise<unknown> = Promise.resolve();
export const domain = (): Domain | null => {
  try {
    const d = JSON.parse(setting('local-domain') || 'null');
    return d && typeof d.host === 'string' && typeof d.name === 'string' && existsSync(CRED)
      ? { host: d.host, name: d.name }
      : null;
  } catch {
    return null;
  }
};
/** How cloudflared is started for the address of the owner. `--url` and an empty settings file: nothing else on this computer is ever let out. */
export const domainArgs = (port: number, blank: string) => [
  'tunnel',
  '--config',
  blank,
  '--no-autoupdate',
  '--metrics',
  '127.0.0.1:0',
  'run',
  '--credentials-file',
  CRED,
  '--url',
  `http://127.0.0.1:${port}`,
  domain()?.name ?? '',
];
export const domainJob = () => (job ? { host: job.host, step: job.step, url: job.url, error: job.error } : null);
/** A name of at least three parts, for example board.example.com. The bare domain usually has a website already, so "board." goes in front of it. */
export function hostOf(v: string): string | null {
  let h = v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/.]+$/, '');
  if (h.length > 200 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(h)) return null;
  if (h.split('.').length === 2) h = 'board.' + h;
  return h;
}

/** Also called when the program starts: a consent left by an address that was never finished is not kept. */
export const wipeCert = () => rmSync(path.dirname(CERT), { recursive: true, force: true });
function step(j: Job, exe: string, args: string[], ms: number, on?: (out: string) => void) {
  return new Promise<{ ok: boolean; out: string }>((done) => {
    let out = '';
    const p = (j.p = leash(
        spawn(exe, args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          env: { ...process.env, HOME, USERPROFILE: HOME },
        }),
      )),
      t = setTimeout(() => p.kill(), ms);
    const read = (d: Buffer) => {
      out = (out + String(d)).slice(-20000);
      on?.(out);
    };
    p.stdout!.on('data', read);
    p.stderr!.on('data', read);
    let over = false;
    const end = (ok: boolean) => {
      if (over) return;
      over = true;
      clearTimeout(t);
      if (j.p === p) j.p = null;
      done({ ok, out });
    };
    p.on('error', () => end(false));
    p.on('close', (code) => end(code === 0));
  });
}
const offline = (o: string) =>
  /no such host|network is unreachable|i\/o timeout|dial tcp|connection refused|context deadline exceeded/i.test(o);
const fail = (j: Job, error: string) => {
  j.step = 'failed';
  j.error = error;
};
/** Takes back what was made at Cloudflare for an address that did not come about. An address that worked before is not touched. */
async function undo(j: Job, exe: string) {
  clearTimeout(j.wait);
  if (j.made && existsSync(CERT)) await step(j, exe, ['tunnel', '--origincert', CERT, 'delete', '-f', j.name], 30e3);
  j.made = false;
  wipeCert();
  rmSync(NEW, { force: true });
  if (!domain()) rmSync(CRED, { force: true });
}

/** From the consent to a working address. `ready` is called once, when the address can be used. */
export function connect(host: string, exe: string, ready: () => void) {
  if (job?.p) return Promise.resolve();
  const was = job,
    before = last;
  const j: Job = (job = {
    host,
    name: 'handy-board-' + randomBytes(4).toString('hex'),
    step: 'asking',
    url: null,
    error: null,
    p: null,
    made: false,
  });
  return (last = (async () => {
    // what was given up a moment ago ends first, with its cleaning up; then what an earlier try left behind is taken back
    await before.catch(() => {});
    if (was) await undo(was, exe);
    if (job !== j) return;
    mkdirSync(HOME, { recursive: true, mode: 0o700 });
    // a consent that is already here was not asked for by this try: it is not used
    wipeCert();
    const r = await step(j, exe, ['tunnel', 'login'], 15 * 60e3, (o) => {
      j.url ??= /https:\/\/dash\.cloudflare\.com\/argotunnel\?\S+/.exec(o)?.[0] ?? null;
    });
    // given up while the page was open: the program may have written the consent in its last moment
    if (job !== j) return wipeCert();
    j.url = null;
    if (!r.ok || !existsSync(CERT)) {
      wipeCert();
      return fail(j, offline(r.out) ? 'offline' : 'consent');
    }
    try {
      chmodSync(CERT, 0o600);
    } catch {
      /* Windows */
    }
    j.step = 'making';
    rmSync(NEW, { force: true });
    const c = await step(j, exe, ['tunnel', '--origincert', CERT, 'create', '--credentials-file', NEW, j.name], 60e3);
    j.made = c.ok;
    if (job !== j) {
      await undo(j, exe);
      return;
    }
    if (!c.ok || !existsSync(NEW)) {
      await undo(j, exe);
      return fail(j, offline(c.out) ? 'offline' : 'failed');
    }
    try {
      if (statSync(NEW).mode & 0o077) chmodSync(NEW, 0o600);
    } catch {
      /* Windows */
    }
    await route(j, exe, false, ready);
  })());
}
async function route(j: Job, exe: string, over: boolean, ready: () => void) {
  j.step = 'making';
  const r = await step(
    j,
    exe,
    ['tunnel', '--origincert', CERT, 'route', 'dns', ...(over ? ['--overwrite-dns'] : []), j.name, j.host],
    60e3,
  );
  if (job !== j) {
    await undo(j, exe);
    return;
  }
  // the consent was given for another domain: Cloudflare then adds that domain to the end of the name instead of refusing
  const got = /(?:Added CNAME |INF )([a-z0-9.-]+)(?: which will route| is already configured)/i
    .exec(r.out)?.[1]
    ?.toLowerCase();
  if (r.ok && (!got || got === j.host)) {
    // only now the new tunnel takes the place of the one that worked until this moment
    renameSync(NEW, CRED);
    setSetting('local-domain', JSON.stringify({ host: j.host, name: j.name }));
    wipeCert();
    job = null;
    ready();
    return;
  }
  if (!r.ok && /already exists/i.test(r.out)) {
    j.step = 'taken';
    // the consent waits on the disk for the answer of the owner, but not for ever
    j.wait = setTimeout(() => {
      if (job !== j || j.step !== 'taken' || j.p) return;
      j.step = 'making';
      last = undo(j, exe).then(() => fail(j, 'late'));
    }, ANSWER);
    j.wait.unref?.();
    return;
  }
  await undo(j, exe);
  fail(j, got ? 'other_domain' : offline(r.out) ? 'offline' : 'failed');
}
/** The address leads somewhere else now and the owner said that it may be changed. */
export function replace(exe: string, ready: () => void) {
  const j = job;
  if (j?.step !== 'taken' || j.p) return Promise.resolve();
  clearTimeout(j.wait);
  return (last = route(j, exe, true, ready));
}
/** Gives up what is under way. */
export async function cancel(exe: string | null) {
  const j = job;
  job = null;
  if (!j) return;
  clearTimeout(j.wait);
  if (j.p) {
    // the step under way ends and takes back what it made: the consent, and a tunnel that was already there
    j.p.kill();
    if (exe) await last.catch(() => {});
  } else if (exe) await (last = undo(j, exe));
  // the program is closing and cannot wait: whatever step it is, the consent for the whole domain does not stay on the disk
  if (!exe) {
    wipeCert();
    rmSync(NEW, { force: true });
  }
}
/** Forgets the address on this computer. The tunnel and the address stay in the owner's account at Cloudflare, where only the owner can delete them: the consent is long gone. */
export function forget() {
  setSetting('local-domain', '');
  rmSync(HOME, { recursive: true, force: true });
}
