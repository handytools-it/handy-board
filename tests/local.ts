// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The local app: no account to set up, only the owner's own browser comes in, sharing is off until switched on. */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://127.0.0.1:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbl-'));
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const start = (dir: string, port = PORT) => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
    env: { ...process.env, DATA_DIR: dir, PORT: String(port), HOST: '', BASE_URL: '', TUNNEL_PATH: '' },
  });
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  return p;
};
const srv = start(data);
for (let i = 0; i < 100 && !existsSync(path.join(data, 'local.json')); i++) await sleep(100);
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 6).join('\n      ')}`);
  }
};
const call = async (m: string, u: string, b?: any, h: Record<string, string> = {}) => {
  const r = await fetch(u, {
    method: m,
    headers: { ...(b !== undefined ? { 'content-type': 'application/json' } : {}), ...h },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  const t = await r.text();
  let j: any = {};
  try {
    j = JSON.parse(t);
  } catch {
    /* not JSON */
  }
  return { s: r.status, j, t, ck: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') };
};
const lock = () => JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8'));
let ck = '';
try {
  await check('starts without setup, on this computer only', async () => {
    const me = (await call('GET', B + '/api/me')).j;
    assert.deepEqual([me.setup, me.local, me.user], [false, true, null]);
    assert.match(log, /listens on 127\.0\.0\.1:/);
    assert.equal(
      (
        await call('POST', B + '/api/setup', {
          token: 'x',
          name: 'X',
          email: 'x@example.com',
          password: 'dlugie-haslo-1',
        })
      ).s,
      400,
    );
    assert.equal((await call('GET', B + '/api/boards')).s, 401);
  });
  await check('the app itself is sent small: guests download it through the upload of this computer', async () => {
    const js = /\/assets\/index-[\w-]+\.js/.exec(await (await fetch(B + '/')).text())![0];
    const get = async (enc: string) => {
      const r = await fetch(B + js, { headers: { 'accept-encoding': enc } });
      return {
        enc: r.headers.get('content-encoding'),
        type: r.headers.get('content-type'),
        sent: Number(r.headers.get('content-length')),
        body: await r.text(),
      };
    };
    const plain = await get('identity'),
      br = await get('br'),
      gz = await get('gzip');
    assert.deepEqual([plain.enc, br.enc, gz.enc], [null, 'br', 'gzip']);
    assert.ok(br.body === plain.body && gz.body === plain.body, 'the same file');
    assert.ok(br.sent < plain.body.length * 0.45, `${br.sent} of ${plain.body.length}`);
    assert.match(br.type!, /javascript/);
  });
  await check('only the link the app opens lets the owner in', async () => {
    const t = lock().token;
    assert.ok(t.length >= 30);
    assert.equal((await call('POST', B + '/api/local/enter', { token: 'x'.repeat(32) })).s, 403);
    assert.equal((await call('POST', B + '/api/local/enter', {})).s, 403);
    for (const h of [
      { 'x-forwarded-for': '203.0.113.9' },
      { 'cf-connecting-ip': '203.0.113.9' },
      { forwarded: 'for=203.0.113.9' },
      { 'x-forwarded-host': 'evil.example' },
    ] as Record<string, string>[])
      assert.equal((await call('POST', B + '/api/local/enter', { token: t }, h)).s, 403, JSON.stringify(h));
    assert.equal((await call('POST', B + '/api/local/enter', { token: t }, { origin: 'https://evil.example' })).s, 403);
    const r = await call('POST', B + '/api/local/enter', { token: t });
    assert.equal(r.s, 200);
    ck = r.ck;
    const me = (await call('GET', B + '/api/me', undefined, { cookie: ck })).j;
    assert.equal(me.user.owner, true);
    assert.equal((await call('GET', B + '/api/boards', undefined, { cookie: ck })).j.length, 1);
  });
  await check('the owner of the local app has nothing to guard with a second step, and no Google', async () => {
    const sec = (await call('GET', B + '/api/security', undefined, { cookie: ck })).j;
    assert.equal(sec.plain, true);
    for (const p of ['/api/totp/start', '/api/passkeys/options']) {
      const r = await call('POST', B + p, {}, { cookie: ck });
      assert.equal(r.s, 403, p);
      assert.equal(r.j.error, 'demo');
    }
    const me = (await call('GET', B + '/api/me', undefined, { cookie: ck })).j;
    assert.deepEqual([me.google, me.signup], [undefined, false]);
    assert.equal((await call('POST', B + '/api/oidc/google/start', {}, { cookie: ck })).s, 404);
  });
  await check('without DATA_DIR the boards live in one known folder of the person', async () => {
    if (process.platform === 'win32') return;
    const h = mkdtempSync(path.join(tmpdir(), 'kbh-')),
      want =
        process.platform === 'darwin'
          ? path.join(h, 'Library/Application Support/Handy Board')
          : path.join(h, '.local/share/handy-board');
    const env: any = { ...process.env, HOME: h, PORT: `${portOf(import.meta.url, 1)}`, HOST: '', BASE_URL: '' };
    delete env.DATA_DIR;
    delete env.XDG_DATA_HOME;
    const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], { env });
    for (let k = 0; k < 100 && !existsSync(path.join(want, 'local.json')); k++) await sleep(100);
    const there = existsSync(path.join(want, 'local.json'));
    const gone = new Promise((r) => p.once('exit', r));
    p.kill();
    await gone;
    assert.ok(there, 'should use ' + want);
  });
  await check('after a sudden end, another program on the old port is not taken for this one', async () => {
    const d = mkdtempSync(path.join(tmpdir(), 'kbx-'));
    writeFileSync(
      path.join(d, 'local.json'),
      JSON.stringify({ port: portOf(import.meta.url, 2), token: 'left-by-a-sudden-end', pid: 1 }),
    );
    writeFileSync(path.join(d, 'backup-1.zip.tmp'), 'half');
    const seen: string[] = [];
    const other = http.createServer((q, r) => {
      seen.push(q.url!);
      r.setHeader('content-type', 'application/json');
      r.end('{"ok":true,"id":"x"}');
    });
    await new Promise<void>((r) => other.listen(portOf(import.meta.url, 2), '127.0.0.1', r));
    const p = start(d, portOf(import.meta.url, 2));
    try {
      for (
        let k = 0;
        k < 100 &&
        !new RegExp('"port":' + portOf(import.meta.url, 3)).test(readFileSync(path.join(d, 'local.json'), 'utf8'));
        k++
      )
        await sleep(100);
      assert.equal(
        (await call('GET', `http://127.0.0.1:${portOf(import.meta.url, 3)}/api/health`)).s,
        200,
        'it starts by itself, on the next port',
      );
      assert.ok(!seen.join().includes('left-by'), 'and the other program learns no secret');
      assert.ok(!existsSync(path.join(d, 'backup-1.zip.tmp')), 'a half-made copy is cleared away');
      if (process.platform !== 'win32')
        assert.equal(statSync(d).mode & 0o777, 0o700, 'only this person looks into the folder');
    } finally {
      p.kill();
      other.close();
    }
  });
  await check(
    'there are no accounts: nobody registers, signs in or is invited to one, only guests with a link',
    async () => {
      for (const [m, p] of [
        ['POST', '/api/register'],
        ['POST', '/api/login'],
        ['POST', '/api/login/second'],
        ['POST', '/api/reset'],
        ['POST', '/api/passkey/login'],
        ['GET', '/api/users'],
        ['POST', '/api/users/x/reset'],
        ['POST', '/api/invites'],
        ['POST', '/api/signin'],
      ]) {
        const r = await call(m, B + p, m === 'GET' ? undefined : { signup: true }, { cookie: ck });
        assert.equal(r.s, 403, p);
        assert.equal(r.j.error, 'local', p);
      }
    },
  );
  await check('sharing is off at the start and only the owner can change it', async () => {
    const s = (await call('GET', B + '/api/local', undefined, { cookie: ck })).j;
    assert.deepEqual([s.lan, s.tunnel], [null, null]);
    for (const p of ['/api/local/lan', '/api/local/tunnel'])
      assert.equal((await call('POST', B + p, { on: true })).s, 403);
    assert.equal((await call('GET', B + '/api/local')).s, 403);
    assert.equal(
      (await call('GET', B + '/api/local', undefined, { cookie: ck, 'x-forwarded-for': '203.0.113.9' })).s,
      403,
    );
  });
  await check('the local network gets in only after the owner opens it, and never as the owner', async () => {
    const before = (await call('GET', B + '/api/local', undefined, { cookie: ck })).j;
    if (!before.addresses.length) {
      console.log('      (no local network on this machine, skipped)');
      return;
    }
    const a = before.addresses[0];
    await assert.rejects(fetch(`http://${a}:${PORT}/api/health`, { signal: AbortSignal.timeout(1500) }));
    const on = (await call('POST', B + '/api/local/lan', { on: true }, { cookie: ck })).j;
    assert.equal(on.lan, `http://${a}:${PORT}`);
    const L = on.lan;
    assert.equal((await call('GET', L + '/api/health')).s, 200);
    assert.equal((await call('GET', L + '/api/boards')).s, 401);
    assert.equal((await call('POST', L + '/api/local/enter', { token: lock().token })).s, 403);
    assert.equal(
      (await call('POST', L + '/api/local/enter', { token: lock().token }, { host: `127.0.0.1:${PORT}` })).s,
      403,
    );
    assert.equal((await call('GET', L + '/api/local', undefined, { cookie: ck })).s, 403);
    assert.equal(
      (await call('GET', L + '/api/me', undefined, { cookie: ck })).j.user,
      null,
      "the owner's cookie counts only on this computer",
    );
    assert.equal((await call('GET', L + '/api/boards', undefined, { cookie: ck })).s, 401);
    for (const [m, p] of [
      ['GET', '/api/tokens'],
      ['POST', '/mcp'],
      ['GET', '/api/v1/boards'],
      ['POST', '/oauth/register'],
      ['GET', '/.well-known/oauth-authorization-server'],
      ['GET', '/api/oauth/asking'],
      ['GET', '/connect'],
    ]) {
      const r = await call(m, L + p, m === 'POST' ? {} : undefined, { cookie: ck });
      assert.equal(r.s, 403, `${m} ${p}`);
      assert.equal(r.j.error, 'this_computer_only');
    }
    const id = (await call('GET', B + '/api/boards', undefined, { cookie: ck })).j[0].id;
    await call('POST', `${B}/api/boards/${id}/links`, { role: 'edit', on: true }, { cookie: ck });
    const k = (await call('GET', `${B}/api/boards/${id}/share`, undefined, { cookie: ck })).j.links[0].token;
    const g = await call('POST', `${L}/api/boards/${id}/enter`, { key: k, name: 'Ola' });
    assert.equal(g.s, 200);
    assert.equal((await call('GET', `${L}/api/boards/${id}`, undefined, { cookie: g.ck })).s, 200);
    const sock = new WebSocket(`ws://${a}:${PORT}/ws/${id}`, { headers: { cookie: g.ck } });
    await new Promise((ok, no) => {
      sock.on('open', ok);
      sock.on('error', no);
      sock.on('unexpected-response', (_q, r) => no(new Error('the guest was not let in: ' + r.statusCode)));
    });
    const out = new Promise((r) => sock.on('close', r));
    const off = (await call('POST', B + '/api/local/lan', { on: false }, { cookie: ck })).j;
    assert.equal(off.lan, null);
    await sleep(200);
    assert.equal(
      await Promise.race([out.then(() => 'closed'), sleep(3000).then(() => 'still open')]),
      'closed',
      'closing the network to guests takes off the board those who were on it',
    );
    await assert.rejects(fetch(`${L}/api/health`, { signal: AbortSignal.timeout(1500) }));
  });
  await check(
    'an agent opens the browser, the owner answers in the app, and only requests from this computer are shown',
    async () => {
      for (const origin of ['https://evil.example', 'http://evil.example', 'null'])
        for (const [m, p] of [
          ['POST', '/oauth/register'],
          ['POST', '/oauth/token'],
          ['POST', '/mcp'],
          ['GET', '/api/v1/boards'],
        ])
          assert.equal((await call(m, B + p, m === 'POST' ? {} : undefined, { origin })).s, 403, origin + ' ' + p);
      assert.equal(
        (await fetch(B + '/.well-known/oauth-authorization-server')).headers.get('access-control-allow-origin'),
        null,
      );
      const back = 'http://127.0.0.1:45454/cb',
        cl = (await call('POST', B + '/oauth/register', { client_name: 'Agent', redirect_uris: [back] })).j.client_id;
      const ver = 'v'.repeat(50),
        ch = createHash('sha256').update(ver).digest('base64url');
      const open = async (h: Record<string, string> = {}) => {
        const r = await fetch(
          `${B}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: cl, redirect_uri: back, state: 's1', code_challenge: ch, code_challenge_method: 'S256' })}`,
          { redirect: 'manual', headers: h },
        );
        return new URL(r.headers.get('location')!, B).searchParams.get('req')!;
      };
      const asking = async () => (await call('GET', B + '/api/oauth/asking', undefined, { cookie: ck })).j.req;
      const far = await open({ 'x-forwarded-for': '203.0.113.9' });
      assert.equal(await asking(), null, 'a stranger cannot make a question pop up');
      assert.equal((await call('GET', B + '/api/oauth/answer/' + far)).s, 404);
      await open({ cookie: ck });
      assert.equal(await asking(), null, 'the owner in a browser answers there');
      const req = await open();
      assert.equal((await call('GET', B + '/api/oauth/asking')).s, 403);
      assert.equal(await asking(), req);
      assert.deepEqual((await call('GET', B + '/api/oauth/answer/' + req)).j, { url: null, client: 'Agent' });
      assert.equal(
        (await call('POST', B + '/api/oauth/decide', { req, allow: true })).s,
        401,
        'the browser cannot agree by itself',
      );
      assert.equal(
        (await call('POST', B + '/api/oauth/decide', { req, allow: true, level: 'read' }, { cookie: ck })).s,
        200,
      );
      assert.equal(await asking(), null);
      assert.equal(
        (await call('GET', B + '/api/oauth/answer/' + req, undefined, { 'x-forwarded-for': '203.0.113.9' })).s,
        403,
      );
      const u = new URL((await call('GET', B + '/api/oauth/answer/' + req)).j.url);
      assert.equal(u.origin + u.pathname, back);
      assert.equal(u.searchParams.get('state'), 's1');
      assert.equal(u.searchParams.get('iss'), B);
      const t = await fetch(B + '/oauth/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: u.searchParams.get('code')!,
          redirect_uri: back,
          client_id: cl,
          code_verifier: ver,
        }),
      });
      assert.equal(t.status, 200);
      assert.ok(((await t.json()) as any).access_token);
      // a code is taken only from the program it was given to: the name of that program has to be sent
      const code = async () => {
        const r = await open();
        await call('POST', B + '/api/oauth/decide', { req: r, allow: true, level: 'read' }, { cookie: ck });
        return new URL((await call('GET', B + '/api/oauth/answer/' + r)).j.url).searchParams.get('code')!;
      };
      const token = async (o: Record<string, string>) =>
        (
          await fetch(B + '/oauth/token', {
            method: 'POST',
            body: new URLSearchParams({ grant_type: 'authorization_code', code_verifier: ver, ...o }),
          })
        ).status;
      assert.equal(await token({ code: await code(), redirect_uri: back }), 400, 'no client_id');
      assert.equal(await token({ code: await code(), client_id: 'somebody-else', redirect_uri: back }), 400);
      assert.equal(await token({ code: await code(), client_id: cl, redirect_uri: back + 'x' }), 400);
      assert.equal(
        await token({ code: await code(), client_id: cl }),
        200,
        'OAuth 2.1 does not send redirect_uri here',
      );
      const no = await open();
      await call('POST', B + '/api/oauth/decide', { req: no, allow: false }, { cookie: ck });
      assert.match((await call('GET', B + '/api/oauth/answer/' + no)).j.url, /error=access_denied/);
    },
  );
  await check('a second start opens the first one; another data folder gets its own port', async () => {
    const again = spawnSync(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
      env: { ...process.env, DATA_DIR: data, PORT: String(PORT) },
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(again.status, 0);
    assert.match(again.stdout, /already running/);
    const d2 = mkdtempSync(path.join(tmpdir(), 'kbl2-'));
    const p2 = start(d2);
    try {
      let port = 0;
      for (let i = 0; i < 80 && !port; i++) {
        if (existsSync(path.join(d2, 'local.json')))
          port = JSON.parse(readFileSync(path.join(d2, 'local.json'), 'utf8')).port;
        else await sleep(100);
      }
      assert.equal(port, PORT + 1);
      assert.equal((await call('GET', `http://127.0.0.1:${port}/api/health`)).s, 200);
      assert.equal((await call('POST', `http://127.0.0.1:${port}/api/local/enter`, { token: lock().token })).s, 403);
    } finally {
      p2.kill();
    }
  });
  await check('stopping removes the start file and loses nothing', async () => {
    assert.equal((await call('POST', B + '/api/local/quit', {})).s, 403, 'only the owner closes the program');
    const gone = new Promise((r) => srv.on('exit', r));
    assert.equal((await call('POST', B + '/api/local/quit', {}, { cookie: ck })).s, 200);
    assert.equal(await gone, 0);
    assert.ok(!existsSync(path.join(data, 'local.json')));
    assert.ok(existsSync(path.join(data, 'board.db')));
    assert.doesNotMatch(log, /uncaught|unhandled/i);
  });
} finally {
  srv.kill();
}
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
process.exit(bad.length ? 1 : 0);
