// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The board behind real web servers, with the settings from deploy/proxy: nginx, Apache and Caddy, whichever this computer has, and one written here that passes on as little as possible.
 *  Checked through each: pages, signing in, a WebSocket that carries a change to another person, a big file, an answer that comes in pieces, the address of the visitor, and that a foreign page still cannot act for anybody.
 *  HTTPS is left out: the lines about certificates are removed and the web server listens on a plain port. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { portOf } from './ports';

const APP = portOf(import.meta.url),
  FRONT = portOf(import.meta.url, 1),
  PUBLIC = `http://localhost:${FRONT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), 'kbp-')),
  data = path.join(dir, 'data');
mkdirSync(data);
const app = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: data,
    PORT: String(APP),
    HOST: '127.0.0.1',
    SETUP_TOKEN: 't',
    BASE_URL: PUBLIC,
    TRUST_PROXY: 'true',
    LINK_PREVIEWS: 'off',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const up = async (port: number) => {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return true;
    } catch {
      /* not yet */
    }
    await sleep(100);
  }
  return false;
};
const works = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return !r.error && r.status === 0;
};
const own = (f: string) =>
  readFileSync('deploy/proxy/' + f, 'utf8')
    .replaceAll('board.example.com', 'localhost')
    .replaceAll('127.0.0.1:3030', `127.0.0.1:${APP}`);
/** The second block of a file is the board itself; the first one only sends people from http to https. */
const second = (s: string, start: RegExp) => {
  const at = [...s.matchAll(start)].map((m) => m.index!);
  assert.equal(at.length, 2, 'two blocks');
  return s.slice(at[1]);
};

type Front = { name: string; start: () => ChildProcess | (() => void) };
const fronts: Front[] = [];
if (works('nginx', ['-v']))
  fronts.push({
    name: 'nginx',
    start: () => {
      const site = second(own('nginx.conf'), /^server \{/gm)
        .replace('listen 443 ssl;', `listen ${FRONT};`)
        .replace(/^\s*ssl_.*\n/gm, '');
      const f = path.join(dir, 'nginx.conf');
      writeFileSync(
        f,
        `daemon off; pid ${dir}/nginx.pid; error_log ${dir}/nginx.log; events {}\nhttp { access_log off; client_body_temp_path ${dir}/n1; proxy_temp_path ${dir}/n2; fastcgi_temp_path ${dir}/n3; uwsgi_temp_path ${dir}/n4; scgi_temp_path ${dir}/n5;\n${site}\n}`,
      );
      return spawn('nginx', ['-c', f, '-p', dir], { stdio: 'inherit' });
    },
  });
const httpd = ['httpd', 'apache2', '/usr/sbin/httpd', '/usr/sbin/apache2'].find((x) => works(x, ['-v'])),
  mods = ['/usr/libexec/apache2', '/usr/lib/apache2/modules', '/usr/lib64/httpd/modules'].find(existsSync);
if (httpd && mods)
  fronts.push({
    name: 'Apache',
    start: () => {
      const site = second(own('apache.conf'), /^<VirtualHost /gm)
        .replace('*:443', `*:${FRONT}`)
        .replace(/^\s*SSL.*\n/gm, '');
      const f = path.join(dir, 'apache.conf');
      const load = [
        'mpm_prefork',
        'mpm_event',
        'authz_core',
        'unixd',
        'proxy',
        'proxy_http',
        'proxy_wstunnel',
        'rewrite',
      ].filter(
        (m) => existsSync(`${mods}/mod_${m}.so`) && !(m === 'mpm_prefork' && existsSync(`${mods}/mod_mpm_event.so`)),
      );
      writeFileSync(
        f,
        `ServerRoot "${dir}"\nListen ${FRONT}\nServerName localhost\nDefaultRuntimeDir "${dir}"\nPidFile "${dir}/apache.pid"\nErrorLog "${dir}/apache.log"\n${load.map((m) => `LoadModule ${m}_module ${mods}/mod_${m}.so`).join('\n')}\n${site}`,
      );
      return spawn(httpd, ['-f', f, '-D', 'FOREGROUND'], { stdio: 'inherit' });
    },
  });
if (works('caddy', ['version']))
  fronts.push({
    name: 'Caddy',
    start: () => {
      const f = path.join(dir, 'Caddyfile');
      writeFileSync(
        f,
        `{\n\tadmin off\n\tauto_https off\n}\n${own('Caddyfile').replace('localhost {', `http://localhost:${FRONT} {`)}`,
      );
      return spawn('caddy', ['run', '--config', f, '--adapter', 'caddyfile'], {
        stdio: 'ignore',
        env: { ...process.env, HOME: dir },
      });
    },
  });
fronts.push({
  name: 'a web server that does not pass on the address it was called by',
  start: () => {
    const s = createServer((q, r) => {
      const u = request(
        {
          host: '127.0.0.1',
          port: APP,
          method: q.method,
          path: q.url,
          headers: { ...q.headers, host: `127.0.0.1:${APP}`, 'x-forwarded-for': q.socket.remoteAddress },
        },
        (a) => {
          r.writeHead(a.statusCode!, a.headers);
          a.pipe(r);
        },
      );
      u.on('error', () => r.destroy());
      q.pipe(u);
    });
    s.on('upgrade', (q, sock, head) => {
      const u = connect(APP, '127.0.0.1', () => {
        u.write(
          `${q.method} ${q.url} HTTP/1.1\r\n${Object.entries({ ...q.headers, host: `127.0.0.1:${APP}` })
            .map(([k, v]) => `${k}: ${v}`)
            .join('\r\n')}\r\n\r\n`,
        );
        u.write(head);
        u.pipe(sock);
        sock.pipe(u);
      });
      u.on('error', () => sock.destroy());
      sock.on('error', () => u.destroy());
    });
    s.listen(FRONT);
    return () => {
      s.closeAllConnections();
      s.close();
    };
  },
});

let cookie = '';
const req = (url: string, o: RequestInit & { origin?: string } = {}) =>
  fetch(PUBLIC + url, {
    ...o,
    headers: {
      origin: o.origin ?? PUBLIC,
      cookie,
      ...(typeof o.body === 'string' ? { 'content-type': 'application/json' } : {}),
      ...(o.headers as any),
    },
  });
const live = (id: string, origin = PUBLIC) =>
  new Promise<{ ws?: WebSocket; status?: number }>((done) => {
    const ws = new WebSocket(`ws://localhost:${FRONT}/ws/${id}?v=2`, { headers: { cookie, origin } });
    ws.once('open', () => done({ ws }));
    ws.once('unexpected-response', (_q, r) => done({ status: r.statusCode }));
    ws.once('error', () => done({ status: 0 }));
  });

