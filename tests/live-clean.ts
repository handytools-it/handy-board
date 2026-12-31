// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * The first hour of a new person with the packaged Mac app, run by hand (`npx tsx tests/live-clean.ts`, CHROME as elsewhere). Not part of `npm run test:e2e`: it opens a real quick tunnel and shows a window.
 * The app is copied out of the .dmg, starts with empty folders and cannot see any tunnel program. The check follows what the window says: it reads the instructions, puts cloudflared into the folder
 * with the boards, switches the tunnel on, waits as long as the window asks to, and lets a guest in from the internet. The boards of the person at this computer are not touched.
 */
import { chromium, type Page } from 'playwright';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..'),
  PORT = 4480,
  CDP = 4482,
  B = `http://127.0.0.1:${PORT}`,
  SHOTS = path.join(root, 'release-shots/clean');
mkdirSync(SHOTS, { recursive: true });
const dmg = path.join(
  root,
  'release/desktop',
  readFileSync(path.join(root, 'release/desktop/SHA256SUMS.txt'), 'utf8')
    .split('\n')
    .find((l) => l.endsWith('.dmg'))!
    .split('  ')[1],
);
const work = mkdtempSync(path.join(tmpdir(), 'hbclean-')),
  data = path.join(work, 'data'),
  home = path.join(work, 'home'),
  mnt = path.join(work, 'dmg'),
  apps = path.join(work, 'Applications');
