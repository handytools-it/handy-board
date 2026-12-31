// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * A check of the packaged app on Windows: it installs the program from the .exe, uses it like a person does and removes it. GitHub runs it on a real Windows (.github/workflows/windows.yml, started by hand).
 * On one's own Windows it would touch the boards kept there, so it runs only where CI=true. On a Mac it does everything apart from installing, with the app from release/desktop and temporary folders: a try of the check itself.
 * What it cannot see: the warnings of SmartScreen and of the firewall, because nobody downloads the file and the guest is on the same computer. No tunnel is opened.
 * Pictures of the screens and the log of the app go to release-shots/windows.
 */
import { chromium, type Browser, type Page } from 'playwright';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const WIN = process.platform === 'win32';
if (WIN && process.env.CI !== 'true') {
  console.error(
    'This check installs and removes Handy Board and writes to its folder of boards. It runs only with CI=true.',
  );
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, '..'),
  out = path.join(root, 'release/desktop'),
  SHOTS = path.join(root, 'release-shots/windows');
mkdirSync(SHOTS, { recursive: true });
const V = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version as string;
const PORT = 34730,
  CDP = 4482,
  B = `http://127.0.0.1:${PORT}`,
  work = mkdtempSync(path.join(tmpdir(), 'hbwin-')),
  DATA = WIN ? path.join(process.env.APPDATA!, 'Handy Board') : path.join(work, 'data'); // on Windows the folder the program picks by itself
const ok = (s: string) => console.log('  ok  ' + s),
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await sleep(250);
  }
  throw new Error('waited in vain: ' + what);
};
const ps = (s: string) =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', s], { encoding: 'utf8' }).trim();
/** The whole screen, with the frame of the window and the menu, which a picture of the page does not have. */
const desk = (n: string) => {
  if (!WIN) return;
  try {
    ps(
      `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $m=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $m.Save('${path.join(SHOTS, n + '.png')}')`,
    );
  } catch (e) {
    console.log('      no picture of the screen: ' + (e as Error).message.split('\n')[0]);
  }
};
const running = () => (WIN ? +ps("@(Get-Process -Name 'Handy Board' -ErrorAction SilentlyContinue).Count") : 0);

let exe = path.join(out, 'mac-arm64/Handy Board.app/Contents/MacOS/Handy Board'),
  app: ChildProcess | null = null,
  br: Browser | null = null,
  guests: Browser | null = null,
  w: Page = null as any;