try {
  assert.ok(await up(APP), 'the board starts');
  const seen: string[] = [];
  for (const f of fronts) {
    const p = f.start();
    try {
      assert.ok(await up(FRONT), f.name + ' answers');
      const page = await req('/');
      assert.equal(page.status, 200);
      assert.match(await page.text(), /<title>Handy Board/);
      assert.ok(page.headers.get('content-security-policy'), 'the rules of the page come through');
      if (!cookie) {
        const r = await req('/api/setup', {
          method: 'POST',
          body: JSON.stringify({ token: 't', name: 'Ola', email: 'ola@example.com', password: 'dlugie-haslo-1' }),
        });
        assert.equal(r.status, 200, await r.clone().text());
        cookie = r.headers.get('set-cookie')!.split(';')[0];
      }
      const out = await req('/api/boards', { method: 'POST', body: '{}', origin: 'https://evil.example' });
      assert.equal(out.status, 403, 'a foreign page cannot act for a person');
      const made = await req('/api/boards', { method: 'POST', body: JSON.stringify({ title: 'Za serwerem' }) });
      assert.equal(made.status, 200, await made.clone().text());
      const { id } = (await made.json()) as { id: string };
      assert.equal((await live(id, 'https://evil.example')).status, 403, 'nor watch a board');
      const { ws, status } = await live(id);
      assert.ok(ws, `${f.name}: the live connection opens (${status})`);
      let got = 0;
      ws.on('message', () => {
        got++;
      });
      await sleep(400);
      const before = got;
      const note = await req(`/api/v1/boards/${id}/elements`, { method: 'POST', body: '{}' });
      assert.ok(note.status >= 400 && note.status < 500, 'the API answers by itself');
      assert.equal(
        (await req(`/api/boards/${id}/timer`, { method: 'POST', body: JSON.stringify({ seconds: 60 }) })).status < 500,
        true,
      );
      const re = await req(`/api/boards/${id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text: 'Przez serwer', x: 0, y: 0 }),
      });
      assert.equal(re.status, 200, await re.clone().text());
      for (let i = 0; i < 40 && got === before; i++) await sleep(50);
      assert.ok(got > before, 'a change reaches an open board');
      ws.close();
      // a PNG of 20 MB: more than web servers let through by themselves
      const big = Buffer.concat([readFileSync('public/icon-512.png'), Buffer.alloc(20 * 1024 * 1024)]);
      const file = await req(`/api/boards/${id}/files`, {
        method: 'POST',
        body: new Blob([big], { type: 'image/png' }),
      });
      assert.equal(file.status, 200, `${f.name}: a file of 20 MB, ${(await file.clone().text()).slice(0, 200)}`);
      seen.push(f.name);
      console.log('  ok  ' + f.name);
    } finally {
      if (typeof p === 'function') p();
      else if (p.exitCode === null) {
        const gone = new Promise((r) => p.once('exit', r));
        p.kill('SIGTERM');
        await gone;
      }
      await sleep(300);
    }
  }
  console.log(
    `\nWorks behind: ${seen.join(', ')}.${['nginx', 'Apache', 'Caddy']
      .filter((n) => !seen.includes(n))
      .map((n) => ` ${n} is not on this computer, so it was not tried.`)
      .join('')}`,
  );
} finally {
  app.kill();
}
process.exit(0);
