// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Guests in real browsers are moved from one tunnel to another while they work (src/server/move.ts, src/client/moving.ts).
 * Both tunnels are pretend ones (tests/tunnel-fake.ts). The browser is told that their names lead to this computer, where a small door with a made-up certificate passes each name on to its own tunnel, so the page really changes its address and its cookies.
 */
import { chromium, type Page } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fakeSays, fakeSet, installFake, installFakeSsh } from './tunnel-fake';
import { portOf } from './ports';

if (process.platform === 'win32') {
  console.log('The pretend tunnel program is a shell script: this test runs on macOS and Linux.');
  process.exit(0);
}
const PORT = portOf(import.meta.url),
  B = `http://127.0.0.1:${PORT}`,
  SHOTS = process.env.SHOTS,
  data = mkdtempSync(path.join(tmpdir(), 'hbm-')),
  tools = mkdtempSync(path.join(tmpdir(), 'hbmt-')),
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const made = spawnSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '2',
    '-subj',
    '/CN=made-up',
    '-keyout',
    path.join(tools, 'k.pem'),
    '-out',
    path.join(tools, 'c.pem'),
  ],
  { encoding: 'utf8' },
);
assert.equal(made.status, 0, made.stderr);
const door = tls.createServer(
  {
    key: readFileSync(path.join(tools, 'k.pem')),
    cert: readFileSync(path.join(tools, 'c.pem')),
    ALPNProtocols: ['http/1.1'],
  },
  (c) => {
    const at = fakeSays(tools, 'check.' + String((c as any).servername ?? ''));
    if (!at) {
      c.destroy();
      return;
    }
    const o = net.connect(+new URL(at).port, '127.0.0.1');
    c.pipe(o);
    o.pipe(c);
    const end = () => {
      c.destroy();
      o.destroy();
    };
    c.on('error', end);
    o.on('error', end);
    c.on('close', end);
    o.on('close', end);
  },
);
door.on('tlsClientError', () => {});
await new Promise<void>((r) => door.listen(0, '127.0.0.1', r));
const DP = (door.address() as net.AddressInfo).port;
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
  env: {
    ...process.env,
    DATA_DIR: data,
    PORT: String(PORT),
    HOST: '',
    BASE_URL: '',
    LANG: 'pl_PL.UTF-8',
    TUNNEL_PATH: tools,
    TUNNEL_CHECK: path.join(tools, 'check'),
    LINK_PREVIEWS: 'off',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: [
    '--no-sandbox',
    `--host-resolver-rules=MAP *.trycloudflare.com 127.0.0.1:${DP}, MAP *.free.pinggy.net 127.0.0.1:${DP}`,
  ],
});
const errs: string[] = [],
  ok = (s: string) => console.log('  ok  ' + s);
