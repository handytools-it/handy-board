// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Things that have to work for people who do not see well, who use only the keyboard, or whose browser is a few years old:
 *  windows that keep the keyboard and have a name, borders of fields and small texts that can be seen in every look, buttons big enough to hit,
 *  and the parts that lean on something new in browsers (plain-text fields, popovers, unpacking a .zip), with that thing switched off before the page loads. */
import { chromium, type BrowserContext, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { ZipFile } from '../src/server/zip';

const PORT = 4530,
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  PW = 'dlugie-haslo-1',
  dir = mkdtempSync(path.join(tmpdir(), 'kbr-'));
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
const until = async <T>(f: () => Promise<T>, what: string, ms = 10000): Promise<T> => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
  }
};
const st = (p: Page, f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
const post = async (u: string, b: any, ck = '', raw = false) => {
  const r = await fetch(B + '/api' + u, {
    method: 'POST',
    headers: raw ? { cookie: ck } : { 'content-type': 'application/json', cookie: ck },
    body: raw ? b : JSON.stringify(b),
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

/** What is switched off before the page loads, to see the page as an older browser would have it. */
const OLD = {
  /** Firefox before 136 does not know contenteditable="plaintext-only": setting it throws, and as an attribute it leaves the field dead. */
  plain: `(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');
    Object.defineProperty(HTMLElement.prototype, 'contentEditable', { ...d, set(v) {
      if (v === 'plaintext-only') throw new DOMException('not a known value', 'SyntaxError');
      d.set.call(this, v);
    } });
  })()`,
  /** Safari 16 and Firefox before 125 have no popovers. */
  pop: `for (const k of ['showPopover', 'hidePopover', 'togglePopover']) delete HTMLElement.prototype[k];`,
  /** Safari before 16.4 and Firefox before 113 cannot unpack 'deflate-raw'. */
  zip: `(() => {
    const D = globalThis.DecompressionStream;
    globalThis.DecompressionStream = function (f) {
      if (f === 'deflate-raw') throw new TypeError('Unsupported compression format');
      return new D(f);
    };
  })()`,
};
type Look = { id: string; own?: Record<string, string> } | null;
const page = async (
  o: { phone?: boolean; look?: Look; old?: (keyof typeof OLD)[]; ck?: string; touch?: boolean } = {},
): Promise<Page> => {
  const c = await br.newContext({
    locale: 'pl-PL',
    viewport: o.phone ? { width: 390, height: 760 } : { width: 1280, height: 860 },
    hasTouch: !!o.phone,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await c.addInitScript('globalThis.__name = (f) => f');
  if (o.look) await c.addInitScript(`localStorage.setItem('kb-look', ${JSON.stringify(JSON.stringify(o.look))})`);
  for (const k of o.old ?? []) await c.addInitScript(OLD[k]);
  if (o.ck) await sign(c, o.ck);
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  return p;
};
const sign = (c: BrowserContext, ck: string) =>
  c.addCookies(
    ck.split('; ').map((x) => ({ name: x.slice(0, x.indexOf('=')), value: x.slice(x.indexOf('=') + 1), url: B })),
  );
const board = async (p: Page, id: string) => {
  await p.goto(`${B}/b/${id}#debug`);
  await p.waitForSelector('.rail');
  await until(() => p.evaluate('window.engine?.ready'), 'board');
  await p.waitForTimeout(300);
};
/** What has the keyboard: a short description, and whether it is inside `sel`. */
const focus = (p: Page, sel: string) =>
  p.evaluate((sel) => {
    const a = document.activeElement as HTMLElement | null;
    return {
      in: !!a?.closest(sel),
      what: a
        ? `${a.tagName.toLowerCase()}.${a.className} ${a.getAttribute('aria-label') ?? a.textContent?.trim().slice(0, 20) ?? ''}`
        : '',
    };
  }, sel);
/** Whether the middle of an element is really what a click there would hit: nothing lies over it. */
const onTop = (p: Page, sel: string) =>
  p.evaluate((sel) => {
    const l = [...document.querySelectorAll<HTMLElement>(sel)];
    return (
      l.length > 0 &&
      l.every((e) => {
        const r = e.getBoundingClientRect(),
          was = e.style.pointerEvents;
        if (getComputedStyle(e).pointerEvents === 'none') e.style.pointerEvents = 'auto';
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        e.style.pointerEvents = was;
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && !!hit && e.contains(hit);
      })
    );
  }, sel);
/** Borders of fields that are too pale to be seen, and things to press that are too small, in the window on top (or on the whole page). */
const pale = (p: Page, min = 24) =>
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
      const [r, g, b] = v.slice(0, 3).map((x) => {
        const s = x / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const k = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const bgOf = (e: Element | null) => {
      let bg: number[] | null = null;
      const over: number[][] = [];
      for (let q = e; q && !bg; q = q.parentElement) {
        const b = px(getComputedStyle(q).backgroundColor);
        if (b[3] > 0.98) bg = b;
        else if (b[3] > 0) over.unshift(b);
      }
      bg ??= px(getComputedStyle(document.body).backgroundColor);
      for (const o of over) bg = bg.map((v, i) => (i < 3 ? v + (o[i] - v) * o[3] : 1));
      return bg;
    };
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} in .${e.parentElement?.getAttribute('class') ?? ''}`;
    const seen = (e: HTMLElement) => {
      const r = e.getBoundingClientRect();
      return (
        e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.top < innerHeight &&
        r.right > 0 &&
        r.left < innerWidth
      );
    };
    const out: string[] = [];
    const top = [...document.querySelectorAll('dialog[open]')].pop() ?? document.querySelector('.pdfv') ?? document;
    for (const e of top.querySelectorAll<HTMLElement>(
      'input:not([type=checkbox], [type=range], [type=color], [type=radio], [type=file], [type=hidden]), textarea, .sel > button, .pp',
    )) {
      if (!seen(e) || e.closest('.pp input, .catch')) continue;
      // the border is on the field itself, or on the box right around it
      let edge: number[] | null = null,
        host = e;
      for (const q of [e, e.parentElement!]) {
        const s = getComputedStyle(q);
        if (q !== e && !q.matches('.sel, .say, .tn i')) break;
        if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && px(s.borderTopColor)[3] > 0.05) {
          edge = px(s.borderTopColor);
          host = q;
          break;
        }
      }
      if (!edge) continue; /* a field drawn without a border, as a part of a bar */
      const a = k(edge, bgOf(host)),
        b = k(edge, bgOf(host.parentElement));
      if (Math.min(a, b) < 3) out.push(`border ${a.toFixed(2)}/${b.toFixed(2)} ${name(e)}`);
    }
    for (const e of top.querySelectorAll<HTMLElement>(
      'button, a[href], input, textarea, [role=button], [role=option], [tabindex]:not([tabindex="-1"])',
    )) {
      // a switch is pressed by its whole line; the edge of the panel is a line to drag, with the arrow keys as the other way
      if (!seen(e) || e.closest('.sr, .catch, label.switch, .grip') || e.matches('[type=range]')) continue;
      if (e.tagName === 'A' && getComputedStyle(e).display === 'inline') continue;
      const r = e.getBoundingClientRect();
      if (r.width < min - 0.5 || r.height < min - 0.5)
        out.push(
          `small ${Math.round(r.width)}x${Math.round(r.height)} ${name(e)} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)}"`,
        );
    }
    return [...new Set(out)];
  }, min);
/** Contrast of the text of an element against its own background, as the page has it now. */
const contrastOf = (p: Page, html: string, sel: string) =>
  p.evaluate(
    ([html, sel]) => {
      const box = document.createElement('div');
      box.innerHTML = html;
      document.body.append(box);
      const e = box.querySelector<HTMLElement>(sel)!,
        s = getComputedStyle(e),
        c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const lum = (col: string) => {
        c.clearRect(0, 0, 1, 1);
        c.fillStyle = col;
        c.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => {
          const v = x / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      let bg = s.backgroundColor;
      for (let q = e.parentElement; /rgba\(0, 0, 0, 0\)|transparent/.test(bg) && q; q = q.parentElement)
        bg = getComputedStyle(q).backgroundColor;
      const a = lum(s.color),
        b = lum(bg),
        r = e.getBoundingClientRect(),
        res = { k: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), w: r.width, h: r.height };
      box.remove();
      return res;
    },
    [html, sel] as const,
  );

try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server', 30000);
  const own = (await post('/setup', { token: 'setup-token', name: 'Ola', email: 'ola@example.com', password: PW })).ck;
  assert.ok(own);
  const id = (await post('/boards', { title: 'Warsztat' }, own)).j.id;
  const src = (await post(`/boards/${id}/files`, readFileSync('tests/fixtures/zasady.pdf'), own, true)).j.src;
  assert.ok(src);

  /** Runs a part of the test; ONLY=windows,looks,phone,write,pop,zip picks some. */
  const only = process.env.ONLY?.split(',');
  const part = async (n: string, f: () => Promise<void>) => {
    if (!only || only.includes(n)) await f();
  };
  const p = await page({ ck: own });
  await board(p, id);
  await st(
    p,
    `(E.add([
      E.make('sticky', { text: 'Pierwsza', x: -560, y: -360, w: 200, h: 200, color: 'yellow' }),
      { ...E.make('sticky', {}), t: 'pdf', src: ${JSON.stringify(src)}, x: -300, y: -380, w: 300, h: 420, pages: 3, page: 1, ar: 1.41, text: 'Zasady' },
      { ...E.make('sticky', {}), t: 'ask', ask: 'words', text: 'Jak się czujesz?', x: -560, y: -120, w: 280, h: 200 },
      { ...E.make('sticky', {}), t: 'table', x: 60, y: -360, w: 300, h: 120, cells: [['a', 'b'], ['c', 'd']] },
    ], false), E.select([]), 1)`,
  );
  const ids: [string, string][] = await st(p, 'E.all.map((e) => [e.t, e.id])');
  const of = (t: string) => ids.find((x) => x[0] === t)![1];
  const notes = () => st(p, 'E.all.filter((e) => e.t === "sticky").length') as Promise<number>;
  await p.waitForTimeout(600);

  // ---- windows keep the keyboard and have a name (F12)
  await part('windows', async () => {
    await p.goto(B + '/');
    await p.waitForSelector('.sheets article');
    await p.click('[aria-label="Ustawienia"]');
    await p.waitForSelector('dialog[open] h2');
    const named = await p.evaluate(() => {
      const d = document.querySelector('dialog[open]')!,
        h = document.getElementById(d.getAttribute('aria-labelledby') ?? '');
      return [h?.tagName, h?.textContent?.trim(), d.querySelector('h2')?.textContent?.trim()];
    });
    assert.equal(named[0], 'H2');
    assert.ok(named[1] && named[1] === named[2], 'the window is called by its heading: ' + named);
    await p.keyboard.press('Escape');
    ok('a window says its title to a screen reader');

    await board(p, id);
    await st(p, '(E.select([]), 1)');
    // the reading view of a PDF, opened from its button with the keyboard
    await p.focus('[aria-label="Otwórz dokument"]');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.pdfv canvas', { timeout: 30000 });
    assert.deepEqual(
      await p.evaluate(() => {
        const d = document.querySelector('.pdfv')!;
        return [d.getAttribute('role'), d.getAttribute('aria-modal'), d.getAttribute('aria-label')];
      }),
      ['dialog', 'true', 'Zasady'],
    );
    assert.ok((await focus(p, '.pdfv')).in, 'the keyboard goes into the view');
    const stops = await p.locator('.pdfv').locator('button:enabled, a[href], input').count();
    const round: string[] = [];
    for (let i = 0; i < stops + 3; i++) {
      await p.keyboard.press('Tab');
      const f = await focus(p, '.pdfv');
      assert.ok(f.in, `Tab ${i + 1} left the view: ${f.what}`);
      round.push(f.what);
    }
    assert.ok(new Set(round).size >= stops, 'Tab reaches every button: ' + round.join(' | '));
    assert.equal(round[0], round[stops], 'and comes round to the first one');
    for (let i = 0; i < stops + 2; i++) {
      await p.keyboard.press('Shift+Tab');
      assert.ok((await focus(p, '.pdfv')).in, 'Shift+Tab left the view');
    }
    assert.match((await p.getAttribute('.pdfv .pct', 'aria-label'))!, /^\d+%\. Dopasuj do okna$/);
    // the keyboard was lost (a window on top was closed, a click went nowhere): keys still do not reach the board underneath
    const before = await notes();
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    assert.ok(!(await focus(p, '.pdfv')).in);
    await p.keyboard.press('n');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(200);
    assert.equal(await notes(), before, 'a key pressed over the view did not make a note on the board');
    assert.equal(await st(p, 'E.tool'), 'select');
    assert.ok((await focus(p, '.pdfv')).in, 'the keyboard is back in the view');
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    await p.keyboard.press('Tab');
    assert.ok((await focus(p, '.pdfv')).in, 'Tab from nowhere goes into the view');
    // a question asked from the view is a window on top: it keeps the keyboard itself, and Escape closes only that one
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    await p.keyboard.press('Escape');
    await p.waitForSelector('.pdfv', { state: 'detached' });
    const back = await focus(p, '.board');
    assert.match(
      back.what,
      /Otwórz dokument/,
      'the keyboard goes back to the button that opened the view: ' + back.what,
    );
    await p.keyboard.press('Enter');
    await p.waitForSelector('.pdfv canvas', { timeout: 30000 });
    await p.keyboard.press('Tab');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.pdfv', { state: 'detached' });
    assert.match((await focus(p, '.board')).what, /Otwórz dokument/);
    ok('the PDF view keeps the keyboard, has a name, closes with Escape and gives the keyboard back');

    // the window for answering a question
    await st(p, `(E.select([]), E.askRun(${JSON.stringify(of('ask'))}, 'start'), 1)`);
    await p.waitForSelector('.askgo .btn');
    await p.focus('.askgo .btn');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.asksheet');
    assert.deepEqual(
      await p.evaluate(() => {
        const d = document.querySelector('.asksheet')!;
        return [
          d.getAttribute('role'),
          d.getAttribute('aria-modal'),
          document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent,
        ];
      }),
      ['dialog', 'true', 'Jak się czujesz?'],
    );
    assert.ok((await focus(p, '.asksheet input')).in, 'the keyboard starts in the first field');
    const seenIn: string[] = [];
    for (let i = 0; i < 8; i++) {
      await p.keyboard.press('Tab');
      const f = await focus(p, '.asksheet');
      assert.ok(f.in, `Tab ${i + 1} left the window: ${f.what}`);
      seenIn.push(f.what);
    }
    assert.ok(
      seenIn.some((x) => /Zamknij/.test(x)),
      'Tab reaches the button that closes: ' + seenIn,
    );
    await p.focus('.asksheet input >> nth=0');
    await p.keyboard.press('Shift+Tab');
    assert.ok((await focus(p, '.asksheet')).in, 'Shift+Tab from the first field stays in the window');
    await shot(p, 'sheet');
    await p.keyboard.press('Escape');
    await p.waitForSelector('.asksheet', { state: 'detached' });
    assert.match((await focus(p, '.askgo')).what, /Odpowiedz/, 'Escape gives the keyboard back to the button');
    // after an answer that button is gone: the keyboard goes to the card of the question
    await p.keyboard.press('Enter');
    await p.waitForSelector('.asksheet');
    await p.keyboard.type('dobrze');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.asksheet footer .btn.quiet');
    await p.click('.asksheet footer .btn.quiet');
    await p.waitForSelector('.asksheet', { state: 'detached' });
    await until(
      async () => (await focus(p, `.askbox[data-ask="${of('ask')}"]`)).in,
      'the keyboard is on the card of the question',
    );
    ok('the window of a question keeps Tab inside, is called by the question, and gives the keyboard back');

    // ---- a message with a button waits while somebody points at it or has the keyboard on it (F13)
    await st(p, `(E.askRun(${JSON.stringify(of('ask'))}, 'show'), E.hide([${JSON.stringify(of('sticky'))}]), 1)`);
    await p.waitForSelector('.toast button');
    await p.hover('.toast');
    await p.waitForTimeout(9000);
    assert.equal(await p.locator('.toast button').count(), 1, 'it stays while pointed at');
    await p.mouse.move(5, 500);
    await p.waitForSelector('.toast button', { state: 'detached', timeout: 7000 });
    await st(p, `(E.reveal([${JSON.stringify(of('sticky'))}]), E.hide([${JSON.stringify(of('sticky'))}]), 1)`);
    await p.focus('.toast button');
    await p.waitForTimeout(9000);
    assert.equal(await p.locator('.toast button').count(), 1, 'it stays while the keyboard is on its button');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.toast button', { state: 'detached' });
    assert.ok(!(await st(p, `E.els.get(${JSON.stringify(of('sticky'))}).hid`)), 'and its button works');
    ok('a message with a button waits for the person who is about to press it');
  });
  await p.context().close();

  // ---- borders, small texts and sizes in every look (F13)
  await part('looks', async () => {
    const LOOKS: [string, Look][] = [
      ['classic', null],
      ['dark', { id: 'dark' }],
      ['own, light', { id: 'own', own: { mat: '#3a2a55', card: '#fbf7ff', fill: '#6a3fb0', ai: '#b0306a' } }],
      ['own, pale', { id: 'own', own: { mat: '#ffe08a', card: '#fff4e0', fill: '#ffd000', ai: '#ffb0d0' } }],
      ['own, grey', { id: 'own', own: { mat: '#7f7f7f', card: '#808080', fill: '#8a8a80', ai: '#777777' } }],
      ['own, black', { id: 'own', own: { mat: '#000000', card: '#000000', fill: '#000033', ai: '#200000' } }],
    ];
    for (const [look, kept] of LOOKS) {
      const bad: string[] = [];
      const see = async (q: Page, where: string) => {
        await q.waitForTimeout(250);
        for (const x of await pale(q)) bad.push(`${where}: ${x}`);
        await shot(q, `${look.replace(/\W+/g, '-')}-${where}`);
      };
      const out = await page({ look: kept });
      await out.goto(B + '/');
      await out.waitForSelector('form input[type=password]');
      await see(out, 'sign-in');
      await out.context().close();
      const q = await page({ look: kept, ck: own });
      await q.goto(B + '/');
      await q.waitForSelector('.sheets article');
      await q.click('[aria-label="Ustawienia"]');
      await q.waitForSelector('dialog[open]');
      await see(q, 'settings');
      await q.keyboard.press('Escape');
      await q.click('button:has-text("Z szablonu")');
      await q.waitForSelector('dialog[open] .tpl-l');
      await see(q, 'templates');
      await q.keyboard.press('Escape');
      await board(q, id);
      await see(q, 'board');
      await q.keyboard.press('o');
      await q.waitForSelector('.fbar input');
      await see(q, 'list');
      await q.keyboard.press('Escape');
      await st(q, `(E.cardOpen = ${JSON.stringify(of('ask'))}, E.emit('ui'), 1)`);
      await q.waitForSelector('dialog[open] .askform');
      await see(q, 'question');
      await q.keyboard.press('Escape');
      await q.click('.top button:has-text("Udostępnij")');
      await q.waitForSelector('dialog[open] .pp');
      await see(q, 'share');
      await q.keyboard.press('Escape');
      await q.click('.btn.ai');
      await q.waitForSelector('.panel');
      await see(q, 'assistant');
      await q.keyboard.press('Escape');
      await st(q, `(E.pdfOpen = { id: ${JSON.stringify(of('pdf'))}, page: 1 }, E.emit('ui'), 1)`);
      await q.waitForSelector('.pdfv input');
      await see(q, 'pdf');
      await st(q, `(E.pdfOpen = null, E.emit('ui'), 1)`);
      assert.deepEqual(bad, [], look);
      // small things that show up only in the middle of a workshop
      const calm = await contrastOf(q, '<button class="ib"><sup class="calm">12</sup></button>', 'sup'),
        warm = await contrastOf(q, '<button class="ib pencil on">Plan</button>', 'button'),
        vote = await contrastOf(q, '<span class="vb act small"><button>+</button></span>', 'button'),
        tick = await contrastOf(q, '<div class="askrow"><input type="checkbox"></div>', 'input');
      assert.ok(calm.k >= 4.5, `${look}: the quiet counter on a button: ${calm.k.toFixed(2)}`);
      assert.ok(warm.k >= 4.5, `${look}: a lit button of the assistant: ${warm.k.toFixed(2)}`);
      assert.ok(vote.w >= 24 && vote.h >= 24, `${look}: plus and minus of a vote on a small note: ${vote.w}x${vote.h}`);
      assert.ok(tick.w >= 24 && tick.h >= 24, `${look}: the tick of the right answer: ${tick.w}x${tick.h}`);
      await q.context().close();
      ok(`${look}: borders of fields can be seen (3:1), small texts can be read (4.5:1), nothing is too small to hit`);
    }
  });

  // ---- on a phone: what the two windows have to press is at least 40 px
  await part('phone', async () => {
    const ph = await page({ phone: true, ck: own });
    await board(ph, id);
    await st(ph, `(E.askRun(${JSON.stringify(of('ask'))}, 'again'), 1)`).catch(() => {});
    await st(
      ph,
      `(E.els.get(${JSON.stringify(of('ask'))}).st === 'on' || E.askRun(${JSON.stringify(of('ask'))}, 'start'), 1)`,
    );
    await until(() => st(ph, `E.els.get(${JSON.stringify(of('ask'))}).st === 'on'`), 'the question is open');
    await st(ph, `(E.askAt = ${JSON.stringify(of('ask'))}, E.emit('ui'), 1)`);
    await ph.waitForSelector('.asksheet');
    const smallOn = (sel: string) =>
      ph.evaluate(
        (sel) =>
          [...document.querySelectorAll<HTMLElement>(sel)]
            .filter((e) => e.checkVisibility())
            .map((e) => {
              const r = e.getBoundingClientRect();
              return r.width < 39.5 || r.height < 39.5
                ? `${Math.round(r.width)}x${Math.round(r.height)} ${e.className} ${e.getAttribute('aria-label') ?? e.textContent}`
                : '';
            })
            .filter(Boolean),
        sel,
      );
    assert.deepEqual(await smallOn('.asksheet button, .asksheet input'), []);
    await shot(ph, 'phone-sheet');
    await ph.click('.asksheet header .ib');
    await st(ph, `(E.pdfOpen = { id: ${JSON.stringify(of('pdf'))}, page: 1 }, E.emit('ui'), 1)`);
    await ph.waitForSelector('.pdfv canvas', { timeout: 30000 });
    assert.deepEqual(await smallOn('.pdfv header button, .pdfv header a, .pdfv header input'), []);
    assert.deepEqual(
      await ph.evaluate(() =>
        [...document.querySelectorAll('.pdfv header button, .pdfv header a, .pdfv header input')]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.left < 0 || r.right > innerWidth + 0.5;
          })
          .map((e) => e.getAttribute('aria-label') ?? e.className),
      ),
      [],
      'every button of the bar is on the screen, also the last one',
    );
    await shot(ph, 'phone-pdf');
    // a window on a phone: its buttons are 40 px too
    await ph.goto(B + '/');
    await ph.waitForSelector('.sheets article');
    await ph.click('[aria-label="Ustawienia"]');
    await ph.waitForSelector('dialog[open] h2');
    assert.deepEqual(await smallOn('dialog[open] header .ib, dialog[open] .btn'), []);
    await shot(ph, 'phone-settings');
    await ph.context().close();
    ok('on a phone the buttons of both windows are at least 40 px');
  });

  // ---- a browser that knows no plain-text field (F11): the note is edited all the same, and stays plain
  await part('write', async () => {
    const write = async (old: boolean) => {
      const w = await page({ ck: own, old: old ? ['plain'] : [] });
      const wid = (await post('/boards', { title: old ? 'Stara' : 'Nowa' }, own)).j.id;
      await board(w, wid);
      await w.keyboard.press('n');
      await w.keyboard.press('Enter');
      await w.waitForSelector('.te [contenteditable]');
      assert.equal(await w.getAttribute('.te [role=textbox]', 'contenteditable'), old ? 'true' : 'plaintext-only');
      const text = () => st(w, 'E.all.find((e) => e.t === "sticky").text') as Promise<string>;
      // what the field holds besides text and line breaks; the browser's own plain-text field parts lines with a box of its own
      const markup = () =>
        w.evaluate(
          (old) =>
            [...document.querySelectorAll('.te [role=textbox] *')]
              .map((e) => e.tagName)
              .filter((t) => t !== 'BR' && (old || t !== 'DIV')),
          old,
        );
      await w.keyboard.type('Raz');
      await w.keyboard.press('Enter');
      await w.keyboard.type('dwa');
      await until(async () => (await text()) === 'Raz\ndwa', 'two lines: ' + JSON.stringify(await text()));
      await w.keyboard.press('Enter');
      await w.keyboard.press('Enter');
      await w.keyboard.type('trzy');
      await until(async () => (await text()) === 'Raz\ndwa\n\ntrzy', 'an empty line: ' + JSON.stringify(await text()));
      // bold and slanted from the keyboard: the letters stay as they are (Ctrl+B changes the whole note, which is its own setting)
      await w.keyboard.press('ControlOrMeta+a');
      await w.keyboard.press('ControlOrMeta+i');
      await w.keyboard.press('ControlOrMeta+u');
      await w.keyboard.press('End');
      assert.deepEqual(await markup(), [], 'no slanted or underlined letters');
      // pasted from a page with headings and bold letters: only the words come
      await w.evaluate(() =>
        navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob(['<h1>Tytuł</h1><p><b>gruby</b> i <i>pochyły</i></p>'], { type: 'text/html' }),
            'text/plain': new Blob(['Tytuł\ngruby i pochyły'], { type: 'text/plain' }),
          }),
        ]),
      );
      await w.keyboard.press('ControlOrMeta+a');
      await w.keyboard.press('ControlOrMeta+v');
      await until(async () => (await text()) === 'Tytuł\ngruby i pochyły', 'pasted: ' + JSON.stringify(await text()));
      assert.deepEqual(await markup(), [], 'nothing but text after pasting');
      // dropped from another window: only the words, where they were dropped
      if (old) {
        await w.evaluate(() => {
          const d = document.querySelector<HTMLElement>('.te [role=textbox]')!,
            r = d.getBoundingClientRect(),
            dt = new DataTransfer();
          dt.setData('text/html', '<b>upuszczone</b>');
          dt.setData('text/plain', ' upuszczone');
          const g = document.createRange();
          g.selectNodeContents(d);
          const end = [...g.getClientRects()].pop() ?? r;
          d.dispatchEvent(
            new DragEvent('drop', {
              bubbles: true,
              cancelable: true,
              dataTransfer: dt,
              clientX: end.right - 1,
              clientY: end.bottom - 3,
            }),
          );
        });
        await until(async () => /upuszczone/.test(await text()), 'dropped: ' + JSON.stringify(await text()));
        assert.deepEqual(await markup(), [], 'nothing but text after a drop');
        assert.equal(
          (await text()).replace(' upuszczone', ''),
          'Tytuł\ngruby i pochyły',
          'in one piece: ' + (await text()),
        );
      }
      await w.keyboard.press('Escape');
      await w.waitForSelector('.te', { state: 'detached' });
      const got = (await text()).replace(' upuszczone', '');
      // a cell of a table: Enter goes to the next row, Ctrl+B does nothing to the letters
      await st(
        w,
        `(E.add([{ ...E.make('sticky', {}), t: 'table', x: 150, y: -330, w: 300, h: 120, cells: [['', ''], ['', '']] }], false), E.edit(E.all.find((e) => e.t === 'table').id, [0, 0]), 1)`,
      );
      await w.waitForSelector('.te.cell [contenteditable]');
      await w.keyboard.type('komórka');
      await w.keyboard.press('ControlOrMeta+a');
      await w.keyboard.press('ControlOrMeta+b');
      assert.deepEqual(await markup(), [], 'no bold letters in a cell');
      await w.keyboard.press('Enter');
      // the field of the next row replaces the one above a moment later
      await until(() => st(w, 'E.editing?.cell?.[0] === 1'), 'the next row');
      await w.waitForFunction(() => document.querySelector('.te [role=textbox]')?.textContent === '');
      await w.keyboard.type('niżej');
      await w.keyboard.press('Escape');
      assert.deepEqual(await st(w, 'E.all.find((e) => e.t === "table").cells'), [
        ['komórka', ''],
        ['niżej', ''],
      ]);
      if (old) await shot(w, 'old-note');
      await w.context().close();
      return got;
    };
    const fresh = await write(false),
      aged = await write(true);
    assert.equal(aged, fresh, 'the same keys give the same text');
    ok('without a plain-text field a note is written the same way: Enter, paste, drop and shortcuts leave only text');
  });

  // ---- a browser without popovers (F11): lists and names of buttons lie over the window they belong to
  await part('pop', async () => {
    const o = await page({ ck: own, old: ['pop'] });
    await board(o, id);
    await o.click('.top button:has-text("Udostępnij")');
    await o.waitForSelector('dialog[open] .pp');
    assert.ok(await o.evaluate(() => typeof HTMLElement.prototype.showPopover !== 'function'));
    const sel = o.locator('dialog[open] .sel > button').first();
    const was = await sel.getAttribute('data-value');
    await sel.click();
    await o.waitForSelector('.float .fo');
    assert.ok(
      await o.evaluate(() => !!document.querySelector('.float')!.closest('dialog[open]')),
      'the list is in the window',
    );
    assert.ok(await onTop(o, '.float .fo'), 'every choice can be seen and hit');
    await shot(o, 'old-list');
    const other = o.locator(`.float .fo:not([data-value="${was}"]):not([aria-disabled])`).first();
    const want = await other.getAttribute('data-value');
    await other.click();
    await o.waitForSelector('.float', { state: 'detached' });
    assert.equal(await sel.getAttribute('data-value'), want, 'a click chooses');
    assert.equal(await o.locator('dialog[open]').count(), 1, 'the window stays open');
    await sel.focus();
    await o.keyboard.press('Enter');
    await o.waitForSelector('.float .fo');
    await o.keyboard.press('Escape');
    await o.waitForSelector('.float', { state: 'detached' });
    assert.equal(await o.locator('dialog[open]').count(), 1, 'Escape closes only the list');
    // the field for people: its note, and the name of a button under the pointer
    await o.fill('dialog[open] .pp input', 'nikt taki');
    await o.waitForSelector('.float .fn');
    assert.ok(await onTop(o, '.float .fn'), 'what the field for people says can be seen');
    await o.fill('dialog[open] .pp input', '');
    await o.keyboard.press('Escape');
    // this window has no button with a tip of its own, so its close button gets one, the way buttons in other windows have
    await o.evaluate(() => document.querySelector('dialog[open] header .ib')!.setAttribute('title', 'Zamknij okno'));
    await o.hover('dialog[open] header .ib');
    await o.waitForSelector('.tip');
    assert.ok(await o.evaluate(() => !!document.querySelector('.tip')!.closest('dialog[open]')));
    assert.ok(await onTop(o, '.tip'), 'the name of a button lies over the window');
    await o.mouse.move(5, 5);
    await o.keyboard.press('Escape');
    await o.waitForSelector('dialog[open]', { state: 'detached' });
    // outside a window: a list in the panel of the plan, and a name of a button on the board
    await o.hover('.top button:has-text("Udostępnij")');
    await o.waitForSelector('.tip').catch(() => {});
    if (await o.locator('.tip').count()) assert.ok(await onTop(o, '.tip'), 'a name of a button on the board');
    await o.context().close();
    const lo = await page({ old: ['pop'] });
    await lo.goto(B + '/');
    await lo.waitForSelector('.langpick .sel > button');
    await lo.click('.langpick .sel > button');
    await lo.waitForSelector('.float .fo');
    assert.ok(await onTop(lo, '.float .fo'), 'the list of languages on the first page');
    await lo.click('.float .fo[data-value="en"]');
    await lo.waitForSelector('button:has-text("Sign in")');
    await lo.context().close();
    ok('without popovers the lists and the names of buttons lie over their window, and choosing works');
  });

  // ---- a browser that cannot unpack a .zip itself (F11): a copy of all boards comes in all the same
  await part('zip', async () => {
    const zip = path.join(dir, 'kopia.zip'),
      z = new ZipFile(zip);
    const many = Array.from({ length: 400 }, (_, i) => ({
      id: 'e' + i,
      t: 'sticky',
      x: (i % 20) * 220,
      y: Math.floor(i / 20) * 220,
      w: 200,
      h: 200,
      text: 'Zażółć gęślą jaźń ' + i,
      color: 'yellow',
    }));
    z.add('Pierwsza z kopii.handyboard.json', Buffer.from(JSON.stringify({ title: 'Pierwsza z kopii', els: many })));
    z.add(
      'Druga z kopii.handyboard.json',
      Buffer.from(JSON.stringify({ title: 'Druga z kopii', els: many.slice(0, 3) })),
    );
    z.add('czytaj.txt', Buffer.from('to nie tablica'));
    z.end();
    const zp = await page({ ck: own, old: ['zip'] });
    await zp.goto(B + '/');
    await zp.waitForSelector('.sheets article');
    assert.ok(
      await zp.evaluate(() => {
        try {
          new DecompressionStream('deflate-raw');
          return false;
        } catch {
          return true;
        }
      }),
    );
    await zp.setInputFiles('main input[type=file]', zip);
    await zp.waitForSelector('.toast:has-text("Wczytane tablice: 2")');
    await zp.waitForSelector('.sheets article:has-text("Pierwsza z kopii")');
    const got = ((await (await fetch(B + '/api/boards', { headers: { cookie: own } })).json()) as any[]).find(
      (b) => b.title === 'Pierwsza z kopii',
    );
    const file = (await (
      await fetch(`${B}/api/boards/${got.id}/export/json`, { headers: { cookie: own } })
    ).json()) as any;
    assert.equal(file.els.length, 400);
    assert.ok(file.els.some((e: any) => e.text === 'Zażółć gęślą jaźń 399'));
    await zp.context().close();
    ok('a copy of all boards is read also where the browser cannot unpack it');
  });

  assert.deepEqual(errs, [], 'no errors in the browser');
  ok('no errors in the browser console');
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- browser', errs, '\n--- server', log.slice(-800));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
