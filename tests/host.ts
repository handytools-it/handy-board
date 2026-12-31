// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Hosting a workshop from one's own computer: the tunnel from start to end, what guests who come through it can reach, and the copy of all boards.
 * No real tunnel is opened. A small program that pretends to be cloudflared stands in (tests/tunnel-fake.ts).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { unzip } from '../src/client/zip';
import { alive, fakeSays, fakeSet, installFake, installFakeSsh } from './tunnel-fake';
import { portOf } from './ports';

if (process.platform === 'win32') {
  console.log('The pretend tunnel program is a shell script: this test runs on macOS and Linux.');
  process.exit(0);
}
const PORT = portOf(import.meta.url),
  B = `http://127.0.0.1:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'hbh-')),
  tools = mkdtempSync(path.join(tmpdir(), 'hbt-'));
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const install = () => installFake(tools),
  rd = (f: string) => fakeSays(tools, f),
  set = (f: string, v: string) => fakeSet(tools, f, v);
// a made-up person's own cloudflared settings: the app must never let the tunnel program read them
const home = mkdtempSync(path.join(tmpdir(), 'hbo-'));
mkdirSync(path.join(home, '.cloudflared'));
writeFileSync(path.join(home, '.cloudflared/config.yml'), 'tunnel: made-up\ningress:\n  - service: http_status:404\n');
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
  env: {
    ...process.env,
    HOME: home,
    DATA_DIR: data,
    PORT: String(PORT),
    HOST: '',
    BASE_URL: '',
    TUNNEL_PATH: tools,
    TUNNEL_CHECK: path.join(tools, 'check'),
    DOMAIN_ANSWER_MS: '6000',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 100 && !existsSync(path.join(data, 'local.json')); i++) await sleep(100);
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 8).join('\n      ')}`);
  }
};
const call = async (m: string, u: string, b?: any, h: Record<string, string> = {}) => {
  const r = await fetch(u, {
    method: m,
    redirect: 'manual',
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
let ck = '';
const mine = (m: string, p: string, b?: any) => call(m, B + p, b, { cookie: ck });
const state = async () => (await mine('GET', '/api/local')).j;
const until = async (what: string, f: (s: any) => boolean, ms = 12000) => {
  const end = Date.now() + ms;
  let s: any;
  do {
    s = await state();
    if (f(s)) return s;
    await sleep(150);
  } while (Date.now() < end);
  throw new Error(
    `${what}: still ${JSON.stringify({ state: s.tunnelState, error: s.tunnelError, tunnel: s.tunnel, tools: s.tools })}`,
  );
};
/** The way a guest of the tunnel comes: through the pretend tunnel program, which adds what a tunnel adds. */
const P = () => `http://127.0.0.1:${rd('proxy-ssh')}`,
  T = () => `http://127.0.0.1:${rd('proxy')}`;
const far = (m: string, p: string, b?: any, h: Record<string, string> = {}) => call(m, T() + p, b, h);
try {
  ck = (
    await call('POST', B + '/api/local/enter', {
      token: JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token,
    })
  ).ck;
  const id = (await mine('GET', '/api/boards')).j[0].id;
  // a board that nobody opens again in this test: by the time of the copy of all boards it has long left the memory of the program
  const still = (
      await mine('POST', '/api/boards', {
        title: 'Cicha',
        els: [{ id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Sprzed kopii' }],
        // as if read from a copy made on another computer: a comment by a person nobody here knows, and the plan of the workshop
        comments: [
          {
            x: 10,
            y: 20,
            el: 'note0001',
            dx: 0.5,
            dy: 0.5,
            msgs: [{ id: 'msg00001', by: 'Ola', uid: 'ktos-stamtad', at: 1700000000000, text: 'Zostaje w kopii' }],
          },
        ],
        plan: { steps: [{ id: 'krok0001', title: 'Zbieramy pomysły', min: 10, act: 'write' }], on: true, at: 0 },
      })
    ).j.id as string,
    stillAt = Date.now();
  let key = '',
    pat = '';

  await check(
    'without a tunnel program the app says so, starts nothing, and notices the program once it is there',
    async () => {
      const s0 = await state();
      assert.deepEqual([s0.tools, s0.tunnelState, s0.tunnelOn, s0.awake], [[], 'off', false, false]);
      const s1 = (await mine('POST', '/api/local/tunnel', { on: true })).j;
      assert.deepEqual([s1.tunnelState, s1.tunnelError, s1.tunnel], ['broken', 'no_tool', null]);
      assert.equal(s1.awake, false, 'a tunnel that could not start keeps nobody awake');
      await mine('POST', '/api/local/tunnel', { on: false });
      install();
      const s2 = await until('the program is found without a restart', (s) => s.tools.length > 0, 5000);
      assert.deepEqual(s2.tools, ['Cloudflare']);
    },
  );
  await check(
    'while nothing is open, whatever is passed on to this program from elsewhere is turned away',
    async () => {
      const h = { 'x-forwarded-for': '198.51.100.7', host: 'board.example.com' };
      const a = await call('GET', B + '/api/health', undefined, h);
      assert.equal(a.s, 403);
      assert.equal(a.j.error, 'closed');
      const pg = await call('GET', B + '/', undefined, { ...h, 'accept-language': 'pl-PL' });
      assert.equal(pg.s, 403);
      assert.match(pg.t, /zamknięte dla gości/);
      assert.doesNotMatch(pg.t, /<script|<html/i);
      assert.match(
        (await call('GET', B + '/b/abcdef', undefined, { ...h, 'accept-language': 'en-GB' })).t,
        /closed to guests right now/,
      );
      assert.equal((await call('GET', B + '/api/local/ping', undefined, h)).s, 403);
      assert.equal((await call('GET', B + '/api/health')).s, 200, "the owner's own programs are not in the way");
    },
  );
  await check(
    'the tunnel goes from starting to ready, with the address of this start, and the computer is kept awake',
    async () => {
      const s1 = (await mine('POST', '/api/local/tunnel', { on: true })).j;
      assert.deepEqual([s1.tunnelOn, s1.tunnelState, s1.tunnelBy], [true, 'starting', 'Cloudflare']);
      const s2 = await until('ready', (s) => s.tunnelState === 'ready');
      assert.equal(s2.tunnel, 'https://fake-1.trycloudflare.com');
      assert.equal(s2.tunnelNew, false);
      assert.equal(s2.awake, process.platform === 'darwin', 'on a Mac the system keeps the computer awake for the app');
      if (process.platform === 'darwin')
        assert.match(
          spawnSync('/bin/ps', ['-axo', 'command'], { encoding: 'utf8' }).stdout,
          new RegExp(`caffeinate -i -w ${srv.pid}\\b`),
        );
    },
  );
  await check("the tunnel program never reads the person's own cloudflared settings", async () => {
    const a = JSON.parse(rd('argv')) as string[];
    const cfg = a[a.indexOf('--config') + 1];
    assert.equal(cfg, path.join(data, 'tunnel.yml'));
    assert.equal(readFileSync(cfg, 'utf8'), '');
    assert.match(a[a.indexOf('--url') + 1], /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.notEqual(a[a.indexOf('--url') + 1], `http://127.0.0.1:${PORT}`, 'guests have a door of their own');
    assert.ok(a.includes('--no-autoupdate'));
  });
  await check('a guest of the tunnel gets the board they have a link to', async () => {
    await mine('POST', `/api/boards/${id}/links`, { role: 'edit', on: true });
    key = (await mine('GET', `/api/boards/${id}/share`)).j.links[0].token;
    assert.equal((await far('GET', '/api/health')).s, 200);
    const g = await far('POST', `/api/boards/${id}/enter`, { key, name: 'Guest Ada' });
    assert.equal(g.s, 200);
    const b = await far('GET', `/api/boards/${id}`, undefined, { cookie: g.ck });
    assert.equal(b.s, 200);
    assert.equal(b.j.me.guest, true);
    const me = (await far('GET', '/api/me', undefined, { cookie: g.ck })).j;
    assert.equal(me.user, null);
    assert.equal((await far('GET', '/api/boards', undefined, { cookie: g.ck })).s, 401);
    const sh = (await far('GET', `/api/boards/${id}/share`, undefined, { cookie: g.ck })).j;
    assert.deepEqual(
      [sh.canManage, sh.links, sh.guests],
      [false, [], []],
      'a guest who may edit sees who is on the board, not the links',
    );
  });
  await check('asking through the tunnel whether this is the program tells nothing else', async () => {
    const p = await far('GET', '/api/local/ping');
    assert.equal(p.s, 200);
    assert.deepEqual(Object.keys(p.j), ['id']);
    assert.match(p.j.id, /^[\w-]{20}$/);
    assert.ok(!JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token.includes(p.j.id));
  });
  await check("through the tunnel nobody is the owner, not even with the owner's own cookie", async () => {
    const h = { cookie: ck };
    assert.equal((await far('GET', '/api/me', undefined, h)).j.user, null);
    for (const [m, p] of [
      ['GET', '/api/boards'],
      ['POST', '/api/boards'],
      ['GET', `/api/boards/${id}`],
      ['GET', `/api/boards/${id}/share`],
      ['DELETE', `/api/boards/${id}`],
      ['GET', '/api/keys'],
      ['GET', '/api/plugins'],
      ['GET', '/api/hooks'],
      ['GET', '/api/security'],
    ]) {
      const r = await far(m, p, m === 'POST' ? {} : undefined, h);
      assert.ok(r.s === 401 || r.s === 403 || r.s === 404, `${m} ${p} gave ${r.s}`);
    }
    for (const [m, p] of [
      ['GET', '/api/local'],
      ['POST', '/api/local/lan'],
      ['POST', '/api/local/tunnel'],
      ['POST', '/api/local/told'],
      ['POST', '/api/local/own'],
      ['POST', '/api/local/domain'],
      ['POST', '/api/local/folder'],
      ['GET', '/api/local/backup'],
      ['POST', '/api/local/quit'],
    ])
      assert.equal((await far(m, p, m === 'POST' ? { on: false, url: '' } : undefined, h)).s, 403, `${m} ${p}`);
    assert.equal(
      (
        await far('POST', '/api/local/enter', {
          token: JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token,
        })
      ).s,
      403,
      'the start link works only on this computer',
    );
    assert.equal((await state()).tunnelState, 'ready', 'and nothing was switched off');
    const ws = await new Promise<string>((done) => {
      const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws/${id}`, {
        headers: { cookie: ck, 'x-forwarded-for': '198.51.100.7', host: 'fake-1.trycloudflare.com' },
      });
      w.on('open', () => {
        w.close();
        done('open');
      });
      w.on('unexpected-response', (_q, r) => done(String(r.statusCode)));
      w.on('error', (e) => done(e.message));
    });
    assert.equal(ws, '401', "the live board does not take the owner's cookie from a tunnel either");
  });
  await check(
    'agents, tokens and the API answer only on this computer, and keep working there while the tunnel is on',
    async () => {
      pat = (await mine('POST', '/api/tokens', { name: 'Test agent', level: 'write' })).j.token;
      assert.match(pat, /^kbb_/);
      const auth = { authorization: 'Bearer ' + pat },
        init = {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
        },
        mh = { ...auth, accept: 'application/json, text/event-stream' };
      for (const [m, p, b, h] of [
        ['POST', '/mcp', init, mh],
        ['GET', '/api/v1/boards', undefined, auth],
        ['GET', '/api/v1/agent', undefined, auth],
        ['GET', '/api/v1/openapi.json', undefined, {}],
        ['GET', '/api/tokens', undefined, { cookie: ck }],
        ['POST', '/api/tokens', { name: 'x' }, { cookie: ck }],
        ['POST', '/oauth/register', { client_name: 'x', redirect_uris: ['http://127.0.0.1:1/cb'] }, {}],
        ['GET', '/oauth/authorize?client_id=x', undefined, {}],
        ['POST', '/oauth/token', {}, {}],
        ['GET', '/.well-known/oauth-authorization-server', undefined, {}],
        ['GET', '/.well-known/oauth-protected-resource', undefined, {}],
        ['GET', '/.well-known/oauth-protected-resource/mcp', undefined, {}],
        ['GET', '/api/oauth/asking', undefined, { cookie: ck }],
        ['POST', '/api/oauth/decide', { req: 'x', allow: true }, { cookie: ck }],
        ['GET', '/api/oauth/answer/x', undefined, {}],
        ['GET', '/connect', undefined, {}],
      ] as [string, string, any, Record<string, string>][]) {
        const r = await far(m, p, b, h);
        assert.equal(r.s, 403, `${m} ${p} gave ${r.s}`);
        assert.equal(r.j.error, 'this_computer_only', `${m} ${p}`);
      }
      // a guest in the local network is no closer than a guest of the tunnel
      for (const h of [
        { 'x-forwarded-for': '203.0.113.9' },
        { 'cf-connecting-ip': '203.0.113.9' },
        { 'x-forwarded-host': 'evil.example' },
        { forwarded: 'for=203.0.113.9' },
        { 'x-real-ip': '203.0.113.9' },
      ] as Record<string, string>[])
        assert.equal((await call('GET', B + '/api/v1/boards', undefined, { ...auth, ...h })).s, 403, JSON.stringify(h));
      const m1 = await call('POST', B + '/mcp', init, mh);
      assert.equal(m1.s, 200, m1.t.slice(0, 200));
      assert.match(m1.t, /"serverInfo"/);
      const m2 = await call(
        'POST',
        B + '/mcp',
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_boards', arguments: {} } },
        mh,
      );
      assert.equal(m2.s, 200);
      assert.match(m2.t, new RegExp(id));
      assert.equal((await call('GET', B + '/api/v1/boards', undefined, auth)).s, 200);
      assert.equal((await call('GET', B + '/.well-known/oauth-authorization-server')).s, 200);
      const l = (await mine('GET', '/api/tokens')).j;
      assert.equal(l.length, 1);
      assert.ok(l[0].used > 0, 'the list shows that the agent has been here');
    },
  );
  await check(
    "one guest of the tunnel who guesses links is slowed down alone: other guests and the owner's programs go on",
    async () => {
      let s = 0;
      for (let i = 0; i < 40 && s !== 429; i++)
        s = (
          await far(
            'POST',
            `/api/boards/${id}/enter`,
            { key: 'wrong-' + i, name: 'X' },
            { 'x-test-ip': '198.51.100.66' },
          )
        ).s;
      assert.equal(s, 429, 'the guesser is stopped');
      assert.equal(
        (await far('POST', `/api/boards/${id}/enter`, { key, name: 'Guest Bo' }, { 'x-test-ip': '198.51.100.67' })).s,
        200,
        'another guest of the same tunnel comes in',
      );
      // a header that only Cloudflare can be trusted with does not give a guest of another tunnel a counter of their choice
      s = 0;
      for (let i = 0; i < 40 && s !== 429; i++)
        s = (
          await far(
            'POST',
            `/api/boards/${id}/enter`,
            { key: 'wrong-again-' + i, name: 'X' },
            { 'x-test-ip': '198.51.100.68', 'x-test-cf': '203.0.113.' + i },
          )
        ).s;
      assert.equal(s, 429, 'a made-up CF-Connecting-IP does not help');
      assert.equal(
        (await call('POST', `${B}/api/boards/${id}/enter`, { key, name: 'Local' })).s,
        200,
        'and so does somebody on this computer',
      );
    },
  );
  await check(
    'a tunnel that lost its connection says "reconnecting" and comes back without a new address',
    async () => {
      set('conns', '0');
      const s1 = await until('reconnecting', (s) => s.tunnelState === 'reconnecting', 9000);
      assert.equal(s1.tunnel, 'https://fake-1.trycloudflare.com');
      assert.equal(s1.tunnelOn, true);
      set('conns', '1');
      const s2 = await until('ready again', (s) => s.tunnelState === 'ready', 9000);
      assert.deepEqual([s2.tunnel, s2.tunnelNew], ['https://fake-1.trycloudflare.com', false]);
    },
  );
  await check(
    'a tunnel program that dies in the middle of a workshop is started again, and the owner is told that the address changed',
    async () => {
      const pid = +rd('pid');
      process.kill(pid);
      const s1 = await until('noticed', (s) => s.tunnelState === 'reconnecting', 4000);
      assert.equal(s1.tunnel, null);
      assert.equal(s1.tunnelOn, true);
      const s2 = await until('ready again', (s) => s.tunnelState === 'ready');
      assert.deepEqual([s2.tunnel, s2.tunnelNew], ['https://fake-2.trycloudflare.com', true]);
      assert.notEqual(+rd('pid'), pid);
      assert.equal((await far('POST', '/api/local/told', {}, { cookie: ck })).s, 403);
      const s3 = (await mine('POST', '/api/local/told', {})).j;
      assert.equal(s3.tunnelNew, false);
      assert.equal(
        (
          await far('GET', `/api/boards/${id}`, undefined, {
            cookie: (await far('POST', `/api/boards/${id}/enter`, { key, name: 'Guest Cy' })).ck,
          })
        ).s,
        200,
        'guests come in at the new address',
      );
    },
  );
  await check('switching off ends the tunnel program and lets the computer sleep again', async () => {
    const gck = (await far('POST', `/api/boards/${id}/enter`, { key, name: 'Guest Di' })).ck,
      hd = { cookie: gck, 'x-forwarded-for': '198.51.100.7', host: 'fake-2.trycloudflare.com' };
    const sock = new WebSocket(`ws://127.0.0.1:${PORT}/ws/${id}`, { headers: hd });
    await new Promise((ok, no) => {
      sock.on('open', ok);
      sock.on('error', no);
      sock.on('unexpected-response', (_q, r) => no(new Error('the guest was not let in: ' + r.statusCode)));
    });
    const out = new Promise((r) => sock.on('close', r));
    const pid = +rd('pid');
    const s = (await mine('POST', '/api/local/tunnel', { on: false })).j;
    assert.deepEqual([s.tunnelOn, s.tunnelState, s.tunnel, s.awake], [false, 'off', null, false]);
    for (let i = 0; i < 30 && alive(pid); i++) await sleep(100);
    assert.equal(alive(pid), false);
    assert.equal(
      await Promise.race([out.then(() => 'closed'), sleep(3000).then(() => 'still open')]),
      'closed',
      'a guest who was on the board is off it',
    );
    const again = await new Promise<string>((done) => {
      const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws/${id}`, { headers: hd });
      w.on('open', () => {
        w.close();
        done('open');
      });
      w.on('unexpected-response', (_q, r) => done(String(r.statusCode)));
      w.on('error', (e) => done(e.message));
    });
    assert.equal(
      again,
      '403',
      "and does not get back, also when a tunnel of the owner's own keeps passing requests on",
    );
    assert.equal((await call('GET', `${B}/api/boards/${id}`, undefined, hd)).j.error, 'closed');
    if (process.platform === 'darwin') {
      await sleep(300);
      assert.doesNotMatch(
        spawnSync('/bin/ps', ['-axo', 'command'], { encoding: 'utf8' }).stdout,
        new RegExp(`caffeinate -i -w ${srv.pid}\\b`),
      );
    }
  });
  await check(
    'with no internet the app says so and keeps trying; once the network is back the tunnel opens',
    async () => {
      set('mode', 'offline');
      await mine('POST', '/api/local/tunnel', { on: true });
      const s1 = await until('says offline', (s) => s.tunnelError === 'offline', 5000);
      assert.equal(s1.tunnelState, 'starting');
      assert.equal(s1.tunnel, null);
      set('mode', 'ok');
      const s2 = await until('ready', (s) => s.tunnelState === 'ready', 15000);
      assert.equal(s2.tunnelError, null);
      assert.match(s2.tunnel, /^https:\/\/fake-\d+\.trycloudflare\.com$/);
      set('mode', 'busy');
      process.kill(+rd('pid'));
      const s3 = await until('says busy', (s) => s.tunnelError === 'busy', 8000);
      assert.notEqual(s3.tunnelState, 'ready');
      set('mode', 'ok');
      await mine('POST', '/api/local/tunnel', { on: false });
    },
  );
  await check(
    'a tunnel program that says all is well while its address leads nowhere is not called ready, and no link is handed out',
    async () => {
      set('mode', 'dead');
      const s1 = (await mine('POST', '/api/local/tunnel', { on: true })).j;
      assert.equal(s1.tunnelState, 'starting');
      await sleep(2500);
      const s2 = await state();
      assert.deepEqual(
        [s2.tunnelState, s2.tunnelSeen, !!s2.tunnel],
        ['starting', false, true],
        'the program is connected, the address is known, and still nobody is told it is ready',
      );
      const l = await until('says the address is late', (s) => s.tunnelError === 'late', 15000);
      assert.deepEqual(
        [l.tunnelState, l.tunnelSeen, l.tunnel],
        ['starting', false, s2.tunnel],
        'a late address is a wait, not a failure, and the address stays the same',
      );
      const s3 = await until('says the address does not answer', (s) => s.tunnelError === 'unseen', 15000);
      assert.deepEqual([s3.tunnelState, s3.tunnelSeen], ['broken', false]);
      assert.ok(alive(+rd('pid')), 'the program is left running, the asking goes on');
      set('mode', 'ok');
      const s4 = await until('ready once the address answers', (s) => s.tunnelState === 'ready', 25000);
      assert.deepEqual([s4.tunnelSeen, s4.tunnelError], [true, null]);
      await mine('POST', '/api/local/tunnel', { on: false });
    },
  );
  await check('an own address is taken only as https, and saving it opens nothing', async () => {
    for (const url of [
      'http://board.example.com',
      'https://board.example.com/path',
      'javascript:alert(1)',
      'https://exa mple.com',
    ])
      assert.equal((await mine('POST', '/api/local/own', { url })).s, 400, url);
    const s = (await mine('POST', '/api/local/own', { url: 'https://board.example.com/' })).j;
    assert.equal(s.own, 'https://board.example.com');
    assert.equal(s.tunnelOn, false, 'saving it opens nothing');
    assert.equal((await mine('POST', '/api/local/own', { url: '' })).j.own, null);
  });
  await check(
    'an own tunnel that leads here is ready; one that hides where guests come from is refused in plain words',
    async () => {
      // stands where the owner's own tunnel would: "honest" says who is asking, the other passes requests on as if they were made on this computer
      let honest = true;
      const px = http.createServer((q, r) => {
        const o = http.request(
          {
            host: '127.0.0.1',
            port: PORT,
            path: q.url,
            method: q.method,
            headers: honest
              ? { ...q.headers, host: 'board.example.com', 'x-forwarded-for': '198.51.100.9' }
              : { host: `127.0.0.1:${PORT}` },
          },
          (a) => {
            r.writeHead(a.statusCode ?? 502, a.headers);
            a.pipe(r);
          },
        );
        o.on('error', () => r.destroy());
        q.pipe(o);
      });
      await new Promise<void>((ok) => px.listen(portOf(import.meta.url, 1), '127.0.0.1', ok));
      try {
        set('check', `http://127.0.0.1:${portOf(import.meta.url, 1)}`);
        await mine('POST', '/api/local/own', { url: 'https://board.example.com' });
        const s1 = (await mine('POST', '/api/local/tunnel', { on: true })).j;
        assert.deepEqual([s1.tunnelBy, s1.tunnel], ['own', 'https://board.example.com']);
        await until('own address ready', (s) => s.tunnelState === 'ready', 8000);
        await mine('POST', '/api/local/tunnel', { on: false });
        honest = false;
        await mine('POST', '/api/local/tunnel', { on: true });
        const s2 = await until('says hidden', (s) => s.tunnelError === 'hidden', 8000);
        assert.equal(s2.tunnelState, 'broken');
      } finally {
        await mine('POST', '/api/local/tunnel', { on: false });
        await mine('POST', '/api/local/own', { url: '' });
        px.close();
        px.closeAllConnections();
      }
    },
  );
  await check(
    "an address in the owner's own domain: one consent, and the app makes it, starts the tunnel by itself and keeps nothing that could change the domain",
    async () => {
      const cert = path.join(data, 'cloudflare/.cloudflared/cert.pem'),
        cred = path.join(data, 'cloudflare/tunnel.json'),
        go = (b: any) => mine('POST', '/api/local/domain', b),
        logged = () =>
          rd('cf-log')
            .split('\n')
            .map((l) =>
              l
                .split(' ')
                .filter((x) => /^(login|create|route|delete|--overwrite-dns)$/.test(x))
                .join(' '),
            )
            .filter(Boolean);
      set('mode', 'ok');
      set('own-host', 'board.example.com');
      for (const host of ['', 'example', 'a b.com', 'x.com/path', '-x.example.com', 'a.example.com --help'])
        assert.equal((await go({ do: 'start', host })).s, 400, host);
      assert.deepEqual(logged(), []);
      set('cf', 'no');
      await go({ do: 'start', host: 'board.example.com' });
      const s0 = await until('asks for the consent and shows the page', (s) => !!s.joining?.url, 5000);
      assert.equal(s0.joining.step, 'asking');
      assert.match(s0.joining.url, /^https:\/\/dash\.cloudflare\.com\/argotunnel/);
      await until('no consent', (s) => s.joining?.step === 'failed' && s.joining.error === 'consent', 5000);
      set('cf', 'other');
      set('cf-log', '');
      await go({ do: 'start', host: 'board.example.com' });
      const s1 = await until('another domain was picked', (s) => s.joining?.step === 'failed', 8000);
      assert.equal(s1.joining.error, 'other_domain');
      assert.deepEqual([s1.own, s1.tunnelOn, existsSync(cert), existsSync(cred)], [null, false, false, false]);
      assert.deepEqual(logged(), ['login', 'create', 'route', 'delete'], 'what was made is taken back');
      set('cf', 'taken');
      set('cf-log', '');
      await go({ do: 'start', host: 'Example.com' });
      const s2 = await until('the address is taken', (s) => s.joining?.step === 'taken', 8000);
      assert.deepEqual(
        [s2.joining.host, s2.own, s2.tunnelOn],
        ['board.example.com', null, false],
        'a bare domain gets board. in front, and nothing is changed without a word',
      );
      await go({ do: 'replace' });
      const s3 = await until('ready at the own address', (s) => s.tunnelState === 'ready', 12000);
      assert.deepEqual(
        [s3.tunnel, s3.tunnelBy, s3.domain, s3.joining, s3.own],
        ['https://board.example.com', 'own', 'board.example.com', null, 'https://board.example.com'],
      );
      assert.deepEqual(logged(), ['login', 'create', 'route', 'route --overwrite-dns']);
      assert.deepEqual(
        [existsSync(cert), existsSync(cred)],
        [false, true],
        'the consent is gone, the key of the tunnel stays',
      );
      const a = JSON.parse(rd('argv')) as string[];
      assert.notEqual(a[a.indexOf('--url') + 1], `http://127.0.0.1:${PORT}`);
      assert.deepEqual([a[a.indexOf('--config') + 1], a.includes('run')], [path.join(data, 'tunnel.yml'), true]);
      assert.equal((await far('POST', '/api/local/domain', { do: 'forget' }, { cookie: ck })).s, 403);
      process.kill(+rd('pid'));
      await until(
        'the same address after a break',
        (s) => s.tunnelState === 'ready' && s.tunnel === 'https://board.example.com' && !s.tunnelNew,
        15000,
      );
      await mine('POST', '/api/local/tunnel', { on: false });
      await mine('POST', '/api/local/tunnel', { on: true });
      await until('the next start needs no consent', (s) => s.tunnelState === 'ready', 12000);
      assert.equal(logged().length, 4);
      const s4 = (await go({ do: 'forget' })).j;
      assert.deepEqual([s4.own, s4.domain, s4.tunnelOn, existsSync(cred)], [null, null, false, false]);
      set('cf', 'ok');
    },
  );
  await check(
    'the consent for the whole domain never stays on the disk: not after Cancel at the worst moment, not after a failure, not when the question waits too long',
    async () => {
      const cert = path.join(data, 'cloudflare/.cloudflared/cert.pem'),
        fresh = path.join(data, 'cloudflare/tunnel.new.json'),
        go = (b: any) => mine('POST', '/api/local/domain', b);
      // the program writes the consent in its last moment, after it was told to stop
      set('cf', 'last');
      await go({ do: 'start', host: 'board.example.com' });
      await until('asks for the consent', (s) => !!s.joining?.url, 5000);
      const s0 = (await go({ do: 'cancel' })).j;
      assert.equal(s0.joining, null);
      assert.equal(existsSync(cert), false, 'after Cancel');
      // the consent is there and the program fails all the same
      set('cf', 'broken');
      await go({ do: 'start', host: 'board.example.com' });
      await until('failed', (s) => s.joining?.step === 'failed' && s.joining.error === 'consent', 8000);
      assert.equal(existsSync(cert), false, 'after a failure');
      // the address leads somewhere else, and the owner does not answer
      set('cf', 'taken');
      await go({ do: 'start', host: 'board.example.com' });
      await until('the address is taken', (s) => s.joining?.step === 'taken', 8000);
      assert.equal(existsSync(cert), true, 'the consent waits for the answer');
      const s1 = await until('the question waited too long', (s) => s.joining?.step === 'failed', 15000);
      assert.equal(s1.joining.error, 'late');
      assert.deepEqual([existsSync(cert), existsSync(fresh)], [false, false]);
      assert.match(
        rd('cf-log').trim().split('\n').at(-1)!,
        /delete -f handy-board-/,
        'the tunnel made for it is taken back',
      );
      await go({ do: 'cancel' });
      set('cf', 'ok');
    },
  );
  await check('an address that works stays until the new one works', async () => {
    const cert = path.join(data, 'cloudflare/.cloudflared/cert.pem'),
      cred = path.join(data, 'cloudflare/tunnel.json'),
      fresh = path.join(data, 'cloudflare/tunnel.new.json'),
      go = (b: any) => mine('POST', '/api/local/domain', b);
    const works = (host: string) =>
      until(
        'ready at ' + host,
        (s) => s.tunnelState === 'ready' && s.tunnel === 'https://' + host && s.domain === host && !s.joining,
        15000,
      );
    set('cf', 'ok');
    set('own-host', 'board.example.com');
    await go({ do: 'start', host: 'board.example.com' });
    await works('board.example.com');
    const key = readFileSync(cred, 'utf8');
    // a change that fails after the new tunnel was made
    set('cf', 'other');
    await go({ do: 'start', host: 'tablica.example.com' });
    const s1 = await until('the change failed', (s) => s.joining?.step === 'failed', 10000);
    assert.equal(s1.joining.error, 'other_domain');
    assert.deepEqual(
      [s1.domain, s1.own, s1.tunnelOn, existsSync(cred) && readFileSync(cred, 'utf8') === key],
      ['board.example.com', 'https://board.example.com', true, true],
      'the old address is as it was',
    );
    assert.deepEqual([existsSync(cert), existsSync(fresh)], [false, false]);
    // a change that is given up at the question
    set('cf', 'taken');
    await go({ do: 'start', host: 'tablica.example.com' });
    await until('the new address is taken', (s) => s.joining?.step === 'taken', 10000);
    const s2 = (await go({ do: 'cancel' })).j;
    assert.deepEqual([s2.joining, s2.domain, s2.own], [null, 'board.example.com', 'https://board.example.com']);
    assert.deepEqual([existsSync(cert), existsSync(fresh), existsSync(cred)], [false, false, true]);
    await works('board.example.com');
    // and one that works: only now the old one gives way
    set('cf', 'ok');
    set('own-host', 'tablica.example.com');
    await go({ do: 'start', host: 'tablica.example.com' });
    await works('tablica.example.com');
    assert.deepEqual([existsSync(cert), existsSync(fresh), existsSync(cred)], [false, false, true]);
    const a = JSON.parse(rd('argv')) as string[];
    assert.match(a.at(-1)!, /^handy-board-[0-9a-f]{8}$/);
    const s3 = (await go({ do: 'forget' })).j;
    assert.deepEqual([s3.own, s3.domain, s3.tunnelOn, existsSync(cred)], [null, null, false, false]);
  });
  set('mode-cf', 'silent'); // Cloudflare, made ready behind Pinggy, never gets an address here: moving over is tested below
  await check(
    'Pinggy goes over ssh, only when asked for by name; the address that some networks block is not used, and the owner hears when it closes',
    async () => {
      const s0 = await state();
      assert.deepEqual([s0.next, s0.services, s0.until], ['Cloudflare', ['Cloudflare'], null]);
      installFakeSsh(tools);
      await sleep(2200);
      const s1 = await state();
      assert.deepEqual(
        [s1.next, s1.tools, s1.services],
        ['Cloudflare', ['Cloudflare'], ['Cloudflare', 'Pinggy']],
        'it is offered, not chosen',
      );
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
      const s2 = await until('ready', (s) => s.tunnelState === 'ready');
      assert.equal(s2.tunnelBy, 'Pinggy');
      assert.match(s2.tunnel, /^https:\/\/fake-\d+\.free\.pinggy\.net$/);
      assert.ok(Math.abs(s2.until - Date.now() - 3600e3) < 20e3);
      const a: string[] = JSON.parse(rd('argv-ssh'));
      for (const x of [
        'PubkeyAuthentication=no',
        'IdentityAgent=none',
        'PreferredAuthentications=none,password',
        'NumberOfPasswordPrompts=1',
      ])
        assert.ok(
          a.includes(x),
          x + ': the keys of the person here are shown to nobody, and an empty password is given at most once',
        );
      assert.ok(a.some((x) => /^-R0:127\.0\.0\.1:\d+$/.test(x)) && !a.includes(`-R0:127.0.0.1:${PORT}`));
      assert.equal(a[a.indexOf('-F') + 1], 'none');
      const jump = await fetch(`${P()}/b/${id}?k=abc_-1`, { redirect: 'manual' });
      assert.deepEqual(
        [jump.status, jump.headers.get('location')],
        [302, `/b/${id}#k=abc_-1`],
        'a link that survives the warning page',
      );
      assert.equal(
        (await fetch(`${P()}/b/${id}?k=${encodeURIComponent('x"><b>')}`, { redirect: 'manual' })).status,
        200,
      );
      assert.equal((await far('GET', '/api/local')).s, 403);
      await mine('POST', '/api/local/tunnel', { on: false });
      assert.deepEqual([(await state()).next, (await state()).until], ['Pinggy', null], 'the last choice is kept');
    },
  );
  await check(
    'a tunnel that makes its guests look like the owner gains nothing: it has a door of its own',
    async () => {
      set('mode', 'plain');
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
      await until('ready', (x) => x.tunnelState === 'ready', 8000);
      const door = +/-R0:127\.0\.0\.1:(\d+)/.exec(rd('argv-ssh'))![1];
      assert.ok(door > 0 && door !== PORT, 'not the door of the owner');
      // whoever runs the tunnel can write into a request whatever they like, also the owner's own name for this computer
      const raw = (m: string, u: string, h: Record<string, string> = {}, b?: any) =>
        new Promise<number>((done, no) => {
          const q = http.request(
            {
              host: '127.0.0.1',
              port: door,
              method: m,
              path: u,
              headers: { host: `127.0.0.1:${PORT}`, 'content-type': 'application/json', ...h },
            },
            (r) => {
              r.resume();
              done(r.statusCode!);
            },
          );
          q.on('error', no);
          q.end(b ? JSON.stringify(b) : undefined);
        });
      assert.equal(await raw('GET', '/api/health'), 200);
      for (const [m, u, b] of [
        ['POST', '/oauth/register', { redirect_uris: ['http://127.0.0.1:9/x'] }],
        ['POST', '/mcp', {}],
        ['GET', '/api/v1/boards'],
        ['GET', '/api/tokens'],
        ['GET', '/connect?req=x'],
        ['GET', '/api/local'],
        ['POST', '/api/local/tunnel', { on: true }],
        ['POST', '/api/local/enter', { token: JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token }],
      ] as [string, string, any][])
        assert.equal(await raw(m, u, { cookie: ck }, b), 403, u);
      assert.equal(
        await raw('GET', '/api/boards', { cookie: ck }),
        401,
        'the cookie of the owner is worth nothing here',
      );
      await mine('POST', '/api/local/tunnel', { on: false });
      assert.equal(await raw('GET', '/api/health'), 403, 'closed again');
      set('mode', 'ok');
      set('mode-cf', 'ok');
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Cloudflare' });
      await until('ready', (x) => x.tunnelState === 'ready');
      await mine('POST', '/api/local/tunnel', { on: false });
    },
  );
  await check(
    'behind a tunnel with a time limit a second one is made ready, and guests are moved to it with their session, name and rights',
    async () => {
      set('mode-cf', 'dead');
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
      const s1 = await until(
        'Pinggy is ready and Cloudflare on its way',
        (s) => s.tunnelState === 'ready' && s.follow === 'Cloudflare',
      );
      assert.deepEqual([s1.tunnelBy, s1.moved], ['Pinggy', null]);
      const from = new URL(s1.tunnel).host;
      const at = (w: 'ssh' | 'cf', m: string, p: string, b?: any, h: Record<string, string> = {}) =>
        call(m, `http://127.0.0.1:${rd('proxy-' + w)}${p}`, b, h);
      const g = await at('ssh', 'POST', `/api/boards/${id}/enter`, { key, name: 'Guest Eve' });
      assert.equal(g.s, 200);
      const gck = g.ck,
        me1 = (await at('ssh', 'GET', `/api/boards/${id}`, undefined, { cookie: gck })).j.me;
      assert.equal(
        (await at('ssh', 'POST', `/api/boards/${id}/move`, {}, { cookie: gck })).s,
        409,
        'nobody is moved before the new address answers',
      );
      const news: any[] = [],
        ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/${id}`, {
          headers: { cookie: gck, 'x-forwarded-for': '198.51.100.7', host: from },
        });
      ws.on('message', (d: Buffer) => {
        const t = d.toString('utf8'),
          i = t.indexOf('{"t":"move"');
        if (i >= 0) news.push(JSON.parse(t.slice(i)));
      });
      await new Promise((r, no) => {
        ws.on('open', r);
        ws.on('error', no);
      });
      set('mode-cf', 'ok');
      const s2 = await until('Cloudflare took over', (s) => s.tunnelBy === 'Cloudflare');
      assert.deepEqual([s2.tunnelState, s2.tunnelNew, s2.until, s2.follow], ['ready', true, null, null]);
      assert.ok(Math.abs(s2.moved.until - s1.until) < 1000);
      const to = new URL(s2.tunnel).host;
      await sleep(200);
      assert.deepEqual(news, [{ t: 'move', from, to, until: s1.until }], 'the page of the guest hears it at once');
      ws.close();
      assert.ok(alive(+rd('pid-ssh')), 'the old way in still works');
      assert.equal((await at('ssh', 'POST', `/api/boards/${id}/move`, {})).s, 403, 'a stranger gets no ticket');
      assert.equal(
        (await at('cf', 'POST', `/api/boards/${id}/move`, {}, { cookie: gck })).s,
        409,
        'asked only at the old address',
      );
      const m = await at(
        'ssh',
        'POST',
        `/api/boards/${id}/move`,
        { keep: { cam: [1, 2, 0.5], set: { 'kb-name': 'Guest Eve' } } },
        { cookie: gck },
      );
      assert.equal(m.s, 200);
      const u = new URL(m.j.url),
        ticket = u.hash.slice(3);
      assert.deepEqual([u.host, u.pathname, u.search], [to, '/b/' + id, '']);
      assert.match(u.hash, /^#m=[\w-]{40,}$/);
      assert.equal(
        (await at('cf', 'POST', `/api/boards/zzzzzzzz/arrive`, { ticket })).s,
        403,
        'a ticket is for one board',
      );
      const a = await at('cf', 'POST', `/api/boards/${id}/arrive`, { ticket });
      assert.equal(a.s, 200);
      assert.deepEqual(a.j.keep, { cam: [1, 2, 0.5], set: { 'kb-name': 'Guest Eve' } });
      assert.equal((await at('cf', 'POST', `/api/boards/${id}/arrive`, { ticket })).s, 403, 'and works once');
      const me2 = (await at('cf', 'GET', `/api/boards/${id}`, undefined, { cookie: a.ck })).j.me;
      assert.deepEqual(
        [me2.id, me2.name, me2.role],
        [me1.id, me1.name, me1.role],
        'the same person with the same rights',
      );
      assert.notEqual(a.ck, gck);
      const old = async (h: Record<string, string>, q = '') => {
        const r = await fetch(`http://127.0.0.1:${rd('proxy-ssh')}/b/${id}${q}`, { redirect: 'manual', headers: h });
        return [r.status, r.headers.get('location')] as const;
      };
      assert.deepEqual(await old({}, '?k=abc_-1'), [302, `https://${to}/b/${id}#k=abc_-1`]);
      assert.deepEqual(await old({}), [302, `https://${to}/b/${id}`]);
      assert.match((await old({ cookie: gck }))[1]!, new RegExp(`^https://${to.replace(/\./g, '\\.')}/b/${id}#m=`));
      await mine('POST', `/api/boards/${id}/out`, { id: me1.id });
      assert.equal(
        (await at('ssh', 'POST', `/api/boards/${id}/move`, {}, { cookie: gck })).s,
        403,
        'somebody who was shown out does not come back this way',
      );
      const pids = [+rd('pid-ssh'), +rd('pid-cf')];
      await mine('POST', '/api/local/tunnel', { on: false });
      for (let i = 0; i < 30 && pids.some(alive); i++) await sleep(100);
      assert.deepEqual(pids.map(alive), [false, false], 'switching off ends both');
      assert.equal((await state()).moved, null);
    },
  );
  await check(
    'the old tunnel running out takes nothing with it, and an address already on its way is not thrown away for Pinggy',
    async () => {
      set('mode-cf', 'dead');
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Cloudflare' });
      await until('the address is known, but leads nowhere', (s) => !!s.tunnel && !s.tunnelSeen);
      const cf = +rd('pid-cf');
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
      await until('Pinggy is ready', (s) => s.tunnelBy === 'Pinggy' && s.tunnelState === 'ready');
      assert.ok(alive(cf));
      assert.equal(+rd('pid-cf'), cf, 'the same program goes on waiting');
      set('mode-cf', 'ok');
      await until('taken over', (s) => s.tunnelBy === 'Cloudflare' && !!s.moved);
      process.kill(+rd('pid-ssh'));
      const s = await until('the old one is gone', (x) => !x.moved);
      assert.deepEqual([s.tunnelBy, s.tunnelState, s.tunnelOn], ['Cloudflare', 'ready', true]);
      assert.equal(+rd('pid-cf'), cf);
      await mine('POST', '/api/local/tunnel', { on: true, tool: 'Cloudflare' });
      await mine('POST', '/api/local/tunnel', { on: false });
    },
  );
  await check('only the owner sets the tunnel to open with the program, and it is off until then', async () => {
    assert.equal((await state()).auto, false);
    assert.equal((await call('POST', B + '/api/local/auto', { on: true })).s, 403);
    assert.equal((await state()).auto, false);
    assert.equal((await mine('POST', '/api/local/auto', { on: true })).j.auto, true);
    assert.equal((await state()).tunnelOn, false, 'setting it opens nothing now');
  });
  await check('the copy of all boards is a real .zip, and a board read back from it is whole', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    const made = await mine('POST', '/api/boards', {
      title: 'Plan: spring / "retro"',
      els: [
        { id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 2, text: 'Zażółć gęślą jaźń' },
        { id: 'pic00001', t: 'image', x: 300, y: 0, w: 100, h: 100, z: 1, src: 'file:dot.png' },
      ],
      files: { 'dot.png': png.toString('base64') },
    });
    assert.equal(made.s, 200, made.t);
    await mine('POST', '/api/boards', { title: 'Plan: spring / "retro"', els: [] });
    const trash = (await mine('POST', '/api/boards', { title: 'Thrown away', els: [] })).j.id;
    await mine('DELETE', '/api/boards/' + trash);
    const r = await fetch(B + '/api/local/backup', { headers: { cookie: ck } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/zip');
    assert.match(r.headers.get('content-disposition')!, /attachment; filename="handy-board-\d{4}-\d\d-\d\d\.zip"/);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.equal(+r.headers.get('content-length')!, buf.length);
    const f = path.join(data, 'copy-test.zip');
    writeFileSync(f, buf);
    if (existsSync('/usr/bin/unzip')) {
      const t = spawnSync('/usr/bin/unzip', ['-tq', f], { encoding: 'utf8' });
      assert.equal(t.status, 0, t.stdout + t.stderr);
    }
    rmSync(f);
    const l = await unzip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer);
    const names = l.map((x) => x.name).sort();
    assert.equal(names.length, 5, names.join());
    assert.ok(names.includes('READ ME.txt'));
    assert.ok(
      names.includes('Plan spring  retro.handyboard.json') && names.includes('Plan spring  retro (2).handyboard.json'),
      names.join(),
    );
    assert.ok(!names.some((n) => /Thrown/.test(n)), 'the trash is not in the copy');
    const j = JSON.parse(
      new TextDecoder().decode(l.find((x) => x.name === 'Plan spring  retro.handyboard.json')!.data),
    );
    const full = [
      j,
      JSON.parse(new TextDecoder().decode(l.find((x) => x.name === 'Plan spring  retro (2).handyboard.json')!.data)),
    ].find((x) => x.els.length)!;
    assert.equal(full.title, 'Plan: spring / "retro"');
    assert.equal(full.els.find((e: any) => e.t === 'sticky').text, 'Zażółć gęślą jaźń');
    assert.ok(Object.keys(full.files).length === 1);
    const back = await mine('POST', '/api/boards', { title: full.title, els: full.els, files: full.files });
    assert.equal(back.s, 200, back.t);
    const again = await mine('GET', `/api/boards/${back.j.id}/export/json`);
    assert.equal(again.s, 200);
    assert.equal(again.j.els.length, 2);
    assert.equal(Object.keys(again.j.files).length, 1);
    assert.deepEqual(
      readdirSync(data).filter((x) => /^backup-/.test(x)),
      [],
      'nothing is left behind in the folder',
    );
  });
  await check(
    'two copies asked for at once are both whole, and the copy does not keep closed boards in memory',
    async () => {
      const get = async () => {
        const r = await fetch(B + '/api/local/backup', { headers: { cookie: ck } });
        const buf = Buffer.from(await r.arrayBuffer());
        return { s: r.status, n: +r.headers.get('content-length')!, buf };
      };
      const names = async (buf: Buffer) =>
        (await unzip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer))
          .map((x) => x.name)
          .sort();
      await sleep(Math.max(0, stillAt + 90e3 - Date.now())); // closed for sure: a board leaves the memory a minute after the last look
      // a copy big enough to be still on its way when the next one is asked for
      const heavy = Buffer.concat([
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
          'base64',
        ),
        randomBytes(8e6),
      ]);
      const big = await mine('POST', '/api/boards', {
        title: 'Ciężka',
        els: [{ id: 'pic00001', t: 'image', x: 0, y: 0, w: 100, h: 100, z: 1, src: 'file:heavy.png' }],
        files: { 'heavy.png': heavy.toString('base64') },
      });
      assert.equal(big.s, 200, big.t);
      // the first copy is asked for and left waiting half-way; meanwhile a board is added and a second copy is taken
      const first = await fetch(B + '/api/local/backup', { headers: { cookie: ck } });
      assert.equal(first.status, 200);
      await mine('POST', '/api/boards', {
        title: 'Dodana w trakcie',
        els: [{ id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Później' }],
      });
      const b = await get();
      const a = {
        s: first.status,
        n: +first.headers.get('content-length')!,
        buf: Buffer.from(await first.arrayBuffer()),
      };
      assert.deepEqual([a.s, b.s, a.buf.length, b.buf.length], [200, 200, a.n, b.n]);
      const la = await names(a.buf),
        lb = await names(b.buf);
      assert.ok(la.includes('Cicha.handyboard.json') && la.includes('Ciężka.handyboard.json'), la.join());
      assert.ok(
        !la.includes('Dodana w trakcie.handyboard.json'),
        'the first copy is what it was when it was asked for',
      );
      assert.deepEqual(lb, [...la, 'Dodana w trakcie.handyboard.json'].sort(), 'the second one has the new board');
      // comments and the plan of the workshop are in the copy, and come back with "Import file"
      const inside = await unzip(b.buf.buffer.slice(b.buf.byteOffset, b.buf.byteOffset + b.buf.length) as ArrayBuffer);
      const text = (n: string) => new TextDecoder().decode(inside.find((x) => x.name === n)!.data);
      const quiet = JSON.parse(text('Cicha.handyboard.json'));
      assert.deepEqual(
        quiet.comments.map((t: any) => [t.el, t.msgs.map((m: any) => [m.by, m.uid, m.text])]),
        [['note0001', [['Ola (import)', '', 'Zostaje w kopii']]]],
        'a name from a file says so, and belongs to no account here',
      );
      assert.deepEqual(quiet.plan, { steps: [{ id: 'krok0001', title: 'Zbieramy pomysły', min: 10, act: 'write' }] });
      assert.ok(
        !('comments' in JSON.parse(text('Dodana w trakcie.handyboard.json'))),
        'nothing extra where there is nothing',
      );
      assert.match(
        text('READ ME.txt'),
        /Comments and the plan of a workshop come back too[\s\S]*Wracają też komentarze i plan warsztatu/,
      );
      const back = await mine('POST', '/api/boards', quiet);
      assert.equal(back.s, 200, back.t);
      const c = await get();
      const twice = (
        await unzip(c.buf.buffer.slice(c.buf.byteOffset, c.buf.byteOffset + c.buf.length) as ArrayBuffer)
      ).find((x) => x.name === 'Cicha (2).handyboard.json')!;
      assert.deepEqual(
        JSON.parse(new TextDecoder().decode(twice.data)).comments.map((t: any) => t.msgs.map((m: any) => m.by)),
        [['Ola (import)']],
        'read back and copied again: the same, the note is not added twice',
      );
      assert.deepEqual(
        readdirSync(data).filter((x) => /^backup-/.test(x)),
        [],
      );
      // what is in memory is what the program shows. The saved board is swapped underneath: a board the copy had kept open would still show the old note
      const db = new DatabaseSync(path.join(data, 'board.db'));
      db.exec('PRAGMA busy_timeout=4000');
      try {
        db.prepare('UPDATE boards SET doc=(SELECT doc FROM boards WHERE id=?) WHERE id=?').run(id, still);
      } finally {
        db.close();
      }
      const now = await mine('GET', `/api/boards/${still}/export/json`);
      assert.equal(now.s, 200);
      assert.ok(!JSON.stringify(now.j.els).includes('Sprzed kopii'), 'the board was read from the disk again');
    },
  );
  await check('closing the program ends the tunnel with it', async () => {
    await mine('POST', '/api/local/tunnel', { on: true });
    await until('ready', (s) => s.tunnelState === 'ready');
    const pid = +rd('pid');
    const gone = new Promise((r) => srv.on('exit', r));
    assert.equal((await mine('POST', '/api/local/quit', {})).s, 200);
    await Promise.race([gone, sleep(8000)]);
    for (let i = 0; i < 30 && alive(pid); i++) await sleep(100);
    assert.equal(alive(pid), false, 'no tunnel program is left running');
    assert.ok(!existsSync(path.join(data, 'local.json')));
  });
  await check('started again, the program opens the tunnel by itself, and closes it when it ends', async () => {
    const n = +rd('n'),
      two = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
        env: {
          ...process.env,
          HOME: home,
          DATA_DIR: data,
          PORT: String(PORT),
          HOST: '',
          BASE_URL: '',
          TUNNEL_PATH: tools,
          TUNNEL_CHECK: path.join(tools, 'check'),
        },
        stdio: 'ignore',
      });
    try {
      for (let i = 0; i < 80; i++) {
        if (
          await fetch(B + '/api/health').then(
            (r) => r.ok,
            () => false,
          )
        )
          break;
        await sleep(100);
      }
      const s = await until('ready by itself', (x) => x.tunnelState === 'ready', 15000);
      assert.deepEqual([s.auto, s.tunnelBy, s.awake], [true, 'Cloudflare', process.platform === 'darwin']);
      assert.equal(+rd('n'), n + 1);
      const pid = +rd('pid'),
        gone = new Promise((r) => two.on('exit', r));
      await mine('POST', '/api/local/quit', {});
      await Promise.race([gone, sleep(8000)]);
      for (let i = 0; i < 30 && alive(pid); i++) await sleep(100);
      assert.equal(alive(pid), false);
    } finally {
      two.kill();
    }
  });
  await check(
    'ended by force, the program leaves no tunnel behind, also not one that was just being made ready',
    async () => {
      const env = {
        ...process.env,
        HOME: home,
        DATA_DIR: data,
        PORT: String(PORT),
        HOST: '',
        BASE_URL: '',
        TUNNEL_PATH: tools,
        TUNNEL_CHECK: path.join(tools, 'check'),
      };
      const up = async () => {
        const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
          env,
          stdio: 'ignore',
        });
        for (let i = 0; i < 80; i++) {
          if (
            await fetch(B + '/api/health').then(
              (r) => r.ok,
              () => false,
            )
          )
            break;
          await sleep(100);
        }
        ck = (
          await call('POST', B + '/api/local/enter', {
            token: JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token,
          })
        ).ck;
        return p;
      };
      const three = await up();
      try {
        await until('ready by itself', (x) => x.tunnelState === 'ready', 15000);
        const a = +rd('pid-cf');
        assert.ok(alive(a));
        three.kill('SIGKILL');
        for (let i = 0; i < 60 && alive(a); i++) await sleep(100);
        assert.equal(alive(a), false, 'the tunnel ends by itself');
      } finally {
        three.kill('SIGKILL');
      }
      set('mode-cf', 'dead');
      const four = await up();
      try {
        await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
        await until('Pinggy carries the guests', (x) => x.tunnelBy === 'Pinggy' && x.tunnelState === 'ready', 15000);
        const l = [+rd('pid-ssh'), +rd('pid-cf')];
        assert.deepEqual(l.map(alive), [true, true]);
        four.kill('SIGKILL');
        for (let i = 0; i < 60 && l.some(alive); i++) await sleep(100);
        assert.deepEqual(l.map(alive), [false, false], 'both end by themselves');
      } finally {
        four.kill('SIGKILL');
        set('mode-cf', 'ok');
      }
    },
  );
} finally {
  srv.kill();
  const pid = +rd('pid');
  if (pid && alive(pid)) process.kill(pid);
  if (bad.length)
    console.log(
      log
        .split('\n')
        .filter((x) => !x.includes('#'))
        .slice(-25)
        .join('\n'),
    );
}
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
process.exit(bad.length ? 1 : 0);