const page = async (locale = 'pl-PL') => {
  const p = await (
    await br.newContext({ locale, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 820 } })
  ).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  return p;
};
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await sleep(150);
  }
  throw new Error('waited in vain: ' + what);
};
try {
  for (let i = 0; i < 150 && !existsSync(path.join(data, 'local.json')); i++) await sleep(100);
  const lock = JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8'));
  installFake(tools);
  installFakeSsh(tools);
  fakeSet(tools, 'mode-cf', 'dead');
  const p = await page();
  const mine = (m: string, u: string, b?: any) =>
    p.evaluate(
      ([m, u, b]) =>
        fetch(u as string, {
          method: m as string,
          headers: b ? { 'content-type': 'application/json' } : {},
          body: b ? JSON.stringify(b) : undefined,
        }).then((r) => r.json()),
      [m, u, b] as const,
    ) as Promise<any>;
  const state = () => mine('GET', '/api/local');
  await p.goto(`${B}/local#${lock.token}`);
  await p.waitForSelector('.sheets article a');
  await sleep(2200);
  await mine('POST', '/api/local/tunnel', { on: true, tool: 'Pinggy' });
  await until(async () => {
    const s = await state();
    return s.tunnelState === 'ready' && s.follow === 'Cloudflare';
  }, 'the first tunnel is ready, the second on its way');
  const id = (
      await mine('POST', '/api/boards', {
        title: 'Warsztat',
        els: [
          { id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Pierwsza' },
          { id: 'note0002', t: 'sticky', x: 3000, y: 2000, w: 200, h: 200, z: 2, text: 'Daleko' },
        ],
      })
    ).id,
    door1 = (await mine('POST', '/api/boards', { title: 'Z poczekalnią', els: [] })).id;
  for (const b of [id, door1]) await mine('POST', `/api/boards/${b}/links`, { role: 'edit', on: true });
  await mine('POST', `/api/boards/${door1}/door`, { on: true });
  const keyOf = async (b: string) => (await mine('GET', `/api/boards/${b}/share`)).links[0].token as string;
  const k = await keyOf(id),
    k1 = await keyOf(door1),
    from = (await state()).tunnel as string;
  await p.goto(`${B}/b/${id}`);
  await p.click('button.share');
  await p.waitForSelector('.hnotes:has-text("W tle przygotowuje się tunel Cloudflare")');
  await shot(p, '01-prowadzacy-przed');

  const join = async (g: Page, b: string, key: string, name: string) => {
    await g.goto(`${from}/b/${b}?k=${key}`);
    await g.fill('input[autocomplete=name], .form input', name);
    await g.keyboard.press('Enter');
  };
  const a = await page(),
    w = await page(),
    o = await page('en-GB');
  await join(a, id, k, 'Ada');
  await a.waitForSelector('[aria-label="Menu tablicy"]');
  await join(w, id, k, 'Wera');
  await w.waitForSelector('[aria-label="Menu tablicy"]');
  await join(o, door1, k1, 'Olek');
  await o.waitForSelector('text=Almost there');
  assert.ok(a.url().startsWith(from));
  const who = (g: Page) =>
    g.evaluate(
      (b) =>
        fetch(`/api/boards/${b}`)
          .then((r) => r.json())
          .then((r) => [r.me.id, r.me.name, r.me.role]),
      id,
    );
  const a0 = await who(a),
    w0 = await who(w);
  await a.evaluate(() => localStorage.setItem('kb-look', JSON.stringify({ how: 'dark' })));
  await a.evaluate(() => localStorage.setItem('kb-quiet', '1'));
  // Ada looks at the far note; Wera is in the middle of a sentence
  await a.mouse.move(640, 400);
  await a.mouse.wheel(300, 200);
  await sleep(300);
  const zoom = () => a.evaluate(() => /\b\d+%/.exec(document.body.innerText)?.[0] ?? '');
  const z0 = await zoom();
  assert.match(z0, /%/);
  await w.keyboard.press('n');
  await w.mouse.click(640, 640);
  await sleep(400);
  await w.keyboard.type('Zdanie w trakcie', { delay: 30 });
  await w.waitForSelector('.te [contenteditable]');

  fakeSet(tools, 'mode-cf', 'ok');
  await until(async () => (await state()).tunnelBy === 'Cloudflare', 'the second tunnel took over');
  const to = (await state()).tunnel as string;
  assert.match(to, /trycloudflare/);
  await p.waitForSelector('.hstate:has-text("Tablica ma nowy adres, bez limitu czasu")');
  assert.match(await p.innerText('.hlink .code code'), new RegExp(`^${to.replace(/\./g, '\\.')}/b/${id}`));
  await shot(p, '02-prowadzacy-po');
  ok('the owner sees the new link and hears that guests move by themselves');
  await until(() => a.url() === `${to}/b/${id}`, 'Ada is at the new address');
  await a.waitForSelector('[aria-label="Menu tablicy"]');
  await a.waitForSelector('text=Tablica ma teraz nowy adres');
  await shot(a, '03-gosc-po');
  assert.deepEqual(await who(a), a0, 'the same person');
  assert.equal(await zoom(), z0, 'the same view');
  assert.deepEqual(
    await a.evaluate(() => [
      localStorage.getItem('kb-look'),
      localStorage.getItem('kb-quiet'),
      localStorage.getItem('kb-name'),
    ]),
    [JSON.stringify({ how: 'dark' }), '1', 'Ada'],
  );
  ok('a guest who is only looking is moved in a quiet moment, with the same name, view and settings');
  await a.keyboard.press('n');
  await a.mouse.click(400, 600);
  await sleep(300);
  await a.keyboard.type('Po przejściu', { delay: 30 });
  await a.keyboard.press('Escape');
  await until(
    async () => JSON.stringify(await mine('GET', `/api/boards/${id}/export/json`)).includes('Po przejściu'),
    'what a guest writes right after the move is on the board',
    8000,
  );
  ok('a guest can write at once at the new address');
  await until(() => o.url().startsWith(to), 'Olek waits at the new address');
  await o.waitForSelector('text=Almost there');
  const wl = (await mine('GET', `/api/boards/${door1}/share`)).waiting ?? [];
  await mine('POST', `/api/boards/${door1}/admit`, { id: wl[0]?.id ?? wl[0]?.who, yes: true });
  await o.waitForSelector('[aria-label="Board menu"]');
  ok('somebody who waits to be let in waits on at the new address, and is let in there');
  await sleep(3000);
  assert.ok(w.url().startsWith(from), 'nobody is moved in the middle of a sentence');
  await w.keyboard.type(', skończone');
  await w.keyboard.press('Escape');
  await w.keyboard.press('Escape');
  await until(() => w.url() === `${to}/b/${id}`, 'Wera is at the new address');
  await w.waitForSelector('[aria-label="Menu tablicy"]');
  assert.deepEqual(await who(w), w0);
  const text = JSON.stringify(await mine('GET', `/api/boards/${id}/export/json`));
  assert.match(text, /Zdanie w trakcie, skończone/);
  assert.equal((text.match(/Zdanie w trakcie/g) ?? []).length, 1);
  ok('somebody who is writing finishes first, and nothing written is lost or doubled');
  await w.reload();
  await w.waitForSelector('[aria-label="Menu tablicy"]');
  const n = await page();
  await n.goto(`${from}/b/${id}?k=${k}`);
  assert.ok(n.url().startsWith(to), 'the old link leads to the new address');
  await n.waitForSelector('.form input');
  await shot(n, '04-stary-link');
  ok('loading the page again works, and an old link still leads to the board');
  process.kill(+fakeSays(tools, 'pid-ssh'));
  await until(async () => !(await state()).moved, 'the old tunnel is gone');
  await sleep(500);
  const people = await a.evaluate((b) => fetch(`/api/boards/${b}`).then((r) => r.status), id);
  assert.equal(people, 200);
  assert.equal((await state()).guests, 3, 'everybody is still here, with the one who waited');
  ok('the end of the old tunnel goes unnoticed');
  assert.deepEqual(errs, []);
  await mine('POST', '/api/local/tunnel', { on: false });
  console.log('\nAll good.');
} catch (e) {
  console.log('  BAD ' + (e as Error).message.split('\n').slice(0, 12).join('\n      '));
  let i = 0;
  for (const c of br.contexts())
    for (const q of c.pages()) {
      console.log(`page ${i}: ${q.url().split('#')[0]}`);
      if (SHOTS) await q.screenshot({ path: `${SHOTS}/bad-${i}.png` }).catch(() => {});
      i++;
    }
  console.log(
    errs,
    log
      .split('\n')
      .filter((x) => !x.includes('#'))
      .slice(-10)
      .join('\n'),
  );
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  door.close();
  await sleep(500);
  process.exit(process.exitCode ?? 0);
}
