// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Demo accounts: one click gives a visitor an account of their own. It must not reach anything that belongs to others, and it must go away. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import { chromium } from 'playwright';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbd-'));
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const start = async (
  extra: Record<string, string> = { OPERATOR_NAME: 'Testowa Pracownia', OPERATOR_CONTACT: 'demo@example.com' },
): Promise<ChildProcess> => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(PORT),
      SETUP_TOKEN: 't',
      BASE_URL: '',
      DEMO: 'on',
      DEMO_DAYS: '2',
      LINK_PREVIEWS: 'off',
      OPERATOR_NAME: '',
      OPERATOR_CONTACT: '',
      ...extra,
    },
  });
  p.stderr!.on('data', (d) => (log += d));
  p.stdout!.on('data', (d) => (log += d));
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      await sleep(100);
    }
  }
  return p;
};
let srv = await start();
const bad: string[] = [];
const ok = (s: string) => console.log('  ok  ' + s);
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    ok(name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 6).join('\n      ')}`);
  }
};
const call = async (m: string, p: string, b?: any, ck = '') => {
  const r = await fetch(B + p, {
    method: m,
    redirect: 'manual',
    headers: {
      ...(b !== undefined && !(b instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}),
      cookie: ck,
    },
    body: b === undefined ? undefined : b instanceof Uint8Array ? (b as any) : JSON.stringify(b),
  });
  const t = await r.text();
  let j: any = null;
  try {
    j = JSON.parse(t);
  } catch {
    /* text */
  }
  return {
    s: r.status,
    j,
    t,
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
};

await check('no demo before the server has an owner', async () =>
  assert.equal((await call('POST', '/api/demo', {})).s, 404),
);
const own = (
  await call('POST', '/api/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' })
).ck;
const mine = (await call('POST', '/api/boards', { title: 'Sejf' }, own)).j.id;
await call(
  'POST',
  '/api/providers',
  {
    kind: 'openai',
    label: 'Wspólny',
    base_url: 'https://api.openai.com/v1',
    model: 'm',
    key: 'sk-test-not-real',
    shared: true,
  },
  own,
);
let demo = '',
  board = '';
await check('one click gives an account of its own with a first board', async () => {
  assert.equal((await call('GET', '/api/me')).j.demo, true);
  const r = await call('POST', '/api/demo', { lang: 'pl' });
  assert.equal(r.s, 200);
  demo = r.ck;
  assert.ok(demo);
  const me = (await call('GET', '/api/me', undefined, demo)).j.user;
  assert.equal(me.name, 'Gość demo');
  assert.equal(me.demo, true);
  assert.equal(me.owner, false);
  assert.equal(me.days, 2);
  assert.match(me.email, /@demo\.invalid$/);
  let l: any[] = [];
  for (let i = 0; i < 40 && !l.length; i++) {
    l = (await call('GET', '/api/boards', undefined, demo)).j;
    if (!l.length) await sleep(100);
  }
  assert.equal(l.length, 1, 'the welcome board');
  board = (await call('POST', '/api/boards', { title: 'Moja' }, demo)).j.id;
  assert.ok(board);
  const again = await call('POST', '/api/demo', {}, demo);
  assert.equal(again.s, 200);
  assert.equal(again.ck, '', 'a second click keeps the same account');
});
await check('a demo account reaches nothing that belongs to others', async () => {
  assert.equal((await call('GET', `/api/boards/${mine}`, undefined, demo)).s, 403);
  assert.equal((await call('GET', `/api/boards/${mine}/export/json`, undefined, demo)).s, 403);
  assert.equal((await call('GET', '/api/users', undefined, demo)).s, 403);
  assert.equal((await call('POST', '/api/invites', {}, demo)).s, 403);
  assert.equal((await call('GET', '/api/providers', undefined, own)).j.length, 1);
  assert.deepEqual(
    (await call('GET', '/api/providers', undefined, demo)).j,
    [],
    'the shared AI key is not for demo accounts',
  );
  const h = await call('POST', '/api/hooks', { url: 'https://example.com/hook' }, demo);
  assert.equal(h.s, 403);
  assert.equal(h.j.error, 'demo');
  const login = await call('POST', '/api/login', {
    email: (await call('GET', '/api/me', undefined, demo)).j.user.email,
    password: '',
  });
  assert.ok(login.s >= 400, 'no password opens it');
});
await check('a demo account has small limits', async () => {
  const big = new Uint8Array(6 * 1024 * 1024);
  big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal((await call('POST', `/api/boards/${board}/files`, big, demo)).s, 413);
  assert.notEqual((await call('POST', `/api/boards/${mine}/files`, big, own)).s, 413);
  let last = 200,
    n = 2;
  while (last === 200 && n < 20) {
    last = (await call('POST', '/api/boards', { title: 'T' + n }, demo)).s;
    if (last === 200) n++;
  }
  assert.equal(last, 403);
  assert.equal(n, 12, 'twelve boards at most');
  let s = 200,
    made = 1;
  for (let i = 0; i < 10 && s === 200; i++) {
    s = (await call('POST', '/api/demo', {})).s;
    if (s === 200) made++;
  }
  assert.equal(s, 429);
  assert.equal(made, 6, 'six demo accounts an hour from one address');
});
await check('a link on a demo board stays a plain card: the server fetches nothing for it', async () => {
  const t = Date.now(),
    r = await call('POST', `/api/boards/${board}/link`, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, demo);
  assert.equal(r.s, 200);
  assert.deepEqual(r.j, { title: null, desc: null, src: null });
  assert.ok(Date.now() - t < 1000);
});
await check('a demo account has a small shelf for files, on all its boards together', async () => {
  const b2 = (await call('GET', '/api/boards', undefined, demo)).j.find((b: any) => b.id !== board).id;
  let taken = 0,
    last: any;
  for (let i = 0; i < 8; i++) {
    const b = new Uint8Array(4e6).fill(i + 1);
    b.set([0x89, 0x50, 0x4e, 0x47]);
    b.set([0, 0, 0, 9, 0, 0, 0, 9], 16);
    last = await call('POST', `/api/boards/${i % 2 ? board : b2}/files`, b, demo);
    if (last.s !== 200) break;
    taken++;
  }
  assert.equal(taken, 5);
  assert.equal(last.s, 413);
  assert.equal(last.j.error, 'files_full');
});
await check('the content of a demo board has a limit, and what was there stays', async () => {
  const b3 = board,
    had = (await call('GET', `/api/boards/${b3}/export/json`, undefined, demo)).j.els.length;
  const go = async (mb: number) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/${b3}`, { headers: { cookie: demo } });
    await new Promise((y, n) => {
      ws.on('open', y);
      ws.on('error', n);
    });
    const d = new Y.Doc(),
      m = new Y.Map<any>();
    for (const [k, v] of Object.entries({
      t: 'sticky',
      x: 0,
      y: 0,
      w: 180,
      h: 180,
      z: 1,
      color: 'yellow',
      text: 'a'.repeat(mb * 1e6),
    }))
      m.set(k, v);
    d.getMap('els').set('big' + mb, m);
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    sync.writeUpdate(e, Y.encodeStateAsUpdate(d));
    const code = new Promise<number>((y) => ws.on('close', (c) => y(c)));
    ws.send(enc.toUint8Array(e));
    const c = await Promise.race([code, sleep(1500).then(() => 0)]);
    ws.terminate();
    return c;
  };
  assert.equal(await go(1), 0);
  assert.equal(await go(5), 4413);
  assert.equal((await call('GET', `/api/boards/${b3}/export/json`, undefined, demo)).j.els.length, had + 1);
});
await check(
  'a demo account cannot ask who has an account here, nor get around the limit of boards with a token',
  async () => {
    const id = board;
    for (const e of ['a@example.com', 'nikogo@example.com'])
      assert.equal(
        (await call('POST', `/api/boards/${id}/members`, { email: e, role: 'view' }, demo)).j.error,
        'demo_link',
      );
    const t = (await call('POST', '/api/tokens', { name: 'x', level: 'write' }, demo)).j.token;
    assert.ok(t);
    let s = 200;
    for (let i = 0; i < 14 && s === 200; i++)
      s = (
        await fetch(B + '/api/v1/tools/create_board', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t },
          body: JSON.stringify({ title: 'n' + i }),
        })
      ).status;
    assert.equal(s, 400);
    assert.equal((await call('GET', '/api/boards', undefined, demo)).j.length, 12);
  },
);
await check('the button on the sign-in page and the address /demo go straight in', async () => {
  srv.kill();
  await sleep(300);
  srv = await start();
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  const users = async () => (await call('GET', '/api/demo-accounts', undefined, own)).j.list.length;
  const n0 = await users();
  try {
    const c = await br.newContext({ locale: 'pl-PL' });
    const p = await c.newPage();
    await p.goto(B + '/');
    await p.click('text=Wypróbuj bez konta');
    await p.waitForSelector('.notice');
    const t = await p.innerText('.notice');
    for (const x of ['Testowa Pracownia', 'demo@example.com', 'Po 2 dniach', 'YouTube', 'RODO'])
      assert.ok(t.includes(x), x);
    assert.equal(await users(), n0, 'no account before the click');
    await p.click('text=Zaczynam');
    await p.waitForSelector('.home-p');
    assert.match(await p.innerText('.demo-n'), /konto demo/i);
    const c2 = await br.newContext({ locale: 'pl-PL' });
    const q = await c2.newPage();
    await q.goto(B + '/demo');
    await q.click('text=Zaczynam');
    await q.waitForSelector('.home-p');
    assert.equal(new URL(q.url()).pathname, '/');
    assert.match(await q.innerText('.demo-n'), /konto demo/i);
    await q.click('[aria-label="Wyloguj"]');
    await q.waitForSelector('dialog:has-text("nie wrócisz")');
    await q.keyboard.press('Escape');
    await q.waitForSelector('dialog', { state: 'detached' });
    assert.equal(
      await q.evaluate(async () => (await (await fetch('/api/me')).json()).user?.demo),
      true,
      'signing out of a demo account asks first',
    );
    await q.click('[aria-label="Wyloguj"]');
    await q.click('dialog .btn.danger');
    await q.waitForSelector('text=Wypróbuj bez konta');
  } finally {
    await br.close();
  }
});
await check('the About page is open to everyone: licence, notices, who runs the server', async () => {
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    const q = await (await br.newContext({ locale: 'en-US', viewport: { width: 375, height: 740 } })).newPage();
    await q.goto(B + '/about');
    const t = await q.innerText('main');
    for (const x of [
      'GNU AGPL',
      'Own-Use Exception',
      'Original program: Handy Board',
      'Testowa Pracownia',
      'Your rights',
    ])
      assert.ok(t.includes(x), x);
    assert.ok(await q.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'fits a phone');
  } finally {
    await br.close();
  }
  const n = await call('GET', '/THIRD-PARTY-NOTICES.txt');
  assert.equal(n.s, 200);
  for (const x of ['react 19', 'yjs ', '@resvg/resvg-js', 'SIL Open Font License', 'Permission is hereby granted'])
    assert.ok(n.t.includes(x), x);
  assert.ok((await call('GET', '/LICENSE.txt')).t.includes('AFFERO'));
  const ex = (await call('GET', '/LICENSE-EXCEPTION.txt')).t;
  assert.ok(
    ex.includes('Own-Use Exception, version 1.0') && ex.includes('6. Examples') && !/<\w+>/.test(ex),
    'the exception is there, with nothing left to fill in',
  );
  assert.ok((await call('GET', '/TRADEMARKS.txt')).t.includes('Name and logo'));
});
await check('without a contact the demo works, says so to visitors and in the log', async () => {
  srv.kill();
  await sleep(400);
  srv = await start({ SOURCE_URL: 'off' });
  {
    const me = (await call('GET', '/api/me')).j;
    assert.equal(me.soon, true, 'before the code is out the page says so');
    assert.equal(me.source, undefined);
  }
  srv.kill();
  await sleep(400);
  log = '';
  srv = await start({ SOURCE_URL: 'javascript:alert(1)' });
  const me = (await call('GET', '/api/me')).j;
  assert.equal(me.demo, true);
  assert.equal(me.operator, undefined);
  assert.equal(me.source, undefined, 'only a web address is a source link');
  assert.match(log, /visitors do not see who runs it/);
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    const q = await (await br.newContext({ locale: 'pl-PL' })).newPage();
    await q.goto(B + '/demo');
    const t = await q.innerText('.notice');
    assert.ok(t.includes('nie podał tu jeszcze swojego kontaktu'));
    assert.ok(!t.includes('undefined'));
    await q.click('text=Zaczynam');
    await q.waitForSelector('.home-p');
  } finally {
    await br.close();
  }
  srv.kill();
  await sleep(400);
  srv = await start();
});
await check('after its days a demo account goes, with its boards and files; other accounts stay', async () => {
  const png = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  assert.equal((await call('POST', `/api/boards/${board}/files`, png, demo)).s, 200);
  assert.ok(existsSync(path.join(data, 'files', board)));
  srv.kill();
  await sleep(400);
  const db = new DatabaseSync(path.join(data, 'board.db'));
  const before = (db.prepare("SELECT count(*) n FROM users WHERE email LIKE '%@demo.invalid'").get() as any).n;
  assert.ok(before >= 6, 'demo accounts: ' + before);
  db.prepare("UPDATE users SET created=? WHERE email LIKE '%@demo.invalid'").run(Date.now() - 3 * 864e5);
  db.close();
  srv = await start();
  await sleep(300);
  assert.equal((await call('GET', '/api/me', undefined, demo)).j.user, null);
  assert.ok([403, 404].includes((await call('GET', `/api/boards/${board}`, undefined, own)).s), 'the board is gone');
  assert.ok(!existsSync(path.join(data, 'files', board)), 'files of the board are removed');
  assert.equal((await call('GET', `/api/boards/${mine}`, undefined, own)).s, 200);
  assert.equal((await call('GET', '/api/users', undefined, own)).j.length, 1);
});
const noise = log.split('\n').filter((l) => /uncaught|unhandled/i.test(l));
await check('no uncaught errors in the server log', () => assert.deepEqual(noise.slice(0, 3), []));
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
if (bad.length) {
  process.exitCode = 1;
  if (process.env.LOG) console.log(log.slice(-3000));
}
srv.kill();
setTimeout(() => process.exit(), 200);
