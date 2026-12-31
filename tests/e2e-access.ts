// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** People without a mouse, people on a phone, people who forgot their password. Every screen also goes through axe. */
import { choose } from './pick';
import { chromium, type Page } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const env = {
  ...process.env,
  DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kba-')),
  PORT: String(PORT),
  SETUP_TOKEN: 'setup-token',
  BASE_URL: '',
};
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], { env });
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [];
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const ok = (s: string) => console.log('  ok  ' + s);
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const st = (p: Page, f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
const until = async (f: () => Promise<any>, what: string, ms = 8000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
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
    ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 140)}`),
  );
  assert.deepEqual(bad, [], screen);
};
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const watch = (p: Page, n: string) => {
    p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
    p.on(
      'console',
      (m) => m.type() === 'error' && !/status of 40[0-4]/.test(m.text()) && errs.push(`${n}: ${m.text()}`),
    );
  };
  const c1 = await br.newContext({
    viewport: { width: 1300, height: 820 },
    locale: 'pl-PL',
    bypassCSP: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const p = await c1.newPage();
  watch(p, 'adam');
  await p.goto(B + '/setup#setup-token');
  await audit(p, 'setup');
  await p.fill('input[autocomplete=name]', 'Adam');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.sheets article');
  await audit(p, 'home');
  const post = (q: Page, u: string, b: any = {}, m = 'POST') =>
    q.evaluate(
      async ([u, b, m]) => {
        const r = await fetch('/api' + u, {
          method: m as string,
          headers: { 'content-type': 'application/json' },
          body: m === 'GET' ? undefined : JSON.stringify(b),
        });
        const j = await r.json();
        return Array.isArray(j) ? j : { s: r.status, ...j };
      },
      [u, b, m] as const,
    ) as Promise<any>;
  await p.click('[aria-label="Ustawienia"]');
  await audit(p, 'settings');
  await p.keyboard.press('Escape');
  await p.click('text=Z szablonu');
  await audit(p, 'templates');
  await p.keyboard.press('Escape');

  // a board made without touching the mouse
  const id = (await post(p, '/boards', { title: 'Bez myszy' })).id;
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready && E.role === "owner"'), 'ready');
  await p.keyboard.press('n');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.te [contenteditable]');
  await p.keyboard.type('Pierwsza');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.keyboard.press('n');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.te [contenteditable]');
  await p.keyboard.type('Druga');
  await p.keyboard.press('Escape');
  assert.deepEqual(await st(p, 'E.order.map((e) => e.text).sort()'), ['Druga', 'Pierwsza']);
  const [q1, q2] = await st(p, 'E.order.map((e) => [e.x, e.y])');
  assert.ok(Math.hypot(q1[0] - q2[0], q1[1] - q2[1]) >= 180, 'side by side');
  await until(async () => /Karteczka: Druga/.test((await p.textContent('.sr')) ?? ''), 'read out');
  ok('notes are placed, written and read out without a mouse');
  await p.evaluate(() => {
    const E = (window as any).engine;
    E.act(() => {});
    E.add(
      [
        E.make('frame', { x: 900, y: 0, w: 700, h: 400, text: 'Plan' }),
        E.make('sticky', { x: 940, y: 60, text: 'W ramce', color: 'blue' }),
        E.make('table', {
          x: 940,
          y: 280,
          w: 300,
          h: 80,
          cells: [
            ['a', 'b'],
            ['c', 'd'],
          ],
        }),
      ],
      false,
    );
  });
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.keyboard.press('o');
  await p.waitForSelector('.ol section');
  assert.deepEqual(await p.$$eval('.ol button', (l) => l.map((b) => (b as HTMLElement).innerText.trim())), [
    'Plan',
    'W ramce',
    'a, b, c, d',
    'Pierwsza',
    'Druga',
  ]);
  await audit(p, 'list');
  await shot(p, '30-list');
  await p.keyboard.type('ramce');
  await until(async () => (await p.$$('.ol li')).length === 1, 'filtered');
  await p.focus('.ol li button');
  await p.keyboard.press('Enter');
  await until(() => st(p, "E.selected()[0]?.text === 'W ramce'"), 'chosen');
  await until(async () => /W ramce\. Ramka: Plan/.test((await p.textContent('.sr'))!), 'read out with its frame');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.te [contenteditable]');
  await p.keyboard.type('!');
  await p.keyboard.press('Escape');
  await until(() => st(p, "E.order.some((e) => e.text === 'W ramce!')"), 'edited from the list');
  ok('the list shows the board in reading order, filters, jumps and edits');
  await p.click('.panel [aria-label="Zamknij"]');
  await st(p, "E.select([E.order.find((e) => e.t === 'sticky').id])");
  await audit(p, 'selection');
  await p.click('.top [aria-label="Menu tablicy"]');
  await audit(p, 'menu');
  await p.keyboard.press('Escape');
  for (const [b, n] of [
    ['Ramki i kolejność slajdów', 'frames'],
    ['Komentarze', 'comments'],
  ]) {
    await p.click(`.top [aria-label="${b}"]`);
    await audit(p, n);
  }
  await p.click('.top [aria-label="Warsztat"]');
  await audit(p, 'workshop menu');
  await p.keyboard.press('Escape');
  await p.click('.rail [aria-label="Wstaw"]');
  await audit(p, 'insert');
  await p.keyboard.press('Escape');
  await p.click('.btn.ai');
  await audit(p, 'assistant');
  await p.click('.aitabs button:has-text("Zmiany AI")');
  await audit(p, 'changes');
  await p.click('.share');
  await audit(p, 'share');
  await p.keyboard.press('Escape');
  await st(p, 'E.slide(0)');
  await audit(p, 'presenting');
  await st(p, 'E.slide(null)');
  ok('axe finds nothing on 15 screens (WCAG 2.2 AA)');

  // phone
  const c2 = await br.newContext({
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    locale: 'pl-PL',
    storageState: await c1.storageState(),
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const g = await c2.newPage();
  watch(g, 'phone');
  await g.goto(`${B}/b/${id}#debug`);
  await g.reload();
  await until(() => st(g, 'E.ready'), 'phone ready');
  await st(g, 'E.fitAll(false)');
  const cam = await st(g, '[E.cam.x, E.cam.y, E.cam.z]');
  await st(g, "E.edit(E.order.find((e) => e.text === 'W ramce!').id)");
  await g.waitForSelector('.te [contenteditable]');
  assert.ok(
    (await g.$eval('.te [contenteditable]', (e) => parseFloat(getComputedStyle(e).fontSize))) >= 13,
    'readable',
  );
  await g.keyboard.type(' z telefonu');
  const seen = async (h: number) => {
    const r = (await g.$eval('.te', (e) => {
      const q = e.getBoundingClientRect();
      return [q.top, q.bottom];
    })) as number[];
    return r[0] >= 40 && r[1] <= h;
  };
  await g.setViewportSize({ width: 390, height: 420 });
  await until(() => seen(420), 'above the keyboard (Android)');
  await shot(g, '31-keyboard');
  await g.setViewportSize({ width: 390, height: 780 });
  await g.evaluate(() => {
    const v = window.visualViewport!;
    Object.defineProperty(v, 'height', { value: 400, configurable: true });
    v.dispatchEvent(new Event('resize'));
  });
  await until(() => seen(400), 'above the keyboard (iPhone)');
  assert.equal(await g.$eval('.board', (e) => (e as HTMLElement).offsetHeight), 400);
  await g.evaluate(() => {
    delete (window.visualViewport as any).height;
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await until(
    async () => (await g.$eval('.board', (e) => (e as HTMLElement).offsetHeight)) === 780,
    'back to full height',
  );
  await st(g, 'E.stopEdit()');
  const cam2 = await st(g, '[E.cam.x, E.cam.y, E.cam.z]');
  cam.forEach((v: number, i: number) => assert.ok(Math.abs(v - cam2[i]) < 0.01, `camera ${cam} ${cam2}`));
  ok('on a phone the note comes closer, stays above the keyboard, and the view goes back');
  await st(g, "E.select([E.order.find((e) => e.text === 'Druga').id])");
  await g.tap('.ctx [aria-label="Więcej"]');
  await g.tap('.mi:has-text("Kopiuj")');
  await g.waitForSelector('.toast:has-text("Skopiowano")');
  await g.tap('.top [aria-label="Menu tablicy"]');
  await g.tap('.mi:has-text("Wklej")');
  await until(() => st(g, "E.order.filter((e) => e.text === 'Druga').length === 2"), 'pasted');
  await st(g, "E.select([E.order.filter((e) => e.text === 'Druga')[1].id])");
  await g.tap('.ctx [aria-label="Więcej"]');
  await g.tap('.mi:has-text("Wytnij")');
  await until(() => st(g, "E.order.filter((e) => e.text === 'Druga').length === 1"), 'cut');
  ok('copy, cut and paste work from menus');
  await g.tap('.top [aria-label="Menu tablicy"]');
  await g.tap('.mi:has-text("Lista elementów")');
  await g.waitForSelector('.ol li');
  await shot(g, '32-phone-list');
  await g.tap('.ol li:has-text("Druga") button');
  await until(async () => !(await g.$('.panel')), 'panel closes');
  assert.equal(await st(g, 'E.selected()[0].text'), 'Druga');
  ok('the list works on a phone');

  // accounts
  const inv = (await post(p, '/invites')).path;
  const c3 = await br.newContext({ locale: 'pl-PL', bypassCSP: true });
  const o = await c3.newPage();
  watch(o, 'ola');
  await o.goto(B + inv);
  await o.fill('input[autocomplete=name]', 'Ola');
  await o.fill('input[type=email]', 'ola@example.com');
  await o.fill('input[type=password]', 'haslo-oli-123');
  await o.click('button.btn');
  await o.waitForSelector('.home-p');
  await p.goto(B + '/');
  await p.click('[aria-label="Ustawienia"]');
  await p.click('.setnav button:has-text("Osoby")');
  await p.click('[aria-label="Link do zmiany hasła: Ola"]');
  const link = await until(
    () => p.evaluate(() => navigator.clipboard.readText()).then((s) => (s.includes('/reset#') ? s : null)),
    'reset link',
  );
  await p.keyboard.press('Escape');
  const c4 = await br.newContext({ locale: 'pl-PL', bypassCSP: true });
  const r = await c4.newPage();
  watch(r, 'reset');
  await r.goto(B + '/');
  await audit(r, 'sign-in');
  await r.goto(link);
  await r.reload();
  await audit(r, 'new password');
  await r.fill('input', 'krotkie');
  await r.click('button.btn');
  await r.waitForSelector('.err:has-text("10 znaków")');
  await r.fill('input', 'nowe-haslo-oli');
  await r.click('button.btn');
  await r.waitForSelector('.home-p');
  await o.reload();
  await o.waitForSelector('input[type=password]');
  assert.equal((await post(o, '/reset', { token: link.split('#')[1], password: 'jeszcze-inne-1' })).s, 403);
  assert.equal((await post(o, '/login', { email: 'ola@example.com', password: 'haslo-oli-123' })).s, 401);
  assert.equal((await post(o, '/login', { email: 'ola@example.com', password: 'nowe-haslo-oli' })).s, 200);
  const cli = execFileSync(process.execPath, ['--no-warnings', 'dist/server.mjs', 'reset-link', 'P@example.com'], {
    env,
  })
    .toString()
    .trim();
  assert.match(cli, /\/reset#[\w-]{20,}$/);
  assert.equal((await post(o, '/reset', { token: cli.split('#')[1], password: 'admin-wrocil-1' })).s, 200);
  assert.equal((await post(o, '/me', {}, 'GET')).user.name, 'Adam');
  assert.throws(() =>
    execFileSync(process.execPath, ['--no-warnings', 'dist/server.mjs', 'reset-link', 'nikt@example.com'], {
      env,
      stdio: 'pipe',
    }),
  );
  ok('a forgotten password: a link from the administrator or from the server, once');
  await post(p, '/login', { email: 'p@example.com', password: 'admin-wrocil-1' });
  await post(o, '/login', { email: 'ola@example.com', password: 'nowe-haslo-oli' });
  const uid = (await post(p, '/users', {}, 'GET')).find((u: any) => u.name === 'Ola').id;
  assert.equal((await post(p, `/boards/${id}/owner`, { id: uid })).error, 'not_member');
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready'), 'back');
  await p.click('.share');
  await p.fill('dialog .pp input', 'ola@example.com');
  await p.click('dialog button:has-text("Dodaj")');
  await choose(p, 'dialog [aria-label^="Uprawnienia: Ola"]', 'owner');
  await p.waitForSelector('.askf:has-text("tylko nowy właściciel")');
  await p.click('.askf .btn.danger:has-text("Przekaż")');
  await until(() => st(p, "E.role === 'edit'"), 'role changes at once');
  assert.equal((await post(o, `/boards/${id}`, {}, 'GET')).role, 'owner');
  assert.equal((await post(p, `/boards/${id}/owner`, { id: uid })).s, 403);
  ok('a board can be handed over');
  const c5 = await br.newContext({ locale: 'pl-PL' }),
    w = await c5.newPage();
  let no = 0;
  await w.route('**/api/me', (r) => (no++ ? r.continue() : r.fulfill({ status: 530, body: 'error code: 1033' })));
  await w.goto(B + '/');
  await w.waitForSelector('text=Serwer nie odpowiada');
  await w.waitForSelector('input[type=email]', { timeout: 8000 });
  assert.equal(await w.locator('text=Serwer nie odpowiada').count(), 0);
  await c5.close();
  ok('a page that found no server for a moment comes back by itself');
  assert.deepEqual(errs, []);
  assert.ok(!/uncaught|TypeError/i.test(log), log.slice(-600));
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', (e as Error).stack?.slice(0, 1400), '\n', errs.slice(0, 5), log.slice(-500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  setTimeout(() => process.exit(), 200);
}
