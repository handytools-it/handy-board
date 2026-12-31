// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * A person with the packaged app and nothing set up opens a board to the internet, and then real guests come: from another computer, a phone, or tests/load/far.ts. Mac and Windows, by hand or on GitHub (windows.yml, "tunnel").
 *   TOOL=Pinggy      nothing is installed, the program uses ssh
 *   TOOL=Cloudflare  cloudflared is put into the folder with boards, as the window says (CLOUDFLARED=/path/to/the/file)
 *   TOOL=own         an address of one's own: OWN=https://board.example.com, with the tunnel already running to port 34730
 * It writes release-shots/host-<TOOL>/link.json when guests can come in, and every five seconds what the program takes from the computer (use.json). It ends after HOLD minutes, or when a guest writes the note STOP-THE-CHECK.
 * On a Mac the app comes out of the .dmg and all folders are temporary. On Windows it uses the usual ones, so it runs only where CI=true.
 */
import { chromium, type Page } from 'playwright';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { version } from '../package.json';

const WIN = process.platform === 'win32',
  TOOL = process.env.TOOL ?? 'Pinggy',
  HOLD = +(process.env.HOLD ?? 20),
  PORT = 34730,
  CDP = 4486,
  B = `http://127.0.0.1:${PORT}`;
if (WIN && process.env.CI !== 'true') {
  console.error('On Windows only with CI=true: it uses the folder with your boards.');
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, '..'),
  out = path.join(root, 'release/desktop'),
  SHOTS = path.join(root, 'release-shots/host-' + TOOL);
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(path.join(tmpdir(), 'hbhost-')),
  DATA = WIN ? path.join(process.env.APPDATA!, 'Handy Board') : path.join(work, 'data'),
  t0 = Date.now(),
  since = () => Math.round((Date.now() - t0) / 1000),
  ok = (s: string) => console.log(`  ok  ${s} (${since()} s)`),
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await sleep(400);
  }
  throw new Error('waited in vain: ' + what);
};
const sh = (c: string, a: string[]) => execFileSync(c, a, { encoding: 'utf8' }).trim();
let app: ChildProcess | null = null,
  exe = '',
  w: Page = null as any,
  failed = false;
