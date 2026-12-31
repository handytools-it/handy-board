// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Roles in the browser: the owner makes a role and gives it, a helper sees only their pages, the owner steps into a space and out, looks at a board of the demo, and hands the server over. Every new screen goes through axe, on a desk and on a phone. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  PW = 'dlugie-haslo-1';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kber-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
    DEMO: 'on',
    OPERATOR_NAME: 'Testowa Pracownia',
    OPERATOR_CONTACT: 'demo@example.com',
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
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const until = async (f: () => Promise<any>, what: string, ms = 10000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 80));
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
const page = async (n: string, phone = false) => {
  const c = await br.newContext({
    viewport: phone ? { width: 390, height: 780 } : { width: 1300, height: 820 },
    locale: 'pl-PL',
    bypassCSP: true,
    hasTouch: phone,
    isMobile: phone,
  });
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  p.on(
    'console',
    (m) => m.type() === 'error' && !/status of 40[0-49]/.test(m.text()) && errs.push(`${n}: ${m.text()}`),
  );
  return p;
};
const req = (p: Page, m: string, u: string, b?: any) =>
  p.evaluate(
    async ([m, u, b]) => {
      const r = await fetch('/api' + u, {
        method: m,
        ...(b ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}),
      });
      return { s: r.status, j: await r.json().catch(() => null) };
    },
    [m, u, b] as const,
  ) as Promise<{ s: number; j: any }>;