const open = async (data?: string, port = PORT) => {
  // PATH holds only the system, as on a computer of a person who has no Node
  const env: Record<string, string> = WIN
    ? { ...(process.env as any), PATH: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}` }
    : { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: work, TMPDIR: process.env.TMPDIR ?? '' };
  for (const k of Object.keys(env))
    if (/^(DATA_DIR|PORT|HOST|BASE_URL)$/.test(k) || (WIN && k === 'Path')) delete env[k];
  if (data || !WIN) env.DATA_DIR = data ?? DATA;
  if (port !== PORT) env.PORT = String(port);
  const base = `http://127.0.0.1:${port}`;
  app = spawn(exe, [`--remote-debugging-port=${CDP}`, ...(WIN ? [] : ['--use-mock-keychain'])], {
    env,
    stdio: 'ignore',
  });
  const t = Date.now();
  await until(
    async () => {
      try {
        return ((await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()) as any[]).some(
          (x) => x.type === 'page' && x.url.startsWith(base) && !x.url.includes('#'),
        );
      } catch {
        return false;
      }
    },
    'the window with the boards',
    90000,
  );
  br = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  await until(() => {
    const p = br!
      .contexts()
      .flatMap((c) => c.pages())
      .find((x) => x.url().startsWith(base));
    if (p) w = p;
    return !!p;
  }, 'the page');
  await w.waitForSelector('.sheets article a', { timeout: 30000 });
  return ((Date.now() - t) / 1000).toFixed(1);
};
/** Closes the window as its cross does, and waits until nothing of the program is left. */
const close = async () => {
  const p = app!;
  const gone = p.exitCode !== null ? Promise.resolve() : new Promise<void>((r) => p.once('exit', () => r()));
  if (WIN)
    ps(
      "Get-Process -Name 'Handy Board' | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }",
    );
  else p.kill('SIGTERM');
  await Promise.race([
    gone,
    sleep(20000).then(() => {
      throw new Error('the program did not close');
    }),
  ]);
  await until(() => running() === 0, 'every process of the program has ended');
  await br?.close().catch(() => undefined);
  br = null;
  app = null;
};
const state = () => w.evaluate(() => fetch('/api/local').then((r) => r.json())) as Promise<any>;
const shot = async (n: string) => {
  await w.waitForTimeout(500);
  await w.screenshot({ path: path.join(SHOTS, n + '.png') });
};
const text = (id: string) => w.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`);
const NOTE = 'Zażółć gęślą jaźń';
let failed = false;
try {
  if (WIN) {
    const setup = path.join(out, `HandyBoard-${V}-windows-x64.exe`);
    assert.ok(existsSync(setup), 'the installer is built');
    assert.equal(running(), 0);
    assert.ok(!existsSync(DATA), 'a clean computer');
    execFileSync(setup, ['/S', '/currentuser'], { timeout: 180000 });
    const find = () => {
      for (const r of [path.join(process.env.LOCALAPPDATA!, 'Programs')])
        if (existsSync(r))
          for (const d of readdirSync(r)) {
            const f = path.join(r, d, 'Handy Board.exe');
            if (existsSync(f)) return f;
          }
      return '';
    };
    await until(() => !!(exe = find()), 'the installed program', 60000);
    const info = JSON.parse(
      ps(
        `(Get-Item '${exe}').VersionInfo | Select-Object ProductName,ProductVersion,CompanyName,LegalCopyright | ConvertTo-Json`,
      ),
    );
    assert.equal(info.ProductName, 'Handy Board');
    assert.ok(String(info.ProductVersion).startsWith(V), info.ProductVersion);
    ok(`installs without the rights of an administrator: ${exe} (${JSON.stringify(info)})`);
    const links = [
      path.join(ps("[Environment]::GetFolderPath('Desktop')"), 'Handy Board.lnk'),
      path.join(process.env.APPDATA!, 'Microsoft/Windows/Start Menu/Programs/Handy Board.lnk'),
    ];
    assert.deepEqual(
      links.map((l) => existsSync(l)),
      [true, true],
      links.join(', '),
    );
    ok('there is an icon on the desktop and in the Start menu');
  }
  const took = await open();
  const s = await state();
  assert.equal(path.resolve(s.data), path.resolve(DATA));
  assert.equal(s.window, true);
  assert.equal(s.version, V);
  assert.deepEqual([s.lanOn, s.tunnelOn, s.guests], [false, false, 0]);
  assert.equal(new URL(w.url()).port, String(PORT));
  await shot('01-first-start');
  desk('01-whole-screen');
  ok(
    `starts in ${took} s without Node on the computer, keeps boards in ${DATA}; language of the window: ${await w.evaluate(() => document.documentElement.lang)}; ways out found: ${JSON.stringify(s.services)}`,
  );

  const id: string = await w.evaluate(() =>
    fetch('/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Made-up workshop', els: [] }),
    })
      .then((r) => r.json())
      .then((j) => j.id),
  );
  assert.ok(id);
  await w.goto(`${B}/b/${id}`);
  await w.waitForSelector('button.share');
  await w.waitForTimeout(800);
  await w.mouse.dblclick(230, 480);
  await w.waitForTimeout(600);
  await w.keyboard.type(NOTE);
  await w.waitForTimeout(300);
  await w.keyboard.press('Escape');
  await until(async () => (await text(id)).includes(NOTE), 'the note is saved');
  await shot('02-board');
  desk('02-whole-screen');
  ok('a board is made, a note with Polish letters is written and saved');
  // the maker of pictures is a separate file for each system, so it is worth asking for a picture
  const png = await w.evaluate(async (u) => {
    const r = await fetch(u);
    const a = new Uint8Array(await r.arrayBuffer());
    return { s: r.status, n: a.length, head: [...a.slice(0, 4)] };
  }, `/api/boards/${id}/export/png`);
  assert.equal(png.s, 200);
  assert.deepEqual(png.head, [137, 80, 78, 71]);
  assert.ok(png.n > 1000);
  // emoji come from the window of the program itself: a face, a family and a flag on a white note, counted as strongly coloured dots
  await w.mouse.dblclick(620, 480);
  await w.waitForTimeout(600);
  await w.keyboard.insertText('😀 👨‍👩‍👧 🇵🇱');
  await w.waitForTimeout(300);
  await w.keyboard.press('Escape');
  await until(async () => (await text(id)).includes('😀'), 'the emoji are saved');
  const reds = await w.evaluate(async (u) => {
    const b = await createImageBitmap(await (await fetch(u)).blob()),
      c = new OffscreenCanvas(b.width, b.height),
      g = c.getContext('2d')!;
    g.drawImage(b, 0, 0);
    const d = g.getImageData(0, 0, b.width, b.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 215 && d[i + 2] < 90) n++;
    return n;
  }, `/api/boards/${id}/export/png`);
  const pic = Buffer.from(
    await w.evaluate(
      async (u) => [...new Uint8Array(await (await fetch(u)).arrayBuffer())],
      `/api/boards/${id}/export/png`,
    ),
  );
  writeFileSync(path.join(SHOTS, '02-emoji.png'), pic);
  assert.ok(reds > 150, `emoji are coloured in the picture (${reds} dots)`);
  ok(`emoji in a picture of the board are coloured (${reds} dots)`);
  const zip = await w.evaluate(async () => {
    const r = await fetch('/api/local/backup');
    const a = new Uint8Array(await r.arrayBuffer());
    return [r.status, a[0], a[1]];
  });
  assert.deepEqual(zip, [200, 80, 75]);
  ok(`a picture of the board (${png.n} bytes) and a copy of all boards are made`);

  if (WIN) {
    const again = spawn(exe, [], { stdio: 'ignore' });
    const code = await Promise.race([
      new Promise((r) => again.once('exit', r)),
      sleep(20000).then(() => 'still running'),
    ]);
    assert.equal(code, 0);
    assert.equal((await fetch(B + '/api/health')).status, 200);
    assert.equal(await w.evaluate(() => 1), 1);
    ok('a second start ends by itself and leaves the first window alone');
  }

  if (!s.addresses.length) console.log('      no local network here: the guest is skipped');
  else {
    await w.click('button.share');
    await w.waitForSelector('.ways');
    await w.click('.ways button:nth-child(2)');
    await w.waitForSelector('.hlink');
    await w.waitForSelector('.hstate.t-ok');
    const lan = await w.innerText('.hlink .code code');
    assert.ok(lan.startsWith(`http://${s.addresses[0]}:${PORT}/b/${id}#k=`));
    await shot('03-share');
    desk('03-whole-screen');
    guests = await chromium.launch(WIN ? { channel: 'chrome' } : { executablePath: process.env.CHROME });
    const g = await (await guests.newContext({ viewport: { width: 390, height: 780 }, locale: 'en-GB' })).newPage();
    await g.goto(lan);
    await g.fill('.gate form label:nth-of-type(1) input', 'Guest Ala');
    await g.click('.gate form .btn');
    await g.waitForSelector('canvas');
    await until(async () => (await state()).guests === 1, 'the owner sees the guest');
    assert.ok(
      (await g.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(NOTE),
    );
    await g.waitForTimeout(800);
    await g.screenshot({ path: path.join(SHOTS, '04-guest.png') });
    assert.deepEqual(
      await g.evaluate(async () =>
        Promise.all(
          ['/api/local', '/api/tokens', '/api/v1/boards', '/api/local/backup', '/api/boards'].map((u) =>
            fetch(u).then((r) => r.status),
          ),
        ),
      ),
      [403, 403, 403, 403, 401],
    );
    await guests.close();
    guests = null;
    await until(async () => (await state()).guests === 0, 'the guest has left', 40000);
    await w.evaluate(() =>
      fetch('/api/local/lan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"on":false}',
      }),
    );
    ok('a guest comes in over the address of the local network, sees the note and reaches nothing of the owner');
  }

  await close();
  ok('closing the window ends the program, nothing stays running');
  await open();
  assert.ok((await text(id)).includes(NOTE));
  assert.equal(new URL(w.url()).port, String(PORT));
  await shot('05-second-start');
  await close();
  ok('after a restart the board is there, at the same address');
  // a person whose name has Polish letters and a space has them in every folder
  const odd = path.join(work, 'Zażółć Gęślą', 'Handy Board');
  mkdirSync(odd, { recursive: true });
  await open(odd, 4484);
  assert.equal(path.resolve((await state()).data), path.resolve(odd));
  assert.ok(existsSync(path.join(odd, 'local.json')));
  await close();
  ok('works from a folder with Polish letters and a space');

  if (WIN) {
    const dir = path.dirname(exe),
      un = readdirSync(dir).find((f) => /^Uninstall.*\.exe$/.test(f))!;
    execFileSync(path.join(dir, un), ['/S', '/currentuser'], { timeout: 120000 });
    await until(() => !existsSync(exe), 'the program is removed', 60000);
    assert.ok(
      existsSync(path.join(DATA, 'local.json')) || readdirSync(DATA).some((f) => f.endsWith('.db')),
      'boards stay',
    );
    ok('removing the program leaves the boards on the disk');
  }
  console.log('Done.');
} catch (e) {
  failed = true;
  console.error('  BAD ' + ((e as Error).stack ?? e));
  desk('99-when-it-failed');
  if (br) await shot('99-page').catch(() => undefined);
} finally {
  await guests?.close().catch(() => undefined);
  if (existsSync(path.join(DATA, 'app.log'))) {
    copyFileSync(path.join(DATA, 'app.log'), path.join(SHOTS, 'app.log'));
    if (failed) console.log('--- app.log\n' + readFileSync(path.join(DATA, 'app.log'), 'utf8').slice(-4000));
  }
  if (app) (app as ChildProcess).kill();
}
process.exit(failed ? 1 : 0);
