// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A question in the browser, with a host and two guests, one of them on a phone: all three kinds from inserting to the result, answering on the card, in the window and by keyboard, covering, duplicating, changing after the result, the picture of the board. SHOTS=folder keeps pictures of every state. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { outline } from '../src/shared/outline';
import { readAll, readMeta } from '../src/shared/ops';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  PW = 'dlugie-haslo-1',
  dir = mkdtempSync(path.join(tmpdir(), 'kbae-'));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: dir,
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [];
const ok = (s: string) => console.log('  ok  ' + s);
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const page = async (o: { phone?: boolean; en?: boolean; dark?: boolean; w?: number } = {}) => {
  const c = await br.newContext({
    locale: o.en ? 'en-US' : 'pl-PL',
    viewport: o.phone ? { width: o.w ?? 390, height: 760 } : { width: 1280, height: 860 },
    hasTouch: !!o.phone,
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  if (o.dark) await c.addInitScript(() => localStorage.setItem('kb-look', JSON.stringify({ id: 'dark' })));
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  return p;
};
const post = async (u: string, b: any, ck = '') => {
  const r = await fetch(B + '/api' + u, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ck },
    body: JSON.stringify(b),
  });
  return {
    s: r.status,
    j: (await r.json().catch(() => null)) as any,
    ck: r.headers
      .getSetCookie()
      .map((x) => x.split(';')[0])
      .join('; '),
  };
};
const get = async (u: string, ck: string) => {
  const r = await fetch(B + '/api' + u, { headers: { cookie: ck } });
  return { s: r.status, t: await r.text(), b: r };
};
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const own = (await post('/setup', { token: 'setup-token', name: 'Ola', email: 'ola@example.com', password: PW })).ck;
  assert.ok(own);
  const id = (await post('/boards', { title: 'Warsztat' }, own)).j.id;
  await post(`/boards/${id}/links`, { role: 'comment', on: true }, own);
  const key = ((await (await fetch(`${B}/api/boards/${id}/share`, { headers: { cookie: own } })).json()) as any)
    .links[0].token;
  /** The board as the server has it, read over a live connection of the owner, in the words of the Markdown export. */
  const live = new Y.Doc(),
    ws = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: own } });
  ws.binaryType = 'arraybuffer';
  ws.on('message', (m: ArrayBuffer) => {
    const d = dec.createDecoder(new Uint8Array(m));
    if (dec.readVarUint(d) === 0) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.readSyncMessage(d, e, live, 'net');
      if (enc.length(e) > 1) ws.send(enc.toUint8Array(e));
    }
  });
  await new Promise<void>((r) =>
    ws.on('open', () => {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeSyncStep1(e, live);
      ws.send(enc.toUint8Array(e));
      r();
    }),
  );
  const md = async () => {
    const els = readAll(live);
    return outline(readMeta(live), els, (i) => els.get(i), { ids: false });
  };
  const until = async (f: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 80; i++) {
      if (await f()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('never: ' + what + '\n' + (await md()));
  };
  const said = (re: RegExp) => until(async () => re.test(await md()), String(re));
  const host = async (o: Parameters<typeof page>[0] = {}, board = id) => {
    const p = await page(o);
    await p
      .context()
      .addCookies(
        own.split('; ').map((x) => ({ name: x.slice(0, x.indexOf('=')), value: x.slice(x.indexOf('=') + 1), url: B })),
      );
    await p.goto(`${B}/b/${board}`);
    await p.waitForSelector('.rail');
    await p.waitForTimeout(400);
    return p;
  };
  const guest = async (name: string, o: Parameters<typeof page>[0] = {}, board = id, k = key) => {
    const g = await page(o);
    await g.goto(`${B}/b/${board}#k=${k}`);
    await g.fill('.gate form label:nth-of-type(1) input', name);
    await g.click('.gate form .btn');
    await g.waitForSelector('main.stage canvas');
    await g.waitForTimeout(500);
    return g;
  };
  /** Inserts a question of a kind at a place on the screen and leaves its window open. */
  const insert = async (p: Page, kind: string, x: number, y: number) => {
    await p.click('button.rt.plus');
    await p.click('.opts.ins .mi:has-text("Pytanie")');
    await p.click(`.opts .seg.icons button:has-text("${kind}")`);
    await p.mouse.click(x, y);
    await p.waitForSelector('dialog .askform');
  };
  const save = async (p: Page) => {
    await p.click('dialog .askform footer .btn');
    await p.waitForSelector('dialog .askform', { state: 'detached' });
  };

  // the host writes a quiz: kind, text, options, one more, the right one, the order
  const p = await host();
  await p.click('button.rt.plus');
  assert.ok(await p.isVisible('.opts.ins .mi:has-text("Pytanie")'), 'under Insert');
  await p.keyboard.press('Escape');
  await insert(p, 'Wybór', 420, 330);
  await p.fill('.askform textarea', 'Stolica Polski?');
  await p.fill('.askrow >> nth=0 >> input:not([type=checkbox])', 'Warszawa');
  await p.fill('.askrow >> nth=1 >> input:not([type=checkbox])', 'Kraków');
  await p.click('.askrows > .lk');
  await p.fill('.askrow >> nth=2 >> input:not([type=checkbox])', 'Gdańsk');
  await p.check('.askrow >> nth=0 >> input[type=checkbox]');
  await p.click('.askrow >> nth=0 >> [aria-label="Odpowiedź 1 niżej"]');
  assert.equal(await p.inputValue('.askrow >> nth=1 >> input:not([type=checkbox])'), 'Warszawa');
  assert.ok(await p.isChecked('.askrow >> nth=1 >> input[type=checkbox]'), 'the mark moves with its option');
  assert.equal(await p.locator('dialog select').count(), 0);
  await shot(p, '01-editor-choice');
  await save(p);
  await said(/question \(choice, not open yet\): Stolica Polski\?\n\s+- Kraków\n\s+- Warszawa\n\s+- Gdańsk/);
  const file = JSON.parse((await get(`/boards/${id}/export/json`, own)).t),
    Q = file.els.find((e: any) => e.t === 'ask').id;
  assert.deepEqual(file.askRight, { [Q]: ['Warszawa'] });
  assert.ok(!JSON.stringify(file.els).includes('right'));
  ok('a quiz is written in the window: options added, moved, the right one ticked; the mark is not on the board');
  await p.keyboard.press('Escape');
  await shot(p, '02-choice-closed');

  // two guests come; before the start there is nothing to answer
  const g1 = await guest('Jan'),
    g2 = await guest('Ewa', { phone: true });
  assert.equal(await g1.locator('.askbar, .askopt, .askgo').count(), 0);
  assert.equal(await g1.locator('.askrun').count(), 0, 'guests do not run it');
  await shot(g2, '03-phone-closed');
  await p.click('.askrun:has-text("Zacznij")');
  await g1.waitForSelector('.askbar');
  await g2.waitForSelector('.askbar');
  assert.match(await g1.innerText('.askbar'), /Pytanie\s*Stolica Polski\?/);
  assert.match(await g1.innerText('.sr[aria-live]'), /Pytanie jest otwarte: Stolica Polski\?/);
  await p.waitForSelector('.askrun:has-text("Pokaż wynik")');
  assert.equal(await p.locator('.askbar').count(), 0, 'not for who started it');
  await shot(p, '04-choice-open-host');
  await shot(g1, '05-choice-open-guest');
  await shot(g2, '06-phone-notice');
  // on a computer: straight on the card, with the keyboard too
  assert.equal(await g1.locator('.askopt').count(), 3);
  assert.equal(await g1.getAttribute('.askopt >> nth=1', 'aria-label'), 'Warszawa');
  const box = (await g1.locator('.askopt >> nth=0').boundingBox())!;
  assert.ok(box.height >= 40, 'big enough to hit: ' + box.height);
  await g1.focus('.askopt >> nth=0');
  await g1.keyboard.press('Enter');
  await g1.waitForSelector('.askopt.me');
  assert.equal(await g1.getAttribute('.askopt >> nth=0', 'aria-pressed'), 'true');
  await g1.waitForSelector('.askbar', { state: 'detached' });
  await said(/open, 1 answer so far/);
  await g1.click('.askopt >> nth=1');
  await g1.waitForSelector('.askopt.me[aria-label^="Warszawa"]');
  assert.equal(await g1.locator('.askopt.me').count(), 1);
  await said(/open, 1 answer so far/);
  await shot(g1, '07-choice-answered-guest');
  ok('on a computer people answer on the card, also from the keyboard, and change the answer');
  // on a phone: the notice opens a window with big buttons
  await g2.click('.askbar .btn');
  await g2.waitForSelector('.asksheet');
  const pick = (await g2.locator('.askpick >> nth=0').boundingBox())!;
  assert.ok(pick.height >= 48 && pick.width > 300, 'big buttons');
  await shot(g2, '08-phone-sheet');
  await g2.click('.askpick:has-text("Kraków")');
  await g2.waitForSelector('.askpick.me');
  assert.match(await g2.innerText('.askmine'), /Twoja odpowiedź:\s*Kraków/);
  await shot(g2, '09-phone-answered');
  await g2.click('.asksheet footer .btn');
  await g2.waitForSelector('.asksheet', { state: 'detached' });
  assert.equal(await g2.locator('.askbar').count(), 0);
  await said(/open, 2 answers so far/);
  assert.ok(!/Kraków: |Warszawa: |\(right\)/.test(await md()));
  assert.ok(
    !(await g1.evaluate(async (u) => (await fetch(u)).text(), `/api/boards/${id}/export/json`)).includes('Ewa'),
  );
  await shot(p, '10-choice-open-2-answers');
  ok('on a phone people answer in a window with big buttons; the board shows only how many answered');
  // the result
  await p.click('.askrun:has-text("Pokaż wynik")');
  await said(/result shown, 2 answers\): Stolica Polski\?\n\s+- Kraków: 1\n\s+- Warszawa: 1 \(right\)\n\s+- Gdańsk: 0/);
  await g1.waitForSelector('.askopt', { state: 'detached' });
  assert.match(await g1.innerText('.sr[aria-live]'), /Wynik pytania jest na tablicy/);
  await p.waitForSelector('.askrun:has-text("Od nowa")');
  await shot(p, '11-choice-result-host');
  await shot(g1, '12-choice-result-guest');
  await shot(g2, '13-phone-result');
  ok('the result with the right option reaches everybody at once');

  // words: the window for everybody, three entries, a cloud
  await insert(p, 'Słowa', 840, 330);
  await p.fill('.askform textarea', 'Jedno słowo o tym spotkaniu');
  assert.equal(await p.locator('.askrow').count(), 0);
  await shot(p, '14-editor-words');
  await save(p);
  await p.keyboard.press('Escape');
  await p.click('.askrun:has-text("Zacznij") >> nth=0');
  await g1.waitForSelector('.askgo .btn');
  await shot(g1, '15-words-open-guest');
  await g1.click('.askgo .btn');
  await g1.waitForSelector('.asksheet input');
  await g1.keyboard.type('Energia');
  await g1.keyboard.press('Tab');
  await g1.keyboard.type('spokój');
  await shot(g1, '16-words-sheet');
  await g1.keyboard.press('Enter');
  await g1.waitForSelector('.askmine:has-text("Energia, spokój")');
  await g1.click('.asksheet footer .btn');
  await g1.waitForSelector('.askgo:has-text("Twoja odpowiedź")');
  await shot(g1, '17-words-answered-guest');
  await g2.click('.askbar .btn');
  await g2.fill('.asksheet input >> nth=0', 'energia');
  await g2.fill('.asksheet input >> nth=1', 'dużo pracy');
  await shot(g2, '18-phone-words');
  await g2.click('.asksheet form .btn');
  await g2.waitForSelector('.askmine:has-text("energia, dużo pracy")');
  await g2.click('.askmine .lk');
  await g2.fill('.asksheet input >> nth=1', 'kawa');
  await g2.click('.asksheet form .btn');
  await g2.waitForSelector('.askmine:has-text("energia, kawa")');
  await g2.click('.asksheet footer .btn');
  await said(/question \(words, open, 2 answers so far\)/);
  assert.ok(!/nergia|kawa|spokój/.test(await md()));
  await p.click('.askrun:has-text("Pokaż wynik")');
  await said(/Energia \(2\), spokój \(1\), kawa \(1\)/);
  await shot(p, '19-words-result');
  ok('words: up to three each, changed before the result, counted without regard to capitals');

  // a scale with what 1 and 5 mean
  await insert(p, 'Skala', 420, 700);
  await p.fill('.askform textarea', 'Jak oceniasz dzisiejsze tempo?');
  await p.fill('.askform .row label >> nth=0 >> input', 'za wolno');
  await p.fill('.askform .row label >> nth=1 >> input', 'za szybko');
  await shot(p, '20-editor-scale');
  await save(p);
  await p.keyboard.press('Escape');
  await p.click('.askrun:has-text("Zacznij")');
  await g1.waitForSelector('.askopt.num');
  assert.equal(await g1.locator('.askopt.num').count(), 5);
  await g1.click('.askopt.num >> nth=3');
  await g1.waitForSelector('.askopt.num.me');
  assert.equal(
    await g1.evaluate(() => {
      const m = document.querySelector('main.stage')!,
        v = document.querySelector('.votes .askbox')!.parentElement!;
      return m.scrollTop + m.scrollLeft + v.scrollTop + v.scrollLeft;
    }),
    0,
    'the board does not scroll under a button',
  );
  await g2.click('.askbar .btn');
  await g2.waitForSelector('.askscale');
  assert.match(await g2.innerText('.askends'), /za wolno\s*za szybko/);
  await shot(g2, '21-phone-scale');
  await g2.click('.askscale .askpick >> nth=2');
  await g2.waitForSelector('.askscale .askpick.me');
  await g2.click('.asksheet footer .btn');
  await said(/scale, open, 2 answers so far/);
  await shot(g1, '22-scale-answered-guest');
  await p.click('.askrun:has-text("Pokaż wynik")');
  await said(/1: 0, 2: 0, 3: 1, 4: 1, 5: 0, average 3\.5/);
  await shot(p, '23-scale-result');
  await p.keyboard.press('Shift+1');
  await shot(p, '24-three-results');
  ok('a scale: answered on the card and in the window, shown with the average');

  // covered: nobody answers and nothing says there is a question
  for (let was = ''; ;) {
    const b = JSON.stringify(await p.locator('.askbox >> nth=0').boundingBox());
    if (b === was) break;
    was = b;
    await p.waitForTimeout(250);
  } /* the view has stopped moving after Shift+1 */
  const card = (await p.locator('.askbox >> nth=0').boundingBox())!,
    at = { x: card.x + 150, y: card.y + 24 };
  /* the title of the first question: a click there selects the card */ const pick1 = async () => {
    await p.waitForSelector('dialog[open]', { state: 'detached' });
    for (let i = 0; i < 6 && !(await p.locator('.ctx').count()); i++) {
      await p.waitForTimeout(650);
      await p.mouse.click(at.x, at.y);
      await p.waitForTimeout(150);
    }
  };
  await p.click('.askrun:has-text("Od nowa") >> nth=0');
  await p.waitForSelector('dialog:has-text("Zacząć od nowa?")');
  await shot(p, '25-again-asks');
  await p.click('dialog .btn:has-text("Zacznij od nowa")');
  await said(/question \(choice, open, 0 answers so far\)/);
  await g1.waitForSelector('.askopt');
  const where = (await g1.locator('.askopt >> nth=0').boundingBox())!;
  await pick1();
  await p.click('.ctx [aria-label^="Zakryj"]');
  await g1.waitForSelector('.askopt', { state: 'detached' });
  assert.equal(await g1.locator('.askbar').count(), 0);
  assert.equal(await g2.locator('.askbar').count(), 0);
  await g1.mouse.click(where.x + 20, where.y + 20);
  assert.equal(
    await g1.evaluate(
      async (u) =>
        (
          await fetch(u, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ value: 0 }),
          })
        ).status,
      `/api/boards/${id}/ask/${Q}/answer`,
    ),
    403,
  );
  await shot(g1, '26-covered-guest');
  await shot(p, '27-covered-host');
  await pick1();
  await p.click('.ctx .btn:has-text("Odsłoń")');
  await g1.waitForSelector('.askopt');
  await g2.waitForSelector('.askbar');
  ok('a covered question cannot be answered and is not announced');

  // deleting an open question and taking that back keeps the round; a duplicate starts closed and knows the right answer
  await g1.click('.askopt >> nth=2');
  await said(/choice, open, 1 answer so far/);
  await pick1();
  await p.keyboard.press('Delete');
  await said(/^(?![\s\S]*Stolica)/);
  await p.keyboard.press('ControlOrMeta+z');
  await said(/choice, open, 1 answer so far\): Stolica/);
  await g1.waitForSelector('.askopt.me');
  ok('deleting and taking it back keeps the question open with its answers');
  await pick1();
  await p.keyboard.press('ControlOrMeta+d');
  await said(/Stolica Polski\?[\s\S]*question \(choice, not open yet\): Stolica Polski\?/);
  const two = JSON.parse((await get(`/boards/${id}/export/json`, own)).t);
  const twin = two.els.find((e: any) => e.t === 'ask' && e.text === 'Stolica Polski?' && e.id !== Q);
  for (const k of ['st', 'n', 'res', 'right', 'host']) assert.equal(twin[k], undefined);
  await until(
    async () =>
      JSON.stringify(JSON.parse((await get(`/boards/${id}/export/json`, own)).t).askRight?.[twin.id]) ===
      '["Warszawa"]',
    'the marks of the twin',
  );
  await p.keyboard.press('Delete');
  ok('a duplicate is not opened, has no answers, and keeps the right option');

  // changing a question whose result is shown asks first
  await pick1();
  await p.click('.ctx .act, .askrun:has-text("Pokaż wynik")');
  await said(/choice, result shown, 1 answer/);
  await p.waitForTimeout(650);
  await p.mouse.dblclick(at.x, at.y);
  await p.waitForSelector('dialog .askform');
  await p.fill('.askrow >> nth=2 >> input:not([type=checkbox])', 'Poznań');
  await p.click('dialog .askform footer .btn');
  await p.waitForSelector('dialog:has-text("Zmienić pytanie?")');
  await shot(p, '28-change-asks');
  await p.click('dialog .btn:has-text("Zmień")');
  await p.waitForSelector('dialog .askform', { state: 'detached' });
  await said(/question \(choice, not open yet\): Stolica Polski\?\n\s+- Kraków\n\s+- Warszawa\n\s+- Poznań/);
  ok('changing the options after the result removes the result, after asking');

  // the picture of the board has the questions on it
  const png = Buffer.from(
    await (
      await get(`/boards/${id}/export/png`, own)
    ).b
      .arrayBuffer()
      .catch(async () => (await fetch(`${B}/api/boards/${id}/export/png`, { headers: { cookie: own } })).arrayBuffer()),
  );
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.ok(png.length > 20000, 'png ' + png.length);
  const svg = (await get(`/boards/${id}/export/svg`, own)).t;
  assert.match(svg, /Stolica Polski\?/);
  assert.match(svg, /Energia/);
  assert.ok(!svg.includes(' opacity='));
  ok('the picture and the SVG of the board show the questions');
  assert.deepEqual(errs, []);
  assert.ok(!/error/i.test(log), log);
  if (SHOTS) await gallery();
  console.log('\nQuestions work in the browser.');

  /** Pictures for looking at: every kind in every state, light and dark, Polish and English, long texts, one answer and forty, a computer and a narrow phone. */
  async function gallery() {
    const long =
      'Który z poniższych kierunków rozwoju produktu powinniśmy wybrać na następny kwartał, biorąc pod uwagę to, co usłyszeliśmy od klientów?';
    const make = async (title: string, en: boolean) => {
      const els = [
        {
          id: 'c1',
          t: 'ask',
          x: 0,
          y: 0,
          w: 360,
          h: 10,
          z: 1,
          ask: 'choice',
          text: en ? 'Which topic first?' : 'Który temat najpierw?',
          opts: en
            ? ['Onboarding', 'Pricing', 'Mobile app', 'Reports']
            : ['Wdrożenie', 'Cennik', 'Aplikacja mobilna', 'Raporty'],
        },
        {
          id: 'c2',
          t: 'ask',
          x: 400,
          y: 0,
          w: 360,
          h: 10,
          z: 2,
          ask: 'choice',
          text: en
            ? 'Which of the following directions should we choose for the next quarter, given everything we have heard from customers so far?'
            : long,
          opts: en
            ? [
                'A much longer option that needs two lines to be read in full by everybody',
                'Short',
                'Another quite long option, almost as long as the first one here',
                'Nothing of the above',
                'Something else entirely',
              ]
            : [
                'Dużo dłuższa odpowiedź, która potrzebuje dwóch linii, żeby każdy mógł ją przeczytać',
                'Krótka',
                'Kolejna dość długa odpowiedź, prawie tak długa jak pierwsza z nich',
                'Nic z powyższych',
                'Coś zupełnie innego',
              ],
        },
        {
          id: 'w1',
          t: 'ask',
          x: 800,
          y: 0,
          w: 360,
          h: 260,
          z: 3,
          ask: 'words',
          text: en ? 'One word about this sprint' : 'Jedno słowo o tym sprincie',
        },
        {
          id: 'w2',
          t: 'ask',
          x: 800,
          y: 300,
          w: 520,
          h: 360,
          z: 4,
          ask: 'words',
          text: en ? 'What do you expect from the workshop?' : 'Czego oczekujesz od warsztatu?',
        },
        {
          id: 's1',
          t: 'ask',
          x: 0,
          y: 330,
          w: 360,
          h: 10,
          z: 5,
          ask: 'scale',
          text: en ? 'How sure are you about the plan?' : 'Jak bardzo wierzysz w ten plan?',
          ends: en ? ['not at all', 'completely'] : ['wcale', 'całkowicie'],
        },
        {
          id: 's2',
          t: 'ask',
          x: 400,
          y: 440,
          w: 300,
          h: 10,
          z: 6,
          ask: 'scale',
          text: en ? 'Energy today' : 'Energia dzisiaj',
        },
        {
          id: 'c3',
          t: 'ask',
          x: 0,
          y: 580,
          w: 240,
          h: 10,
          z: 7,
          ask: 'choice',
          text: en ? 'Break now?' : 'Przerwa teraz?',
          opts: en ? ['Yes', 'No'] : ['Tak', 'Nie'],
        },
      ];
      return (
        await post(
          '/boards',
          { title, els, askRight: { c1: [els[0].opts![1]], c2: [els[1].opts![0], els[1].opts![3]] } },
          own,
        )
      ).j.id as string;
    };
    for (const en of [false, true]) {
      const b = await make(en ? 'Gallery' : 'Galeria', en);
      await post(`/boards/${b}/links`, { role: 'comment', on: true }, own);
      const k = ((await (await fetch(`${B}/api/boards/${b}/share`, { headers: { cookie: own } })).json()) as any)
        .links[0].token;
      const tag = en ? 'en' : 'pl';
      const enter = async (n: string) => (await post(`/boards/${b}/enter`, { key: k, name: n })).ck,
        A = (el: string, what: string, body: any = {}, ck = own) => post(`/boards/${b}/ask/${el}/${what}`, body, ck);
      const h = await host({ en }, b),
        d = await host({ en, dark: true }, b);
      const both = async (n: string) => {
        for (const [x, s] of [
          [h, 'light'],
          [d, 'dark'],
        ] as const) {
          await x.keyboard.press('Shift+1');
          await shot(x, `g-${tag}-${s}-${n}`);
        }
      };
      await both('1-closed');
      for (const q of ['c1', 'c2', 'w1', 'w2', 's1', 's2', 'c3']) await A(q, 'start');
      const one = await enter('Solo');
      await A('c1', 'answer', { value: 1 }, one);
      await A('w1', 'answer', { value: [en ? 'focus' : 'skupienie'] }, one);
      await A('s2', 'answer', { value: 4 }, one);
      await both('2-open');
      const ph = await guest(en ? 'Phone' : 'Telefon', { phone: true, en, w: 360 }, b, k);
      await shot(ph, `g-${tag}-phone-notice`);
      await ph.click('.askbar .btn');
      await ph.waitForSelector('.asksheet');
      await shot(ph, `g-${tag}-phone-sheet-choice`);
      await ph.click('.askpick >> nth=1');
      await ph.click('.asksheet footer .btn');
      await ph.click('.askbar .btn');
      await ph.waitForSelector('.asksheet');
      await shot(ph, `g-${tag}-phone-sheet-long`);
      await ph.click('.asksheet header .ib');
      const dk = await guest(en ? 'Night' : 'Noc', { phone: true, en, dark: true }, b, k);
      await dk.click('.askbar .btn');
      await dk.click('.askpick >> nth=0');
      await shot(dk, `g-${tag}-phone-dark-answered`);
      await dk.context().close();
      const words = en
        ? [
            'focus',
            'calm',
            'deadline',
            'coffee',
            'teamwork',
            'bugs',
            'planning',
            'customers',
            'release',
            'testing',
            'learning',
            'pressure',
            'fun',
            'meetings',
            'clear goals',
            'too many changes',
            'support',
            'ownership',
            'quality',
            'speed',
            'trust',
            'feedback',
            'priorities',
            'roadmap',
            'documentation',
          ]
        : [
            'skupienie',
            'spokój',
            'termin',
            'kawa',
            'współpraca',
            'błędy',
            'planowanie',
            'klienci',
            'wydanie',
            'testy',
            'nauka',
            'presja',
            'zabawa',
            'spotkania',
            'jasne cele',
            'za dużo zmian',
            'wsparcie',
            'odpowiedzialność',
            'jakość',
            'tempo',
            'zaufanie',
            'informacja zwrotna',
            'priorytety',
            'plan',
            'dokumentacja',
          ];
      const crowd = await Promise.all(Array.from({ length: 40 }, (_, i) => enter('P' + i)));
      await Promise.all(
        crowd.map(async (ck, i) => {
          await A('c2', 'answer', { value: [0, 0, 0, 1, 2, 2, 3, 0, 4, 2][i % 10] }, ck);
          await A(
            'w2',
            'answer',
            { value: [words[i % 5], words[(i * 7 + 3) % words.length], words[(i * 3 + 11) % words.length]] },
            ck,
          );
          await A('s1', 'answer', { value: [5, 4, 4, 3, 4, 5, 2, 4, 3, 1][i % 10] }, ck);
          await A('c3', 'answer', { value: i % 4 ? 0 : 1 }, ck);
        }),
      );
      await both('3-open-40');
      for (const q of ['c1', 'c2', 'w1', 'w2', 's1', 's2', 'c3']) await A(q, 'show');
      await both('4-results');
      await ph.keyboard.press('Shift+1');
      await shot(ph, `g-${tag}-phone-results`);
      await h.context().close();
      await d.context().close();
      await ph.context().close();
    }
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  setTimeout(() => process.exit(), 500);
}