const sign = async (p: Page, link: string, name: string, email: string) => {
  await p.goto(link);
  await p.fill('input[autocomplete=name]', name);
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', PW);
  await p.click('.gate button.btn, form button.btn');
  await p.waitForSelector('[aria-label="Ustawienia"]');
};
const login = async (p: Page, email: string) => {
  await p.goto(B + '/');
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', PW);
  await p.click('button.btn:has-text("Zaloguj")');
  await p.waitForSelector('[aria-label="Ustawienia"]');
};
const settings = async (p: Page, tab: string) => {
  if (!(await p.locator('.setnav').count())) await p.click('[aria-label="Ustawienia"]');
  await p.click(`.setnav button:has(span:text-is("${tab}"))`);
};
const nav = (p: Page) => p.locator('.setnav button').allTextContents();
const home = async (p: Page) => {
  await p.goto(B + '/');
  await p.waitForSelector('.sheets:not([aria-busy=true])', { state: 'attached' });
  await p.waitForTimeout(250);
};
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const boss = await page('boss');
  await sign(boss, B + '/setup#setup-token', 'Ewa Szefowa', 'ewa@example.com');
  const invite = async () => B + (await req(boss, 'POST', '/invites', {})).j.path;
  const hela = await page('hela'),
    lena = await page('lena');
  await sign(hela, await invite(), 'Hela Pomaga', 'hela@example.com');
  await sign(lena, await invite(), 'Lena Lider', 'lena@example.com');

  await settings(boss, 'O programie');
  await boss.waitForSelector('.setpg .about h2:has-text("Wersja i licencja")');
  assert.ok(await boss.locator('dialog.set').count(), 'About stays in the window');
  await audit(boss, 'about in settings');
  await shot(boss, '00-o-programie');
  await boss.keyboard.press('Escape');
  await home(boss);
  await settings(boss, 'Role');
  await boss.waitForSelector('.rows li:has-text("Właściciel serwera")');
  await audit(boss, 'roles');
  await shot(boss, '01-role');
  await boss.click('button:has-text("Nowa rola")');
  assert.equal(await boss.locator('button:has-text("Utwórz rolę")').isDisabled(), true);
  await boss.fill('.form.sub input:not([type])', 'Opieka nad zespołami');
  for (const t of ['Zapraszanie osób', 'Konta demo']) await boss.check(`.form.sub .switch:has-text("${t}") input`);
  await audit(boss, 'a new role');
  await shot(boss, '02-nowa-rola');
  await boss.click('button:has-text("Utwórz rolę")');
  await boss.waitForSelector('.rows li:has-text("Opieka nad zespołami")');
  await shot(boss, '03-role-z-wlasna');
  await settings(boss, 'Osoby');
  await boss.click('[aria-label="Więcej: Hela Pomaga"]');
  assert.ok(
    await boss.evaluate(
      () =>
        document.querySelector('.setpg .menu')!.getBoundingClientRect().bottom <=
        document.querySelector('.setpg')!.getBoundingClientRect().bottom,
    ),
    'the whole menu is in view',
  );
  await shot(boss, '04-menu-osoby');
  await boss.click('.mi:has-text("Rola na serwerze")');
  await boss.waitForSelector('dialog[open] [role=radio]:has-text("Pomocnik")');
  await audit(boss, 'giving a role');
  await shot(boss, '05-nadaj-role');
  await boss.click('dialog[open] [role=radio]:has-text("Opieka nad zespołami")');
  await boss.click('dialog[open] .btn:has-text("Zapisz")');
  await boss.waitForSelector('li:has-text("hela@example.com") .tag:has-text("Opieka nad zespołami")');
  await audit(boss, 'people');
  await shot(boss, '06-osoby');
  ok('the owner makes a role of their own and gives it to somebody');

  await home(hela);
  await settings(hela, 'Osoby');
  assert.deepEqual((await nav(hela)).slice(5, 7), ['Osoby', 'Konta demo']);
  assert.ok(!(await nav(hela)).some((x) => ['Role', 'Logowanie', 'Wtyczki', 'Przestrzenie'].includes(x)));
  await hela.waitForSelector('button:has-text("Zrób link")');
  assert.equal(await hela.locator('.setpg h3:has-text("Kto ma konto")').count(), 0);
  await shot(hela, '07-osoby-pomocniczki');
  await home(lena);
  await lena.click('[aria-label="Ustawienia"]');
  await lena.waitForSelector('.setnav');
  assert.ok(!(await lena.locator('.setnav').innerText()).includes('Cały serwer'));
  await req(boss, 'POST', `/users/${(await req(hela, 'GET', '/me')).j.user.id}/role`, { role: 'helper' });
  await home(hela);
  await settings(hela, 'Osoby');
  await hela.waitForSelector('li:has-text("ewa@example.com") .tag:has-text("Właściciel serwera")');
  assert.equal(await hela.locator('li:has-text("ewa@example.com") button').count(), 0, 'nothing to press at the owner');
  assert.equal(await hela.locator('li:has-text("lena@example.com") button').count(), 2);
  await hela.click('[aria-label="Więcej: Lena Lider"]');
  assert.deepEqual(await hela.locator('.menu .mi').allTextContents(), ['Wyloguj wszędzie']);
  await shot(hela, '08-osoby-pomocnika');
  ok('a helper sees only the pages of their role, and nothing to press at the owner');

  // stepping into a space
  await lena.keyboard.press('Escape');
  await lena.click('.chip.new');
  await lena.waitForSelector('text=Właściciel serwera może wejść do przestrzeni');
  await shot(lena, '09-nowa-przestrzen');
  await lena.fill('.dlg input', 'Zespół Leny');
  await lena.click('button:has-text("Utwórz przestrzeń")');
  await lena.waitForSelector('.sphd:has-text("Zespół Leny")');
  const sp = (await req(lena, 'GET', '/spaces')).j[0].id;
  await req(lena, 'POST', '/boards', { title: 'Plany zespołu', space: sp });
  await home(boss);
  assert.ok(!(await boss.locator('.sheets').innerText()).includes('Plany zespołu'));
  await settings(boss, 'Przestrzenie');
  await boss.waitForSelector('.rows li:has-text("Zespół Leny")');
  await audit(boss, 'spaces of the server');
  await shot(boss, '10-przestrzenie');
  await boss.click('.rows li:has-text("Zespół Leny") button:has-text("Wejdź")');
  await boss.waitForSelector('.askb');
  await shot(boss, '11-wejdz');
  await boss.click('.askb .btn:has-text("Wejdź")');
  await boss.waitForSelector('.sphd:has-text("Pomagasz tu jako właściciel serwera")');
  await boss.waitForSelector('.sheets article:has-text("Plany zespołu")');
  await audit(boss, 'inside a space to help');
  await shot(boss, '12-w-przestrzeni');
  await home(lena);
  await lena.click('.sphd button:has-text("Osoby")');
  await lena.waitForSelector('.spd li:has-text("Ewa Szefowa") .tag:has-text("Właściciel serwera")');
  await audit(lena, 'people of a space with the owner');
  await shot(lena, '13-lena-widzi');
  await boss.click('.sphd button:has-text("Wyjdź z przestrzeni")');
  await until(
    async () => !(await boss.locator('.sheets').innerText()).includes('Plany zespołu'),
    'the boards go with the space',
  );
  assert.equal(await boss.locator('.tabs button').count(), 3);
  await home(hela);
  await settings(hela, 'Przestrzenie');
  await hela.waitForSelector('.rows li:has-text("Zespół Leny")');
  assert.equal(await hela.locator('button:has-text("Wejdź")').count(), 0, 'a helper has no such button');
  await shot(hela, '14-przestrzenie-pomocnika');
  await req(lena, 'POST', '/boards', { title: 'Prywatna Leny' });
  const priv = (await req(lena, 'GET', '/boards')).j.find((b: any) => b.title === 'Prywatna Leny').id;
  await req(lena, 'POST', `/boards/${priv}/members`, { email: 'hela@example.com', role: 'edit' });
  await req(hela, 'POST', '/boards', { title: 'Notatki Heli' });
  await req(hela, 'POST', '/spaces', { name: 'Helowo' });
  await home(hela);
  assert.deepEqual(await hela.locator('.tabs button').allTextContents(), [
    'Wszystkie',
    'Moje',
    'Udostępnione mi',
    'Helowo',
  ]);
  await hela.click('.tabs button:has-text("Moje")');
  assert.deepEqual(await hela.locator('.sheets article b').allTextContents(), ['Notatki Heli']);
  await hela.click('.tabs button:has-text("Udostępnione mi")');
  assert.deepEqual(await hela.locator('.sheets article b').allTextContents(), ['Prywatna Leny']);
  await shot(hela, '15-udostepnione');
  ok('the owner steps into a space, its people see them, and they leave again; "Mine" holds only what is mine');

  // the demo
  const guest = await page('guest');
  await guest.goto(B + '/demo');
  await guest.waitForSelector('text=Prowadzący demo może oglądać tablice');
  await guest.click('text=Zaczynam');
  await guest.waitForSelector('.sheets article');
  const gb = (await req(guest, 'GET', '/boards')).j[0];
  await guest.goto(`${B}/b/${gb.id}`);
  await guest.waitForSelector('button.share');
  await req(guest, 'POST', '/boards', { title: 'Pusta gościa' });
  await home(boss);
  await settings(boss, 'Konta demo');
  await boss.click('[aria-label^="Zobacz tablice konta"]');
  await boss.waitForSelector('.demo-b li:has-text("Pusta gościa") .th.none');
  assert.equal(
    await boss.locator('.demo-b li:has-text("Pusta gościa") img').count(),
    0,
    'an empty board shows a blank sheet, not a broken picture',
  );
  await boss.waitForSelector('.demo-b a');
  await boss.waitForTimeout(1200);
  await audit(boss, 'boards of a demo visitor');
  await shot(boss, '16-tablice-demo');
  const [look] = await Promise.all([boss.context().waitForEvent('page'), boss.click(`.demo-b a[href="/b/${gb.id}"]`)]);
  await look.waitForSelector('.board');
  await look.waitForTimeout(1500);
  await shot(look, '17-podglad-demo');
  assert.equal((await req(look, 'GET', '/boards/' + gb.id)).j.role, 'view');
  await guest.click('button.people');
  await until(
    async () => (await guest.locator('.plist').innerText()).includes('Prowadzący demo'),
    'the visitor sees who is looking',
  );
  await shot(guest, '18-gosc-widzi');
  assert.ok(!(await guest.content()).includes('Ewa Szefowa'), 'under the name of the role, not of the person');
  await look.close();
  await guest.goto(B + '/about');
  await guest.waitForSelector('text=Prowadzący może oglądać tablice w demo');
  ok('the owner looks at a board of the demo, only looks, and the visitor sees it and could read about it');

  // on a phone, and in the dark
  const ph = await page('phone', true);
  await login(ph, 'ewa@example.com');
  await ph.click('[aria-label="Ustawienia"]');
  await ph.click('.setnav button:has(span:text-is("Role"))');
  await ph.waitForSelector('.rows li:has-text("Pomocnik")');
  await audit(ph, 'phone, roles');
  await shot(ph, '19-telefon-role');
  await ph.click('button:has-text("Nowa rola")');
  await shot(ph, '20-telefon-nowa-rola');
  await ph.click('.setback');
  await ph.click('.setnav button:has(span:text-is("Osoby"))');
  await ph.waitForSelector('li:has-text("hela@example.com")');
  await audit(ph, 'phone, people');
  await shot(ph, '21-telefon-osoby');
  await ph.click('.setback');
  await ph.click('.setnav button:has(span:text-is("Przestrzenie"))');
  await ph.waitForSelector('button:has-text("Wejdź")');
  await shot(ph, '22-telefon-przestrzenie');
  assert.ok(
    await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'the page is wider than the phone',
  );
  ok('the same on a phone 390 px wide');

  await home(boss);
  await settings(boss, 'Osoby');
  await boss.click('[aria-label="Więcej: Lena Lider"]');
  await boss.click('.mi:has-text("Przekaż serwer")');
  await boss.waitForSelector('text=Cofnąć to może tylko ona');
  assert.equal(await boss.locator('.btn.danger').isDisabled(), true);
  await audit(boss, 'handing the server over');
  await shot(boss, '23-przekaz');
  await boss.fill('dialog[open] .form input:not([type=checkbox])', 'lena@example.com');
  await boss.click('.btn.danger:has-text("Przekaż serwer")');
  await until(async () => (await req(lena, 'GET', '/me')).j.user.owner, 'the new owner');
  await until(async () => (await req(boss, 'GET', '/me')).j.user.owner === false, 'the old owner');
  await boss.waitForTimeout(800);
  assert.equal((await req(boss, 'GET', '/me')).j.user.can.length, 8);
  ok('the server is handed over, with the address typed by hand');
  assert.deepEqual(errs, [], 'errors in the browser');
  console.log('\nRoles work in the browser.');
} catch (e) {
  if (SHOTS)
    for (const [i, c] of br.contexts().entries())
      for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/fail-${i}.png` }).catch(() => null);
  console.error(e);
  console.error(errs.join('\n'));
  console.error(log.slice(-1500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
