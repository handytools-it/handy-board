// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * A check of the packaged Mac app, run by hand: `npm run build`, `cd desktop && npm run dist`, then `npx tsx tests/live-desk.ts` (CHROME as for the other browser tests).
 * It is not part of `npm run test:e2e`, because it opens a real quick tunnel of Cloudflare and shows a window on the screen.
 * The app is started from the mounted .dmg with a temporary data folder and a temporary home, so the boards of the person at this computer are not touched.
 * It makes a board with made-up content, lets a guest in over the local network and through the tunnel, connects an MCP client while the tunnel is on,
 * and checks what a guest can reach. If the tunnel gives an address that does not answer, it checks that the app says so and hands out no link, and says plainly what was not checked.
 * Everything it starts, it stops. SHOTS go to release-shots/app.
 */
import { chromium, type Page } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const root = path.resolve(import.meta.dirname, '..'),
  PORT = 4470,
  CDP = 4472,
  B = `http://127.0.0.1:${PORT}`,
  SHOTS = path.join(root, 'release-shots/app');
mkdirSync(SHOTS, { recursive: true });
const dmg = path.join(
  root,
  'release/desktop',
  readFileSync(path.join(root, 'release/desktop/SHA256SUMS.txt'), 'utf8')
    .split('\n')
    .find((l) => l.endsWith('.dmg'))!
    .split('  ')[1],
);
const work = mkdtempSync(path.join(tmpdir(), 'hblive-')),
  data = path.join(work, 'data'),
  home = path.join(work, 'home'),
  mnt = path.join(work, 'dmg');
for (const d of [data, home, mnt]) mkdirSync(d);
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
const curl = (args: string[]) => {
  try {
    return execFileSync('/usr/bin/curl', ['-s', '-m', '20', ...args], { encoding: 'utf8' });
  } catch (e: any) {
    return 'curl failed: ' + (e.status ?? e.message);
  }
};
let app: ReturnType<typeof spawn> | null = null,
  guests: Awaited<ReturnType<typeof chromium.launch>> | null = null,
  far: Awaited<ReturnType<typeof chromium.launch>> | null = null;