/** Processor seconds and memory of the whole program, and of the tunnel next to it. */
const use = () => {
  try {
    if (WIN) {
      const j = JSON.parse(
        sh('powershell.exe', [
          '-NoProfile',
          '-Command',
          "Get-Process -Name 'Handy Board','cloudflared','ssh' -ErrorAction SilentlyContinue | Select-Object Name,CPU,WorkingSet64 | ConvertTo-Json",
        ]) || '[]',
      );
      const l = (Array.isArray(j) ? j : [j]) as any[],
        sum = (q: (n: string) => boolean) => {
          const x = l.filter((p) => q(p.Name));
          return {
            cpu: +x.reduce((a, p) => a + (p.CPU ?? 0), 0).toFixed(1),
            mb: Math.round(x.reduce((a, p) => a + p.WorkingSet64, 0) / 1048576),
          };
        };
      return { app: sum((n) => n === 'Handy Board'), tunnel: sum((n) => n !== 'Handy Board') };
    }
    const l = sh('ps', ['-Aww', '-o', 'time=,rss=,command='])
        .split('\n')
        .map((x) => /^\s*(\S+)\s+(\d+)\s+(.*)$/.exec(x)!)
        .filter(Boolean),
      sum = (q: (c: string) => boolean) => {
        const x = l.filter((m) => q(m[3]));
        return {
          cpu: +x.reduce((a, m) => a + m[1].split(':').reduce((s, v) => s * 60 + +v, 0), 0).toFixed(1),
          mb: Math.round(x.reduce((a, m) => a + +m[2], 0) / 1024),
        };
      };
    return {
      app: sum((c) => c.startsWith(work) && c.includes('Handy Board.app')),
      tunnel: sum((c) => c.includes(DATA) && !c.includes('Handy Board.app')),
    };
  } catch {
    return null;
  }
};
try {
  if (WIN) {
    execFileSync(path.join(out, `HandyBoard-${version}-windows-x64.exe`), ['/S', '/currentuser'], { timeout: 180000 });
    exe = path.join(process.env.LOCALAPPDATA!, 'Programs/Handy Board/Handy Board.exe');
    await until(() => existsSync(exe), 'the installed program', 60000);
  } else {
    const mnt = path.join(work, 'dmg');
    mkdirSync(mnt);
    sh('/usr/bin/hdiutil', [
      'attach',
      '-nobrowse',
      '-readonly',
      '-mountpoint',
      mnt,
      path.join(out, `HandyBoard-${version}-mac-arm64.dmg`),
    ]);
    sh('/bin/cp', ['-R', path.join(mnt, 'Handy Board.app'), work]);
    sh('/usr/bin/hdiutil', ['detach', mnt]);
    exe = path.join(work, 'Handy Board.app/Contents/MacOS/Handy Board');
    mkdirSync(path.join(work, 'home'));
  }
  const R = process.env.SystemRoot,
    env: Record<string, string> = WIN
      ? { ...(process.env as any) }
      : {
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          HOME: path.join(work, 'home'),
          DATA_DIR: DATA,
          TUNNEL_PATH: `/usr/bin:${DATA}`,
          TMPDIR: process.env.TMPDIR ?? '',
        };
  if (WIN) {
    for (const k of Object.keys(env)) if (/^(path|port|host|base_url|data_dir)$/i.test(k)) delete env[k];
    env.PATH = `${R}\\System32;${R};${R}\\System32\\OpenSSH`;
  }
  app = spawn(exe, [`--remote-debugging-port=${CDP}`, ...(WIN ? [] : ['--use-mock-keychain'])], {
    env,
    stdio: 'ignore',
  });
  await until(
    async () => {
      try {
        return ((await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()) as any[]).some(
          (x) => x.type === 'page' && x.url.startsWith(B) && !x.url.includes('#'),
        );
      } catch {
        return false;
      }
    },
    'the window',
    90000,
  );
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  await until(() => {
    const p = br
      .contexts()
      .flatMap((c) => c.pages())
      .find((x) => x.url().startsWith(B));
    if (p) w = p;
    return !!p;
  }, 'the page');
  await w.waitForSelector('.sheets article a', { timeout: 30000 });
  let n = 0;
  const shot = async (s: string) => {
      await w.waitForTimeout(500);
      await w.screenshot({ path: path.join(SHOTS, `${++n}-${s}.png`) });
    },
    state = () => w.evaluate(() => fetch('/api/local').then((r) => r.json())) as Promise<any>;
  const s0 = await state();
  assert.deepEqual(s0.tools, [], 'no tunnel program is known');
  assert.deepEqual([s0.lanOn, s0.tunnelOn], [false, false]);
  ok(`the program is installed and starts; ways out it knows: ${s0.services.join(', ')}`);

  await w.click('.sheets article a');
  await w.waitForSelector('button.share');
  await w.waitForTimeout(1500);
  await w.click('button.share');
  await w.waitForSelector('.ways');
  const at = Date.now();
  if (TOOL === 'own') {
    await w.click('.ways button:nth-child(3)');
    await w.waitForSelector('.note.need');
    await w.click('details.mydom > summary');
    await w.click('details.mydom details.mydom > summary');
    await w.fill('details.mydom input[placeholder="https://board.example.com"]', process.env.OWN!);
    await w.click('details.mydom details.mydom form .btn');
    await w.waitForSelector('.ways button:nth-child(3):has-text("' + new URL(process.env.OWN!).host + '")');
    await w.click('.ways button:nth-child(3)');
  } else {
    await w.click('.ways button:nth-child(3)');
    await w.waitForSelector('.note.need');
    await shot('nothing-set-up');
    ok('the window says: ' + (await w.innerText('.note.need')).replace(/\s+/g, ' ').slice(0, 900));
    if (TOOL === 'Cloudflare') {
      const f = path.join(DATA, WIN ? 'cloudflared.exe' : 'cloudflared');
      copyFileSync(process.env.CLOUDFLARED!, f);
      if (!WIN) chmodSync(f, 0o755);
      await w.waitForSelector('.note.need .ok .btn', { timeout: 30000 });
      ok('cloudflared put into the folder is noticed by itself');
      await w.click('.note.need .ok .btn');
    } else {
      assert.ok(s0.services.includes('Pinggy'), 'ssh is on this computer');
      await w.click('.note.need .btn >> nth=0');
    }
    await w.waitForSelector('.askb');
    await shot('question');
    await w.click('.askb .btn:not(.quiet)');
    await w.waitForTimeout(1500);
    await shot('opening');
  }
  const on = Date.now();
  await until(
    async () => {
      const s = await state();
      if (s.tunnelState === 'broken' && s.tunnelError !== 'no_tool') throw new Error('gave up: ' + s.tunnelError);
      return s.tunnelState === 'ready';
    },
    'the tunnel',
    42 * 60e3,
  );
  await w.waitForSelector('.hlink .code code');
  await shot('ready');
  const link = await w.innerText('.hlink .code code');
  const readyS = Math.round((Date.now() - on) / 1000);
  const s1 = await state();
  ok(
    `${s1.tunnelBy} is ready after ${readyS} s; closes by itself: ${s1.until ? new Date(s1.until).toISOString() : 'no'}`,
  );
  writeFileSync(
    path.join(SHOTS, 'link.json'),
    JSON.stringify({
      tool: TOOL,
      by: s1.tunnelBy,
      link,
      readyS,
      wholeWayS: Math.round((on - at) / 1000) + readyS,
      system: process.platform,
      until: s1.until ?? null,
    }),
  );
  const id = new URL(link).pathname.split('/b/')[1],
    rows: any[] = [];
  let most = 0,
    was = '';
  const end = Date.now() + HOLD * 60e3;
  await w.keyboard.press('Escape');
  while (Date.now() < end) {
    const s = await state().catch(() => null);
    if (!s) throw new Error('the program does not answer');
    const now = `guests ${s.guests}, tunnel ${s.tunnelState}${s.tunnelError ? ' (' + s.tunnelError + ')' : ''}${s.tunnel && s.tunnel !== new URL(link).origin ? ', at another address' : ''}`;
    if (now !== was) console.log(`      ${since()} s: ${(was = now)}`);
    most = Math.max(most, s.guests);
    rows.push({ s: since(), guests: s.guests, state: s.tunnelState, ...use() });
    writeFileSync(path.join(SHOTS, 'use.json'), JSON.stringify(rows));
    if (s.guests >= 15 && !existsSync(path.join(SHOTS, 'full.png')))
      await w.screenshot({ path: path.join(SHOTS, 'full.png') });
    if (
      (await w.evaluate((i) => fetch(`/api/boards/${i}/export/json`).then((r) => r.text()), id)).includes(
        'STOP-THE-CHECK',
      )
    ) {
      ok('a guest asked to stop');
      break;
    }
    await sleep(5000);
  }
  ok(`most guests at once: ${most}`);
  await w.evaluate(() =>
    fetch('/api/local/tunnel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"on":false}',
    }),
  );
  if (TOOL !== 'own') await until(async () => (await state()).guests === 0, 'closed to guests');
  ok('closed to guests');
  if (TOOL !== 'own') {
    // ended by force in the middle of it: the tunnel program must not stay
    const there = () => {
      const p = TOOL === 'Cloudflare' ? 'cloudflared' : 'ssh';
      return WIN
        ? spawnSync('tasklist', ['/FI', `IMAGENAME eq ${p}.exe`], { encoding: 'utf8' })
            .stdout.toLowerCase()
            .includes(p + '.exe')
        : spawnSync('/usr/bin/pgrep', ['-f', `${p}.*${DATA}`]).status === 0;
    };
    await w.evaluate(
      (tool) =>
        fetch('/api/local/tunnel', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ on: true, tool }),
        }),
      TOOL,
    );
    await until(there, 'the tunnel program runs again');
    const pid = app!.pid!;
    if (WIN) spawnSync('taskkill', ['/F', '/PID', String(pid)]);
    else process.kill(pid, 'SIGKILL');
    await until(() => !there(), 'the tunnel program ends with the app', 15000);
    ok('ended by force, the program leaves no tunnel behind');
  }
  console.log('Done.');
} catch (e) {
  failed = true;
  console.log('  BAD ' + (e as Error).message.replace(/#\S+/g, '#…'));
  if (w) await w.screenshot({ path: path.join(SHOTS, 'failed.png') }).catch(() => undefined);
} finally {
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await sleep(3000);
    if (app.exitCode === null) app.kill('SIGKILL');
  }
  if (WIN) spawnSync('taskkill', ['/F', '/IM', 'cloudflared.exe']);
  else spawnSync('/usr/bin/pkill', ['-f', DATA]);
  await sleep(500);
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  process.exit(failed ? 1 : 0);
}