for (const d of [data, home, mnt, apps]) mkdirSync(d);
const t00 = Date.now(),
  ok = (s: string) => console.log(`  ok  ${s} (${Math.round((Date.now() - t00) / 1000)} s)`),
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await sleep(500);
  }
  throw new Error('waited in vain: ' + what);
};
let app: ReturnType<typeof spawn> | null = null,
  far: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  execFileSync('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mnt, dmg], { stdio: 'ignore' });
  execFileSync('/bin/cp', ['-R', path.join(mnt, 'Handy Board.app'), apps]);
  execFileSync('/usr/bin/hdiutil', ['detach', mnt], { stdio: 'ignore' });
  const at = path.join(apps, 'Handy Board.app'),
    whole = spawnSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', at], { encoding: 'utf8' });
  assert.equal(whole.status, 0, whole.stderr);
  ok('the app is dragged out of the .dmg and is whole');
  console.log(
    '      what macOS says about an app from the internet: ' +
      spawnSync('/usr/sbin/spctl', ['--assess', '--type', 'execute', '-v', at], { encoding: 'utf8' })
        .stderr.trim()
        .replace(work, ''),
  );
  app = spawn(path.join(at, 'Contents/MacOS/Handy Board'), [`--remote-debugging-port=${CDP}`, '--use-mock-keychain'], {
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: home,
      DATA_DIR: data,
      TUNNEL_PATH: data,
      PORT: String(PORT),
      LANG: 'pl_PL.UTF-8',
      TMPDIR: process.env.TMPDIR ?? '',
    },
    stdio: 'ignore',
  });
  await until(
    async () => {
      try {
        return ((await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()) as any[]).some(
          (t) => t.type === 'page' && t.url.startsWith(B) && !t.url.includes('#'),
        );
      } catch {
        return false;
      }
    },
    'the window of the app',
    60000,
  );
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  let p: Page | null = null;
  await until(
    () => {
      p =
        br
          .contexts()
          .flatMap((c) => c.pages())
          .find((x) => x.url().startsWith(B)) ?? null;
      return !!p;
    },
    'the page of the app',
    40000,
  );
  const w = p!;
  const shot = async (n: string) => {
      await w.waitForTimeout(500);
      await w.screenshot({ path: path.join(SHOTS, n + '.png') });
    },
    state = () => w.evaluate(() => fetch('/api/local').then((r) => r.json())) as Promise<any>;
  await w.waitForSelector('.sheets article a', { timeout: 30000 });
  await shot('1-start');
  assert.deepEqual((await state()).tools, [], 'no tunnel program is known');
  ok('first start: the list of boards, no account and no password asked');
  await w.click('.sheets article a');
  await w.waitForSelector('button.share');
  await w.waitForTimeout(1500);
  await shot('2-board');
  await w.click('button.share');
  await w.waitForSelector('.ways');
  await shot('3-share');
  await w.click('.ways button:nth-child(3)');
  await w.waitForSelector('.note.need');
  await shot('4-what-to-install');
  assert.equal(await w.locator('.hlink').count(), 0);
  ok(
    '"Anyone with the link" explains what is missing: ' +
      (await w.innerText('.note.need')).replace(/\s+/g, ' ').slice(0, 400),
  );
  copyFileSync(realpathSync('/opt/homebrew/bin/cloudflared'), path.join(data, 'cloudflared'));
  chmodSync(path.join(data, 'cloudflared'), 0o755);
  const t1 = Date.now();
  await w.waitForSelector('.note.need .ok .btn', { timeout: 30000 });
  await shot('5-found');
  ok(
    `the file put into the folder is noticed by itself after ${Math.round((Date.now() - t1) / 1000)} s, with no restart`,
  );
  await w.click('.note.need .ok .btn');
  await w.waitForSelector('.askb');
  await shot('6-question');
  await w.click('.askb .btn:not(.quiet)');
  await w.waitForSelector('.hstate.t-wait');
  const t2 = Date.now();
  await shot('7-opening');
  let told = false;
  await until(
    async () => {
      const s = await state();
      if (s.tunnelError === 'late' && !told) {
        told = true;
        await w.waitForTimeout(3500);
        await shot('8-late');
        assert.equal(await w.locator('.hstate .btn').count(), 0, 'nothing invites to start over');
        ok('the address is late, and the window says to wait');
      }
      if (s.tunnelState === 'broken') throw new Error('gave up: ' + s.tunnelError);
      return s.tunnelState === 'ready';
    },
    'the tunnel',
    42 * 60e3,
  );
  await w.waitForSelector('.hlink .code code');
  await shot('9-ready');
  const link = await w.innerText('.hlink .code code');
  assert.match(link, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/b\//);
  ok(`a real tunnel is ready ${Math.round((Date.now() - t2) / 1000)} s after switching it on`);
  far = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const g = await (await far.newContext({ viewport: { width: 390, height: 780 }, locale: 'pl-PL' })).newPage();
  await g.goto(link);
  await g.fill('.gate form label:nth-of-type(1) input', 'Gość Ola');
  await g.click('.gate form .btn');
  await g.waitForSelector('canvas');
  await until(async () => (await state()).guests === 1, 'the owner sees the guest');
  await g.waitForTimeout(2500);
  await g.screenshot({ path: path.join(SHOTS, '10-guest.png') });
  ok('a guest comes in from the internet and sees the board');
  assert.deepEqual(
    await g.evaluate(() =>
      Promise.all(
        ['/api/local', '/api/tokens', '/api/v1/boards', '/api/local/backup'].map((u) => fetch(u).then((r) => r.status)),
      ),
    ),
    [403, 403, 403, 403],
  );
  ok('the guest reaches nothing of the owner');
  await w.evaluate(() =>
    fetch('/api/local/tunnel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: false }),
    }),
  );
  await until(async () => (await state()).guests === 0, 'closed to guests');
  ok('closing the boards sends the guest away');
  console.log('\nAll good.');
} catch (e) {
  console.log('\nFAILED: ' + (e as Error).message.replace(/#\S+/g, '#…'));
  process.exitCode = 1;
} finally {
  await far?.close().catch(() => {});
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await sleep(2500);
    if (app.exitCode === null) app.kill('SIGKILL');
  }
  spawnSync('/usr/bin/pkill', ['-f', `cloudflared tunnel --config ${data}`]);
  spawnSync('/usr/bin/hdiutil', ['detach', mnt], { stdio: 'ignore' });
  rmSync(work, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
