// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Two editors and an agent on one board: typing holds, comments, PDF, GIF, hiding, locking, presenting. */
import { chromium, type Page } from 'playwright';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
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
const FX = path.resolve('tests/fixtures');
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbt-')),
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
const pt = (p: Page, sel: string, dx = 0.5, dy = 0.5) =>
  st(
    p,
    `(() => { const e = ${sel}; const s = E.toScreen({ x: e.x + e.w * ${dx}, y: e.y + e.h * ${dy} }); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
  ) as Promise<{ x: number; y: number }>;
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const watch = (p: Page, n: string) => {
    p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
    p.on(
      'console',
      (m) => m.type() === 'error' && !/status of 40[0-4]/.test(m.text()) && errs.push(`${n}: ${m.text()}`),
    );
  };
  const c1 = await br.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const p = await c1.newPage();
  watch(p, 'adam');
  await p.goto(B + '/setup#setup-token');
  await p.fill('input[autocomplete=name]', 'Adam');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.home-p');
  const post = (u: string, b: any = {}, m = 'POST') =>
    p.evaluate(
      async ([u, b, m]) => {
        const r = await fetch('/api' + u, {
          method: m as string,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        });
        return { s: r.status, ...(await r.json()) };
      },
      [u, b, m] as const,
    ) as Promise<any>;
  const id = (await post('/boards', { title: 'Warsztat' })).id;
  await post(`/boards/${id}/links`, { role: 'edit', on: true });
  const key = (await p.evaluate(async (i) => (await fetch(`/api/boards/${i}/share`)).json(), id)).links[0].token;
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready'), 'ready');
  const c2 = await br.newContext({
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    locale: 'pl-PL',
  });
  const g = await c2.newPage();
  watch(g, 'ola');
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.fill('input', 'Ola');
  await g.click('button.btn');
  await g.waitForSelector('.board');
  await g.goto(`${B}/b/${id}#debug`);
  await g.reload();
  await until(() => st(g, 'E.ready && E.role === "edit"'), 'ola ready');

  await g.waitForSelector('.empty');
  // a finger on a phone shows where that person is; reactions reach everybody
  const free = await until(
    () =>
      g.evaluate(() => {
        for (let y = 200; y < 700; y += 40)
          for (let x = 60; x < 340; x += 40) if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
        return null;
      }),
    'a free spot on the phone',
  );
  await g.touchscreen.tap(free.x, free.y);
  await until(() => st(p, "E.peers().some((x) => x.name === 'Ola' && E.pointer(x))"), 'cursor from a phone');
  await p.waitForSelector('.cur:has-text("Ola")');
  ok("a tap on a phone shows that person's cursor to the others");
  await st(g, "E.react('🎉')");
  await p.waitForSelector('.rx div:has-text("Ola")');
  await p.getByRole('button', { name: 'Reakcja', exact: true }).click();
  await p.click('.rx-pick button >> nth=0');
  await g.waitForSelector('.rx div:has-text("Adam")');
  await shot(g, '19-reaction');
  await p.keyboard.press('Escape');
  assert.equal(await st(p, 'E.order.length'), 0);
  ok('a reaction is seen by everybody and leaves nothing on the board');
  // one person types in a note at a time
  await st(
    p,
    "E.add([E.make('sticky', { text: 'Wspólna', x: 0, y: 0 }), E.make('sticky', { text: 'Druga', x: 260, y: 0 })], false)",
  );
  await until(() => st(g, 'E.order.length === 2'), 'notes');
  await g.waitForFunction(() => !document.querySelector('.empty'));
  await st(p, 'E.fitAll(false)');
  await st(g, 'E.fitAll(false)');
  const N = "E.order.find((e) => e.text?.startsWith('Wspólna'))";
  await st(g, `E.edit(${N}.id)`);
  await g.waitForSelector('.te [contenteditable]');
  await g.keyboard.type(' notatka');
  await until(() => st(p, `E.busy(${N}.id)?.name === 'Ola'`), 'hold seen');
  await p.waitForSelector('.held:has-text("Ola edytuje")');
  await shot(p, '20-typing');
  const c = await pt(p, N);
  await p.mouse.dblclick(c.x, c.y);
  assert.equal(await st(p, 'E.editing'), null);
  await p.waitForSelector('.toast:has-text("Ola właśnie to edytuje")');
  const x0 = await st(p, `${N}.x`);
  await p.mouse.move(c.x, c.y);
  await p.mouse.down();
  await p.mouse.move(c.x + 120, c.y + 60, { steps: 5 });
  await p.mouse.up();
  await st(p, `(E.sel = new Set([${N}.id]), E.remove(), E.patch([${N}.id], { color: 'pink' }))`);
  assert.deepEqual(await st(p, `[${N}.x, ${N}.color, ${N}.text]`), [x0, 'yellow', 'Wspólna notatka']);
  ok('a note somebody types in cannot be edited, moved, recoloured or deleted by others');
  await st(p, 'E.step(false)');
  assert.equal(await st(p, `!!${N}`), true);
  ok('undo does not touch it either');
  const tok = (await post('/tokens', { name: 'Claude', level: 'write' })).token;
  const ag = new Client({ name: 't', version: '1' }, { versionNegotiation: { mode: 'auto' } } as any);
  await ag.connect(
    new StreamableHTTPClientTransport(new URL(B + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + tok } },
    }),
  );
  const call = async (n: string, a: any = {}) => {
    const r: any = await ag.callTool({ name: n, arguments: { board_id: id, ...a } });
    return { err: !!r.isError, t: r.content[0].text as string, all: r.content };
  };
  const nid = await st(p, `${N}.id`);
  const a1 = await call('update_elements', { updates: [{ id: nid, text: 'agent' }] });
  assert.ok(a1.err && /Ola is editing/.test(a1.t));
  ok('an agent has to wait as well');
  await st(g, `(E.stopEdit(), E.net.aware.setLocalState({ ...E.net.aware.getLocalState(), mv: [${N}.id] }))`);
  await until(() => st(p, `!!E.busy(${N}.id)`), 'being moved');
  const a2 = await call('update_elements', { updates: [{ id: nid, x: 900 }] });
  assert.ok(a2.err && /Ola is editing/.test(a2.t));
  await st(g, 'E.net.aware.setLocalState({ ...E.net.aware.getLocalState(), mv: undefined })');
  ok('also when somebody is only moving the note');
  await st(g, 'E.stopEdit()');
  await until(() => st(p, `!E.busy(${N}.id)`), 'released');
  await st(p, `E.edit(${N}.id)`);
  await p.waitForSelector('.te');
  await p.keyboard.press('Escape');
  ok('the note is free as soon as the person is done');
  await until(() => st(g, `!E.busy(${N}.id)`), 'the other window knows it is free');
  await st(g, `E.edit(${N}.id)`);
  await until(() => st(p, `!!E.busy(${N}.id)`), 'held');
  await g.close();
  await until(() => st(p, `!E.busy(${N}.id)`), 'released on leave');
  ok('closing the tab releases the note');
  const h = await c2.newPage();
  watch(h, 'ola');
  await h.goto(`${B}/b/${id}#debug`);
  await until(() => st(h, 'E.ready'), 'ola back');
  await Promise.all([st(p, `E.edit(${N}.id)`), st(h, `E.edit(${N}.id)`)]);
  await until(async () => +!!(await st(p, 'E.editing')) + +!!(await st(h, 'E.editing')) === 1, 'one winner');
  await p.waitForTimeout(400);
  assert.equal(+!!(await st(p, 'E.editing')) + +!!(await st(h, 'E.editing')), 1);
  await st(p, 'E.stopEdit()');
  await st(h, 'E.stopEdit()');
  ok('when two people start at once, exactly one gets the note');

  // comments
  await st(h, 'E.fitAll(false)');
  const k = await pt(h, N);
  await h.touchscreen.tap(k.x, k.y);
  assert.equal(await h.locator('.rail [aria-label="Komentarz"]').count(), 0, 'one way to comment');
  await h.tap('.ctx [aria-label^="Skomentuj"]');
  await h.waitForSelector('.tbox textarea');
  await h.fill('.tbox textarea', 'Czy to na pewno nasza decyzja?');
  await h.keyboard.press('Enter');
  await until(() => st(p, 'E.threads.length === 1 && E.unread(E.threads[0])'), 'comment');
  await p.waitForSelector('.pin.new');
  ok('comment from the phone, marked as new for the other person');
  await p.click('.pin');
  await p.waitForSelector('.talk');
  assert.equal(await st(p, 'E.unread(E.threads[0])'), false);
  await p.fill('.tbox textarea', 'Tak, od wczoraj');
  await p.keyboard.press('Enter');
  await until(() => st(h, 'E.threads[0].msgs.length === 2'), 'reply');
  await h.waitForSelector('.talk .msg:nth-child(2)');
  await shot(h, '21-comments-phone');
  await p.hover('.msg:nth-child(2)');
  await p.click('.msg:nth-child(2) [aria-label="Popraw"]');
  await p.fill('.msg .say textarea', 'Tak, od poniedziałku');
  await p.keyboard.press('Enter');
  await until(
    () => st(h, 'E.threads[0].msgs[1].text === "Tak, od poniedziałku" && E.threads[0].msgs[1].edited'),
    'edited',
  );
  ok('reply and correct it');
  /* the box for correcting has to close first, or the next words land in it */ await p.waitForSelector(
    '.msg .say textarea',
    { state: 'detached' },
  );
  await h.evaluate(() => {
    (window as any).engine.openThread(null);
  });
  await p.fill('.tbox textarea:last-of-type', 'I jeszcze jedno');
  await p.keyboard.press('Enter');
  await h.waitForSelector('.toast:has-text("I jeszcze jedno")');
  const mid = await st(p, 'E.threads[0].msgs[0].id'),
    tid = await st(p, 'E.threads[0].id');
  assert.equal(
    await h.evaluate(
      async ([i, t, m]) =>
        (
          await fetch(`/api/boards/${i}/comments/${t}/${m}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: '{"text":"x"}',
          })
        ).status,
      [id, tid, await st(p, 'E.threads[0].msgs[1].id')],
    ),
    403,
  );
  void mid;
  ok("a new reply is announced; nobody can rewrite another person's comment");
  await p.keyboard.press('Escape');
  await st(p, 'E.openThread(null)');

  // PDF
  await p.setInputFiles('.rail input[type=file]', path.join(FX, 'zasady.pdf'));
  await until(() => st(p, "E.order.some((e) => e.t === 'pdf' && e.pages === 4)"), 'pdf', 20000);
  const D = "E.order.find((e) => e.t === 'pdf' && !e.solo)";
  await until(() => st(h, `!!(${D})`), 'pdf at ola');
  await st(p, `E.zoomTo(${D}, { anim: false })`);
  await p.waitForTimeout(500);
  await shot(p, '22-pdf-board');
  await p.click('.pbar [aria-label="Następna strona"]');
  await until(() => st(h, `${D}.page === 2`), 'page turned for all');
  const did = await st(p, `${D}.id`);
  await until(
    async () => /5 000 zł/.test((await call('read_document', { element_id: did, from_page: 2, to_page: 2 })).t),
    'agent reads',
  );
  assert.match(
    (await call('read_document', { element_id: did, from_page: 2, to_page: 2 })).t,
    /read by the browser of the person who added the file/,
    'the agent is told where the text comes from',
  );
  assert.match((await call('get_board')).t, /PDF "zasady", page 2 of 4/);
  ok('PDF on the board: pages turn for everyone, agents read the text');
  for (const w of [p, h]) {
    const get = w.waitForEvent('download');
    await w.click('.pbar [aria-label="Pobierz"]');
    const f = await get;
    assert.match(f.suggestedFilename(), /\.pdf$/);
    assert.equal(
      readFileSync((await f.path())!)
        .subarray(0, 5)
        .toString(),
      '%PDF-',
    );
  }
  ok('anybody on the board can save the PDF itself from its bar');
  await shot(p, '31-pdf-bar');
  await p.click('.pbar [aria-label="Otwórz dokument"]');
  await p.waitForSelector('.pg canvas');
  await p.waitForSelector('.textLayer span');
  assert.equal(await p.inputValue('.pdfv input'), '2');
  await p.waitForFunction(() =>
    [...document.querySelectorAll('.textLayer')].some((x) => x.textContent!.includes('Przekroczenie limitu')),
  );
  await shot(p, '23-pdf-view');
  await p.evaluate(() => {
    const s = [...document.querySelectorAll('.textLayer span')].find((x) => x.textContent!.includes('Przekroczenie'))!;
    const r = document.createRange();
    r.selectNodeContents(s);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  });
  await p.click('.pick');
  await until(
    () => st(p, "E.order.some((e) => e.t === 'sticky' && e.text.includes('Przekroczenie'))"),
    'note from selection',
  );
  await p.keyboard.press('PageDown');
  await p.waitForFunction(() => (document.querySelector('.pdfv input') as HTMLInputElement).value === '3');
  assert.equal(await st(p, `${D}.page`), 2);
  ok('reading view: own pages, selectable text, note from a selection');
  await p.click('.pdfv [aria-label="Rozłóż strony na tablicy"]');
  await until(() => st(p, "E.order.filter((e) => e.t === 'pdf' && e.solo).length === 4"), 'unfolded', 15000);
  await p.waitForTimeout(600);
  await shot(p, '24-pdf-unfolded');
  await until(
    async () => (await c1.request.get(B + (await st(p, `${D}.src`)).replace('.pdf', '.p4.jpg'))).ok(),
    'page picture stored',
  );
  ok('pages laid out side by side');
  const f1 = await st(p, `${D}.src`);
  assert.equal((await fetch(B + f1)).status, 401);
  assert.equal((await c1.request.post(`${B}/api/boards/${id}/files`, { data: 'nie jest plikiem' })).status(), 400);
  ok('documents are private to the board');
  await h.evaluate(() => {
    const E = (window as any).engine;
    const e = E.order.find((x: any) => x.t === 'pdf' && !x.solo);
    E.zoomTo(e, { anim: false });
    E.edit(e.id);
  });
  await h.waitForSelector('.pg canvas');
  await shot(h, '25-pdf-phone');
  await h.evaluate(
    `(() => { const b = document.querySelector('.pages'); const T = (x, i) => new Touch({ identifier: i, target: b, clientX: x, clientY: 400 }); for (const [n, t] of [['touchstart', [T(150, 1), T(240, 2)]], ['touchmove', [T(100, 1), T(290, 2)]], ['touchend', []]]) b.dispatchEvent(new TouchEvent(n, { touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true })); })()`,
  );
  await until(
    async () => (await h.evaluate(() => (document.querySelector('.pg') as HTMLElement).offsetWidth)) > 600,
    'pinch zoom',
  );
  await h.click('.pdfv [aria-label="Zamknij"]');
  const other = (await post('/boards', { title: 'Druga' })).id;
  const cp = await post(`/boards/${other}/files/copy`, { src: f1 });
  assert.ok((await c1.request.get(B + cp.src)).ok());
  assert.equal(
    await h.evaluate(
      async ([a, s]) =>
        (
          await fetch(`/api/boards/${a}/files/copy`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ src: s }),
          })
        ).status,
      [id, cp.src],
    ),
    404,
  );
  ok('pasting to another board brings the file; no copying from boards you cannot see');

  // GIF
  await p.setInputFiles('.rail input[type=file]', path.join(FX, 'ruch.gif'));
  await until(() => st(p, "E.order.some((e) => e.t === 'image' && e.src.endsWith('.gif'))"), 'gif');
  const G = "E.order.find((e) => e.src?.endsWith('.gif'))";
  await st(p, `(E.sel.clear(), E.zoomTo(${G}, { anim: false }), E.emit('ui'))`);
  await p.waitForTimeout(400);
  const px = () =>
    p.evaluate(() => {
      const E = (window as any).engine;
      const e = E.order.find((x: any) => x.src?.endsWith('.gif'));
      const c = document.querySelector('canvas')!;
      const k = c.width / E.size.w;
      const a = E.toScreen({ x: e.x, y: e.y + e.h / 2 }),
        b = E.toScreen({ x: e.x + e.w, y: e.y + e.h / 2 });
      const d = c.getContext('2d')!.getImageData(a.x * k, a.y * k, (b.x - a.x) * k, 1).data;
      let i = 0;
      while (i < d.length && d[i] > 120) i += 4;
      return i;
    });
  const seenPx = new Set<number>();
  for (let i = 0; i < 8; i++) {
    seenPx.add(await px());
    await p.waitForTimeout(130);
  }
  assert.ok(seenPx.size >= 4, 'moves: ' + [...seenPx]);
  await st(p, `E.patch([${G}.id], { still: true })`);
  await p.waitForTimeout(250);
  const s1 = await px();
  await p.waitForTimeout(350);
  assert.equal(await px(), s1);
  ok('GIF plays on the board and can be paused');

  // somebody walks away in the middle of editing
  {
    await st(
      p,
      "E.add([{ ...E.make('sticky', { text: 'Zostawiona' }), id: 'idle1', x: 3000, y: 0 }, { ...E.make('card', { text: 'Karta' }), id: 'idle2', x: 3300, y: 0 }], false)",
    );
    await until(() => st(h, "!!E.els.get('idle2')"), 'elements to leave');
    const old = '(E.ed = { ...E.ed, at: E.now() - 58e3 }, 1)';
    await st(p, 'E.zoomTo({ x: 2900, y: -100, w: 900, h: 500 }, { anim: false })');
    await st(p, "E.edit('idle1')");
    await p.waitForSelector('.board [contenteditable], [contenteditable]');
    await p.waitForTimeout(150);
    await p.keyboard.press('End');
    await p.keyboard.type(' x');
    await until(() => st(h, "!!E.busy('idle1')"), 'held');
    await st(p, '(E.ed = { ...E.ed, at: E.now() - 20e3 }, 1)');
    await p.keyboard.press('ArrowLeft');
    assert.ok(await st(p, 'E.now() - E.ed.at < 3000'), 'moving in the text counts as being here');
    await st(p, old);
    await until(() => st(p, '!E.editing'), 'closed by itself');
    assert.deepEqual(
      await st(p, "[[...E.sel], E.els.get('idle1').text]"),
      [['idle1'], 'Zostawiona x'],
      'saved, and still selected',
    );
    assert.equal(await p.locator('[contenteditable]').count(), 0);
    await until(() => st(h, "!E.busy('idle1')"), 'free for others');
    await st(p, "E.edit('idle1')");
    await p.waitForSelector('[contenteditable]');
    await p.waitForTimeout(150);
    await st(p, old);
    await p.keyboard.press('z');
    assert.deepEqual(
      await st(p, "[!!E.editing, E.els.get('idle1').text]"),
      [false, 'Zostawiona x'],
      'the first key after a long sleep writes nothing',
    );
    await st(p, "E.edit('idle2')");
    await p.waitForSelector('.dlg textarea, dialog textarea, [role=dialog] textarea');
    await p.waitForTimeout(150);
    await p.keyboard.press('End');
    await p.keyboard.type(' po');
    await st(p, old);
    await until(() => st(p, '!E.cardOpen'), 'a card too');
    assert.equal(await st(p, "E.els.get('idle2').text"), 'Karta po');
    await st(p, "(E.remove(['idle1', 'idle2']), E.select([]))");
    ok('an editor left alone for a minute saves, closes and frees the element');
  }
  // hiding and locking
  await post(`/boards/${id}/history`, {});
  await st(
    p,
    "E.add([{ ...E.make('frame', { text: 'Zadanie 2', w: 500, h: 300 }), x: 0, y: 2600 }, E.make('sticky', { text: 'Odpowiedź', x: 60, y: 2660 }), { ...E.make('frame', { text: 'Zadanie 1', w: 500, h: 300 }), x: 600, y: 2600 }, E.make('sticky', { text: 'Pytanie', x: 660, y: 2660 })], false)",
  );
  await until(() => st(h, "E.order.some((e) => e.text === 'Odpowiedź')"), 'frames');
  const F = "E.all.find((e) => e.text === 'Zadanie 2')";
  await st(p, `E.hide([${F}.id])`);
  await until(
    () => st(h, "!E.order.some((e) => e.text === 'Odpowiedź') && E.order.some((e) => e.text === 'Zadanie 2')"),
    'covered',
  );
  await st(p, 'E.zoomTo({ x: -40, y: 2540, w: 1200, h: 420 }, { anim: false })');
  await shot(p, '26-covered');
  assert.equal((await st(h, "E.search('Odpowiedź')")).length, 0);
  const seenByOut = await (await c2.request.get(`${B}/api/boards/${id}/export/svg`)).text();
  assert.ok(!seenByOut.includes('Odpowiedź') && seenByOut.includes('Pytanie'));
  assert.match((await call('get_board')).t, /Odpowiedź.*\[hidden from participants\]/);
  ok('a covered frame hides its contents on screen, in search and in exports');
  await st(p, 'E.toggleHidden()');
  assert.ok(await st(p, "E.order.some((e) => e.text === 'Odpowiedź')"));
  await shot(p, '27-show-hidden');
  await st(p, 'E.toggleHidden()');
  await st(p, `E.reveal([${F}.id])`);
  await until(() => st(h, "E.order.some((e) => e.text === 'Odpowiedź')"), 'revealed');
  ok('reveal brings it back');
  await st(p, `E.patch([${F}.id], { lock: 'owner' })`);
  await until(() => st(h, `${F}.lock === 'owner'`), 'locked');
  await st(h, `E.select([${F}.id])`);
  await h.waitForSelector('.ctx:has-text("Zablokował właściciel")');
  await st(h, `(E.sel = new Set([${F}.id]), E.remove(), E.patch([${F}.id], { text: 'zmiana' }))`);
  assert.equal(await st(h, `${F}.text`), 'Zadanie 2');
  ok('owner lock: others cannot change or unlock');
  await st(h, 'E.select([])');
  {
    const Z = "E.all.find((e) => e.text === 'Zadanie 1')",
      Q = "E.all.find((e) => e.text === 'Pytanie')",
      row = '.fr:has-text("Zadanie 1") ';
    const open = await p.locator('.fr').count();
    if (!open) await p.click('.top [aria-label="Ramki i kolejność slajdów"]');
    await p.click(row + '[aria-label="Zablokuj"]');
    await until(() => st(h, `${Z}.lock === true`), 'locked from the panel');
    await shot(p, '32-frame-lock');
    const xy = (q: string) => st(h, `[${q}.x, ${q}.y]`) as Promise<number[]>;
    await st(h, 'E.zoomTo({ x: 500, y: 2500, w: 900, h: 500 }, { anim: false })');
    const drag = async (x: number, y: number) => {
      const c = await st(
        h,
        `(() => { const s = E.toScreen({ x: ${x}, y: ${y} }), r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
      );
      await h.mouse.move(c.x, c.y);
      await h.mouse.down();
      await h.mouse.move(c.x + 60, c.y + 20, { steps: 6 });
      await h.mouse.up();
      await st(h, 'E.select([])');
      await h.waitForTimeout(120);
    };
    const [z0, q0] = [await xy(Z), await xy(Q)];
    await drag(1050, 2860);
    await drag(640, 2588);
    assert.deepEqual([await xy(Z), await xy(Q)], [z0, q0], 'a locked frame stays, with what is in it');
    await drag(750, 2750);
    assert.deepEqual(await xy(Z), z0);
    assert.notDeepEqual(await xy(Q), q0, 'a note in it still moves');
    await p.click(row + '[aria-label="Zakryj"]');
    await until(() => st(h, `${Z}.hid === true && ${Z}.lock === true`), 'covered while locked');
    await p.click(row + '[aria-label="Odsłoń"]');
    await until(() => st(h, `!${Z}.hid`), 'shown again');
    assert.equal(await h.locator('.fr').count(), 0);
    await p.click(row + '[aria-label="Odblokuj"]');
    await until(() => st(h, `!${Z}.lock`), 'unlocked');
    if (!open) await p.click('.panel header [aria-label="Zamknij"]').catch(() => p.keyboard.press('Escape'));
    ok('a frame is locked in the list of frames: it stays, notes in it move, and it can still be covered');
  }

  // presenting
  const whole = async (q: Page) => {
    await q.waitForTimeout(800);
    const a = await st(q, 'E.view()');
    await st(q, 'E.fitAll(false)');
    const b = await st(q, 'E.view()');
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) < b.w / 50;
  };
  await p.click('.top [aria-label="Ramki i kolejność slajdów"]');
  await p.waitForSelector('.fr');
  assert.deepEqual((await st(p, 'E.frames().map((f) => f.text)')).slice(-2), ['Zadanie 2', 'Zadanie 1']);
  const q1 = "E.all.find((e) => e.text === 'Zadanie 1')";
  await st(p, `E.reorder(${q1}.id, 0)`);
  await until(() => st(h, "E.slides()[0].text === 'Zadanie 1'"), 'order shared');
  await p.click('.fr:nth-child(2) [aria-label="Pomiń w prezentacji"]');
  await until(() => st(p, 'E.slides().length === E.frames().length - 1'), 'skipped');
  await p.waitForTimeout(900);
  await shot(p, '28-frames');
  await p.click('.fbar .btn');
  await p.waitForSelector('.slides');
  await h.waitForSelector('.follow:has-text("Adam prezentuje")');
  await shot(p, '29-presenting');
  ok('frames panel: order, skipping, start');
  await h.click('.follow');
  await h.waitForSelector('.slides .wh');
  assert.equal(await st(h, 'E.stage().text'), 'Zadanie 1');
  await p.keyboard.press('ArrowRight');
  await until(() => st(h, "E.stage().text === 'Zadanie 2'"), 'viewer follows');
  const vis = await st(
    h,
    '(() => { const s = E.stage(), v = E.view(); return s.x >= v.x - 1 && s.x + s.w <= v.x + v.w + 1; })()',
  );
  await h.waitForTimeout(500);
  assert.ok(
    vis ||
      (await st(
        h,
        '(() => { const s = E.stage(), v = E.view(); return s.x >= v.x - 1 && s.x + s.w <= v.x + v.w + 1; })()',
      )),
  );
  ok('a viewer joins and sees every slide fitted to their own screen');
  await p.keyboard.press('l');
  await p.mouse.move(500, 400);
  await p.mouse.move(700, 430, { steps: 8 });
  await until(() => st(h, '[...E.trails.values()].some((l) => l.length > 1)'), 'laser');
  await shot(h, '30-viewer-phone');
  ok('laser pointer reaches the viewers');
  await h.click('.slides [aria-label="Zakończ"]');
  await until(() => st(h, 'E.watching === null'), 'left');
  assert.ok(await whole(h), 'after leaving, the board fits the screen that is left');
  await p.mouse.move(690, 790);
  await p.click('.slides [aria-label="Wskaźnik"]');
  await h.setViewportSize({ width: 900, height: 800 });
  await p.click('.slides button:has-text("Prowadź")');
  await h.waitForSelector('.slides .wh');
  await h.waitForTimeout(400);
  await p.keyboard.press('Escape');
  await until(() => st(h, 'E.watching === null && E.present === null'), 'ended');
  assert.ok(await whole(h), 'after the end, the board fits the screen that is left');
  await h.setViewportSize({ width: 390, height: 780 });
  ok(
    'the host can bring everyone in; the end closes it for all; the board fits the screen again once the bars are back',
  );
  // a workshop plan: one button moves everybody to the step, starts its timer and its kind of work
  await st(p, 'E.slide(null)');
  await st(h, 'E.watch(null)');
  await p.waitForSelector('.top');
  await st(
    p,
    "E.add([{ ...E.make('frame', { text: 'Burza', w: 800, h: 600 }), x: 5000, y: 0 }, E.make('sticky', { text: 'Pomysł', x: 5100, y: 100 }), { ...E.make('frame', { text: 'Wybór', w: 800, h: 600 }), x: 6200, y: 0, hid: true }], false)",
  );
  await until(() => st(h, "E.all.some((e) => e.text === 'Burza')"), 'frames for the plan');
  await st(
    p,
    "E.planSet({ steps: [{ id: 's1', title: 'Pomysły', min: 5, act: 'write', frame: E.all.find((e) => e.text === 'Burza').id }, { id: 's2', title: 'Wybieramy', min: 0, act: 'vote', per: 2, frame: E.all.find((e) => e.text === 'Burza').id }, { id: 's3', title: 'Decyzja', min: 3, act: 'talk', frame: E.all.find((e) => e.text === 'Wybór').id }] })",
  );
  await p.click('.top [aria-label="Warsztat"]');
  await p.click('.mi:has-text("Plan warsztatu")');
  await p.waitForSelector('.plan .st >> nth=2');
  assert.equal(await p.inputValue('.plan .st >> nth=0 >> .st1 input'), 'Pomysły');
  await p.fill('.plan .st >> nth=0 >> .st2 input[type=number]', '7');
  await until(() => st(h, 'E.meta.plan.steps[0].min === 7'), 'plan edited');
  assert.equal(await st(h, '!!E.planStep()'), false);
  const sees = (pg: Page, name: string) =>
    until(
      () =>
        st(
          pg,
          `(() => { const f = E.all.find((e) => e.text === '${name}'); const v = E.view(); return !!f && v.x <= f.x && v.y <= f.y && v.x + v.w >= f.x + f.w && v.y + v.h >= f.y + f.h && v.w < f.w * 4; })()`,
        ),
      'looks at ' + name,
    );
  await p.click('.panel button:has-text("Rozpocznij warsztat")');
  await h.waitForSelector('.stepbar:has-text("Pomysły")');
  await h.waitForSelector('.stepbar:has-text("1/3")');
  await sees(h, 'Burza');
  await sees(p, 'Burza');
  await until(() => st(h, '!!E.meta.priv && Math.abs(E.meta.timer.dur - 7 * 60e3) < 1'), 'silent writing with a timer');
  await shot(h, '31-step-phone');
  await shot(p, '31-plan');
  ok(
    'starting the workshop brings everybody to the first step, fitted to their own screen, with its timer and silent writing',
  );
  await p.click('.stepbar .next');
  await h.waitForSelector('.stepbar:has-text("Wybieramy")');
  await until(
    () =>
      st(h, "!E.meta.priv && !E.meta.timer && E.meta.vote?.on === true && E.meta.vote.per === 2 && E.tool === 'vote'"),
    'notes revealed, vote started',
  );
  ok('"Next" reveals the notes and starts the vote of the next step');
  await p.click('.stepbar .next');
  await h.waitForSelector('.stepbar:has-text("3/3")');
  await until(() => st(h, 'E.meta.vote?.on === false && !!E.meta.timer'), 'vote ended');
  await until(() => st(p, "!E.all.find((e) => e.text === 'Wybór').hid"), 'frame uncovered');
  await sees(h, 'Wybór');
  assert.equal(await p.textContent('.stepbar .next'), 'Zakończ');
  ok('the next step ends the vote, uncovers its hidden frame and moves everybody there');
  await p.click('.stepbar .next');
  await h.waitForSelector('.stepbar', { state: 'detached' });
  await until(() => st(h, '!E.meta.plan.on && !E.meta.timer && E.meta.plan.steps.length === 3'), 'ended');
  ok('finishing keeps the plan and stops the timer');
  // agents can read and write the plan but never run it; the assistant is offered before, during and after
  {
    const g1 = await call('get_plan');
    assert.ok(
      !g1.err &&
        /not running/.test(g1.t) &&
        /1\. Pomysły \| 7 min \| write \| frame "Burza"/.test(g1.t) &&
        /2\. Wybieramy \| 0 min \| vote \(2 votes each\)/.test(g1.t),
      g1.t,
    );
    const burza = await st(p, "E.all.find((e) => e.text === 'Burza').id");
    const w1 = await call('set_plan', {
      steps: [
        { title: 'Układamy', minutes: 4, kind: 'group', frame_id: burza },
        { title: 'Wybór', minutes: 2, kind: 'vote', votes_each: 1 },
      ],
    });
    assert.ok(!w1.err && /2 steps, 6 min/.test(w1.t), w1.t);
    await until(
      () =>
        st(
          h,
          "E.meta.plan.steps.length === 2 && E.meta.plan.steps[0].act === 'group' && E.meta.plan.steps[1].per === 1 && !E.meta.plan.on",
        ),
      'plan from an agent',
    );
    const tok2 = (await post('/tokens', { name: 'Ostrożny', level: 'propose' })).token;
    const ag2 = new Client({ name: 't2', version: '1' }, { versionNegotiation: { mode: 'auto' } } as any);
    await ag2.connect(
      new StreamableHTTPClientTransport(new URL(B + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + tok2 } },
      }),
    );
    const r2: any = await ag2.callTool({
      name: 'set_plan',
      arguments: { board_id: id, steps: [{ title: 'Inny', minutes: 1, kind: 'talk' }] },
    });
    assert.ok(r2.isError && /already has a plan/.test(r2.content[0].text));
    await ag2.close();
    await st(p, 'E.planGo(0)');
    await h.waitForSelector('.stepbar:has-text("Układamy")');
    const w2 = await call('set_plan', { steps: [{ title: 'W trakcie', minutes: 1, kind: 'talk' }] });
    assert.ok(w2.err && /running/.test(w2.t));
    assert.match((await call('get_plan')).t, /step 1 of 2[\s\S]*Układamy[^\n]*NOW/);
    ok('an agent reads and writes the plan, a careful one only when there is none, and nobody but a person runs it');
    const asked = (t: string) => p.waitForSelector(`.chat .m.user:has-text("${t}")`);
    await p.click('.stepbar [aria-label="Pogrupuj z AI"]');
    await asked('Pogrupuj karteczki w tej ramce');
    assert.equal(await h.locator('.stepbar [aria-label="Pogrupuj z AI"]').count(), 0);
    await st(p, 'E.planGo(null)');
    await p.click('.top [aria-label="Warsztat"]');
    await p.click('.mi:has-text("Plan warsztatu")');
    await p.click('.panel button:has-text("Podsumuj warsztat z AI")');
    await asked('Podsumuj warsztat');
    await st(p, 'E.planSet({ steps: [] })');
    await p.click('.top [aria-label="Warsztat"]');
    await p.click('.mi:has-text("Plan warsztatu")');
    await p.click('.panel button:has-text("Ułóż plan z AI")');
    await p.fill('.askf input', 'Retro, 45 minut, 8 osób');
    await p.click('.askf .btn:has-text("Zaproponuj plan")');
    await asked('Retro, 45 minut, 8 osób');
    assert.equal(await p.locator('.chat >> text=set_plan').count(), 0, 'the long instruction is for the model only');
    await p.click('.top [aria-label="Warsztat"]');
    await p.click('.mi:has-text("Plan warsztatu")');
    await p.waitForSelector('.panel .plan');
    ok(
      'the assistant is one click away before the workshop, at a grouping step and after it, and only for people with an account',
    );
  }
  // an agent keeps what the layout means: it puts notes on a background, into a table cell or next to an element, and does not pull them off
  {
    const el = (t: string) =>
      st(
        p,
        `(() => { const e = E.all.find((x) => x.text === ${JSON.stringify(t)}); return e && { id: e.id, x: e.x, y: e.y, w: e.w, h: e.h }; })()`,
      );
    const ad = await call('add_elements', {
      mode: 'apply',
      elements: [
        { type: 'sticky', text: 'Lewy róg', on: 'bg', left: 10, top: 15 },
        { type: 'sticky', text: 'Wolne miejsce', on: 'bg' },
        { type: 'shape', ref: 'bg', shape: 'rect', x: 9000, y: 9000, width: 1000, height: 600, text: 'Mapa rynku' },
        {
          type: 'table',
          ref: 't',
          x: 9000,
          y: 10000,
          width: 600,
          cells: [
            ['Etap', 'Szuka', 'Kupuje'],
            ['Emocje', 'Długi opis w komórce.\nDruga linia.\nTrzecia linia.\nCzwarta linia.\nPiąta linia.', ''],
          ],
        },
        { type: 'sticky', text: 'Stres', on: 't', row: 2, column: 3 },
        { type: 'sticky', text: 'Przy rogu', near: 'kr' },
        { type: 'sticky', ref: 'kr', text: 'Prawy dół', on: 'bg', left: 90, top: 80 },
        { type: 'sticky', text: 'Obok mapy', near: 'bg' },
      ],
    });
    assert.ok(!ad.err && !/Check the layout/.test(ad.t), ad.t);
    await until(async () => !!(await el('Obok mapy')), 'elements from the agent');
    const bg = await el('Mapa rynku'),
      lr = await el('Lewy róg'),
      wm = await el('Wolne miejsce'),
      ob = await el('Obok mapy');
    assert.ok(Math.abs(lr.x + lr.w / 2 - 9100) <= 1 && Math.abs(lr.y + lr.h / 2 - 9090) <= 1, JSON.stringify(lr));
    assert.ok(
      wm.x >= 9000 &&
        wm.x + wm.w <= 10000 &&
        wm.y >= 9000 &&
        wm.y + wm.h <= 9600 &&
        (wm.x >= lr.x + lr.w || wm.y >= lr.y + lr.h),
    );
    assert.ok(ob.x >= 10000 && ob.x < 10100 && ob.y === 9000, JSON.stringify(ob));
    const gb = (await call('get_board')).t;
    assert.match(
      gb,
      /\[rect\] Mapa rynku[^\n]*\n\s+lying on it \(4\):\n\s+- \[10% from left, 15% from top\] \(yellow sticky\) Lewy róg/,
    );
    assert.match(gb, /\[row 2 "Emocje", column 3 "Kupuje"\] \(yellow sticky\) Stres/);
    const no = await call('organize', { groups: [{ title: 'Grupa', ids: [lr.id, wm.id] }] });
    assert.ok(no.err && /lie on a shape "Mapa rynku"/.test(no.t) && /take_off/.test(no.t), no.t);
    assert.equal((await el('Lewy róg')).x, lr.x);
    const mv = await call('update_elements', { mode: 'apply', updates: [{ id: bg.id, x: 9500, y: 9200 }] });
    assert.ok(!mv.err && /element\(s\) lying on what you moved went along/.test(mv.t), mv.t);
    await until(
      async () =>
        (await el('Lewy róg')).x === lr.x + 500 &&
        (await el('Lewy róg')).y === lr.y + 200 &&
        (await el('Obok mapy')).x === ob.x,
      'notes travel with their background, the neighbour stays',
    );
    const ov = await call('add_elements', {
      mode: 'apply',
      elements: [{ type: 'sticky', text: 'Na wierzchu', x: ob.x + 20, y: ob.y + 20 }],
    });
    assert.ok(!ov.err && /Check the layout: 1 of your elements lies on top/.test(ov.t) && ov.t.includes(ob.id), ov.t);
    const tk = await call('add_elements', {
      mode: 'apply',
      elements: [{ type: 'sticky', text: 'To samo miejsce', on: bg.id, left: 10, top: 15 }],
    });
    assert.ok(
      !tk.err &&
        /Placed differently than asked:\nElement 1 "To samo miejsce" went to \d+% from left, \d+% from top instead of 10%, 15%/.test(
          tk.t,
        ) &&
        !/Check the layout/.test(tk.t),
      tk.t,
    );
    const e1 = await call('add_elements', { elements: [{ type: 'sticky', text: 'bez tła', left: 10 }] });
    assert.ok(e1.err && /Element 1 "bez tła": left, top, row and column need "on"/.test(e1.t), e1.t);
    const e2 = await call('add_elements', {
      elements: [
        { type: 'sticky', text: 'ok' },
        { type: 'sticky', text: 'na karteczce', on: lr.id },
      ],
    });
    assert.ok(e2.err && /Element 2 "na karteczce": .*is a note, not a background/.test(e2.t), e2.t);
    assert.ok(!(await el('ok')), 'a refused call adds nothing');
    const vw = await call('view_board', { element: bg.id, guides: true });
    assert.ok(
      !vw.err &&
        /ruler is in percent/.test(vw.t) &&
        vw.all.some((c: any) => c.type === 'image' && c.data.length > 2000),
      vw.t,
    );
    const pr = await el('Przy rogu'),
      b2 = await el('Mapa rynku');
    assert.ok(
      pr.x >= b2.x && pr.x + pr.w <= b2.x + b2.w && pr.y >= b2.y && pr.y + pr.h <= b2.y + b2.h,
      'a neighbour of a note on a background stays on that background',
    );
    const tid = await st(p, "E.all.find((e) => e.t === 'table' && e.cells[1][0] === 'Emocje').id");
    const small = await call('add_elements', { elements: [{ type: 'sticky', text: 'x', on: tid, row: 1, column: 1 }] });
    assert.ok(small.err && /too small to read/.test(small.t), small.t);
    const nocell = await call('add_elements', { elements: [{ type: 'sticky', text: 'x', on: tid }] });
    assert.ok(nocell.err && /which cell/.test(nocell.t), nocell.t);
    const bad = await call('add_elements', { elements: [{ type: 'sticky', text: 'x', on: tid, row: 9, column: 1 }] });
    assert.ok(bad.err && /2 rows and 3 columns/.test(bad.t), bad.t);
    const big = await call('update_elements', {
      mode: 'apply',
      updates: [{ id: tid, row_heights: [0, 260], x: 9100 }],
    });
    assert.ok(!big.err, big.t);
    await until(
      async () =>
        (await st(p, `E.els.get('${tid}').h`)) > 280 &&
        (await st(
          p,
          `(() => { const t = E.els.get('${tid}'), n = E.all.find((e) => e.text === 'Stres'); return E.cellAt(t, { x: n.x + n.w / 2, y: n.y + n.h / 2 }).join(); })()`,
        )) === '1,2',
      'an agent resizes a row and moves the table, the note stays in its cell',
    );
    ok(
      'an agent puts notes on a background, in a table cell and next to an element, is warned when it covers things, and cannot regroup notes off their background unasked',
    );
  }
  // a note is square or wide: from the toolbar for new ones, from the bar above for existing ones
  {
    await st(p, "E.setTool('select')");
    const sid = await st(p, "E.all.find((e) => e.t === 'sticky' && !e.lock && Math.abs(e.w - e.h) < 2).id");
    const was = await st(
      p,
      `(() => { const e = E.els.get('${sid}'); return { w: e.w, h: e.h, cx: e.x + e.w / 2 }; })()`,
    );
    await st(p, `(E.fitAll(false), E.select(['${sid}']))`);
    await p.click('[aria-label="Zmień na prostokąt"]');
    await until(
      () =>
        st(
          h,
          `(() => { const e = E.els.get('${sid}'); return e.w > e.h * 1.7 && e.h === ${was.h} && Math.abs(e.x + e.w / 2 - ${was.cx}) <= 1; })()`,
        ),
      'wide note at the other person',
    );
    await p.click('[aria-label="Zmień na kwadrat"]');
    await until(() => st(h, `E.els.get('${sid}').w === ${was.w}`), 'square again');
    await st(p, "(E.select([]), E.setTool('sticky'))");
    await p.click('.opts .seg button:has-text("Prostokąt")');
    assert.equal(await st(p, 'E.opt.wide'), true);
    await p.click('.opts .seg button:has-text("Kwadrat")');
    assert.equal(await st(p, 'E.opt.wide'), false);
    await st(p, "E.setTool('select')");
    ok('a note changes between square and wide, keeping its height and its middle');
  }
  // questions and confirmations come in the app's own window, never the browser's
  const native: string[] = [];
  for (const pg of [p, h])
    pg.on('dialog', (d) => {
      native.push(d.message());
      d.dismiss().catch(() => {});
    });
  await p.click('.top .title');
  await p.waitForSelector('dialog[open].namec input[maxlength]');
  assert.equal(await p.inputValue('dialog.namec input[maxlength]'), 'Warsztat');
  await p.fill('dialog.namec input[maxlength]', '  Warsztat 2 ');
  await p.keyboard.press('Enter');
  await until(() => st(h, "E.meta.title === 'Warsztat 2'"), 'renamed');
  await p.waitForSelector('.namec', { state: 'detached' });
  await p.click('.top .title');
  await p.waitForSelector('dialog.namec input[maxlength]');
  await p.fill('dialog.namec input[maxlength]', 'Inna');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.namec', { state: 'detached' });
  await p.click('.top .title');
  await p.fill('dialog.namec input[maxlength]', 'Inna');
  await p.click('.namec .row.end .btn.quiet');
  await p.waitForSelector('.namec', { state: 'detached' });
  assert.equal(await st(p, 'E.meta.title'), 'Warsztat 2');
  await p.click('.top [aria-label="Warsztat"]');
  await p.click('.mi:has-text("Ustaw timer")');
  await p.click('dialog .tset [aria-label="Minuty"]');
  await p.keyboard.type('0230');
  await shot(p, '32-ask');
  await p.click('dialog .tset .btn');
  await until(() => st(h, 'E.meta.timer && E.meta.timer.dur === 150000'), 'timer from our own window');
  ok('a name and a time are asked for in our own window; Enter saves, Escape and Cancel change nothing');
  {
    const n0 = await st(p, 'E.threads.length');
    const tid2 = await st(p, 'E.threads[0].id');
    let who: Page | null = null;
    for (const pg of [p, h]) {
      await st(pg, 'E.fitAll(false)');
      await pg.waitForTimeout(400);
      await st(pg, `E.openThread('${tid2}')`);
      await pg.waitForSelector('.talk');
      if (await pg.$('.talk .lk.red')) {
        who = pg;
        break;
      }
      await st(pg, 'E.openThread(null)');
    }
    assert.ok(who, 'somebody can delete the thread');
    await who!.click('.talk .lk.red');
    await who!.waitForSelector('.askf .btn.danger');
    await shot(who!, '32-sure');
    await who!.click('.askf .btn.quiet');
    await who!.waitForSelector('.askf', { state: 'detached' });
    assert.equal(await st(p, 'E.threads.length'), n0);
    await who!.click('.talk .lk.red');
    await who!.click('.askf .btn.danger');
    await until(() => st(p, `E.threads.length === ${n0 - 1}`), 'thread deleted');
    assert.deepEqual(native, []);
    ok('deleting asks first in our own window, and no browser dialog ever opens');
  }
  const dr = await call('add_elements', {
    elements: [
      { type: 'doc', text: '# Instrukcja dla grupy\nNajpierw **cel**.\n- krok pierwszy\n  - szczegół', width: 500 },
    ],
    mode: 'apply',
  });
  assert.ok(!dr.err, dr.t);
  await until(
    () => st(p, `E.order.some((e) => e.t === 'doc' && e.w === 500 && e.h >= 120 && e.text.includes('**cel**'))`),
    'the document reaches the board',
  );
  const gb = (await call('get_board')).t;
  assert.ok(
    /- document "Instrukcja dla grupy"/.test(gb) && gb.includes('Najpierw cel.') && !gb.includes('**cel**'),
    'the agent reads the document as plain text: ' + gb.slice(gb.indexOf('- document'), gb.indexOf('- document') + 200),
  );
  ok('an agent writes a document with headings and a list, and reads it back');
  // an agent draws curves
  const cv = await call('add_elements', {
    elements: [
      {
        type: 'line',
        points: [
          [9000, 0],
          [9200, 150],
          [9400, 0],
        ],
      },
    ],
  });
  assert.ok(!cv.err, cv.t);
  await until(
    () => st(p, "E.all.some((e) => e.loose && e.way?.length === 2 && e.from.x === 9000 && e.ls === 'curve')"),
    'curve',
  );
  assert.match((await call('get_board')).t, /free curve from 9000,0 to 9400,0/);
  assert.match((await call('add_elements', { elements: [{ type: 'line', points: [[1, 1]] }] })).t, /at least two/);
  assert.match((await call('get_votes')).t, /\w/);
  ok('an agent draws a curve through its own points');
  assert.deepEqual(errs, []);
  ok('no errors in the browser console');
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- browser', errs, '\n--- server', log.slice(-1200));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  setTimeout(() => process.exit(), 300);
}
