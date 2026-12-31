// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * A small program that pretends to be cloudflared, for tests/host.ts and tests/e2e-desk.ts. No real tunnel is ever opened by a test.
 * It writes what the real one writes (read from a live run of cloudflared 2025.2.1), answers the same "ready" question, and passes requests on from this computer
 * with the headers a tunnel adds, which is exactly how guests of a tunnel look to the server. Files next to it steer it: `mode` (ok, offline, busy, silent, dead = it says all is well, but its address leads nowhere), `conns` (0 = connection lost).
 * `mode-ssh` and `mode-cf` steer one of the two programs when both run at once, and what each leaves has the same ending (`pid-cf`, `proxy-ssh`); `check.NAME` leads to one address.
 * It leaves `pid`, `argv`, `n` (how many times it was started), `proxy` (the port where the pretend tunnel listens) and `check` (the same as an address: the app is pointed there with TUNNEL_CHECK, so no test asks a real name on the internet).
 */
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FAKE = `import http from 'node:http';
import net from 'node:net';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const dir = import.meta.dirname,
  rd = (f, d) => {
    try {
      return readFileSync(path.join(dir, f), 'utf8').trim();
    } catch {
      return d;
    }
  },
  say = (s) => process.stderr.write('2026-01-01T00:00:00Z INF ' + s + '\\n');
const a = process.argv.slice(2),
  ssh = a.at(-1) === 'free.pinggy.io',
  target = new URL(
    !ssh && !a.includes('--url')
      ? 'http://127.0.0.1:9'
      : ssh
        ? 'http://' + a.find((x) => x.startsWith('-R0:')).slice(4)
        : a[a.indexOf('--url') + 1],
  ),
  own = ssh ? '-ssh' : '-cf',
  now = () => rd('mode' + own, rd('mode', 'ok')),
  mode = now(),
  n = +rd('n', '0') + 1;
writeFileSync(path.join(dir, 'n'), String(n));
for (const f of ['', own]) {
  writeFileSync(path.join(dir, 'argv' + f), JSON.stringify(a));
  writeFileSync(path.join(dir, 'pid' + f), String(process.pid));
}
// the parts of cloudflared that belong to an account: consent, a tunnel with a name, an address. The file cf steers them: ok, no (no consent), taken, other (another domain was picked),
// last (the consent is written in the last moment, when the program is told to end), broken (the consent is written and the program fails all the same)
const has = (x) => a.includes(x),
  cf = rd('cf', 'ok'),
  log = () =>
    writeFileSync(
      path.join(dir, 'cf-log'),
      rd('cf-log', '') + '\\n' + a.filter((x) => !x.startsWith('/')).join(' '),
    );
if (has('login')) {
  log();
  const f = path.join(process.env.HOME, '.cloudflared');
  mkdirSync(f, { recursive: true });
  process.stderr.write(
    'A browser window should have opened at the following URL:\\n\\nhttps://dash.cloudflare.com/argotunnel?aud=&callback=made-up\\n',
  );
  if (cf === 'last')
    process.on('SIGTERM', () => {
      writeFileSync(path.join(f, 'cert.pem'), 'made up');
      process.exit(0);
    });
  setTimeout(
    () => {
      if (cf === 'no') process.exit(1);
      writeFileSync(path.join(f, 'cert.pem'), 'made up');
      process.exit(cf === 'broken' ? 1 : 0);
    },
    cf === 'last' ? 600e3 : 900,
  );
} else if (has('create')) {
  log();
  writeFileSync(a[a.indexOf('--credentials-file') + 1], '{}');
  process.exit(0);
} else if (has('delete')) {
  log();
  process.exit(0);
} else if (has('dns')) {
  log();
  const h = a.at(-1);
  if (cf === 'taken' && !has('--overwrite-dns')) {
    process.stderr.write(
      'Failed to add route: code: 1003, reason: An A, AAAA, or CNAME record with that host already exists.\\n',
    );
    process.exit(1);
  }
  say(
    'Added CNAME ' +
      h +
      (cf === 'other' ? '.other.example' : '') +
      ' which will route to this tunnel tunnelID=made-up',
  );
  process.exit(0);
} else {
  say('Requesting new quick Tunnel on trycloudflare.com...');
  if (mode === 'offline') {
    process.stderr.write(
      'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host\\n',
    );
    process.exit(1);
  }
  if (mode === 'busy') {
    process.stderr.write('failed to unmarshal quick Tunnel: 429 Too Many Requests\\n');
    process.exit(1);
  }
  if (mode === 'silent') setInterval(() => {}, 1000);
  else {
    const name = has('run')
        ? rd('own-host')
        : 'fake-' + n + (ssh ? '.free.pinggy.net' : '.trycloudflare.com'),
      plain = ssh && now() === 'plain';
    const heads = (q) => {
      if (plain) return { ...q.headers, host: target.host };
      const ip = q.headers['x-test-ip'] || '198.51.100.7',
        h = {
          ...q.headers,
          host: name,
          'x-forwarded-for': ip,
          'cf-connecting-ip': ip,
          'x-forwarded-proto': 'https',
          'cdn-loop': 'cloudflare',
        };
      // a tunnel that is not Cloudflare's passes on what the guest sent in this header
      if (q.headers['x-test-cf']) h['cf-connecting-ip'] = q.headers['x-test-cf'];
      delete h['x-test-cf'];
      delete h['x-test-ip'];
      if (h.origin) h.origin = 'https://' + name;
      return h;
    };
    const proxy = http.createServer((q, s) => {
      if (now() === 'dead') {
        s.writeHead(530);
        s.end('error code: 1033');
        return;
      }
      const o = http.request(
        { host: target.hostname, port: target.port, path: q.url, method: q.method, headers: heads(q) },
        (r) => {
          s.writeHead(r.statusCode, r.headers);
          r.pipe(s);
        },
      );
      o.on('error', () => {
        s.writeHead(502);
        s.end();
      });
      q.pipe(o);
    });
    proxy.on('upgrade', (q, sock, head) => {
      const o = net.connect(+target.port, target.hostname, () => {
        o.write(
          q.method +
            ' ' +
            q.url +
            ' HTTP/1.1\\r\\n' +
            Object.entries(heads(q))
              .map(([k, v]) => k + ': ' + v)
              .join('\\r\\n') +
            '\\r\\n\\r\\n',
        );
        if (head.length) o.write(head);
        o.pipe(sock);
        sock.pipe(o);
      });
      o.on('error', () => sock.destroy());
      sock.on('error', () => o.destroy());
    });
    const metrics = http.createServer((q, s) => {
      const c = +rd('conns', '1');
      s.writeHead(c ? 200 : 503, { 'content-type': 'application/json' });
      s.end(JSON.stringify({ status: c ? 200 : 503, readyConnections: c }));
    });
    proxy.listen(0, '127.0.0.1', () => {
      const at = String(proxy.address().port);
      for (const f of ['', own]) writeFileSync(path.join(dir, 'proxy' + f), at);
      for (const f of ['', '.' + name]) writeFileSync(path.join(dir, 'check' + f), 'http://127.0.0.1:' + at);
      if (ssh) {
        process.stdout.write(
          'You are not authenticated.\\nYour tunnel will expire in 60 minutes.\\nhttps://other-' +
            n +
            '.run.pinggy-free.link\\nhttps://' +
            name +
            '\\n',
        );
        return;
      }
      metrics.listen(0, '127.0.0.1', () => {
        say('Starting metrics server on 127.0.0.1:' + metrics.address().port + '/metrics');
        if (!has('run')) say('|  https://' + name + '  |');
        setTimeout(
          () => say('Registered tunnel connection connIndex=0 location=xyz protocol=quic'),
          +rd('slow', '150'),
        );
      });
    });
  }
}
process.on('SIGTERM', () => process.exit(0));
`;
/** Puts the pretend program into a folder, the way a person would put the real one there. */
export function installFake(dir: string) {
  writeFileSync(path.join(dir, 'fake.mjs'), FAKE);
  writeFileSync(
    path.join(dir, 'cloudflared'),
    `#!/bin/sh\nprintf '[%s]' "$("$SSH_ASKPASS")" > "${path.join(dir, 'word')}"\nexec "${process.execPath}" "${path.join(dir, 'fake.mjs')}" "$@"\n`,
  );
  chmodSync(path.join(dir, 'cloudflared'), 0o755);
}
/** The same for ssh, which carries Pinggy: a line with two addresses, and no other sign of life. Mode `plain`: it hides that its guests come from outside. */
export function installFakeSsh(dir: string) {
  writeFileSync(path.join(dir, 'ssh'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'fake.mjs')}" "$@"\n`);
  chmodSync(path.join(dir, 'ssh'), 0o755);
}
export const fakeSays = (dir: string, f: string) => {
  try {
    return readFileSync(path.join(dir, f), 'utf8').trim();
  } catch {
    return '';
  }
};
export const fakeSet = (dir: string, f: string, v: string) => writeFileSync(path.join(dir, f), v);
export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