let appLog = '';
try {
  execFileSync('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mnt, dmg], { stdio: 'ignore' });
  const bin = path.join(mnt, 'Handy Board.app/Contents/MacOS/Handy Board');
  assert.ok(existsSync(bin), 'the app is in the .dmg');
  assert.match(
    execFileSync('/bin/sh', ['-c', `/usr/bin/codesign -dv "${path.join(mnt, 'Handy Board.app')}" 2>&1`], {
      encoding: 'utf8',
    }),
    /Signature=adhoc/,
  );
  ok('the .dmg opens, the app in it is signed for its own integrity only');
  app = spawn(bin, [`--remote-debugging-port=${CDP}`, '--use-mock-keychain'], {
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: home,
      DATA_DIR: data,
      PORT: String(PORT),
      LANG: 'en_GB.UTF-8',
      TMPDIR: process.env.TMPDIR ?? '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout!.on('data', (d) => (appLog += d));
  app.stderr!.on('data', (d) => (appLog += d));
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
  };
  const state = () => w.evaluate(() => fetch('/api/local').then((r) => r.json())) as Promise<any>;
  await w.waitForSelector('.sheets article a', { timeout: 30000 });
  assert.ok(!w.url().includes('#'));
  const s0 = await state();
  assert.equal(s0.data, data);
  assert.equal(s0.window, true);
  assert.deepEqual([s0.lanOn, s0.tunnelOn, s0.guests], [false, false, 0]);
  assert.ok(existsSync(path.join(data, 'local.json')) && existsSync(path.join(data, 'window')));
  const lang = await w.evaluate(() => document.documentElement.lang);
  await shot('app-01-first-start');
  ok(
    `the app from the package starts with its own folder (${s0.version}, language of the window: ${lang}), nothing is open`,
  );

  // a board with made-up content
  const id: string = await w.evaluate(() =>
    fetch('/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Live check: made-up workshop', els: [] }),
    })
      .then((r) => r.json())
      .then((j) => j.id),
  );
  assert.ok(id);
  await w.goto(`${B}/b/${id}`);
  await w.waitForSelector('button.share');
  await w.waitForTimeout(800);
  await w.mouse.dblclick(500, 400);
  await w.waitForTimeout(600);
  await w.keyboard.type('A made-up note');
  await w.waitForTimeout(300);
  await w.keyboard.press('Escape');
  await until(
    async () =>
      (await w.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
        'A made-up note',
      ),
    'the note is saved',
  );
  await shot('app-02-board');
  ok('a board is made and a note written in the window is saved');

  // the local network
  await w.click('button.share');
  await w.waitForSelector('.ways');
  await shot('app-03-share-only-me');
  assert.ok(s0.addresses.length, 'this Mac is on a network');
  await w.click('.ways button:nth-child(2)');
  await w.waitForSelector('.hlink');
  await w.waitForSelector('.hstate.t-ok');
  const lan = await w.innerText('.hlink .code code');
  assert.match(lan, new RegExp(`^http://${s0.addresses[0].replace(/\./g, '\\.')}:${PORT}/b/${id}#k=`));
  assert.equal((await state()).awake, true, 'the computer is kept awake');
  await shot('app-04-share-network');
  guests = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const g1 = await (await guests.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await g1.goto(lan);
  await g1.fill('.gate form label:nth-of-type(1) input', 'Guest Ala');
  await g1.click('.gate form .btn');
  await g1.waitForSelector('canvas');
  await until(async () => (await state()).guests === 1, 'the owner sees the guest');
  assert.ok(
    (await g1.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
      'A made-up note',
    ),
  );
  assert.deepEqual(
    await g1.evaluate(async () =>
      Promise.all(
        [
          '/api/local',
          '/api/tokens',
          '/api/v1/boards',
          '/connect',
          '/.well-known/oauth-authorization-server',
          '/api/local/backup',
          '/api/boards',
        ].map((u) => fetch(u).then((r) => r.status)),
      ),
    ),
    [403, 403, 403, 403, 403, 403, 401],
  );
  assert.equal(
    (
      await g1.evaluate(() =>
        fetch('/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) =>
          r.json(),
        ),
      )
    ).error,
    'this_computer_only',
  );
  ok('a guest joins over the address of the local network, sees the board, and reaches nothing of the owner');

  // the internet: a real quick tunnel. The app itself asks the new address whether it answers, and only then says "ready" and shows a link
  await w.click('.ways button:nth-child(3)');
  await w.waitForSelector('.askb');
  await shot('app-05-tunnel-question');
  assert.equal((await state()).tunnel, null);
  const t0 = Date.now();
  await w.click('.askb .btn:not(.quiet)');
  await w.waitForSelector('.hstate.t-wait');
  assert.equal(await w.locator('.hlink').count(), 0, 'no link while the address is not checked');
  await shot('app-06-tunnel-starting');
  await until(
    async () => (await state()).tunnelState !== 'starting',
    'the app makes up its mind about the tunnel',
    45 * 60e3,
  );
  const s1 = await state();
  const host = new URL(s1.tunnel).host;
  assert.match(host, /^[a-z0-9-]+\.trycloudflare\.com$/);
  assert.equal(s1.tunnelBy, 'Cloudflare');
  assert.equal(s1.lanOn, false);
  assert.equal(
    readFileSync(path.join(data, 'tunnel.yml'), 'utf8').trim(),
    '',
    'the empty settings file for the tunnel program is in place',
  );
  let g2: Page | null = null;
  const live = s1.tunnelState === 'ready';
  const via = (p2: string, more: string[] = []) =>
    curl(['-o', '/dev/null', '-w', '%{http_code}', ...more, `https://${host}${p2}`]);
  if (live) {
    await w.waitForSelector('.hstate.t-ok');
    const link = await w.innerText('.hlink .code code');
    await shot('app-07-tunnel-ready');
    ok(`a real quick tunnel is ready, its address answered, in ${Math.round((Date.now() - t0) / 1000)} s`);
    await w.keyboard.press('Escape');
    assert.equal(via('/api/health'), '200');
    const cookie = (await w.context().cookies(B)).map((c) => `${c.name}=${c.value}`).join('; ');
    assert.ok(cookie);
    const got: Record<string, string> = {};
    for (const [n, p2, more] of [
      ['owner state', '/api/local', ['-H', `cookie: ${cookie}`]],
      ['owner tokens', '/api/tokens', ['-H', `cookie: ${cookie}`]],
      ['copy of all boards', '/api/local/backup', ['-H', `cookie: ${cookie}`]],
      ['quit', '/api/local/quit', ['-X', 'POST', '-H', `cookie: ${cookie}`]],
      ['mcp', '/mcp', ['-X', 'POST', '-H', 'content-type: application/json', '-d', '{}']],
      [
        'oauth register',
        '/oauth/register',
        [
          '-X',
          'POST',
          '-H',
          'content-type: application/json',
          '-d',
          '{"client_name":"x","redirect_uris":["http://127.0.0.1:1/cb"]}',
        ],
      ],
      ['oauth discovery', '/.well-known/oauth-authorization-server', []],
      ['api', '/api/v1/boards', []],
      ['connect page', '/connect', []],
      ['list of boards with the owner cookie', '/api/boards', ['-H', `cookie: ${cookie}`]],
    ] as [string, string, string[]][])
      got[n] = via(p2, more);
    console.log('      through the real tunnel: ' + JSON.stringify(got));
    for (const [n, st] of Object.entries(got)) assert.equal(st, n.startsWith('list of boards') ? '401' : '403', n);
    assert.match(curl(['-H', `cookie: ${cookie}`, `https://${host}/api/me`]), /"user":null/);
    ok("through the real tunnel nobody is the owner, also with the owner's cookie, and no door of the agents answers");
    far = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
    g2 = await (await far.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    await g2.goto(link);
    await g2.fill('.gate form label:nth-of-type(1) input', 'Guest Bo');
    await g2.click('.gate form .btn');
    await g2.waitForSelector('canvas');
    await until(async () => (await state()).guests === 1, 'the owner sees the guest of the tunnel');
    assert.ok(
      (await g2.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
        'A made-up note',
      ),
    );
    await g2.screenshot({ path: path.join(SHOTS, 'app-08-guest-through-tunnel.png') });
    ok('a guest joins through the real tunnel in a browser and sees the board');
  } else {
    assert.deepEqual([s1.tunnelState, s1.tunnelError, s1.tunnelSeen], ['broken', 'unseen', false]);
    await w.waitForSelector('.hstate.t-bad');
    assert.equal(await w.locator('.hlink').count(), 0, 'no link to a dead address');
    await shot('app-07-tunnel-address-dead');
    let ns = '';
    try {
      ns =
        execFileSync('/usr/bin/dig', ['+norecurse', '+time=3', '+tries=1', host, '@kevin.ns.cloudflare.com'], {
          encoding: 'utf8',
        }).match(/status: (\w+)/)?.[1] ?? '';
    } catch {
      /* no dig */
    }
    console.log(
      `      NOT CHECKED: a guest through a real tunnel. The tunnel program (${execFileSync('/opt/homebrew/bin/cloudflared', ['--version'], { encoding: 'utf8' }).trim()}) had a connection, but its address did not answer for 40 minutes (its own name servers said: ${ns || '?'}; asked directly: ${via('/api/health')}).`,
    );
    ok('the tunnel program said all was well, the address led nowhere, and the app said so and handed out no link');
    await w.keyboard.press('Escape');
  }

  // an agent on this computer, while the tunnel is on
  const mcp = `${B}/mcp`;
  let authUrl: URL | null = null;
  const kept: any = {};
  const provider: any = {
    get redirectUrl() {
      return 'http://127.0.0.1:45455/callback';
    },
    get clientMetadata() {
      return {
        client_name: 'Live check agent',
        redirect_uris: ['http://127.0.0.1:45455/callback'],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      };
    },
    clientInformation: () => kept.client,
    saveClientInformation: (c: any) => {
      kept.client = c;
    },
    tokens: () => kept.tokens,
    saveTokens: (t: any) => {
      kept.tokens = t;
    },
    redirectToAuthorization: (u: URL) => {
      authUrl = u;
    },
    saveCodeVerifier: (v: string) => {
      kept.ver = v;
    },
    codeVerifier: () => kept.ver,
    saveDiscoveryState: (d: any) => {
      kept.found = d;
    },
    discoveryState: () => kept.found,
  };
  const t1 = new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider });
  await assert.rejects(new Client({ name: 'Live check agent', version: '1' }).connect(t1));
  assert.ok(authUrl);
  const seen = await fetch(String(authUrl), { redirect: 'manual' });
  const req = new URL(seen.headers.get('location')!, B).searchParams.get('req')!;
  assert.ok(req);
  await w.waitForSelector('dialog .levels', { timeout: 15000 });
  assert.match(await w.innerText('dialog:has(.levels)'), /Live check agent/);
  await shot('app-09-agent-asks');
  if (g2) assert.equal(await g2.locator('dialog .levels').count(), 0, 'the guest is not asked');
  await w.click('dialog .levels button:nth-child(2)');
  await w.click('dialog:has(.levels) .row .btn:not(.quiet)');
  let back = '';
  await until(async () => {
    back = ((await (await fetch(`${B}/api/oauth/answer/${req}`)).json()) as any).url ?? '';
    return !!back;
  }, 'the answer for the program');
  await t1.finishAuth(new URL(back).searchParams);
  assert.ok(kept.tokens?.access_token);
  const agent = new Client({ name: 'Live check agent', version: '1' });
  await agent.connect(new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider }));
  const call = async (name: string, args: any = {}) => {
    const r: any = await agent.callTool({ name, arguments: args });
    return { text: r.content[0].text as string, bad: !!r.isError };
  };
  assert.match((await call('list_boards')).text, new RegExp(id));
  const added = await call('add_elements', {
    board_id: id,
    elements: [{ type: 'sticky', text: 'From the agent, tunnel on' }],
  });
  assert.ok(!added.bad, added.text);
  if (g2)
    await until(
      async () =>
        (await g2!.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
          'From the agent, tunnel on',
        ),
      'the guest of the tunnel gets what the agent did',
    );
  else
    await until(
      async () =>
        (await w.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
          'From the agent, tunnel on',
        ),
      'the note of the agent is on the board',
    );
  const s2 = await state();
  assert.equal(s2.tunnelOn, true);
  assert.equal(s2.tunnelState, live ? 'ready' : 'broken');
  if (live)
    assert.equal(
      via('/api/v1/boards', ['-H', `authorization: Bearer ${kept.tokens.access_token}`]),
      '403',
      "the agent's own token is refused through the tunnel",
    );
  assert.equal(
    (await fetch(`${B}/api/v1/boards`, { headers: { authorization: `Bearer ${kept.tokens.access_token}` } })).status,
    200,
  );
  await w.click('.btn.ai');
  await w.waitForTimeout(600);
  await shot('app-10-agent-worked');
  ok(
    live
      ? 'an MCP client asks for access, the owner answers in the window of the app, and the agent works while the real tunnel is on; its token is useless through the tunnel'
      : 'an MCP client asks for access, the owner answers in the window of the app, and the agent works while the tunnel program is running',
  );

  // the copy, and the end
  assert.equal(
    await w.evaluate(() =>
      fetch('/api/local/backup')
        .then((r) => r.arrayBuffer())
        .then((b) => String.fromCharCode(...new Uint8Array(b).slice(0, 2))),
    ),
    'PK',
  );
  let cf: string[] = [];
  try {
    cf = execFileSync('/usr/bin/pgrep', ['-f', `cloudflared tunnel --config ${data}`], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);
  } catch {
    /* none */
  }
  assert.equal(cf.length, 1, 'one tunnel program of this app is running');
  await w.evaluate(() =>
    fetch('/api/local/tunnel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: false }),
    }),
  );
  await until(async () => (await state()).guests === 0 && !(await state()).awake, 'closed to guests');
  await until(() => {
    try {
      process.kill(+cf[0], 0);
      return false;
    } catch {
      return true;
    }
  }, 'the tunnel program has ended');
  assert.equal(via('/api/health') === '200', false, 'the tunnel leads nowhere now');
  if (g2) {
    await g2.waitForTimeout(1500);
    await g2.screenshot({ path: path.join(SHOTS, 'app-11-guest-after-closing.png') });
  }
  ok('closing to guests ends the tunnel program, drops the guest and lets the computer sleep');
  await w
    .evaluate(() => {
      setTimeout(() => window.close(), 100);
    })
    .catch(() => {});
  const gone = await Promise.race([
    new Promise((r) => app!.once('exit', () => r(true))),
    sleep(15000).then(() => false),
  ]);
  assert.equal(gone, true, 'the app ends when its window is closed');
  app = null;
  ok('the app closes');
  console.log(
    live
      ? '\nAll good.'
      : '\nGood as far as it went: the real tunnel gave an address that did not answer, so a guest through it was NOT checked.',
  );
} catch (e) {
  console.log(
    '\nFAILED: ' + (e as Error).message + '\n' + ((e as Error).stack ?? '').split('\n').slice(1, 4).join('\n'),
  );
  console.log(appLog.replace(/#\S+/g, '#…').slice(-1500));
  process.exitCode = 1;
} finally {
  await guests?.close().catch(() => {});
  await far?.close().catch(() => {});
  if (app && app.exitCode === null) {
    app.kill('SIGKILL');
    await sleep(2000);
  }
  try {
    execFileSync('/usr/bin/pkill', ['-f', `cloudflared tunnel --config ${data}`]);
  } catch {
    /* none left */
  }
  for (let i = 0; i < 5; i++) {
    try {
      execFileSync('/usr/bin/hdiutil', ['detach', mnt], { stdio: 'ignore' });
      break;
    } catch {
      await sleep(1500);
    }
  }
  try {
    rmSync(work, { recursive: true, force: true });
  } catch (e) {
    console.log('left behind: ' + work + ' (' + (e as Error).message + ')');
  }
  process.exit(process.exitCode ?? 0);
}
