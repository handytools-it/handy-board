// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Colours of the interface: classic, dark and picked by the person. On every screen the text has to be readable. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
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
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbl-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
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
const until = async (f: () => Promise<any>, what: string, ms = 8000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
  }
};
const cssVar = (p: Page, n: string) =>
  p.evaluate(
    (n) =>
      getComputedStyle(document.documentElement)
        .getPropertyValue('--' + n)
        .trim(),
    n,
  );
/** Every piece of visible text against what is behind it. Gives back the ones that are hard to read. */
const dim = (p: Page, min: number) =>
  p.evaluate((min) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const px = (s: string) => {
      c.clearRect(0, 0, 1, 1);
      c.fillStyle = s;
      c.fillRect(0, 0, 1, 1);
      const d = c.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const lum = (v: number[]) => {
      const [r, g, b] = v.map((x) => {
        const s = x / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('body *')) {
      const own =
        [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) ||
        (e instanceof HTMLInputElement && !/checkbox|range|color/.test(e.type)) ||
        (e instanceof SVGElement && e.tagName === 'svg');
      if (
        !own ||
        e.closest('.sr, option, optgroup, .lookp, .customs svg, :disabled, .rx') ||
        !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const s = getComputedStyle(e);
      let bg: number[] | null = null;
      const over: number[][] = [];
      for (let q: HTMLElement | null = e; q && !bg; q = q.parentElement) {
        const b = px(getComputedStyle(q).backgroundColor);
        if (b[3] > 0.98) bg = b;
        else if (b[3] > 0) over.unshift(b);
      }
      bg ??= [255, 255, 255, 1];
      for (const o of over) bg = bg.map((v, i) => (i < 3 ? v + (o[i] - v) * o[3] : 1));
      const f = px(s.color);
      const a = lum(f),
        b = lum(bg);
      const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (k < (e instanceof SVGElement ? 3 : min))
        out.push(
          `${k.toFixed(1)} ${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} in ${e.parentElement?.className} "${(e.textContent ?? '').trim().slice(0, 30)}" rgb(${f.slice(0, 3)}) on rgb(${bg.slice(0, 3).map(Math.round)})`,
        );
    }
    return [...new Set(out)];
  }, min);
const bad: string[] = [];
const see = async (p: Page, name: string, look: string) => {
  await p.mouse.move(5, 400);
  await p.waitForTimeout(150);
  for (const x of await dim(p, 4.4)) bad.push(`${look} / ${name}: ${x}`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/look-${look}-${name}.png` });
};
/** Opens every small window (Pop) that has a button on the screen, one after another, and reads it too. */
const pops = async (p: Page, name: string, look: string, at = '') => {
  const q = p.locator(at + ' .pop > button:visible:enabled');
  const n = await q.count();
  for (let i = 0; i < n; i++) {
    const b = q.nth(i);
    const t = (await b.getAttribute('aria-label', { timeout: 1000 }).catch(() => null)) ?? String(i);
    await b.click({ timeout: 1500 }).catch(() => {});
    if (await p.locator('.pop-b').count())
      await see(p, `${name}-pop-${t.replace(/[^\p{L}]+/gu, '_').slice(0, 20)}`, look);
    (await p.locator('.pop-b').count()) && (await b.click({ timeout: 1500 }).catch(() => p.keyboard.press('Escape')));
  }
};
/** Screens the first round does not open: bins, lists, every kind of element, comments, the wheel, votes, timer, hands. */
const deep = async (p: Page, id: string, look: string) => {
  const shut = async () => {
    for (let i = 0; i < 3 && (await p.locator('.dlg, dialog[open], .panel').count()); i++)
      await p
        .locator('.dlg [aria-label="Zamknij"], dialog[open] [aria-label="Zamknij"], .panel [aria-label="Zamknij"]')
        .first()
        .click({ timeout: 500 })
        .catch(() => p.keyboard.press('Escape'));
  };
  await p.goto(B + '/');
  await p.waitForSelector('.sheets article');
  await pops(p, 'home', look);
  await p.click('main button:has-text("Kosz")');
  await p.waitForSelector('dialog, .dlg');
  await see(p, 'trash', look);
  await shut();
  await p.click('button:has-text("Z szablonu")');
  await p.waitForTimeout(300);
  await see(p, 'templates', look);
  await shut();
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => p.evaluate('window.engine?.ready'), 'board');
  await pops(p, 'board', look);
  for (const wide of [false, true]) {
    if (wide) await p.click('.rail .foot button >> nth=-1');
    await p.waitForTimeout(250);
    const gap = await p.evaluate(() => {
      const r = document.querySelector('.rail')!,
        b = r.querySelector('.rt.on')!;
      return r.getBoundingClientRect().right - 8 - b.getBoundingClientRect().right;
    });
    assert.ok(gap >= 5, `the lit tool keeps away from the ruler: ${gap}`);
    await see(p, wide ? 'rail-wide' : 'rail', look);
  }
  await p.click('.rail .foot button >> nth=-1');
  for (const t of ['sticky', 'text', 'shape', 'frame', 'line', 'table', 'card', 'doc', 'link']) {
    const made = (await p.evaluate(
      `(() => { const E = window.engine; try { const e = { ...E.make('${t}', ${t === 'line' ? '{ from: { x: 0, y: 1500 }, to: { x: 200, y: 1500 }, ls: "straight" }' : `{ text: 'Próba', ${t === 'link' ? 'link: "https://example.com",' : ''} }`}), ${t === 'line' ? '' : 'x: 0, y: 1500'} }; E.add([e]); E.select([e.id]); E.fitSel?.(); return e.id; } catch (x) { return ''; } })()`,
    )) as string;
    if (!made) continue;
    await p.waitForTimeout(200);
    await see(p, 'sel-' + t, look);
    await pops(p, 'sel-' + t, look, '.ctx');
    await p.evaluate(`(() => { const E = window.engine; E.select(['${made}']); E.remove(); E.select([]); })()`);
  }
  await p.click('.top [aria-label="Udostępnij"], .top button:has-text("Udostępnij")');
  await p.waitForTimeout(300);
  await see(p, 'share', look);
  await shut();
  for (const t of ['Koło losowania', 'Wtyczki', 'Historia', 'Lista']) {
    for (const m of ['Warsztat', 'Menu tablicy']) {
      await p.click(`.top [aria-label="${m}"]`);
      const it = p.locator(`.top .pop-b .mi:has-text("${t}")`);
      if (await it.count()) {
        await it.first().click();
        await p.waitForTimeout(300);
        await see(p, 'open-' + t.slice(0, 8), look);
        await shut();
        break;
      }
      await p.keyboard.press('Escape');
    }
  }
  await p.click('.btn.ai');
  for (const t of await p.locator('.aitabs button').allTextContents()) {
    await p.click(`.aitabs button:has-text("${t.trim()}")`);
    await p.waitForTimeout(200);
    await see(p, 'ai-' + t.trim().slice(0, 9), look);
  }
  await shut();
};
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const c = await br.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  await c.addInitScript('globalThis.__name = (f) => f');
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/status of 40[0-4]/.test(m.text()) && errs.push(m.text()));
  await p.goto(B + '/setup#setup-token');
  await p.fill('input[autocomplete=name]', 'Adam');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.home-p');
  const post = (u: string, b: any = {}) =>
    p.evaluate(
      async ([u, b]) =>
        (
          await fetch('/api' + u, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(b),
          })
        ).json(),
      [u, b] as const,
    );
  const id = (await post('/boards', { title: 'Kolory' })).id;
  const board = async () => {
    await p.goto(`${B}/b/${id}#debug`);
    await p.reload();
    await until(() => p.evaluate('window.engine?.ready'), 'board');
  };
  const set = async () => {
    await p.click('[aria-label="Ustawienia"]');
    await p.click('.setnav button:has-text("Wygląd")');
  };

  await board();
  await p.evaluate(
    `(() => { const E = window.engine; E.add([{ ...E.make('sticky', { text: 'Pomysł' }), x: 0, y: 0 }, { ...E.make('text', { text: 'Napis wprost na tablicy' }), x: 260, y: 0 }, { ...E.make('frame', { text: 'Ramka' }), x: 0, y: 260 }]); E.select([]); E.fit?.(); })()`,
  );
  const sheet = () => p.evaluate(() => getComputedStyle(document.querySelector('.stage')!).backgroundColor);
  const plain = { sheet: await sheet(), card: await cssVar(p, 'card') };
  await set();
  assert.equal(await p.getAttribute('[role=radio]:has-text("Klasyczny")', 'aria-checked'), 'true');
  await see(p, 'settings', 'classic');
  await p.click('[role=radio]:has-text("Ciemny")');
  assert.equal(
    await p.evaluate(() => getComputedStyle(document.querySelector('.dlg')!).backgroundColor),
    'rgb(28, 38, 35)',
  );
  assert.equal(await sheet(), 'rgb(19, 25, 23)', 'the board is dark too');
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'dark');
  ok('dark is there at once');
  // the canvas itself: bare board, black text and line, white frame, yellow note, black text on that note
  await p.keyboard.press('Escape');
  await p.evaluate(
    `(() => { const E = window.engine; E.setTool('select'); E.add([{ ...E.make('line', { from: { x: 300, y: 120 }, to: { x: 500, y: 120 }, ls: 'straight', sw: 8 }) }, { ...E.make('line', { from: { x: 20, y: 150 }, to: { x: 160, y: 150 }, ls: 'straight', sw: 8 }) }]); E.select([]); })()`,
  );
  const at = (x: number, y: number) =>
    p.evaluate(
      `(() => { const E = window.engine; const c = document.querySelector('.stage > canvas'); const s = E.toScreen({ x: ${x}, y: ${y} }), k = c.width / E.size.w; return [...c.getContext('2d').getImageData(Math.round(s.x * k), Math.round(s.y * k), 1, 1).data].slice(0, 3); })()`,
    ) as Promise<number[]>;
  const sum = async (x: number, y: number) => (await at(x, y)).reduce((a, b) => a + b, 0);
  await until(async () => (await sum(203, 193)) < 160, 'the bare board is dark');
  await until(async () => (await sum(400, 120)) > 600, 'a black line shows as a light one');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/look-canvas.png` });
  assert.ok((await sum(400, 500)) < 200, 'a white frame is dark');
  const note = await at(90, 20);
  assert.ok(note[0] > 230 && note[2] < 170, 'a yellow note stays yellow: ' + note);
  assert.ok((await sum(90, 150)) < 160, 'a black line on the note stays black');
  assert.equal(
    await p.evaluate(`window.engine.all.find((e) => e.t === 'line').stroke`),
    'ink',
    'nothing on the board has changed',
  );
  await p.evaluate(
    `(() => { const E = window.engine; E.select(E.all.filter((e) => e.t === 'line').map((e) => e.id)); E.remove(); E.select([]); })()`,
  );
  ok('the board is dark: black lines are light, white paper is dark, notes keep their colours');
  // before any script of the app runs, the kept colours are already set
  await p.route('**/assets/index-*.js', (r) => r.abort());
  await p.goto(B + '/');
  assert.equal(await cssVar(p, 'card'), '#1c2623');
  await p.unroute('**/assets/index-*.js');
  errs.length = 0;
  ok('no white flash at the start');

  const round = async (look: string) => {
    await p.goto(B + '/');
    await p.waitForSelector('.sheets');
    await see(p, 'home', look);
    await p.click('.sheets article .pop button');
    await see(p, 'home-menu', look);
    await p.keyboard.press('Escape');
    await board();
    await see(p, 'board', look);
    for (const t of ['Modele AI', 'Agenci i API', 'Wtyczki', 'Osoby', 'Konto', 'Wygląd']) {
      if (!(await p.locator('.dlg').count())) await set();
      await p.click(`.setnav button:has-text("${t}")`);
      await see(p, 'settings-' + t.split(' ')[0], look);
    }
    await p.keyboard.press('Escape');
    await p.click('.rail [aria-label="Kształt"]').catch(() => {});
    await see(p, 'shapes', look);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.evaluate(
      `(() => { const E = window.engine; E.setTool('select'); E.select([E.all.find((e) => e.t === 'sticky').id]); })()`,
    );
    await p.waitForSelector('.ctx');
    await see(p, 'selected', look);
    await p.click('.ctx [aria-label="Kolor"], .ctx [aria-label="Tło"], .ctx .cdot').catch(() => {});
    await see(p, 'colours', look);
    await p.evaluate('window.engine.select([])');
    for (const n of ['Komentarze', 'Ramki i kolejność slajdów', 'Szukaj']) {
      await p.click(`.top [aria-label="${n}"], .top [title="${n}"]`, { timeout: 2000 });
      await see(p, n.split(' ')[0], look);
      await p.click('.panel [aria-label="Zamknij"]', { timeout: 400 }).catch(() => p.keyboard.press('Escape'));
    }
    await p.click('.btn.ai');
    await see(p, 'assistant', look);
    await p.click('.aitabs button:has-text("Zmiany AI")');
    await see(p, 'Zmiany', look);
    await p.click('.panel [aria-label="Zamknij"]', { timeout: 400 }).catch(() => {});
    await p.click('.rail [aria-label="Wstaw"]');
    await see(p, 'insert', look);
    await p.keyboard.press('Escape');
    await p.click('.top [aria-label="Menu tablicy"]');
    await see(p, 'board-menu', look);
    await p.keyboard.press('Escape');
    await p.click('.top [aria-label="Warsztat"]');
    await see(p, 'more', look);
    const items = (await p.locator('.top .pop-b .mi').allTextContents()).filter((t) => /plan warsztatu|głos/i.test(t));
    assert.ok(items.length >= 2, 'the menu has the panels: ' + items);
    await p.keyboard.press('Escape');
    for (const t of items) {
      if (!(await p.locator('.top .pop-b').count())) await p.click('.top [aria-label="Warsztat"]');
      await p.click(`.top .pop-b .mi:has-text("${t}")`);
      await see(p, 'more-' + t.slice(0, 9).trim(), look);
      await p
        .locator('.dlg [aria-label="Zamknij"], .panel [aria-label="Zamknij"]')
        .first()
        .click({ timeout: 800 })
        .catch(() => p.keyboard.press('Escape'));
    }
    await p.evaluate(
      `(() => { const E = window.engine; const d = { ...E.make('doc', { text: '# Tytuł\\nTreść' }), x: 0, y: 1000 }; E.add([d]); E.select([d.id]); E.edit(d.id); })()`,
    );
    await p.waitForSelector('.docbar');
    await see(p, 'doc', look);
    await p.click('.docbar [aria-label="Duży ekran"]');
    await p.waitForSelector('.docbig');
    await see(p, 'doc-big', look);
    await p.keyboard.press('Escape');
    await p.evaluate(
      `(() => { const E = window.engine; E.select(E.all.filter((e) => e.t === 'doc').map((e) => e.id)); E.remove(); E.select([]); })()`,
    );
    await p.keyboard.press('?');
    await see(p, 'keys', look);
    await p.keyboard.press('Escape');
    await p.click('[aria-label="Menu tablicy"]');
    await p.click('.mi:has-text("O programie")');
    await p.waitForSelector('dialog .about h2');
    assert.match(await p.locator('dialog .about').innerText(), /GNU AGPL/);
    await see(p, 'about over a board', look);
    await p.keyboard.press('Escape');
    await p.goto(B + '/about');
    await p.waitForSelector('.gate h1');
    // an ordinary server says what it keeps, not only the demo
    const said = await p.locator('.about').innerText();
    for (const x of [
      /Co zapisuje serwer/,
      /leży w koszu 30 dni/,
      /Co zapisuje Twoja przeglądarka/,
      /Adres IP/,
      /serwer raz pobiera jej tytuł i obrazek/,
    ])
      assert.match(said, x);
    await see(p, 'about', look);
  };
  const outside = async (look: string) => {
    const kept = await p.evaluate(() => localStorage.getItem('kb-look')!);
    const o = await br.newContext({ viewport: { width: 1000, height: 760 }, locale: 'pl-PL' });
    await o.addInitScript(`globalThis.__name = (f) => f; localStorage.setItem('kb-look', ${JSON.stringify(kept)})`);
    const q = await o.newPage();
    await q.goto(B + '/');
    await q.waitForSelector('.gate input');
    await see(q, 'sign-in', look);
    await o.close();
  };
  const report = (s: string) => {
    if (bad.length) {
      console.error([...new Set(bad)].join('\n'));
      throw new Error('hard to read: ' + s);
    }
    ok(s);
  };
  const kept0 = await p.evaluate(() => localStorage.getItem('kb-look'));
  await p.evaluate(() => localStorage.removeItem('kb-look'));
  await round('classic');
  await deep(p, id, 'classic');
  await outside('classic');
  report('classic: text can be read on every screen and in every small window');
  await p.evaluate((k) => localStorage.setItem('kb-look', k!), kept0);
  await round('dark');
  await deep(p, id, 'dark');
  await outside('dark');
  report('dark: text can be read on every screen');

  await board();
  await set();
  await p.click('[role=radio]:has-text("Własne kolory")');
  assert.equal(await cssVar(p, 'card'), '#ffffff', 'your colours start from the classic ones');
  await p.click('.palr:has-text("Tło")');
  await p.fill('.pals input:not([type=range])', '#3b2a4d');
  assert.equal(await cssVar(p, 'card'), '#3b2a4d');
  await p.focus('.pals input[type=range]');
  const h0 = await cssVar(p, 'card');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  assert.notEqual(await cssVar(p, 'card'), h0, 'a slider changes the colour');
  await see(p, 'picker', 'own');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/look-own-picker.png` });
  // a second tab follows; nonsense in the memory of the browser does no harm
  const p2 = await c.newPage();
  await p2.goto(B + '/');
  await p2.waitForSelector('.home-p');
  assert.equal(await cssVar(p2, 'card'), await cssVar(p, 'card'));
  await p.click('.btn:has-text("Przywróć kolory klasyczne")');
  await until(async () => (await cssVar(p2, 'card')) === '#ffffff', 'the other tab');
  await p2.close();
  for (const own of [
    { mat: '#ffe08a', card: '#fff4e0', fill: '#ffd000', ai: '#ffb0d0' },
    { mat: '#7f7f7f', card: '#808080', fill: '#8a8a80', ai: '#777777' },
    { mat: '#000000', card: '#000000', fill: '#000033', ai: '#200000' },
  ]) {
    await p.evaluate((own) => localStorage.setItem('kb-look', JSON.stringify({ id: 'own', own })), own);
    await round('own-' + own.card.slice(1));
    await outside('own-' + own.card.slice(1));
  }
  report('own colours: text can be read even with an unlucky choice');
  await p.evaluate(() => localStorage.setItem('kb-look', '{"id":"own","own":{"card":"url(x)","mat":7},"css":5}'));
  await p.goto(B + '/');
  await p.waitForSelector('.home-p');
  assert.equal(await cssVar(p, 'card'), '#ffffff');
  await board();
  await set();
  await p.click('[role=radio]:has-text("Klasyczny")');
  assert.equal(await cssVar(p, 'card'), plain.card);
  assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue('--card')), '');
  ok('back to classic');
  await p.setViewportSize({ width: 390, height: 780 });
  await p.click('[role=radio]:has-text("Ciemny")');
  await see(p, 'phone-settings', 'dark');
  assert.ok(
    await p.evaluate(() => {
      const b = [...document.querySelectorAll('.dlg .setnav button')];
      return b.every((x) => x.scrollWidth <= x.clientWidth + 1);
    }),
    'names of the tabs do not run into each other',
  );
  await p.keyboard.press('Escape');
  await see(p, 'phone-board', 'dark');
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'nothing sticks out on a phone',
  );
  report('dark on a phone');
  // settings on a phone: first the list, then one page, and a way back
  await p.goto(B + '/');
  await p.click('[aria-label="Ustawienia"]');
  await p.waitForSelector('.setnav');
  assert.ok(!(await p.isVisible('.setpg')));
  await p.click('.setnav button:has-text("Modele AI")');
  assert.ok(!(await p.isVisible('.setnav')));
  await p.click('.setpg button:has-text("Dodaj klucz")');
  await see(p, 'phone-key', 'dark');
  assert.ok(
    await p.evaluate(() => {
      const d = document.querySelector('.setb')!;
      return d.scrollWidth <= d.clientWidth;
    }),
    'the page fits the phone',
  );
  await p.click('text=Wszystkie ustawienia');
  assert.ok(await p.isVisible('.setnav'));
  report('settings on a phone');
  // on a computer the window keeps its size, whatever page is open
  await p.setViewportSize({ width: 1360, height: 820 });
  const size = new Set<string>();
  for (const t of ['Konto', 'Język', 'Modele AI', 'Agenci i API', 'Osoby', 'Wtyczki']) {
    await p.click(`.setnav button:has-text("${t}")`);
    await p.waitForSelector(`.setpg h3:text-is("${t}")`);
    size.add(
      await p.evaluate(() => {
        const r = document.querySelector('.dlg')!.getBoundingClientRect();
        return `${r.width}x${r.height}`;
      }),
    );
  }
  assert.equal(size.size, 1);
  ok('the settings window does not jump');
  assert.deepEqual(errs, []);
  ok('no errors in the browser console');
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- browser', errs, '\n--- server', log.slice(-800));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
