// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Spaces in the browser: the administrator makes one, its lead fills it, a new person finds the boards, somebody outside finds nothing. Every new screen also goes through axe, on a desk and on a phone. */
import { choose, chosen, offered, person } from './pick';
import { chromium, type Browser, type Page } from 'playwright';
import { spawn } from 'node:child_process';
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
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbes-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br: Browser = await chromium.launch({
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
    ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 140)}`),
  );
  assert.deepEqual(bad, [], screen);
};
const watch = (p: Page, n: string) => {
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  p.on(
    'console',
    (m) => m.type() === 'error' && !/status of 40[0-49]/.test(m.text()) && errs.push(`${n}: ${m.text()}`),
  );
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
  watch(p, n);
  return p;
};
const get = (p: Page, u: string) =>
  p.evaluate(async (u) => {
    const r = await fetch('/api' + u);
    return { s: r.status, j: await r.json().catch(() => null) };
  }, u) as Promise<{ s: number; j: any }>;
const post = (p: Page, u: string, b: any = {}, m = 'POST') =>
  p.evaluate(
    async ([u, b, m]) => {
      const r = await fetch('/api' + u, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b),
      });
      return { s: r.status, j: await r.json().catch(() => null) };
    },
    [u, b, m] as const,
  ) as Promise<{ s: number; j: any }>;
const join = async (p: Page, link: string, name: string, email: string) => {
  await p.goto(link);
  await p.fill('input[autocomplete=name]', name);
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button:has-text("Utwórz konto")');
  await p.waitForSelector('[aria-label="Ustawienia"]');
};
const home = async (p: Page) => {
  await p.goto(B + '/');
  await p.waitForSelector('.sheets:not([aria-busy=true])', { state: 'attached' });
  await p.waitForTimeout(250);
};
const OWN = ['Wszystkie', 'Moje', 'Udostępnione mi'];
const tabs = (p: Page) => p.locator('.tabs button').allTextContents();
const cards = (p: Page) => p.locator('.sheets article b').allTextContents();
const menu = async (p: Page, title: string, item: string) => {
  await p.locator(`.sheets article:has(b:text-is("${title}")) [aria-label="Opcje"]`).click();
  await p.click(`.mi:text-is("${item}")`);
};
const login = async (p: Page, email: string) => {
  await p.goto(B + '/');
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn:has-text("Zaloguj")');
  await p.waitForSelector('[aria-label="Ustawienia"]');
};
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  // the owner of the server gives Adam the role of an administrator; what the owner can do on top of that is in e2e-roles.ts
  const boss = await page('boss');
  await boss.goto(B + '/setup#setup-token');
  await boss.fill('input[autocomplete=name]', 'Ewa Szefowa');
  await boss.fill('input[type=email]', 'ewa@example.com');
  await boss.fill('input[type=password]', 'dlugie-haslo-1');
  await boss.click('button.btn');
  await boss.waitForSelector('.sheets article');
  const adam = await page('adam');
  await join(adam, B + (await post(boss, '/invites')).j.path, 'Adam Admin', 'adam@example.com');
  await post(boss, `/users/${(await get(boss, '/users')).j.find((u: any) => u.email === 'adam@example.com').id}/role`, {
    role: 'admin',
  });
  await post(adam, '/boards', { title: 'Tablica Adama' });
  await home(adam);
  await adam.waitForSelector('.sheets article');
  assert.deepEqual(await tabs(adam), OWN);
  const invite = async (spaces: string[] = []) => B + (await post(adam, '/invites', { spaces })).j.path;
  const lena = await page('lena'),
    ola = await page('ola');
  await join(lena, await invite(), 'Lena Lider', 'lena@example.com');
  await join(ola, await invite(), 'Ola Obok', 'ola@example.com');
  await home(lena);
  assert.deepEqual(await tabs(lena), OWN);
  assert.deepEqual(await cards(lena), []);
  assert.equal(await lena.locator('.chip.new').count(), 1);
  await lena.click('.tabs button:has-text("Udostępnione mi")');
  await lena.waitForSelector('text=Nikt nie udostępnił Ci jeszcze tablicy.');
  await shot(lena, '00-bez-przestrzeni');
  await lena.click('.tabs button:has-text("Wszystkie")');
  ok('without spaces there are the three tabs that are always here and a way to make a space');

  // the administrator makes a space and names its lead
  await adam.click('[aria-label="Ustawienia"]');
  await adam.click('.setnav button:has-text("Przestrzenie")');
  await adam.waitForSelector('text=Nie ma jeszcze żadnej przestrzeni');
  await audit(adam, 'settings, no spaces');
  await shot(adam, '01-ustawienia-pusto');
  await adam.click('.setpg button:has-text("Nowa przestrzeń")');
  assert.equal(await adam.locator('button:has-text("Utwórz przestrzeń")').isDisabled(), true);
  await adam.fill('.form.sub input', 'Dział Agile');
  await person(adam, '.form.sub', 'len', 'Lena Lider');
  await audit(adam, 'new space');
  await shot(adam, '02-nowa-przestrzen');
  await adam.click('button:has-text("Utwórz przestrzeń")');
  await adam.waitForSelector('.rows li:has-text("Dział Agile")');
  assert.match(
    await adam.locator('.rows li:has-text("Dział Agile") small').innerText(),
    /Osoby: 1, tablice: 0, opiekun: Lena Lider/,
  );
  await adam.click('.setpg button:has-text("Nowa przestrzeń")');
  await adam.fill('.form.sub input', 'dział agile');
  await person(adam, '.form.sub', 'ola@', 'Ola Obok');
  await adam.click('button:has-text("Utwórz przestrzeń")');
  await adam.waitForSelector('.err:has-text("Jest już przestrzeń o tej nazwie")');
  await adam.click('.form.sub button:has-text("Anuluj")');
  await audit(adam, 'settings, one space');
  await shot(adam, '03-ustawienia-przestrzenie');
  const A = (await get(adam, '/spaces?all')).j[0].id as string;
  ok('the administrator makes a space with a lead, and a second one with the same name is refused');

  // the lead: a tab of the space, its first board, the people
  await home(lena);
  assert.deepEqual(await tabs(lena), [...OWN, 'Dział Agile']);
  await lena.click('.tabs button:has-text("Dział Agile")');
  await lena.waitForSelector('.sphd');
  await lena.waitForSelector('text=W tej przestrzeni nie ma jeszcze tablic');
  await audit(lena, 'home, empty space');
  await shot(lena, '04-przestrzen-pusta');
  await lena.click('button:has-text("Nowa tablica")');
  await lena.waitForURL(/\/b\//);
  await lena.waitForSelector('.board');
  const s1 = lena.url().split('/b/')[1];
  await post(lena, `/boards/${s1}`, { title: 'Retro działu' }, 'PATCH');
  await home(lena);
  assert.equal(await lena.locator('.tabs button.on').innerText(), 'Dział Agile', 'the tab is remembered');
  assert.deepEqual(await cards(lena), ['Retro działu']);
  assert.equal((await get(lena, '/boards')).j.find((b: any) => b.id === s1).space, A);
  await lena.click('.sphd button:has-text("Osoby (1)")');
  await lena.waitForSelector('.spd .ppl li');
  await lena.fill('.spd .pp input', 'ol');
  await lena.waitForSelector('.float:has-text("Nie znaleziono")');
  /* a lead who has nothing to do with Ola learns no name */ await lena.fill('.spd .pp input', 'nikt@example.com');
  await lena.waitForSelector('.float:has-text("Nikt nie ma tu konta")');
  assert.equal(await lena.locator('.float button').count(), 0, 'only those who may invite are offered it');
  await lena.keyboard.press('Enter');
  await lena.fill('.spd .pp input', 'ola@example.com');
  await lena.waitForSelector('.float .fo:has-text("ola@example.com")');
  await lena.keyboard.press('Enter');
  await shot(lena, '05-osoby-dodawanie');
  await lena.click('.addp .btn:has-text("Dodaj")');
  await lena.waitForSelector('.err:has-text("Nie ma konta z adresem: nikt@example.com")');
  await lena.waitForSelector('.spd .ppl li:has-text("Ola Obok")');
  assert.deepEqual(await lena.locator('.spd .pc.bad').allInnerTexts(), ['nikt@example.com']);
  await lena.click('.spd .pc.bad button');
  await audit(lena, 'people of a space, lead');
  await shot(lena, '06-osoby-opiekun');
  assert.ok(await lena.locator('.spd .ppl li:has-text("ola@example.com")').count(), 'a lead sees addresses');
  assert.equal((await lena.locator('.spd .ppl li:has-text("Lena Lider") .sel').innerText()).trim(), 'Opiekun');
  await lena.keyboard.press('Escape');
  await lena.waitForSelector('.sphd button:has-text("Osoby (2)")');
  ok('the lead finds the space as a tab, makes its first board there and adds a person by address');

  // somebody who was just added, and somebody new with an invitation
  await home(ola);
  assert.deepEqual(await tabs(ola), [...OWN, 'Dział Agile']);
  assert.ok((await cards(ola)).includes('Retro działu'));
  assert.match(await ola.locator('.sheets article:has(b:text-is("Retro działu")) small').innerText(), /Dział Agile/);
  await ola.click('.tabs button:has-text("Moje")');
  assert.ok(!(await cards(ola)).includes('Retro działu'));
  const marek = await page('marek');
  await join(marek, await invite([A]), 'Marek Nowy', 'marek@example.com');
  await marek.waitForSelector('.tabs button:has-text("Dział Agile")');
  assert.deepEqual(await tabs(marek), [...OWN, 'Dział Agile']);
  await until(async () => (await cards(marek)).includes('Retro działu'), 'the board of the space on the first screen');
  await shot(marek, '07-nowa-osoba');
  await marek.click('.sheets article:has(b:text-is("Retro działu")) a');
  await marek.waitForSelector('.board');
  await marek.waitForSelector('.rail');
  await marek.waitForSelector('button.share');
  /* only somebody who edits has it */ assert.equal((await get(marek, '/boards/' + s1)).j.role, 'edit');
  ok(
    'a person added by the lead, and a new one with an invitation, see the boards of the space on their first screen and can edit',
  );

  // a private board goes into the space
  const own = 'Szkic Marka';
  await post(marek, '/boards', { title: own });
  await home(marek);
  await marek.click('.tabs button:has-text("Moje")');
  assert.deepEqual(await cards(marek), [own]);
  await menu(marek, own, 'Przenieś do…');
  await marek.waitForSelector('.levels button.on:has-text("Dział Agile")');
  assert.equal(await marek.locator('.levels button:has-text("Tylko moja")').count(), 0);
  await choose(marek, '.dlg .sel > button', 'comment');
  await audit(marek, 'move dialog');
  await shot(marek, '08-przenies');
  await marek.click('button.btn:has-text("Przenieś")');
  await marek.waitForSelector('text=Tablica jest w przestrzeni');
  await until(async () => !(await cards(marek)).includes(own), 'the board left "Mine"');
  await marek.click('.tabs button:has-text("Dział Agile")');
  await until(async () => (await cards(marek)).includes(own), 'the board is in the space');
  const moved = (await get(marek, '/boards')).j.find((b: any) => b.title === own);
  assert.deepEqual([moved.role, moved.space, moved.mine], ['owner', A, 0]);
  assert.equal((await get(ola, '/boards')).j.find((b: any) => b.id === moved.id).role, 'comment');
  await marek.locator(`.sheets article:has(b:text-is("${own}")) [aria-label="Opcje"]`).click();
  await marek.waitForSelector('.mi:has-text("Zrób kopię")');
  assert.equal(
    await marek.locator('.mi:text-is("Przenieś do…")').count(),
    0,
    'somebody who is not a lead got "Move to" on a board of the space',
  );
  await marek.keyboard.press('Escape');
  ok('the owner moves a private board into the space and chooses what its people may do; taking it out is not offered');

  // sharing a board of a space
  await lena.goto(`${B}/b/${moved.id}`);
  await lena.waitForSelector('.board');
  await lena.click('button.share');
  await lena.waitForSelector('.sprow');
  assert.match(await lena.locator('.sprow').innerText(), /Przestrzeń: Dział Agile/);
  assert.equal(await chosen(lena, '.sprow .sel > button'), 'comment');
  assert.equal(await lena.locator('text=Właściciel').count(), 0, 'no person owns a board of a space');
  const row = lena.locator('.plain li:has-text("Marek Nowy")');
  assert.equal(await chosen(row, '.sel > button'), 'owner');
  assert.ok(
    (await row.locator('span').first().boundingBox())!.width > 150,
    'the name has room next to the choice of rights',
  );
  assert.deepEqual(await offered(row, '.sel > button'), ['Podgląd', 'Komentowanie', 'Edycja', 'Zarządza']);
  await audit(lena, 'share, board of a space');
  await shot(lena, '09-udostepnij');
  await choose(lena, '.sprow .sel > button', 'edit');
  await until(
    async () => (await get(ola, '/boards')).j.find((b: any) => b.id === moved.id).role === 'edit',
    'people of the space edit',
  );
  await choose(row, '.sel > button', 'edit');
  await until(
    async () => (await get(marek, '/boards')).j.find((b: any) => b.id === moved.id).role === 'edit',
    'the right to manage is taken back',
  );
  await lena.keyboard.press('Escape');
  await ola.goto(`${B}/b/${moved.id}`);
  await ola.waitForSelector('.board');
  await ola.click('button.share');
  await ola.waitForSelector('.sprow');
  assert.equal(await ola.locator('.sprow .sel').count(), 0);
  assert.ok(
    !(await ola.locator('[role=dialog], dialog').first().innerText()).includes('@example.com'),
    'a plain person of the space sees no addresses',
  );
  await shot(ola, '10-udostepnij-zwykla-osoba');
  await ola.keyboard.press('Escape');
  ok('"Share" on a board of a space: the space as a row, what its people may do, "Manages" instead of an owner');

  // somebody outside
  const olek = await page('olek');
  await join(olek, await invite(), 'Olek Obcy', 'olek@example.com');
  await home(olek);
  assert.deepEqual(await tabs(olek), OWN);
  assert.ok(!(await cards(olek)).includes('Retro działu'));
  assert.deepEqual((await get(olek, '/spaces')).j, []);
  assert.equal((await get(olek, '/spaces/' + A)).s, 404);
  await olek.goto(`${B}/b/${s1}`);
  await olek.waitForSelector('text=Nie masz dostępu do tej tablicy');
  await shot(olek, '11-obcy');
  await olek.goto(B + '/');
  await olek.click('[aria-label="Ustawienia"]');
  await olek.waitForSelector('.setnav');
  assert.equal(await olek.locator('.setnav button:has-text("Przestrzenie")').count(), 0);
  assert.ok(!(await olek.locator('body').innerText()).includes('Agile'));
  ok('somebody outside sees no tab, no board and no word about the space');

  // the administrator looks at the space from outside
  await adam.goto(B + '/');
  await adam.waitForSelector('.sheets article');
  assert.deepEqual(await tabs(adam), OWN);
  assert.ok(!(await cards(adam)).includes('Retro działu'));
  await adam.goto(`${B}/b/${s1}`);
  await adam.waitForSelector('text=Nie masz dostępu do tej tablicy');
  await adam.goto(B + '/');
  await adam.click('[aria-label="Ustawienia"]');
  await adam.click('.setnav button:has-text("Przestrzenie")');
  assert.match(await adam.locator('.rows li:has-text("Dział Agile") small').innerText(), /Osoby: 3, tablice: 2/);
  await adam.click('.rows li:has-text("Dział Agile") button:has-text("Osoby")');
  await adam.waitForSelector('.spd .ppl li');
  await adam.waitForSelector('text=Nie jesteś w tej przestrzeni');
  assert.equal(await adam.locator('.spd button:has-text("Opuść przestrzeń")').count(), 0);
  await audit(adam, 'people of a space, administrator');
  await shot(adam, '12-osoby-administrator');
  await adam.fill('.spd .pp input', 'adam@example.com');
  await adam.click('.addp .btn:has-text("Dodaj")');
  await adam.waitForSelector('.err:has-text("Nie możesz dodać siebie")');
  await adam.click('.spd .pc button');
  await adam.fill('.spd .pp input', 'nowa@example.com');
  await adam.waitForSelector('.float button:has-text("Skopiuj link z zaproszeniem")');
  await shot(adam, '12b-zapros');
  await adam.fill('.spd .pp input', '');
  await adam.click('.phd');
  await choose(adam, '.spd [aria-label^="Rola: Ola Obok"]', 'lead');
  await adam.click('.askb .btn:has-text("Zrób opiekunem")');
  await adam.waitForSelector('.spd .ppl li:has-text("Ola Obok") [data-value=lead]');
  await adam.keyboard.press('Escape');
  await adam.waitForSelector('.rows li:has-text("Dział Agile") small:has-text("Ola Obok")');
  await adam.click('[aria-label="Usuń przestrzeń: Dział Agile"]');
  await adam.waitForSelector('text=Co zrobić z tablicami tej przestrzeni? Jest ich 2.');
  assert.equal(await adam.locator('.btn.danger').isDisabled(), true);
  await adam.click('.levels button:has-text("Oddaj jednej osobie")');
  await adam.click('.levels ~ .fld .pp input');
  await adam.waitForSelector('.float .fo:has-text("Lena Lider")');
  assert.ok(
    !(await adam.locator('.float .fo').allInnerTexts()).some((x) => x.includes('(Ty)')),
    'the administrator cannot give the boards to themself past the lead',
  );
  await audit(adam, 'closing a space, administrator');
  await shot(adam, '13-usun-przestrzen');
  await adam.keyboard.press('Escape');
  await adam.click('.dlg button:has-text("Anuluj")');
  assert.equal((await get(adam, '/spaces?all')).j.length, 1);
  const spare = (await post(adam, '/spaces', { name: 'Na chwilę', leads: [] })).j.id;
  assert.ok(spare);
  await adam.click('.setnav button:has-text("Osoby")');
  await adam.click('.setnav button:has-text("Przestrzenie")');
  await adam.click('[aria-label="Usuń przestrzeń: Na chwilę"]');
  await adam.waitForSelector('text=Osoby stracą tę przestrzeń');
  await shot(adam, '13b-usun-pusta');
  await adam.click('.btn.danger:has-text("Usuń przestrzeń")');
  await until(async () => (await get(adam, '/spaces?all')).j.length === 1, 'the empty space is gone');
  await adam.waitForSelector('.rows li:has-text("Na chwilę")', { state: 'detached' });
  await adam.click('.setnav button:has-text("Osoby")');
  await adam.waitForSelector('.rows li:has-text("Marek Nowy")');
  assert.match(
    await adam.locator('.rows li:has-text("Marek Nowy") small').first().innerText(),
    /przestrzenie: Dział Agile/,
  );
  await shot(adam, '14-osoby-serwera');
  ok(
    'the administrator sees who is in the space and how many boards it has, names a lead, cannot step in or open a board, and has to say where the boards go',
  );

  // an invitation with a space, from the screen
  await adam.click('.acts button:has-text("Zrób link")');
  await adam.waitForSelector('text=Od razu dodaj do przestrzeni');
  await adam.check('.fld .switch:has-text("Dział Agile") input');
  await audit(adam, 'invitation with a space');
  await shot(adam, '15-zaproszenie');
  await adam.fill('.form.sub textarea', 'Iza');
  await adam.click('.form.sub button.btn:has-text("Zrób link")');
  await adam.waitForSelector('.mono');
  const link = await adam.locator('.mono').first().innerText();
  await adam.click('button:has-text("Gotowe")');
  await adam.waitForSelector('text=przestrzenie: Dział Agile, ');
  await adam.waitForSelector('.rows li:has-text("czeka na użycie") b:text-is("Iza")');
  await shot(adam, '15b-lista');
  const iza = await page('iza');
  await join(iza, link, 'Iza Zaproszona', 'iza@example.com');
  await post(iza, '/boards', { title: 'Tablica Izy' });
  await iza.waitForSelector('.tabs button:has-text("Dział Agile")');
  await until(
    async () => (await cards(iza)).includes('Retro działu'),
    'the boards of the space for the invited person',
  );
  ok('an invitation made on the screen puts the new person straight into the space');

  // the lead takes a person out while their board is open; a person leaves on their own
  await marek.goto(`${B}/b/${s1}`);
  await marek.waitForSelector('.board');
  await marek.waitForSelector('button.share');
  await marek.waitForTimeout(600);
  await home(lena);
  await lena.click('.sphd button:has-text("Osoby")');
  await lena.click('.spd [aria-label^="Rola: Marek Nowy"]');
  await shot(lena, '16-osoby-rola');
  await lena.keyboard.press('Escape');
  assert.ok(await lena.locator('.spd').count(), 'Escape closes only the list');
  await lena.click('.spd [aria-label="Usuń z przestrzeni: Marek Nowy"]');
  await lena.waitForSelector('.askb');
  await shot(lena, '17-usun-osobe');
  await lena.click('.askb .btn:has-text("Usuń z przestrzeni")');
  await until(
    async () => !(await lena.locator('.spd .ppl li:has-text("Marek Nowy")').count()),
    'the person is off the list',
  );
  await marek.waitForSelector('.cover:has-text("Nie masz już dostępu do tej tablicy")');
  await shot(marek, '18-po-usunieciu');
  await home(marek);
  assert.deepEqual(await tabs(marek), OWN);
  assert.ok(!(await cards(marek)).includes('Retro działu'));
  assert.ok(!(await cards(marek)).includes(own), 'the board they brought stays in the space');
  await lena.keyboard.press('Escape');
  await until(async () => (await cards(lena)).includes(own), 'the board stays for the space');
  await home(iza);
  await iza.click('.tabs button:has-text("Dział Agile")');
  await iza.click('.sphd button:has-text("Osoby")');
  await iza.waitForSelector('.spd .ppl li');
  assert.equal(await iza.locator('.spd .pp').count(), 0);
  assert.ok(!(await iza.locator('.spd').innerText()).includes('@example.com'));
  await audit(iza, 'people of a space, plain person');
  await shot(iza, '19-osoby-zwykla-osoba');
  await iza.click('.spd button:has-text("Opuść przestrzeń")');
  await iza.click('.askb .btn:has-text("Opuść przestrzeń")');
  await until(async () => (await tabs(iza)).length === 3, 'the tab goes with the space');
  assert.ok(!(await cards(iza)).includes('Retro działu'));
  assert.deepEqual(await cards(iza), ['Tablica Izy'], 'their own board is still there');
  await lena.click('.sphd button:has-text("Osoby")');
  await choose(lena, '.spd [aria-label^="Rola: Ola Obok"]', 'member');
  await until(async () => (await chosen(lena, '.spd [aria-label^="Rola: Ola Obok"]')) === 'member', 'one lead again');
  assert.equal(
    await lena.locator('.spd button:has-text("Opuść przestrzeń")').count(),
    0,
    'the only lead is not offered to leave',
  );
  assert.equal(await lena.locator('.spd button:has-text("Usuń przestrzeń")').count(), 1);
  await lena.keyboard.press('Escape');
  ok('a person taken out loses the open board at once; a person can leave on their own; the only lead cannot');

  // the lead takes a board out of the space, and the trash
  await home(lena);
  await menu(lena, own, 'Przenieś do…');
  await lena.waitForSelector('.levels');
  await lena.click('.levels button:has-text("Tylko moja")');
  await lena.waitForSelector('text=Osoby z przestrzeni stracą dostęp');
  await shot(lena, '20-wyjmij');
  await lena.click('button.btn:has-text("Przenieś")');
  await lena.waitForSelector('text=Tablica jest tylko Twoja');
  await until(async () => !(await cards(lena)).includes(own), 'the board left the space');
  assert.equal(
    (await get(ola, '/boards')).j.some((b: any) => b.title === own),
    false,
  );
  await menu(lena, 'Retro działu', 'Przenieś do kosza');
  await until(async () => !(await cards(lena)).includes('Retro działu'), 'in the trash');
  assert.ok(!(await get(ola, '/boards')).j.some((b: any) => b.id === s1));
  await lena.click('button:has-text("Kosz")');
  await lena.waitForSelector('text=Retro działu');
  ok('a lead takes a board out of the space and puts a board of the space into the trash');

  // on a phone
  const ph = await page('phone', true);
  await login(ph, 'lena@example.com');
  await home(ph);
  assert.deepEqual(await tabs(ph), [...OWN, 'Dział Agile']);
  await ph.click('.tabs button:has-text("Dział Agile")');
  await ph.waitForSelector('.sphd');
  await audit(ph, 'phone, home');
  await shot(ph, '21-telefon-lista');
  assert.ok(
    await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'the page is wider than the phone',
  );
  await ph.click('.sphd button:has-text("Osoby")');
  await ph.waitForSelector('.spd .ppl li');
  await audit(ph, 'phone, people');
  await shot(ph, '22-telefon-osoby');
  await ph.fill('.spd .pp input', 'ktoś');
  await ph.waitForSelector('.float');
  await shot(ph, '23-telefon-dodawanie');
  await ph.keyboard.press('Escape');
  await ph.keyboard.press('Escape');
  if (await ph.locator('.spd').count()) await ph.keyboard.press('Escape');
  const mine = 'Notatki Leny';
  await post(ph, '/boards', { title: mine });
  await home(ph);
  await ph.click('.tabs button:has-text("Moje")');
  await menu(ph, mine, 'Przenieś do…');
  await ph.waitForSelector('.levels');
  await audit(ph, 'phone, move');
  await shot(ph, '24-telefon-przenies');
  await ph.click('button.btn:has-text("Przenieś")');
  await ph.waitForSelector('text=Tablica jest w przestrzeni');
  const pb = (await get(ph, '/boards')).j.find((b: any) => b.title === mine).id;
  await ph.goto(`${B}/b/${pb}`);
  await ph.waitForSelector('.board');
  await post(ph, `/boards/${pb}/members`, { email: 'olek@example.com', role: 'comment' });
  await ph.click('[aria-label="Menu tablicy"]');
  await ph.click('.mi:has-text("Udostępnij")');
  await ph.waitForSelector('.sprow');
  await audit(ph, 'phone, share');
  await shot(ph, '25-telefon-udostepnij');
  await ph.keyboard.press('Escape');
  const pa = await page('phone-admin', true);
  await login(pa, 'adam@example.com');
  await pa.click('[aria-label="Ustawienia"]');
  await pa.click('button:has-text("Przestrzenie")');
  await pa.waitForSelector('.rows li:has-text("Dział Agile")');
  await audit(pa, 'phone, settings');
  await shot(pa, '26-telefon-ustawienia');
  ok('the same on a phone 390 px wide');

  // a space of one's own: anybody makes it, the others are told, and at the end its boards go where the person says
  const wait = (p: Page, t: string) => p.waitForSelector(`text=${t}`);
  await home(olek);
  await olek.click('.chip.new');
  await wait(olek, 'Będziesz jej opiekunem');
  await olek.fill('.dlg input', 'Klub Olka');
  for (const m of ['nikt@example.com', 'iza@example.com']) {
    await olek.fill('.dlg .pp input', m);
    await olek.waitForSelector(m[0] === 'i' ? '.float .fo' : '.float .fn');
    await olek.keyboard.press('Enter');
  }
  await audit(olek, "a new space of one's own");
  await shot(olek, '30-nowa-przestrzen');
  await olek.click('button:has-text("Utwórz przestrzeń")');
  await olek.waitForSelector('.err:has-text("Nie ma konta z adresem: nikt@example.com")');
  await olek.waitForSelector('.spd .ppl li:has-text("Iza Zaproszona")');
  await shot(olek, '31-zly-adres');
  await olek.keyboard.press('Escape');
  assert.equal(await olek.locator('.tabs button.on').innerText(), 'Klub Olka');
  const C = (await get(olek, '/spaces')).j[0].id as string;
  await post(olek, '/boards', { title: 'Plan klubu', space: C });
  await home(iza);
  await iza.waitForSelector('.sphd:has-text("Masz nową przestrzeń: Klub Olka.")');
  await wait(iza, 'Zaprasza: Olek Obcy.');
  await audit(iza, 'told about a new space');
  await shot(iza, '32-zaproszenie');
  await iza.click('.sphd button:has-text("Zobacz")');
  await until(async () => (await cards(iza)).includes('Plan klubu'), 'the board of the new space');
  await home(iza);
  assert.equal(await iza.locator('text=Masz nową przestrzeń').count(), 0, 'told once');
  for (let i = 1; i < 8; i++) await post(olek, '/spaces', { name: `Projekt numer ${i}` });
  await home(olek);
  await olek.waitForSelector('.chip:has-text("Więcej (3)")');
  assert.equal((await tabs(olek)).length, 8, 'all, mine, shared with me and five spaces');
  await olek.click('.chip:has-text("Więcej (3)")');
  await shot(olek, '33-wiecej');
  await olek.click('.menu .mi:has-text("Projekt numer 7")');
  await until(
    async () => (await olek.locator('.tabs button.on').innerText()) === 'Projekt numer 7',
    'a space from under "More" is shown in the row',
  );
  await audit(olek, 'many spaces');
  await olek.click('.tabs button:has-text("Klub Olka")');
  await olek.click('.sphd button:has-text("Osoby")');
  await olek.click('.spd button:has-text("Usuń przestrzeń")');
  await wait(olek, 'Co zrobić z tablicami tej przestrzeni? Jest ich 1.');
  assert.equal(await olek.locator('.btn.danger').isDisabled(), true, 'no space is chosen for the person');
  await shot(olek, '34-usun-inna');
  await olek.click('.levels button:has-text("Przenieś do nowej")');
  await olek.fill('.levels ~ label input', 'Klub nowy');
  await wait(olek, 'będziesz w niej tylko Ty');
  await audit(olek, 'closing a space');
  await shot(olek, '35-usun-nowa');
  await olek.click('.btn.danger');
  await wait(olek, 'Tablice przeniesione');
  await home(olek);
  const after = (await get(olek, '/spaces')).j;
  assert.ok(!after.some((x: any) => x.id === C));
  const N = after.find((x: any) => x.name === 'Klub nowy');
  assert.deepEqual([N.people, N.boards, N.lead], [1, 1, true]);
  assert.ok(!(await get(iza, '/boards')).j.some((b: any) => b.title === 'Plan klubu'), 'nobody comes along');
  const po = await page('phone-olek', true);
  await login(po, 'olek@example.com');
  await home(po);
  await audit(po, 'phone, many spaces');
  await shot(po, '36-telefon-lista');
  assert.ok(
    await po.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'the page is wider than the phone',
  );
  await po.click('.chip.new');
  await po.waitForSelector('.dlg .pp');
  await shot(po, '37-telefon-nowa');
  await po.keyboard.press('Escape');
  ok('anybody makes a space, the people in it are told once, and its boards move to a new one when it is deleted');

  // a space deleted in Settings is gone from the list under that window at once; and what somebody else deletes goes when one looks at the page again
  const bossList = async () => {
    await home(boss);
    return tabs(boss);
  };
  const X = (await post(boss, '/spaces', { name: 'Do kasacji' })).j.id;
  const xb = (await post(boss, '/boards', { title: 'Tablica do kasacji', space: X })).j.id;
  assert.ok(xb);
  assert.ok((await bossList()).includes('Do kasacji'));
  await boss.click('.tabs button:has-text("Do kasacji")');
  await until(async () => (await cards(boss)).includes('Tablica do kasacji'), 'its board');
  await boss.click('[aria-label="Ustawienia"]');
  await boss.click('.setnav button:has-text("Przestrzenie")');
  await boss.click('[aria-label="Usuń przestrzeń: Do kasacji"]');
  await boss.click('.levels button:has-text("Oddaj jednej osobie")');
  await person(boss, '.levels ~ .fld', 'ewa', 'Ewa Szefowa');
  await shot(boss, '40-osoba');
  await boss.click('.btn.danger');
  await until(
    async () => !(await boss.locator('.tabs').allInnerTexts()).join().includes('Do kasacji'),
    'the tab goes without loading the page again',
  );
  assert.equal(await boss.locator('.sphd:has-text("Do kasacji")').count(), 0);
  await boss.keyboard.press('Escape');
  const Y = (await post(boss, '/spaces', { name: 'Znika z daleka' })).j.id;
  await boss.evaluate(() => dispatchEvent(new Event('focus')));
  await boss.waitForSelector('.tabs button:has-text("Znika z daleka")');
  await post(adam, `/spaces/${Y}`, undefined, 'DELETE');
  await boss.evaluate(() => dispatchEvent(new Event('focus')));
  await boss.waitForSelector('.tabs button:has-text("Znika z daleka")', { state: 'detached' });
  ok('a deleted space leaves the list of boards at once, also under the open settings');

  // the address of a board of a space, in English
  const en = await br.newContext({ viewport: { width: 1300, height: 820 }, locale: 'en-GB' });
  const pe = await en.newPage();
  watch(pe, 'en');
  await pe.goto(B + '/');
  await pe.fill('input[type=email]', 'ola@example.com');
  await pe.fill('input[type=password]', 'dlugie-haslo-1');
  await pe.click('button.btn:has-text("Sign in")');
  await pe.waitForSelector('.tabs button:has-text("Dział Agile")');
  assert.deepEqual(await tabs(pe), ['All', 'Mine', 'Shared with me', 'Dział Agile']);
  await pe.click('.tabs button:has-text("Dział Agile")');
  await pe.click('.sphd button:has-text("People")');
  await pe.waitForSelector('.spd .ppl li');
  await shot(pe, '27-english');
  ok('the same screens in English');
  assert.deepEqual(errs, [], 'errors in the browser');
  console.log('\nSpaces work in the browser.');
} catch (e) {
  if (SHOTS)
    for (const [i, c] of br.contexts().entries())
      for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/fail-${i}.png` }).catch(() => null);
  console.error(e);
  console.error(errs.join('\n'));
  console.error(log.slice(-2000));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
