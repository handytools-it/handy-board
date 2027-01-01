// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * The program on one's own computer, as a facilitator meets it: the first start, hosting a workshop for the local network and through a tunnel,
 * an agent on the same computer that connects with a question in the window and works while the tunnel is on, the copy of all boards.
 * The tunnel program is a pretend one (tests/tunnel-fake.ts): no test opens a real tunnel. SHOTS=folder keeps pictures of the screens.
 */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { alive, fakeSays, fakeSet, installFake, installFakeSsh } from './tunnel-fake';
import { portOf } from './ports';

if (process.platform === 'win32') {
  console.log('The pretend tunnel program is a shell script: this test runs on macOS and Linux.');
  process.exit(0);
}
const PORT = portOf(import.meta.url),
  B = `http://127.0.0.1:${PORT}`,
  SHOTS = process.env.SHOTS,
  data = mkdtempSync(path.join(tmpdir(), 'hbd-')),
  tools = mkdtempSync(path.join(tmpdir(), 'hbdt-'));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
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
  args: ['--no-sandbox'],
});
const errs: string[] = [],
  axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const ok = (s: string) => console.log('  ok  ' + s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(450);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const audit = async (p: Page, screen: string) => {
  await p.waitForTimeout(350);
  await p.evaluate(axe);
  const bad = await p.evaluate(async () =>
    (
      await (window as any).axe.run(document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      })
    ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`),
  );
  assert.deepEqual(bad, [], screen);
};
const page = async (phone = false) => {
  const p = await (
    await br.newContext({
      locale: 'pl-PL',
      acceptDownloads: true,
      viewport: phone ? { width: 390, height: 780 } : { width: 1360, height: 880 },
    })
  ).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  return p;
};
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 15000) => {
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
  const p = await page();
  const state = () => p.evaluate(() => fetch('/api/local').then((r) => r.json())) as Promise<any>;

  // the first start
  await p.goto(`${B}/local#${lock.token}`);
  await p.waitForSelector('.sheets article a');
  assert.match(await p.innerText('.sphd.desk'), /Tablice są zapisane na tym komputerze i nikt inny ich nie widzi/);
  assert.ok(!p.url().includes('#'), 'the start link does not stay in the address');
  await shot(p, '01-pierwszy-start');
  await audit(p, 'the first start');
  await p.click('.sphd.desk .btn:has-text("Rozumiem")');
  await p.waitForSelector('.sphd.desk', { state: 'detached' });
  await p.reload();
  await p.waitForSelector('.sheets article a');
  assert.equal(await p.locator('.sphd.desk').count(), 0);
  ok('the first start says where the boards are and how to bring others in, once');

  // this computer: the folder and a copy of all boards
  await p.click('[aria-label="Ustawienia"]');
  await p.click('.setnav button:has-text("Ten komputer")');
  assert.equal((await p.innerText('.path')).replace(/\s/g, ''), data);
  await shot(p, '02-ten-komputer');
  await audit(p, 'settings: this computer');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('a:has-text("Zapisz kopię wszystkich tablic")')]);
  const zip = path.join(data, 'kopia.zip');
  await dl.saveAs(zip);
  assert.match(dl.suggestedFilename(), /^handy-board-\d{4}-\d\d-\d\d\.zip$/);
  assert.equal(readFileSync(zip).subarray(0, 2).toString(), 'PK');
  await p.keyboard.press('Escape');
  ok('the settings show the folder and save a copy of all boards');

  // hosting: only me, then the local network
  await p.click('.sheets article a');
  await p.waitForSelector('button.share');
  const id = p.url().split('/b/')[1];
  assert.equal(await p.locator('button.share .hdot').count(), 0);
  await p.click('button.share');
  await p.waitForSelector('.ways');
  assert.equal(await p.getAttribute('.ways button:nth-child(1)', 'aria-checked'), 'true');
  assert.equal(await p.locator('.hlink').count(), 0, 'nobody can come in, so there is no link to hand out');
  assert.match(await p.innerText('.ways'), /Tylko ja[^]*Osoby w tej samej sieci[^]*Każda osoba z linkiem/);
  await shot(p, '03-udostepnij-tylko-ja');
  await audit(p, 'share: only me');
  const s0 = await state();
  let lanGuest: Page | null = null;
  if (s0.addresses.length) {
    await p.click('.ways button:nth-child(2)');
    await p.waitForSelector('.hlink');
    await p.waitForSelector('.hstate.t-ok:has-text("Otwarte dla osób w tej samej sieci")');
    const link = await p.innerText('.hlink .code code');
    assert.match(link, new RegExp(`^http://${s0.addresses[0].replace(/\./g, '\\.')}:${PORT}/b/${id}#k=`));
    await p.waitForSelector('button.share .hdot.t-ok');
    assert.match(await p.innerText('.hnotes'), /Zostaw ten program włączony[^]*Goście muszą być w tej samej sieci/);
    assert.match(
      await p.innerText('dialog:has(.ways)'),
      /Działa dobrze do 40 osób naraz/,
      'how many people it is good for',
    );
    await shot(p, '04-udostepnij-siec');
    await audit(p, 'share: the local network');
    await p.click('.hlink .btn:has-text("Pokaż kod QR")');
    await p.waitForSelector('svg.qr.big');
    const read = await p.evaluate(async () => {
      const BD = (window as any).BarcodeDetector;
      if (!BD) return 'none';
      const svg = document.querySelector('svg.qr.big')!;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 600;
      const x = c.getContext('2d')!;
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 600, 600);
      x.drawImage(img, 0, 0, 600, 600);
      try {
        return (await new BD({ formats: ['qr_code'] }).detect(c))[0]?.rawValue ?? 'unread';
      } catch {
        return 'none';
      }
    });
    if (read === 'none') console.log('      (this browser cannot read codes, the picture was not checked)');
    else assert.equal(read, link, 'the code holds the link');
    await shot(p, '05-kod-qr');
    await audit(p, 'the code');
    await p.keyboard.press('Escape');
    await p.waitForSelector('svg.qr.big', { state: 'detached' });
    lanGuest = await page(true);
    await lanGuest.goto(link);
    await lanGuest.fill('.gate form label:nth-of-type(1) input', 'Gość Ala');
    await lanGuest.click('.gate form .btn');
    await lanGuest.waitForSelector('[aria-label="Menu tablicy"]');
    await until(async () => (await state()).guests === 1, 'the owner sees one guest');
    assert.deepEqual(
      await lanGuest.evaluate(async () =>
        Promise.all(
          ['/api/local', '/api/tokens', '/api/v1/boards', '/connect', '/.well-known/oauth-authorization-server'].map(
            (u) => fetch(u).then((r) => r.status),
          ),
        ),
      ),
      [403, 403, 403, 403, 403],
    );
    ok('the local network: a link, a code for phones, a guest comes in and reaches nothing of the owner');
  } else console.log('      (no local network on this machine: that part is skipped)');

  // hosting: the internet, first without the tunnel program
  await p.click('.ways button:nth-child(3)');
  await p.waitForSelector('.note.need');
  assert.match(
    await p.innerText('.note.need'),
    process.platform === 'darwin' ? /brew install cloudflared/ : /cloudflared/,
  );
  assert.match(await p.innerText('.hstate.t-bad'), /nie ma jeszcze programu do tunelu/);
  assert.equal(await p.locator('.hlink').count(), 0);
  assert.equal(await p.locator('.askb').count(), 0, 'nothing to agree to yet');
  await p.waitForSelector('button.share .hdot.t-bad');
  await shot(p, '06-brak-programu-tunelu');
  await audit(p, 'share: no tunnel program');
  // a tunnel over ssh needs no installing, so it is offered first; it asks like every other
  assert.equal(await p.locator('.note.need button:has-text("Użyj Pinggy")').count(), 0);
  installFakeSsh(tools);
  await p.waitForSelector('.note.need button:has-text("Użyj Pinggy")', { timeout: 10000 });
  await audit(p, 'share: a tunnel without installing');
  await shot(p, '06b-bez-instalowania');
  await p.click('.note.need button:has-text("Użyj Pinggy")');
  await p.waitForSelector('.askb');
  assert.match(await p.innerText('.askf'), /Pinggy/);
  await p.click('.askb .btn.quiet');
  rmSync(path.join(tools, 'ssh'));
  await p.waitForSelector('.note.need button:has-text("Użyj Pinggy")', { state: 'detached', timeout: 10000 });
  ok('without the tunnel program the window first offers the tunnel that needs no installing');
  installFake(tools);
  await p.waitForSelector('.note.need .ok:has-text("Program do tunelu już jest")', { timeout: 10000 });
  await p.click('.note.need .ok .btn');
  await p.waitForSelector('.askb');
  assert.match(
    await p.innerText('.askf'),
    /Cały ruch między gośćmi a tym komputerem przejdzie przez serwery tej firmy/,
  );
  await shot(p, '07-pytanie-o-tunel');
  assert.equal((await state()).tunnel, null, 'nothing opens before the owner agrees');
  await p.click('.askb .btn.quiet');
  await sleep(300);
  assert.equal(fakeSays(tools, 'pid'), '', 'saying no starts nothing');
  fakeSet(tools, 'slow', '2500');
  await p.click('.note.need .ok .btn');
  await p.click('.askb .btn:not(.quiet)');
  await p.waitForSelector('.hstate.t-wait:has-text("Otwieram tunel")');
  const line = await p.locator('.hstate.t-wait').boundingBox(),
    whole = await p.locator('dialog:has(.ways)').boundingBox();
  assert.ok(
    line && whole && line.height < 120 && line.height < whole.height / 3,
    'the line about waiting is one line among the rest, it does not cover the window',
  );
  assert.ok(await p.locator('.ways').isVisible());
  fakeSet(tools, 'slow', '150');
  await shot(p, '08-tunel-startuje');
  assert.equal(await p.locator('.hlink').count(), 0, 'no link before the address has answered');
  await p.waitForSelector('.hstate.t-ok:has-text("Gotowe. Adres działa i goście mogą wchodzić")');
  const far = await p.innerText('.hlink .code code');
  assert.match(far, new RegExp(`^https://fake-1\\.trycloudflare\\.com/b/${id}#k=`));
  assert.match(
    await p.innerText('.hnotes'),
    /Adres jest nowy przy każdym otwarciu tunelu[^]*przechodzi przez serwery firmy, która prowadzi tunel \(Cloudflare\)/,
  );
  await p.waitForSelector('button.share .hdot.t-ok');
  await shot(p, '09-tunel-gotowy');
  await audit(p, 'share: the tunnel is ready');
  ok(
    'the tunnel: instructions when the program is missing, found without a restart, a question first, then starting and ready',
  );

  // a guest of the tunnel
  const T = `http://127.0.0.1:${fakeSays(tools, 'proxy')}`;
  const g = await page();
  await g.goto(far.replace('https://fake-1.trycloudflare.com', T));
  await g.fill('.gate form label:nth-of-type(1) input', 'Gość Bo');
  await g.click('.gate form .btn');
  await g.waitForSelector('[aria-label="Menu tablicy"]');
  await until(
    async () => (await state()).guests === 1,
    'the owner sees the guest of the tunnel, and the guest of the local network is gone with the local network',
  );
  assert.deepEqual(
    await g.evaluate(async () =>
      Promise.all(
        [
          '/api/local',
          '/api/tokens',
          '/api/v1/boards',
          '/connect',
          '/.well-known/oauth-authorization-server',
          '/api/boards',
        ].map((u) => fetch(u).then((r) => r.status)),
      ),
    ),
    [403, 403, 403, 403, 403, 401],
  );
  assert.equal(await g.locator('button.share .hdot').count(), 0);
  const thief = await page();
  await thief
    .context()
    .addCookies((await p.context().cookies()).map((c) => ({ name: c.name, value: c.value, url: T })));
  await thief.goto(T + '/');
  await thief.waitForLoadState('networkidle');
  assert.equal(await thief.locator('.sheets').count(), 0, "the owner's cookie opens nothing through the tunnel");
  assert.equal(
    await thief.evaluate(() =>
      fetch('/api/me')
        .then((r) => r.json())
        .then((j) => j.user),
    ),
    null,
  );
  await thief.close();
  await p.keyboard.press('Escape');
  ok("a guest comes in through the tunnel and reaches nothing of the owner, not even with the owner's cookie");
  const h = await page();
  let lost = 0;
  await h.route(/\/assets\/(index|ui)-[\w-]+\.js/, (r) => (lost++ < 2 ? r.abort('connectionreset') : r.continue()));
  await h.goto(T + '/b/' + far.split('/b/')[1]);
  await h.waitForSelector('.gate form', { timeout: 20000 });
  assert.ok(lost > 2);
  assert.ok(h.url().includes('#k='), 'the link is still whole');
  await h.close();
  ok('a page that lost a piece of the program on the way loads itself again');

  // the agent on this computer
  await p.click('.btn.ai');
  await p.click('.pickai .btn:has-text("Zaproś agenta")');
  await p.waitForSelector('.agents');
  const mcp = `${B}/mcp`;
  assert.match(
    await p.innerText('.agents'),
    new RegExp(`claude mcp add --transport http --scope user handy-board ${mcp}[^]*claude mcp login handy-board`),
  );
  await shot(p, '10-agent-claude-code');
  await audit(p, 'work with an agent');
  const pick = async (name: string) => {
    await p.click('.agents .lrow button');
    await p.click(`[role=option]:has-text("${name}")`);
    await p.waitForTimeout(150);
    return p.innerText('.agents');
  };
  assert.match(
    await pick('Codex'),
    new RegExp(`\\[mcp_servers\\.handy-board\\]\\s+url = "${mcp}"[^]*codex mcp login handy-board`),
  );
  assert.match(await pick('Cursor'), /~\/\.cursor\/mcp\.json[^]*"mcpServers"[^]*"handy-board"/);
  assert.match(await pick('VS Code'), /code --add-mcp[^]*"servers"[^]*"type": "http"/);
  assert.match(await pick('Antigravity CLI'), new RegExp(`agy mcp add --type http handy-board ${mcp}`));
  await shot(p, '11-agent-antigravity');
  const cd = await pick('Claude Desktop');
  assert.match(cd, /nie sięgnie do tablic na tym komputerze/);
  assert.doesNotMatch(cd, /Powiedz agentowi/);
  await shot(p, '12-agent-claude-desktop');
  assert.match(await pick('Inny program'), new RegExp(`${mcp}[^]*utwórz token`));
  await pick('Claude Code');
  assert.match(await p.innerText('.agents'), /Żaden program nie jest jeszcze podłączony/);
  // a program asks for access the way real ones do: it finds out where to ask, registers, opens the browser; the owner answers in the window
  let authUrl: URL | null = null;
  const kept: any = {};
  const provider: any = {
    get redirectUrl() {
      return 'http://127.0.0.1:45454/callback';
    },
    get clientMetadata() {
      return {
        client_name: 'Agent z testu',
        redirect_uris: ['http://127.0.0.1:45454/callback'],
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
  // a window nobody looks at does not keep asking the program whether somebody wants access
  let asked = 0;
  p.on('request', (r) => {
    if (r.url().endsWith('/api/oauth/asking')) asked++;
  });
  const seenAs = (v: string) =>
    p.evaluate((x) => {
      Object.defineProperty(document, 'visibilityState', { value: x, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
  await sleep(2300);
  assert.ok(asked >= 1, 'a window in front asks every two seconds');
  await seenAs('hidden');
  await sleep(300);
  asked = 0;
  await sleep(2600);
  assert.equal(asked, 0, 'a hidden window does not ask');
  const t1 = new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider });
  const c1 = new Client({ name: 'Agent z testu', version: '1' });
  await assert.rejects(c1.connect(t1));
  assert.ok(authUrl, 'the program was sent to ask for access');
  assert.equal(new URL(String(authUrl)).origin, B, 'and asks on this computer');
  const seen = await fetch(String(authUrl), { redirect: 'manual' });
  const req = new URL(seen.headers.get('location')!, B).searchParams.get('req')!;
  assert.ok(req);
  assert.equal(asked, 0);
  // the app brings the window to the front, and the question is there at once, not at the next turn of a clock
  await seenAs('visible');
  await p.waitForSelector('dialog:has-text("Agent z testu chce pracować na Twoich tablicach")', { timeout: 1500 });
  await shot(p, '13-pytanie-o-dostep');
  await p.click('dialog:has-text("Agent z testu chce pracować") .levels button:has-text("Zmienia od razu")');
  await p.click('dialog:has-text("Agent z testu chce pracować") .btn:has-text("Zezwól")');
  let back = '';
  await until(async () => {
    back = ((await (await fetch(`${B}/api/oauth/answer/${req}`)).json()) as any).url ?? '';
    return !!back;
  }, 'the answer for the program');
  await t1.finishAuth(new URL(back).searchParams);
  assert.ok(kept.tokens?.access_token);
  const agent = new Client({ name: 'Agent z testu', version: '1' });
  await agent.connect(new StreamableHTTPClientTransport(new URL(mcp), { authProvider: provider }));
  const call = async (name: string, args: any = {}) => {
    const r: any = await agent.callTool({ name, arguments: args });
    return { text: r.content[0].text as string, bad: !!r.isError };
  };
  assert.match((await call('list_boards')).text, new RegExp(id));
  const added = await call('add_elements', {
    board_id: id,
    elements: [{ type: 'sticky', text: 'Od agenta, tunel włączony' }],
  });
  assert.ok(!added.bad, added.text);
  await until(
    async () =>
      (await g.evaluate((u) => fetch(u).then((r) => r.text()), `/api/boards/${id}/export/json`)).includes(
        'Od agenta, tunel włączony',
      ),
    'the guest of the tunnel gets what the agent did',
  );
  assert.equal((await state()).tunnelState, 'ready');
  await p.waitForSelector('.agents .rows li:has-text("Agent z testu") .live');
  assert.match(
    await p.innerText('.agents .rows'),
    /Agent z testu[^]*Zmienia od razu[^]*wszystkie tablice[^]*pracuje teraz/,
  );
  await shot(p, '14-agent-podlaczony');
  ok('a program asks for access, the owner answers in the window, the agent works while the tunnel is on');
  // the agent joins the board and the owner writes to it
  const said = await p.innerText('.agents > .code code');
  assert.match(said, new RegExp(`wait_for_message[^]*board_id ${id}`));
  const first = call('wait_for_message', { board_id: id });
  await p.waitForSelector('.agents .ok:has-text("jest na tablicy")');
  await p.click('.agents .ok .btn:has-text("Napisz do agenta")');
  await p.waitForSelector('.agents', { state: 'detached' });
  await p.fill('.ask textarea', 'Dodaj karteczkę o kawie');
  await p.keyboard.press('Enter');
  assert.match((await first).text, /Dodaj karteczkę o kawie/);
  await shot(p, '15-rozmowa-z-agentem');
  ok('the agent joins the board with the sentence from the window, and the owner writes to it in the panel');
  // disconnecting
  await p.click('[aria-label="Zaproś albo podłącz agenta"]');
  await p.waitForSelector('.agents');
  await p.click('.agents .rows li:has-text("Agent z testu") .ib');
  await p.click('.askb .btn:not(.quiet)');
  await p.waitForSelector('.agents .rows', { state: 'detached' });
  await assert.rejects(call('list_boards'));
  await p.keyboard.press('Escape');
  ok('the bin takes the access away at once');

  // the tunnel program dies in the middle
  const pid = +fakeSays(tools, 'pid');
  process.kill(pid);
  await p.waitForSelector('.toast:has-text("Adres dla gości się zmienił")', { timeout: 20000 });
  assert.equal((await state()).tunnelState, 'ready', 'the tunnel is back');
  await p.click('button.share');
  await p.waitForSelector('.hstate.t-bad:has-text("Adres się zmienił")');
  assert.match(await p.innerText('.hlink .code code'), /^https:\/\/fake-2\.trycloudflare\.com\/b\//);
  await shot(p, '16-adres-sie-zmienil');
  await p.click('.hlink .btn:has-text("Kopiuj link")');
  await p.waitForSelector('.hstate.t-bad:has-text("Adres się zmienił")', { state: 'detached' });
  assert.equal((await state()).tunnelNew, false);
  await p.keyboard.press('Escape');
  ok('a tunnel that died comes back by itself, and the owner is told to send the new link');

  // the list of boards while hosting, and closing to guests
  await p.click('[aria-label="Wszystkie tablice"]');
  await p.waitForSelector('.hpill:has-text("Tunel gotowy")');
  await shot(p, '17-lista-podczas-warsztatu');
  await audit(p, 'the list while hosting');
  const leave = p.evaluate(() => (window as any).handyLeave());
  await p.waitForSelector('.askf');
  assert.match(await p.innerText('dialog:has(.askf)'), /Zamknąć aplikację\?/);
  await shot(p, '18-zamykanie-z-goscmi');
  await p.click('.askb .btn.quiet');
  assert.equal(await leave, false, 'closing the window asks first while guests can come in');
  const tpid = +fakeSays(tools, 'pid');
  await g.goto(`http://127.0.0.1:${fakeSays(tools, 'proxy')}/b/${id}`);
  await g.waitForSelector('[aria-label="Menu tablicy"]');
  await until(
    async () => (await state()).guests === 1,
    'the guest came back at the new address, without the link and without a name',
  );
  await p.waitForSelector('.hpill:has-text("Gości: 1")', { timeout: 15000 });
  await p.click('.hpill');
  await p.waitForSelector('.hways .ways');
  await shot(p, '19-kto-moze-wejsc');
  await audit(p, 'who can come in, from the list');
  await p.click('.ways button:nth-child(1)');
  await p.waitForSelector('.askf');
  assert.match(await p.innerText('dialog:has(.askf)'), /Zamknąć tablice dla gości\?/);
  await p.click('.askb .btn:not(.quiet)');
  await p.waitForSelector('.ways button:nth-child(1)[aria-checked=true]');
  const s9 = await state();
  assert.deepEqual(
    [s9.lanOn, s9.tunnelOn, s9.tunnelState, s9.awake, s9.guests],
    [false, false, 'off', false, 0],
    'nobody can come in, and nobody is left inside',
  );
  await until(() => !alive(tpid), 'the tunnel program ends');
  assert.equal(
    await g.evaluate(() =>
      fetch('/api/health').then(
        (r) => r.status,
        () => 0,
      ),
    ),
    0,
    'the address of the tunnel answers no more',
  );
  assert.equal(
    await p.evaluate(() =>
      Promise.race([(window as any).handyLeave(), new Promise((r) => setTimeout(() => r('asked'), 3000))]),
    ),
    true,
    'and now the window just closes',
  );
  ok('the list of boards says that guests can come in, and closes everything');

  // the tunnel made ready from the list, before any board is shared; another company; connecting at the start
  installFakeSsh(tools);
  await sleep(2200);
  await p.click('.ways button:nth-child(3)');
  await p.waitForSelector('.askb');
  await p.click('.askb .btn:not(.quiet)');
  await p.waitForSelector('.hways .hstate.t-ok');
  assert.equal(fakeSays(tools, 'word'), '[]', 'a service that asks for a password gets an empty one');
  assert.match(await p.innerText('.hby'), /Bez konta i bez limitu czasu/);
  await p.click('.hby [role=combobox]');
  await p.click('[role=option]:has-text("Pinggy")');
  await p.waitForSelector('.askf');
  assert.match(await p.innerText('.askf'), /w usłudze Pinggy/);
  await p.click('.askb .btn:not(.quiet)');
  await until(async () => {
    const s = await state();
    return s.tunnelBy === 'Pinggy' && s.tunnelState === 'ready';
  }, 'Pinggy is ready');
  await p.waitForSelector('.hby:has-text("Ten tunel zamknie się o")');
  assert.match(await p.innerText('.hways'), /Działa dobrze do 20 osób naraz/, 'fewer people through this one');
  await p.click('.hways .switch input');
  await until(async () => (await state()).auto === true, 'it will open with the program');
  await shot(p, '20-pinggy-z-listy');
  await audit(p, 'Pinggy from the list');
  await p.keyboard.press('Escape');
  assert.match(await p.innerText('.hpill'), /Tunel gotowy/);
  await p.click('.sheets article a');
  await p.waitForSelector('button.share .hdot.t-ok');
  await p.click('button.share');
  await p.waitForSelector('.hlink .code code');
  {
    const l = await p.innerText('.hlink .code code');
    assert.match(
      l,
      (await state()).tunnelBy === 'Pinggy'
        ? /\.free\.pinggy\.net\/b\/[\w-]+\?k=/
        : /\.trycloudflare\.com\/b\/[\w-]+#k=/ /* on a slow computer the lasting address has already taken over */,
    );
  }
  await shot(p, '21-link-od-razu');
  await p.keyboard.press('Escape');
  await p.click('[aria-label="Wszystkie tablice"]');
  await p.waitForSelector('.hpill');
  await p.evaluate(async () => {
    for (const [u, b] of [
      ['auto', { on: false }],
      ['tunnel', { on: false }],
    ] as const)
      await fetch('/api/local/' + u, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b),
      });
  });
  ok('the tunnel is made ready from the list, the company can be changed, and a board then has its link at once');

  // the copy comes back
  const n0 = await p.locator('.sheets article').count();
  await p.setInputFiles('input[type=file]', zip);
  await until(
    async () => (await p.locator('.sheets article').count()) === n0 + 1 || /\/b\//.test(p.url()),
    'the board from the copy',
  );
  ok('the copy of all boards is read back with "Import file"');

  // a board is open and something on it has not reached the program yet: the question of the window says so, in its own words
  await p.goto(`${B}/b/${id}#debug`);
  const net = (f: string) => p.evaluate(`(() => { const E = window.engine; return E && (${f}); })()`) as Promise<any>;
  await until(() => net('E.net.synced && E.net.status === "on"'), 'the board is open');
  assert.equal(await net('E.net.owes'), false);
  await p.context().setOffline(true);
  await net('(E.net.ws.close(), 1)');
  await until(() => net('E.net.status === "wait"'), 'no connection');
  await net(
    `(E.add(${JSON.stringify([{ id: 'leave001', t: 'sticky', x: 40, y: 40, w: 200, h: 200, z: 99, text: 'Jeszcze nie w programie', color: 'yellow' }])}, false), 1)`,
  );
  assert.equal(await net('E.net.owes'), true);
  const stay = p.evaluate(() => (window as any).handyLeave());
  await p.waitForSelector('dialog:has-text("Nie wszystko jest zapisane. Zamknąć?")');
  await p.click('.askb .btn.quiet');
  assert.equal(await stay, false, 'the owner chose to stay');
  await p.context().setOffline(false);
  await until(async () => (await net('E.net.status === "on" && !E.net.owes')) === true, 'sent after all', 20000);
  // everything is in the program: this question is not asked any more (the one about guests may still be, when a tunnel is on)
  void p.evaluate(() => void (window as any).handyLeave());
  await sleep(1500);
  assert.equal(await p.locator('dialog:has-text("Nie wszystko jest zapisane")').count(), 0);
  if (await p.locator('.askb .btn.quiet').count()) await p.click('.askb .btn.quiet');
  ok('closing the window with a change that has not reached the program asks first, and not after it arrived');

  // a phone-sized window keeps the hosting window usable
  const ph = await page(true);
  await ph.context().addCookies((await p.context().cookies()).map((c) => ({ name: c.name, value: c.value, url: B })));
  await ph.goto(`${B}/b/${id}`);
  await ph.waitForSelector('[aria-label="Menu tablicy"]');
  await ph.click('[aria-label="Menu tablicy"]');
  await ph.click('.mi:has-text("Udostępnij")');
  await ph.waitForSelector('.ways');
  assert.ok(
    await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'nothing sticks out on a narrow screen',
  );
  await shot(ph, '19-waskie-okno');
  await ph.close();
  assert.deepEqual(errs, [], 'errors on the pages');
  console.log('\nAll good.');
} catch (e) {
  console.log(
    '\nFAILED: ' +
      (e as Error).message.split('\n').slice(0, 12).join('\n') +
      '\n' +
      ((e as Error).stack ?? '')
        .split('\n')
        .filter((x) => x.includes('e2e-desk'))
        .slice(0, 2)
        .join('\n'),
  );
  if (SHOTS)
    for (const [i, c] of br.contexts().entries())
      for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/zz-failed-${i}.png` }).catch(() => {});
  console.log(
    log
      .split('\n')
      .filter((x) => !x.includes('#'))
      .slice(-15)
      .join('\n'),
  );
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  const pid = +fakeSays(tools, 'pid');
  if (pid && alive(pid)) process.kill(pid);
}
