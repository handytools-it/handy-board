// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Working comfortably: typing at once, note sizes, covers, bent lines, voting panel, documents, names of tools, keys for AI. */
import { choose, offered } from './pick';
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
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
// a stand-in for OpenRouter: trades a code for a key, lists models, answers
const seen: { url: string; auth?: string; j: any }[] = [];
let challenge = '';
const mock = createServer((q, r) => {
  let b = '';
  q.on('data', (d) => (b += d));
  q.on('end', () => {
    const j = b ? JSON.parse(b) : {};
    seen.push({ url: q.url!, auth: q.headers.authorization, j });
    const send = (o: any, s = 200) => {
      r.statusCode = s;
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify(o));
    };
    if (q.url === '/v1/auth/keys')
      return j.code === 'kod-1' && createHash('sha256').update(j.code_verifier).digest('base64url') === challenge
        ? send({ key: 'sk-or-tajny' })
        : send({ error: 'no' }, 403);
    if (q.url === '/v1/models')
      return send({
        data: [
          { id: 'dobry/duzy:free', context_length: 200000, supported_parameters: ['tools'] },
          { id: 'bez/narzedzi:free', context_length: 200000, supported_parameters: ['temperature'] },
          { id: 'platny/model', context_length: 200000, supported_parameters: ['tools'] },
          { id: 'text-embedding-9' },
        ],
      });
    r.setHeader('content-type', 'text/event-stream');
    const last = j.messages[j.messages.length - 1];
    const out = (o: any) => r.write(`data: ${JSON.stringify({ choices: [{ delta: o }] })}\n\n`);
    const nap = (ms: number) => new Promise((k) => setTimeout(k, ms));
    if (last.content === 'Pusto') return r.end('data: [DONE]\n\n');
    if (last.content === 'Cisza') return void r.write(': czekaj\n\n');
    if (last.content === 'Powoli')
      return void (async () => {
        r.write(': czekaj\n\n');
        await nap(1200);
        out({ reasoning: 'hm' });
        await nap(1200);
        out({
          tool_calls: [
            {
              index: 0,
              id: 'c1',
              function: {
                name: 'add_elements',
                arguments: '{"mode":"apply","elements":[{"type":"sticky","text":"raz"},',
              },
            },
          ],
        });
        await nap(1200);
        out({ tool_calls: [{ index: 0, function: { arguments: '{"type":"sticky","text":"dwa"}]}' } }] });
        r.end('data: [DONE]\n\n');
      })();
    if (last.role === 'tool')
      return void (async () => {
        await nap(1200);
        out({ content: 'Dodane.' });
        r.end('data: [DONE]\n\n');
      })();
    r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Odpowiada ' + j.model } }] })}\n\ndata: [DONE]\n\n`);
  });
}).listen(portOf(import.meta.url, 1));
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbw-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
    OPENROUTER_URL: `http://localhost:${portOf(import.meta.url, 1)}/v1`,
    AI_SILENCE_MS: '24000',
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
const scr = (p: Page, x: number, y: number) =>
  st(
    p,
    `(() => { const s = E.toScreen({ x: ${x}, y: ${y} }); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
  ) as Promise<{ x: number; y: number }>;
const drag = async (p: Page, a: { x: number; y: number }, b: { x: number; y: number }) => {
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await p.mouse.move(b.x, b.y, { steps: 4 });
  await p.mouse.up();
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
  const c1 = await br.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const p = await c1.newPage();
  watch(p, 'p');
  await p.goto(B + '/setup#setup-token');
  await p.fill('input[autocomplete=name]', 'Adam');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.home-p');
  const post = (q: Page, u: string, b: any = {}, m = 'POST') =>
    q.evaluate(
      async ([u, b, m]) => {
        const r = await fetch('/api' + u, {
          method: m as string,
          headers: { 'content-type': 'application/json' },
          body: m === 'GET' ? undefined : JSON.stringify(b),
        });
        return { s: r.status, j: await r.json() };
      },
      [u, b, m] as const,
    ) as Promise<any>;
  const id = (await post(p, '/boards', { title: 'Wygoda' })).j.id;
  await post(p, `/boards/${id}/links`, { role: 'comment', on: true });
  const key = (await post(p, `/boards/${id}/share`, {}, 'GET')).j.links[0].token;
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready'), 'ready');
  const c2 = await br.newContext({ viewport: { width: 1200, height: 800 }, locale: 'pl-PL' });
  const g = await c2.newPage();
  watch(g, 'g');
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.fill('input', 'Ola');
  await g.click('button.btn');
  await g.waitForSelector('.board');
  await g.goto(`${B}/b/${id}#debug`);
  await g.reload();
  await until(() => st(g, 'E.ready && E.role === "comment"'), 'guest');
  const T = (t: string) => `E.all.find((e) => e.text === ${JSON.stringify(t)})`;

  // picker wheel
  const W = 'E.meta.wheel',
    named = async (q: Page) =>
      (await q.locator('.wheelbox .drawn b').count()) ? q.textContent('.wheelbox .drawn b') : null,
    spinIt = () => p.click('.wheelbox button.hub');
  await p.click('.top [aria-label="Warsztat"]');
  await p.click('.mi:has-text("Koło losowania")');
  await p.waitForSelector('.wheelbox .wl');
  assert.deepEqual((await st(p, W + '.names')).sort(), ['Adam', 'Ola'], 'starts with the people who are here');
  await g.waitForSelector('.wheelbox');
  assert.equal(
    await g.locator('.wheelbox input, .wheelbox button.hub').count(),
    0,
    'a guest who cannot edit only watches',
  );
  const add = p.locator('.wheelbox .add input'),
    names = (q: Page) => st(q, W + '.names.join()');
  for (const x of ['Ola', 'Adam']) {
    await p.hover(`.wheelbox li:has([aria-label="Usuń: ${x}"])`);
    await p.click(`[aria-label="Usuń: ${x}"]`);
  }
  await until(() => st(p, W + '.names.length === 0'), 'taken off by hand');
  await until(() => p.locator('button.hub').isDisabled(), 'nothing to draw');
  await add.fill('Ala');
  await add.press('Enter');
  await until(async () => (await names(g)) === 'Ala', 'typed');
  await add.evaluate((el) => {
    const d = new DataTransfer();
    d.setData('text/plain', 'Adam\n\n  Ewa \nJan');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  });
  await until(async () => (await names(g)) === 'Ala,Adam,Ewa,Jan', 'a pasted list');
  await p.click('text=Osoby z tablicy');
  await until(async () => (await names(p)) === 'Ala,Adam,Ewa,Jan,Ola', 'only the missing person is added');
  await p.click('[aria-label="Pozycja 4"]');
  await p.keyboard.press('End');
  await p.keyboard.type(' Maria z działu');
  await until(
    async () => (await names(g)) === 'Ala,Adam,Ewa,Jan Maria z działu,Ola',
    'still edited by hand, spaces too',
  );
  await shot(p, 'wheel');
  await p.click('.wheelbox >> text=Przemieszaj');
  await until(() => st(g, W + '.rest > 0'), 'shuffled');
  assert.equal((await st(p, W + '.names')).sort().join(), 'Adam,Ala,Ewa,Jan Maria z działu,Ola');
  await p.click('text=Każdego losuj tylko raz');
  await spinIt();
  await until(async () => /Losuję/.test((await g.textContent('.wheelbox .won')) ?? ''), 'the guest sees it turn');
  await until(() => p.locator('button.hub').isDisabled(), 'one spin at a time');
  await g.waitForTimeout(900);
  await shot(g, 'wheel-guest');
  const one = await until(() => named(p), 'the winner', 9000);
  assert.equal(await until(() => named(g), 'the same winner'), one);
  assert.equal(await st(p, W + '.spin.name'), one);
  await shot(p, 'wheel-won');
  await shot(g, 'wheel-guest-won');
  await spinIt();
  await until(() => st(p, W + '.names.length === 4 && ' + W + '.out.length === 1'), 'the one drawn is off the wheel');
  const nextOne = await until(
    async () => {
      const x = await named(p);
      return x && x !== one ? x : null;
    },
    'the next one',
    9000,
  );
  assert.notEqual(nextOne, one);
  await p.setViewportSize({ width: 390, height: 780 });
  await shot(p, 'wheel-phone');
  const fits = await p.evaluate(
    `(() => { const r = document.querySelector('.wheelbox').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`,
  );
  assert.ok(fits, 'fits on a phone');
  await p.setViewportSize({ width: 1360, height: 820 });
  await p.click('text=Przywróć wylosowanych');
  await until(() => st(p, W + '.names.length === 5 && !' + W + '.out'), 'everybody back');
  if (SHOTS) {
    await st(
      p,
      `E.cont(() => E.doc.getMap('meta').set('wheel', { on: true, names: Array.from({ length: 33 }, (_, i) => 'Osoba numer ' + (i + 1)), rest: 20 }))`,
    );
    await p.evaluate(`localStorage.setItem('kb-look', '{"id":"dark"}')`);
    await p.reload();
    await p.waitForSelector('.wheelbox');
    await shot(p, 'wheel-dark');
    await p.evaluate(`localStorage.removeItem('kb-look')`);
    await p.reload();
    await until(() => st(p, 'E.ready'), 'back');
  }
  // a narrow screen: the menus of the top bar open above the wheel, and the name of the board gives way before the words that say what a guest may do
  const longT = 'Warsztat strategiczny zespołu produktowego na pierwszy kwartał';
  await st(p, `E.cont(() => E.doc.getMap('meta').set('title', ${JSON.stringify(longT)}))`);
  await until(() => st(g, `E.meta.title === ${JSON.stringify(longT)}`), 'long name');
  await g.waitForSelector('.wheelbox');
  await g.setViewportSize({ width: 390, height: 780 });
  await g.click('.top [aria-label="Menu tablicy"]');
  await g.waitForSelector('.pop-b .mi');
  assert.ok(
    await g.evaluate(() =>
      [...document.querySelectorAll('.pop-b .mi')].slice(0, 4).every((m) => {
        const r = m.getBoundingClientRect();
        return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.pop-b');
      }),
    ),
    'the menu of the board is above the wheel',
  );
  await g.keyboard.press('Escape');
  await g.setViewportSize({ width: 820, height: 800 });
  await until(
    () =>
      g.evaluate(() => {
        const r = document.querySelector('.top .ro') as HTMLElement,
          t = document.querySelector('.top .title') as HTMLElement;
        return r.offsetWidth > 0 && r.scrollWidth <= r.clientWidth && t.scrollWidth > t.clientWidth;
      }),
    'the long name is cut, the role of the guest is whole',
  );
  await g.setViewportSize({ width: 1200, height: 800 });
  await st(p, `E.cont(() => E.doc.getMap('meta').set('title', 'Wygoda'))`);
  ok('on a narrow screen the menu opens above the wheel and the role of a guest stays readable');
  await p.click('[aria-label="Zamknij u wszystkich"]');
  await until(
    async () => !(await p.locator('.wheelbox').count()) && !(await g.locator('.wheelbox').count()),
    'closed for everybody',
  );
  ok('picker wheel: people on the board, own names, shuffling, one winner on every screen');

  // notes
  await st(p, `(() => { E.setCam(-300, -200, 1); E.add([{ ...E.make('sticky', { text: 'Ala' }), x: 0, y: 0 }]); })()`);
  await p.keyboard.type(', ma kota');
  await until(() => st(p, '!!' + T('Ala, ma kota')), 'typed at once');
  assert.equal(await st(p, 'E.tool'), 'select');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.keyboard.press('n');
  assert.equal(await st(p, 'E.tool'), 'sticky');
  await p.keyboard.press('Escape');
  ok('typing with a note selected writes in it; with nothing selected letters choose tools');
  await st(p, `E.select([${T('Ala, ma kota')}.id])`);
  await p.waitForTimeout(60);
  await drag(p, await scr(p, 185, 90), await scr(p, 290, 95));
  let n = await st(p, T('Ala, ma kota'));
  assert.deepEqual([n.x, n.w, n.h], [0, 320, 180], 'the side stops at wide');
  await drag(p, await scr(p, -5, 90), await scr(p, 120, 90));
  n = await st(p, T('Ala, ma kota'));
  assert.deepEqual([n.x, n.w, n.h], [140, 180, 180], 'and folds back to square');
  ok('pulling the side of a note switches between square and wide');
  await st(
    p,
    `(() => { E.remove([${T('Ala, ma kota')}.id]); E.add(['10', '9', 'b', '1', 'A', '2'].map((t, i) => ({ ...E.make('sticky', { text: t }), x: (i % 3) * 200, y: Math.floor(i / 3) * 200 }))); })()`,
  );
  await p.click('.ctx [aria-label="Ułóż"]');
  await p.click('.pop-b .mi:has-text("Alfabetycznie")');
  assert.deepEqual(await st(p, `[...E.all].sort((a, b) => a.y - b.y || a.x - b.x).map((e) => e.text)`), [
    '1',
    '2',
    '9',
    '10',
    'A',
    'b',
  ]);
  await shot(p, '30-arrange');
  await p.keyboard.press('Escape');
  if (!(await st(p, 'E.sel.size'))) await st(p, 'E.select(E.all.map((e) => e.id))');
  await p.click('.ctx [aria-label="Rozmiar karteczki"]');
  await p.click('.ctx [aria-label="Rozmiar S"]');
  assert.ok(await st(p, 'E.all.every((e) => e.w === 120 && e.h === 120)'));
  assert.ok(
    await st(
      p,
      'E.all.every((a) => E.all.every((b) => a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y))',
    ),
    'no overlaps',
  );
  ok('notes sort 1, 2, 9, 10, A, b, and get one size together');

  // covers
  await st(p, `E.hide([${T('9')}.id])`);
  await until(() => st(g, `E.order.some((e) => e.hid)`), 'covered for others');
  assert.equal((await st(g, `E.search('9')`)).length, 0);
  assert.ok(!(await (await c2.request.get(`${B}/api/boards/${id}/export/md`)).text()).includes('9'));
  const svg = await (await c2.request.get(`${B}/api/boards/${id}/export/svg`)).text();
  assert.ok(svg.includes('#DDE7E2') && !svg.includes('>9<'));
  await shot(g, '31-covered-note');
  await st(p, `E.select([${T('9')}.id])`);
  await p.click('.ctx .btn:has-text("Odsłoń")');
  await until(() => st(g, `!E.order.some((e) => e.hid) && E.search('9').length === 1`), 'uncovered');
  ok('a hidden element stays in its place under a plate; its content reaches nobody');

  // lines
  await st(p, `(() => { E.select([]); E.setCam(4560, -300, 1); })()`);
  await p.keyboard.press('r');
  await drag(p, await scr(p, 4900, 0), await scr(p, 5300, 0));
  let l = await st(p, `E.all.find((e) => e.t === 'line')`);
  assert.ok(l.loose && !l.from.id && l.a1 === 'none' && l.ls === 'curve');
  await p.waitForTimeout(80);
  await drag(p, await scr(p, 5100, 0), await scr(p, 5100, 160));
  l = await st(p, `E.all.find((e) => e.t === 'line')`);
  assert.equal(l.way.length, 2);
  assert.ok(Math.abs(l.way[1] - 160) < 4);
  await p.waitForTimeout(80);
  const mid = await st(p, `E.handles().filter((h) => h.h === 'm-0')[0].p`);
  const box = (await p.locator('canvas[role=img]').boundingBox())!;
  await drag(p, { x: mid.x + box.x, y: mid.y + box.y }, { x: mid.x + box.x - 40, y: mid.y + box.y - 90 });
  l = await st(p, `E.all.find((e) => e.t === 'line')`);
  assert.equal(l.way.length, 4);
  await shot(p, '32-curve');
  const w = await scr(p, l.way[2], l.way[3]);
  await p.waitForTimeout(400);
  await p.mouse.dblclick(w.x, w.y);
  l = await st(p, `E.all.find((e) => e.t === 'line')`);
  assert.equal(l.way.length, 2, 'double click takes a point out');
  await st(p, 'E.duplicate()');
  const two = await st(p, `E.all.filter((e) => e.t === 'line').map((e) => [e.from.x, e.way[0]])`);
  assert.equal(two[1][0] - two[0][0], two[1][1] - two[0][1], 'the points move with the line');
  await st(
    p,
    `(() => { const a = E.make('sticky', { text: 'od' }), b = E.make('sticky', { text: 'do' }); a.x = 4900; a.y = 600; b.x = 5400; b.y = 600; E.add([a, b, E.make('line', { from: { id: a.id }, to: { id: b.id }, ls: 'straight' })]); E.setCam(4700, 400, 1); E.select([E.all.find((e) => e.from?.id === a.id).id]); })()`,
  );
  await p.waitForTimeout(80);
  await drag(p, await scr(p, 5180, 690), await scr(p, 5200, 860));
  assert.equal(await st(p, `E.all.find((e) => e.from?.id).way.length`), 2);
  ok('a line or curve can be bent at any place, also one glued to notes');

  // voting
  await st(p, `(() => { E.select([]); E.fitAll(false); E.select([${T('1')}.id, ${T('2')}.id]); })()`);
  await p.click('.ctx [aria-label="Więcej"]');
  await p.click('.ctx .mi:has-text("Głosuj na zaznaczone")');
  await p.fill('.vstart input', 'Co najpierw?');
  await p.click('.vstart button:has-text("Jeden głos")');
  await shot(p, '33-vote-start');
  await p.click('.vstart .btn:has-text("Rozpocznij")');
  await until(() => st(g, `E.tool === 'vote' && E.meta.vote.only.length === 2 && E.meta.vote.max === 1`), 'vote runs');
  const clear = (q: Page) =>
    q.evaluate(
      `(() => { const b = (s) => document.querySelector(s)?.getBoundingClientRect(), v = b('.vbar'), s = b('.stage'), hit = (o) => !!o && o.width > 0 && v.left < o.right && v.right > o.left && v.top < o.bottom && v.bottom > o.top; return b('.vbar > div').width >= 200 && v.left >= s.left && v.right <= s.right && !hit(b('.zoom')) && !hit(b('.mini')); })()`,
    ) as Promise<boolean>;
  await p.waitForSelector('.panel .btn:has-text("Zakończ głosowanie")');
  assert.equal(
    await p.locator('.vbar .btn:has-text("Szczegóły")').count(),
    0,
    'no button to the panel that is already open',
  );
  for (const w of [1360, 1100, 900]) {
    await p.setViewportSize({ width: w, height: 820 });
    await until(() => clear(p), `the bar of the vote is readable and covers nothing at ${w}`);
  }
  await p.setViewportSize({ width: 1360, height: 820 });
  ok('the bar of a running vote stays readable beside the open panel and keeps off the map and the zoom buttons');
  const V = (t: string, k: number) => st(p, T(t) + '.id').then((el) => post(g, `/boards/${id}/vote`, { el, n: k }));
  assert.equal((await V('1', 2)).s, 400, 'one per element');
  assert.notEqual((await V('9', 1)).s, 200, 'not on the ballot');
  assert.equal((await V('1', 1)).s, 200);
  await st(
    p,
    `(() => { const a = ${T('1')}, b = ${T('2')}; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); E.zoomTo({ x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }, { max: 1 }); })()`,
  );
  await until(
    () =>
      p
        .locator('.vb.act')
        .count()
        .then((c) => c === 2),
    'a minus, a number and a plus on both elements',
  );
  const pill = p.locator('.vb.act').first();
  assert.equal(await pill.locator('b').textContent(), '0', 'votes of others stay secret');
  await pill.locator('[aria-label="Oddaj głos"]').click();
  await until(
    () =>
      p
        .locator('.vb.mine b')
        .count()
        .then((c) => c === 1),
    'my vote',
  );
  await until(() => st(p, 'E.meta.vote.cast === 2'), 'counted');
  await shot(p, '33-vote-pills');
  await pill.locator('[aria-label="Oddaj głos"]').click({ force: true });
  await p.waitForTimeout(150);
  assert.equal(await pill.locator('b').textContent(), '1', 'the limit holds');
  await pill.locator('[aria-label="Zdejmij głos"]').click();
  await until(() => st(p, 'E.meta.vote.cast === 1'), 'taken back');
  assert.equal(await st(g, `E.votable(${T('9')})`), false);
  assert.equal(await p.locator('.vbar .btn:has-text("Zakończ")').count(), 0, 'one button that ends the vote');
  await p.click('.panel .btn:has-text("Zakończ głosowanie")');
  await p.waitForSelector('ol.res li');
  await shot(p, '34-vote-results');
  await until(() => st(g, 'E.meta.vote.on === false'), 'the vote has ended for the guest');
  await g.waitForTimeout(200);
  assert.equal(await g.locator('ol.res, .vb, .vtab').count(), 0, 'the others wait until somebody shows the results');
  assert.equal(await p.locator('.vb').count(), 0);
  const show = async (who: string, where: string) => {
    await p.click(`.panel button:has-text("${who}")`);
    await p.click(`.where button:has-text("${where}")`);
  };
  await show('Pokaż u mnie', 'Na tablicy');
  await until(
    () =>
      p
        .locator('.vb')
        .count()
        .then((c) => c === 1),
    'numbers for me',
  );
  await g.waitForTimeout(150);
  assert.equal(await g.locator('.vb').count(), 0, 'only for me');
  await p.click('.shown button:has-text("Schowaj u mnie")');
  await until(
    () =>
      p
        .locator('.vb')
        .count()
        .then((c) => c === 0),
    'taken off',
  );
  await show('Pokaż u wszystkich', 'Na tablicy');
  await g.click('.toast button:has-text("Zobacz")');
  await until(
    () =>
      g
        .locator('.vb')
        .count()
        .then((c) => c === 1),
    'numbers for everyone',
  );
  await p.click('.shown button:has-text("Schowaj u wszystkich")');
  await until(
    () =>
      g
        .locator('.vb')
        .count()
        .then((c) => c === 0),
    'gone for everyone',
  );
  await show('Pokaż u wszystkich', 'W okienku');
  await g.waitForSelector('.vtab tbody tr');
  assert.match((await g.textContent('.vtab tbody'))!, /^1.*1$/);
  assert.equal(
    await g.locator('.dlg button:has-text("Zamknij u wszystkich")').count(),
    0,
    'a guest closes only their own window',
  );
  await shot(p, '34-vote-window');
  await g.click('.dlg [aria-label="Zamknij"]');
  await until(
    () =>
      g
        .locator('.vtab')
        .count()
        .then((c) => c === 0),
    'closed by the guest',
  );
  assert.equal(await p.locator('.vtab').count(), 1, 'still open for the other person');
  await p.click('.dlg button:has-text("Zamknij u wszystkich")');
  await until(() => st(g, '!E.meta.show'), 'closed for everyone');
  ok('results: shown first to the person who ended the vote, then to everyone, on the board or in a window');
  await p.click('ol.res button');
  assert.equal(await st(p, `E.selected()[0].text`), '1');
  await p.click('.panel [aria-label="Wróć"]');
  await p.click('.vstart .btn:has-text("Rozpocznij")');
  await until(() => st(p, 'E.meta.vote.on'), 'second vote');
  await p.click('.panel .btn:has-text("Zakończ głosowanie")');
  await until(() => st(p, 'E.meta.votes.length === 2 && !E.meta.vote.on'), 'two in the archive');
  await p.waitForSelector('.panel [aria-label="Wróć"]');
  await p.click('.panel [aria-label="Wróć"]');
  await p.click('.rounds .li:has-text("Co najpierw?")');
  await p.waitForSelector('ol.res li');
  await show('Pokaż u mnie', 'Na tablicy');
  await until(
    () =>
      p
        .locator('.vb')
        .count()
        .then((c) => c === 1),
    'numbers of the old vote on the board',
  );
  await p.click('.shown button:has-text("Schowaj u mnie")');
  ok('voting: chosen elements, one vote each, results in the side panel, old votes can be opened again');
  await p.click('.panel header [aria-label="Zamknij"]');

  // a task card closed empty leaves nothing behind
  const cards = () => st(p, "E.all.filter((e) => e.t === 'card').length"),
    cam0 = await st(p, '[E.cam.x, E.cam.y, E.cam.z]'),
    c0 = await cards();
  await st(p, "(() => { E.select([]); E.setCam(30000, 30000, 1); E.setTool('card'); })()");
  await p.mouse.click(500, 400);
  await p.waitForSelector('dialog textarea');
  assert.equal(await cards(), c0 + 1);
  await p.keyboard.press('Escape');
  await until(async () => (await cards()) === c0, 'an empty new card goes away');
  await p.waitForSelector('dialog', { state: 'detached' });
  await st(p, "E.setTool('card')");
  await p.mouse.click(500, 400);
  await p.waitForSelector('dialog textarea');
  await p.fill('dialog textarea >> nth=0', 'Zadzwonić');
  await p.keyboard.press('Escape');
  await until(() => st(p, "E.all.some((e) => e.t === 'card' && e.text === 'Zadzwonić')"), 'a card with words stays');
  await p.waitForSelector('dialog', { state: 'detached' });
  await st(p, "E.edit(E.all.find((e) => e.text === 'Zadzwonić').id)");
  await p.waitForSelector('dialog textarea');
  await p.fill('dialog textarea >> nth=0', '');
  await p.keyboard.press('Escape');
  await until(() => st(p, "E.all.some((e) => e.t === 'card' && !e.text)"), 'emptied');
  await p.waitForTimeout(250);
  assert.equal(await cards(), c0 + 1, 'an older card is never taken away');
  await st(
    p,
    `(() => { E.remove(E.all.filter((e) => e.t === 'card' && !e.text).map((e) => e.id)); E.setCam(${cam0.join(', ')}); })()`,
  );
  await until(async () => (await cards()) === c0, 'the card is cleared away');
  ok('a new task card closed empty leaves nothing on the board');

  // timer: a strip that gets shorter and red, ticking at the end, a mute for one person
  const EAR = `(() => {
      window.heard = [];
      const P = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
      window.AudioContext = class {
        state = 'running';
        currentTime = 0;
        destination = {};
        createOscillator() {
          const f = { value: 0 };
          return { frequency: f, connect: (x) => x, start: () => window.heard.push(f.value), stop() {} };
        }
        createGain() {
          return { gain: P, connect: (x) => x };
        }
      };
    })()`;
  await p.evaluate(EAR);
  await g.evaluate(EAR);
  const clock = (left: number, dur: number) =>
    st(p, `E.doc.getMap('meta').set('timer', { end: E.now() + ${left}, dur: ${dur}, by: 'A' })`);
  const line = () =>
    p.evaluate(() => {
      const i = document.querySelector('.tline i')!;
      const m = new DOMMatrix(getComputedStyle(i).transform);
      return { k: m.a, c: (i as HTMLElement).style.background };
    });
  await clock(300e3, 600e3);
  await p.waitForSelector('.tline i');
  await p.waitForTimeout(300);
  const l0 = await line();
  assert.ok(Math.abs(l0.k - 0.5) < 0.02, 'half the time, half the strip: ' + l0.k);
  assert.match(l0.c, / 0%/);
  assert.ok(
    await p.evaluate(() => Math.abs(document.querySelector('.tline')!.getBoundingClientRect().width - innerWidth) < 2),
    'as wide as the bar',
  );
  assert.equal(await st(p, 'window.heard.length'), 0, 'quiet until the end');
  await g.click('.chip.timer .tclock');
  assert.equal(await g.locator('.chip.timer .mi').count(), 1, 'a guest can only mute it');
  await g.click('.chip.timer .mi:has-text("Wycisz u mnie")');
  await clock(4400, 600e3);
  await p.waitForTimeout(400);
  assert.match((await line()).c, /100%/, 'red at the end');
  await p.waitForSelector('.toast:has-text("Czas minął")');
  await p.waitForTimeout(200);
  assert.deepEqual(
    await st(p, 'window.heard'),
    [880, 1180, 1180, 1180, 660, 660, 880],
    'a tick every second, higher in the last three, then the bell',
  );
  assert.deepEqual(await st(g, 'window.heard'), [], 'muted only for the guest');
  await p.click('.chip.timer .tclock');
  await shot(p, '36-timer-menu');
  await p.click('.chip.timer .mi:has-text("Zacznij od nowa (10:00)")');
  await until(
    () => st(g, `(() => { const t = E.meta.timer; return t && t.end - E.now() > 595000 && t.dur === 600000; })()`),
    'from the start for everyone, also after the time is up',
  );
  await p.click('.chip.timer [aria-label="Pauza"]');
  await until(() => st(g, 'E.meta.timer.left !== undefined'), 'paused');
  await p.click('.chip.timer .tclock');
  await p.click('.chip.timer .mi:has-text("Zacznij od nowa")');
  await until(() => st(g, 'E.meta.timer.left === undefined'), 'a new start ends the pause');
  await p.click('.chip.timer .tclock');
  await p.click('.chip.timer .mi:has-text("Anuluj timer")');
  await until(() => st(g, '!E.meta.timer'), 'cancelled for everyone');
  await until(
    () =>
      p
        .locator('.tline')
        .count()
        .then((c) => c === 0),
    'no strip without a timer',
  );
  ok('timer: a strip that shortens and turns red, ticks in the last seconds, a mute for one person');

  // setting the time: arrows for every digit, or typing
  {
    const F = async () =>
      (await p.locator('.tn input').evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))).join(':');
    await p.click('.top [aria-label="Timer"]');
    await p.waitForSelector('.tset');
    assert.equal(await p.locator('.tset .ar').count(), 8, 'two arrows for each of the four digits');
    await p.click('.tset .mrow button:has-text("5 min") >> nth=0');
    assert.equal(await F(), '05:00');
    await p.click('.tset [aria-label="Więcej: dziesiątki minut"]');
    await p.click('.tset [aria-label="Mniej: minuty"]');
    await p.click('.tset [aria-label="Mniej: dziesiątki sekund"]');
    await p.click('.tset [aria-label="Więcej: sekundy"]');
    assert.equal(await F(), '14:91', 'each digit turns on its own');
    await p.click('.tset [aria-label="Minuty"]');
    await p.keyboard.type('02');
    await p.keyboard.type('30');
    assert.equal(await F(), '02:30', 'after the minutes the seconds are typed');
    await shot(p, '37-timer-set');
    await p.keyboard.press('Enter');
    await until(() => st(g, 'E.meta.timer?.dur === 150000'), 'started with Enter');
    await p.click('.chip.timer .tclock');
    await p.click('.chip.timer .mi:has-text("Ustaw inny czas")');
    await p.click('dialog .tset [aria-label="Minuty"]');
    await p.keyboard.type('9999');
    assert.equal(await F(), '99:99');
    await p.click('dialog .tset .btn');
    await until(() => st(g, 'E.meta.timer?.dur === 6039000'), 'the longest time');
    await p.click('.chip.timer .tclock');
    await p.click('.chip.timer .mi:has-text("Anuluj timer")');
    await until(() => st(g, '!E.meta.timer'), 'cancelled');
    ok('setting the timer: arrows for each digit, typing, up to 99:99');
  }

  // the list of people: bring everyone, other cursors on or off, one colour each
  {
    const col = (w: Page) => st(w, 'E.net.aware.getLocalState().color');
    await until(async () => (await col(p)) !== (await col(g)), 'different colours');
    await st(g, `E.set({ color: E.peers().find((x) => !x.agent).color })`);
    await until(async () => {
      await st(p, `E.set({ sel: [] })`);
      await st(g, `E.set({ sel: [] })`);
      return (await col(p)) !== (await col(g));
    }, 'the same colour does not stay');
    await st(g, 'E.cursor({ x: E.view().x + 200, y: E.view().y + 200 })');
    await until(() => st(p, '!!E.pointer(E.peers()[0])'), 'the cursor of the other person');
    await st(
      p,
      'E.zoomTo({ x: E.pointer(E.peers()[0]).x - 300, y: E.pointer(E.peers()[0]).y - 200, w: 700, h: 500 }, { anim: false })',
    );
    await p.waitForSelector('.cur');
    await p.click('.top .people');
    await shot(p, '38-people');
    await p.click('.mi:has-text("Ukryj kursory innych")');
    await until(
      () =>
        p
          .locator('.cur')
          .count()
          .then((c) => c === 0),
      'cursors hidden',
    );
    assert.equal(await st(p, `localStorage.getItem('kb-cursors')`), '0', 'remembered');
    assert.equal(await st(g, 'E.cursors'), true, 'only for me');
    await p.click('.mi:has-text("Pokaż kursory innych")');
    await p.waitForSelector('.cur');
    const call = await st(p, 'E.net.aware.getLocalState().call');
    await p.click('.mi:has-text("Przywołaj wszystkich")');
    assert.notEqual(await st(p, 'E.net.aware.getLocalState().call'), call);
    await g.waitForSelector('.follow, .toast:has-text("prowadzi")');
    await st(g, `(E.follow = null, E.emit('ui'))`);
    await g.click('.top .people');
    assert.equal(await g.locator('.mi:has-text("Przywołaj")').count(), 0, 'a guest does not call people');
    await g.keyboard.press('Escape');
    await st(p, 'E.fitAll(false)');
    await st(g, 'E.fitAll(false)');
    ok('people: everyone called from the list, other cursors hidden only for me, different colours');
  }

  // raised hands
  await g.click('.top [aria-label="Podnieś rękę"]');
  await p.waitForSelector('.hands li:has-text("Ola")');
  await p.click('.top [aria-label="Podnieś rękę"]');
  await until(
    () =>
      p
        .locator('.hands li')
        .count()
        .then((c) => c === 2),
    'two in the queue',
  );
  assert.match((await p.locator('.hands li').first().textContent())!, /Ola/, 'first come first');
  assert.equal(await p.locator('.top .up sup').textContent(), '2');
  await shot(p, '33-hands');
  await p.click('.top [aria-label^="Komentarze"]');
  await p.waitForSelector('.panel');
  assert.ok(
    await p.evaluate(() => {
      const gap =
        document.querySelector('.panel')!.getBoundingClientRect().left -
        document.querySelector('.hands')!.getBoundingClientRect().right;
      return gap >= 0 && gap < 30;
    }),
    'the queue sits right beside the side panel',
  );
  await p.click('.top [aria-label^="Komentarze"]');
  const pid = await st(p, 'E.me.id');
  assert.equal(
    (await post(g, `/boards/${id}/hand`, { up: false, who: pid })).s,
    403,
    'a guest does not lower the hand of somebody else',
  );
  assert.equal((await post(g, `/boards/${id}/hand`, { up: false, who: '*' })).s, 403);
  assert.equal((await post(g, `/boards/${id}/hand`, { up: true })).s, 200, 'raising twice keeps the place');
  assert.equal(await g.locator('.hands li [aria-label^="Opuść rękę"]').count(), 1, 'a guest can lower only their own');
  await p.click('.hands [aria-label="Opuść rękę: Ola"]');
  await until(
    () =>
      g
        .locator('.top [aria-label="Podnieś rękę"]')
        .count()
        .then((c) => c === 1),
    'lowered by the facilitator',
  );
  await until(
    () =>
      p
        .locator('.hands li')
        .count()
        .then((c) => c === 1),
    'one left for the facilitator',
  );
  await p.click('.top [aria-label="Opuść rękę"]');
  await until(
    () =>
      p
        .locator('.hands')
        .count()
        .then((c) => c === 0),
    'an empty queue disappears',
  );
  ok('raised hands: a queue in order, everyone raises their own, the facilitator lowers any');

  // comments: drag, pin, thread in the panel, delete with the element
  {
    await st(
      p,
      `E.add([{ ...E.make('sticky', { text: 'Cel A' }), id: 'cma', x: 5000, y: 5000, w: 180, h: 180 }, { ...E.make('sticky', { text: 'Cel B' }), id: 'cmb', x: 5400, y: 5000, w: 180, h: 180 }], false)`,
    );
    await st(p, 'E.zoomTo({ x: 4900, y: 4900, w: 800, h: 500 }, { anim: false })');
    const c1 = (await post(p, `/boards/${id}/comments`, { text: 'Pierwszy', x: 5180, y: 5000, el: 'cma' })).j.id;
    const T = (w: any, t = c1) =>
      st(
        w,
        `(() => { const t = E.threads.find((x) => x.id === '${t}'); return t ? { el: t.el, dx: t.dx, dy: t.dy, x: t.x, n: t.msgs.length } : null; })()`,
      );
    await until(async () => !!(await T(p)), 'comment');
    const at = (x: number, y: number) =>
      p.evaluate(
        ([x, y]) => {
          const s = (window as any).engine.toScreen({ x, y });
          const r = document.querySelector('canvas')!.getBoundingClientRect();
          return { x: s.x + r.left, y: s.y + r.top };
        },
        [x, y],
      );
    const pull = async (to: [number, number], mid?: () => Promise<void>) => {
      const b = (await p.locator('.pin[aria-label="Komentarz: Pierwszy"]').boundingBox())!;
      const e = await at(...to);
      await p.mouse.move(b.x + 15, b.y + 15);
      await p.mouse.down();
      await p.mouse.move(e.x, e.y - 60, { steps: 4 });
      await p.mouse.move(e.x + 15, e.y - 15, { steps: 6 });
      await mid?.();
      await p.mouse.up();
    };
    await pull([5490, 5090], async () => {
      assert.equal(await p.locator('.pinhint').textContent(), 'Komentarz do: Cel B');
      assert.equal(await p.locator('.pinto').count(), 1);
      await shot(p, '34-comment-drag');
    });
    await until(async () => (await T(g))?.el === 'cmb', 'pinned to the other note for everyone');
    const t1 = await T(g);
    assert.ok(
      Math.abs(t1.dx - 0.5) < 0.05 && Math.abs(t1.dy - 0.5) < 0.05,
      'stays where it was dropped: ' + JSON.stringify(t1),
    );
    assert.equal(await p.locator('.tbox').count(), 0, 'dragging does not open it');
    await pull([5250, 5300], async () => {
      assert.equal(await p.locator('.pinhint').textContent(), 'Osobny wątek');
      assert.equal(await p.locator('.pinto').count(), 0);
    });
    await until(async () => {
      const t = await T(g);
      return !!t && !t.el;
    }, 'unpinned');
    assert.equal(
      (await post(g, `/boards/${id}/comments/${c1}`, { x: 0, y: 0 }, 'PATCH')).s,
      403,
      'a guest does not move the comment of somebody else',
    );
    await pull([5090, 5090]);
    await until(async () => (await T(g))?.el === 'cma', 'pinned back');
    {
      const pin = p.locator('.pin[aria-label="Komentarz: Pierwszy"]');
      assert.match((await pin.textContent())!, /^[A-ZĄĆĘŁŃÓŚŹŻ]{1,2}$/, 'the bubble says who wrote it');
      const long = (
        await post(p, `/boards/${id}/comments`, {
          text: 'Bardzo długi komentarz. '.repeat(60),
          x: 5180,
          y: 5200,
          el: 'cma',
        })
      ).j.id;
      await until(async () => !!(await T(p, long)), 'long comment');
      await st(p, `E.openThread('${long}', true)`);
      await p.waitForSelector('.tbox');
      await p.waitForTimeout(200);
      await p.locator('.tbox .msg p').hover({ position: { x: 40, y: 60 } });
      const c0 = await st(p, 'JSON.stringify(E.cam)');
      const top = () => p.locator('.tbox').evaluate((x) => x.scrollTop);
      await p.mouse.wheel(0, 120);
      await until(async () => (await top()) > 50, 'the wheel scrolls the comment');
      await shot(p, '34b-long-comment');
      await p.mouse.wheel(0, 5000);
      await p.waitForTimeout(200);
      await p.mouse.wheel(0, 300);
      await p.waitForTimeout(200);
      assert.equal(await st(p, 'JSON.stringify(E.cam)'), c0, 'the board stays, also at the end of the comment');
      await st(p, 'E.openThread(null)');
      await p.evaluate(([b, t]) => fetch(`/api/boards/${b}/comments/${t}`, { method: 'DELETE' }), [id, long]);
      await until(async () => !(await T(p, long)), 'deleted');
      ok('a comment bubble shows who wrote it; the wheel over a long comment scrolls the comment, not the board');
    }
    await p.click('.top [aria-label="Komentarze"]');
    const card = p.locator('.cg:has(h3:has-text("Cel A")) .cm:has-text("Pierwszy")');
    await card.locator('button:has-text("Odpowiedz")').click();
    await card.locator('textarea').fill('Odpowiedź z listy');
    await p.keyboard.press('Enter');
    await until(async () => (await T(g))?.n === 2, 'reply from the list');
    await card.locator('button:has-text("Zwiń")').click();
    await card.locator('button:has-text("1 odpowiedź")').waitFor();
    await shot(p, '35-comment-threads');
    await p.click('.top [aria-label="Komentarze"]');
    await st(p, `(E.select(['cma']), E.remove())`);
    await p.waitForSelector('dialog:has-text("Usunąć razem z komentarzami?")');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    assert.ok(await st(p, `E.els.has('cma')`), 'nothing is deleted without a yes');
    await st(p, `(E.select(['cma']), E.remove())`);
    await p.click('dialog button:has-text("Usuń")');
    await until(
      async () => (await T(g)) === null && !(await st(g, `E.els.has('cma')`)),
      'the comment goes with the element',
    );
    await st(p, 'E.step(false)');
    await until(async () => (await T(g))?.n === 2, 'undo brings back both');
    await st(p, `(E.select(['cmb']), E.remove())`);
    assert.equal(await st(p, `E.els.has('cmb')`), false, 'no question without comments');
    await st(p, 'E.fitAll(false)');
    ok(
      'comments: dragged and pinned, answered in the list, deleted with their element after a question, back with undo',
    );
  }

  // a document is called by its heading, without the signs it is stored with
  {
    await st(
      p,
      `E.add([{ ...E.make('doc', { text: '# Plan **dnia**\\n\\n- raz' }), id: 'dct', x: 12000, y: 9000 }], false)`,
    );
    await until(() => st(g, `E.els.has('dct')`), 'the document reached the server');
    await post(p, `/boards/${id}/comments`, { text: 'Do planu', x: 12000, y: 9000, el: 'dct' });
    await p.click('.top [aria-label="Komentarze"]');
    await p.waitForSelector('.cm:has-text("Do planu")');
    assert.equal(await p.locator('.cg:has(.cm:has-text("Do planu")) h3 span').textContent(), 'Plan dnia');
    await p.click('.top [aria-label="Komentarze"]');
    await st(p, `E.act(() => E.doc.getMap('els').delete('dct'))`);
  }
  // undo and redo beside the name
  {
    const U = p.locator('.top [aria-label="Cofnij"]'),
      R = p.locator('.top [aria-label="Ponów"]');
    await st(p, `E.add([{ ...E.make('sticky', { text: 'Do cofnięcia' }), id: 'und', x: 9000, y: 9000 }], false)`);
    await until(() => U.isEnabled(), 'something to undo');
    await U.click();
    await until(async () => !(await st(p, `E.els.has('und')`)), 'undone');
    await until(() => R.isEnabled(), 'something to redo');
    await R.click();
    await until(() => st(p, `E.els.has('und')`), 'redone');
    await U.click();
    assert.equal(await p.locator('.zoom .undo:visible').count(), 0, 'not twice on the screen');
    assert.equal(await g.locator('[aria-label="Cofnij"]').count(), 0, 'a guest who only comments has nothing to undo');
    for (const [w, busy] of [1440, 1241, 1240, 1100, 1001, 1000, 900, 861, 860, 720, 701, 390].flatMap((w) => [
      [w, 0],
      [w, 1],
    ])) {
      await st(
        p,
        busy
          ? `E.doc.transact(() => { const m = E.doc.getMap('meta'); m.set('timer', { end: E.now() + 300000, dur: 600000, by: 'A' }); m.set('priv', { id: 'abc', by: 'A' }); })`
          : `E.doc.transact(() => { const m = E.doc.getMap('meta'); m.delete('timer'); m.delete('priv'); })`,
      );
      await p.setViewportSize({ width: w, height: 800 });
      await p.waitForTimeout(80);
      assert.ok(
        await p.evaluate(() => {
          const t = document.querySelector('.top')!;
          return t.scrollWidth <= t.clientWidth + 1;
        }),
        'the top bar fits at ' + w + (busy ? ' with the timer and private writing' : ''),
      );
      assert.equal(await p.locator('[aria-label="Cofnij"]:visible').count(), 1, 'undo is in reach at ' + w);
    }
    await st(p, `E.doc.transact(() => { const m = E.doc.getMap('meta'); m.delete('timer'); m.delete('priv'); })`);
    await p.setViewportSize({ width: 1360, height: 820 });
    ok('undo and redo beside the name of the board, at the bottom on small screens');
  }

  // reactions on notes
  await st(p, `(() => { E.setTool('select'); E.select([${T('1')}.id]); E.zoomTo(${T('1')}, { max: 1 }); })()`);
  await p.click('.nrx [aria-label="Dodaj reakcję"]');
  await p.click('.nrx-pick [aria-label="👍"]');
  await until(() => st(g, `${T('1')}.rx?.length === 1`), 'the reaction reaches others');
  const rel = await st(p, `${T('1')}.id`);
  const like = (el: string, r: string, on = true) => post(g, `/boards/${id}/react`, { el, r, on });
  assert.equal((await like(rel, '👍')).s, 200);
  assert.equal((await like(rel, '👍')).s, 200, 'twice is once');
  assert.equal((await like(rel, '❤️')).s, 200);
  assert.notEqual((await like(rel, '💣')).s, 200, 'only the offered ones');
  assert.notEqual((await like('nie-ma', '👍')).s, 200);
  await until(
    () =>
      p
        .locator('.nrx > .me:has-text("👍")')
        .textContent()
        .then((t) => t === '👍2'),
    'both counted',
  );
  await shot(p, '33-reactions');
  await p.click('.nrx > .me');
  await until(
    () => st(p, `${T('1')}.rx.length === 2 && ${T('1')}.rx.every((x) => x.u !== E.me.id)`),
    'a second click takes it back',
  );
  await st(p, 'E.duplicate()');
  assert.equal(await st(p, 'E.selected()[0].rx'), undefined, 'a copy starts without reactions');
  await st(p, 'E.remove()');
  await like(rel, '👍', false);
  await like(rel, '❤️', false);
  await until(() => st(p, `!${T('1')}.rx`), 'clean again');
  ok('reactions on notes: everyone can add and take back their own');

  // tables
  await st(
    p,
    `(() => { E.setTool('select'); E.setCam(-200, 5900, 1); const n = E.make('sticky', { text: 'w komórce' }); n.x = 900; n.y = 6000; n.w = n.h = 150; E.add([n]); E.select([]); })()`,
  );
  await p.click('.rail [aria-label="Wstaw"]');
  await p.click('.ins .mi:has-text("Tabela")');
  const tc = await scr(p, 350, 6230);
  await p.mouse.click(tc.x, tc.y);
  await p.waitForSelector('.te [contenteditable]');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await until(() => st(p, '!E.editing'), 'table placed');
  const TB = `E.all.find((e) => e.t === 'table')`,
    NC = T('w komórce');
  let t0 = await st(p, TB),
    n0 = await st(p, NC);
  assert.ok(n0.z < t0.z, 'the note is older than the table');
  assert.deepEqual([t0.w, t0.rh], [660, [0, 200, 200]]);
  const h0 = t0.h - 400;
  await p.waitForTimeout(400);
  await p.mouse.move((await scr(p, 975, 6075)).x, (await scr(p, 975, 6075)).y);
  await p.mouse.down();
  const into = await scr(p, t0.x + 330, t0.y + h0 + 300);
  await p.mouse.move(into.x - 60, into.y - 30, { steps: 5 });
  await p.mouse.move(into.x, into.y, { steps: 4 });
  assert.equal(await st(p, 'E.cells.length'), 1, 'the cell lights up');
  assert.ok(await st(p, `${NC}.z > ${TB}.z`), 'a held note shows above the table');
  await shot(p, '41-table-drop');
  await p.mouse.up();
  n0 = await st(p, NC);
  assert.ok(n0.z > t0.z, 'a dropped note lies on the table');
  assert.deepEqual(await st(p, `E.onTable(${TB}).map((e) => e.text)`), ['w komórce']);
  const seat = () =>
    st(
      p,
      `(() => { const t = ${TB}, n = ${NC}; return { dx: n.x - t.x, dy: n.y - t.y, at: E.cellAt(t, { x: n.x + n.w / 2, y: n.y + n.h / 2 }) }; })()`,
    );
  const s0 = await seat();
  assert.deepEqual(s0.at, [2, 1]);
  await st(p, 'E.select([])');
  await p.waitForTimeout(400);
  await drag(p, await scr(p, t0.x + 60, t0.y + h0 + 60), await scr(p, t0.x + 100, t0.y + h0 + 35));
  let t1 = await st(p, TB);
  assert.notEqual(t1.x, t0.x);
  assert.deepEqual(await seat(), s0, 'the note goes along with the table');
  await st(p, 'E.undo.undo()');
  assert.deepEqual([(await st(p, TB)).x, (await st(p, NC)).x], [t0.x, n0.x], 'one step back brings both');
  await p.waitForTimeout(400);
  await drag(p, await scr(p, t0.x + 60, t0.y + h0 + 200), await scr(p, t0.x + 60, t0.y + h0 + 280));
  t1 = await st(p, TB);
  assert.ok(Math.abs(t1.rh[1] - 280) <= 2 && t1.rh[2] === 200, 'only one row grows: ' + t1.rh);
  let s1 = await seat();
  assert.equal(s1.dy - s0.dy, t1.rh[1] - 200);
  assert.deepEqual(s1.at, [2, 1]);
  await drag(p, await scr(p, t1.x + 60, t1.y + t1.h), await scr(p, t1.x + 60, t1.y + t1.h - 190));
  t1 = await st(p, TB);
  assert.ok(t1.rh[2] >= 150, 'a row does not get smaller than the note in it: ' + t1.rh);
  await drag(p, await scr(p, t1.x + 220, t1.y + h0 + 40), await scr(p, t1.x + 280, t1.y + h0 + 40));
  t1 = await st(p, TB);
  assert.deepEqual([t1.cw, t1.w], [[280, 220, 220], 720]);
  assert.equal((await seat()).dx - s1.dx, 60);
  await shot(p, '42-table-rows');
  const h1 = t1.h,
    foot = await st(p, `E.handles().find((q) => q.h === 's').p`),
    cb = (await p.locator('canvas[role=img]').boundingBox())!;
  await drag(p, { x: foot.x + cb.x, y: foot.y + cb.y }, { x: foot.x + cb.x, y: foot.y + cb.y + 90 });
  t1 = await st(p, TB);
  assert.ok(Math.abs(t1.h - h1 - 90) <= 8, `the whole table gets taller: ${h1} ${t1.h}`);
  assert.deepEqual((await seat()).at, [2, 1]);
  await st(p, `E.edit(${TB}.id, [1, 0])`);
  await p.click('.ctx [aria-label="Wiersze i kolumny"]');
  await p.click('.ctx .mi:has-text("Dodaj wiersz poniżej")');
  assert.deepEqual((await seat()).at, [3, 1], 'a new row in the middle pushes the note down');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await st(p, `E.select([${TB}.id])`);
  await p.click('.ctx [aria-label="Wiersze i kolumny"]');
  await p.click('.ctx .mi:has-text("Dopasuj do zawartości")');
  t1 = await st(p, TB);
  assert.ok(t1.h < 340, 'fitted: ' + t1.h);
  assert.deepEqual((await seat()).at, [3, 1]);
  await st(p, `E.hide([${TB}.id])`);
  await until(
    () => st(g, `!E.order.some((e) => e.text === 'w komórce') && E.search('w komórce').length === 0`),
    'covered together',
  );
  await st(p, `E.reveal([${TB}.id])`);
  await st(p, `E.tableEdit(${TB}.id, 'row-')`);
  t1 = await st(p, TB);
  n0 = await st(p, NC);
  assert.ok(n0.y > t1.y + t1.h, 'a note from a removed row is not lost');
  ok('a table carries what is dropped on it; rows, columns and the whole table can be resized');

  // documents
  await st(
    p,
    `(() => { E.setTool('select'); E.setCam(-300, 7900, 1); E.add([{ ...E.make('doc', { text: '' }), x: 0, y: 8000 }]); })()`,
  );
  await p.waitForTimeout(80);
  await drag(p, await scr(p, 310, 8125), await scr(p, 310, 8500));
  const dh = await st(p, `E.selected()[0].h`);
  assert.ok(Math.abs(dh - 495) < 12, 'the height can be stretched: ' + dh);
  await p.keyboard.press('Enter');
  await p.waitForSelector('.doced');
  const caret = () =>
    p.evaluate(() => {
      const d = document.querySelector('.doced')!,
        f = d.firstElementChild as HTMLElement;
      return {
        line: f.getBoundingClientRect().height,
        font: parseFloat(getComputedStyle(f).fontSize),
        top: f.getBoundingClientRect().top - d.getBoundingClientRect().top,
      };
    });
  const k0 = await caret();
  assert.ok(k0.line > k0.font && k0.top < 1, 'the empty line is as tall as text: ' + JSON.stringify(k0));
  await shot(p, '35-doc-empty');
  const low = await scr(p, 500, 8400);
  await p.mouse.click(low.x, low.y);
  await p.waitForTimeout(250);
  assert.ok(await st(p, '!!E.editing'), 'a click inside keeps the document open');
  await p.keyboard.type('Tytul');
  await p.click('.docbar [aria-label="Na środku"]');
  await p.click('.docbar [aria-label="Duży ekran"]');
  await p.waitForSelector('.docbig');
  await p.keyboard.press('End');
  await p.keyboard.type(' i dalej');
  await shot(p, '36-doc-big');
  assert.ok(
    await p.evaluate(() => {
      const d = document.querySelector('.docbig')!;
      d.scrollTop = 200;
      const b = document.querySelector('.docbar .ib')!.getBoundingClientRect();
      return !!document.elementFromPoint(b.x + 8, b.y + 8)?.closest('.docbar');
    }),
    'the bar stays above a scrolled page',
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.docbig', { state: 'detached' });
  assert.equal(await st(p, `E.selected()[0].text`), '-> Tytul i dalej <-');
  assert.equal(await st(p, `E.selected()[0].h`), dh);
  ok('a document: own height, click anywhere inside, centred text, big screen');

  // names of tools and quick tips
  await st(p, 'E.select([])');
  await p.hover('.rail [aria-label="Karteczka"]');
  await p.waitForSelector('.tip', { timeout: 1000 });
  assert.equal(await p.textContent('.tip'), 'KarteczkaN');
  await p.mouse.move(700, 400);
  await p.waitForSelector('.tip', { state: 'detached' });
  await p.click('.rail [aria-label="Pokaż nazwy"]');
  await p.waitForSelector('.rail :text("Łącznik")');
  await shot(p, '37-rail');
  assert.ok(await p.locator('.rail [aria-label="Ustawienia"]').isVisible());
  await p.reload();
  await p.waitForSelector('.board.wide');
  await p.click('.rail [aria-label="Zwiń pasek"]');
  await until(() => st(p, 'E.ready'), 'again');
  ok('tips come fast with the shortcut; the bar can show names and remembers it');

  // keys for AI: sign-in with OpenRouter, changing a key without typing it again, choosing models
  let went = '';
  await p.route('https://openrouter.ai/**', (r) => {
    went = r.request().url();
    const u = new URL(went);
    challenge = u.searchParams.get('code_challenge')!;
    return r.fulfill({ status: 302, headers: { location: u.searchParams.get('callback_url') + '?code=kod-1' } });
  });
  await p.click('.rail [aria-label="Ustawienia"]');
  await p.click('.setnav button:has-text("Modele AI")');
  await shot(p, '38-ai-free');
  await p.click('button:has-text("Połącz z OpenRouter")');
  await p.waitForURL(new RegExp(`/b/${id}`));
  await p.waitForSelector('.board');
  assert.ok(new URL(went).searchParams.get('code_challenge_method') === 'S256');
  const pr = (await post(p, '/providers', {}, 'GET')).j;
  assert.equal(pr.length, 1);
  assert.deepEqual(pr[0].models, ['openrouter/free', 'dobry/duzy:free']);
  assert.ok(!JSON.stringify(pr).includes('sk-or'));
  ok('OpenRouter is connected by signing in; free models that can use tools are on');
  await p.click('.btn.ai');
  await p.waitForSelector('.ask .sel > button[data-value]:not([data-value=""])');
  const pw0 = (await p.locator('.panel').boundingBox())!;
  await drag(p, { x: pw0.x, y: 400 }, { x: pw0.x - 200, y: 400 });
  assert.ok(Math.abs((await p.locator('.panel').boundingBox())!.width - pw0.width - 200) < 12, 'the panel gets wider');
  await choose(p, '.ask .sel > button', '+');
  await p.click('[aria-label="Zmień: OpenRouter"]');
  await p.waitForSelector('.models label:has-text("platny/model")');
  assert.equal(await p.locator('.models label:has-text("embedding")').count(), 0);
  await p.click('.models label:has-text("platny/model")');
  await shot(p, '39-ai-edit');
  await p.click('.form.sub button:has-text("Zapisz")');
  await until(async () => (await post(p, '/providers', {}, 'GET')).j[0].models.length === 3, 'model added');
  assert.equal(seen.filter((x) => x.url === '/v1/models').pop()!.auth, 'Bearer sk-or-tajny', 'the stored key is used');
  await p.keyboard.press('Escape');
  await until(async () => (await offered(p, '.ask .sel > button')).includes('platny/model'), 'in the assistant');
  await choose(p, '.ask .sel > button', { label: 'platny/model' });
  await p.fill('.ask textarea', 'Hej');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.m.assistant:has-text("Odpowiada platny/model")');
  await shot(p, '40-assistant');
  const q = pr[0].id;
  assert.equal((await post(g, '/providers/' + q, { key: 'x' }, 'PATCH')).s, 401);
  await post(p, '/providers/' + q, { base_url: 'https://evil.example/v1' }, 'PATCH');
  assert.equal(
    (await post(p, '/providers', {}, 'GET')).j[0].base_url,
    `http://localhost:${portOf(import.meta.url, 1)}/v1`,
    'the address of a stored key cannot be changed',
  );
  assert.equal((await post(p, '/providers/openrouter', { code: 'zly', verifier: 'x'.repeat(43) })).s, 400);
  ok('a saved key can be changed and its models ticked without typing the key again; the assistant switches models');

  // the assistant says what it is doing, and admits when nothing comes
  const doing = () =>
      p
        .locator('.doing')
        .textContent({ timeout: 500 })
        .catch(() => ''),
    sees = (r: RegExp, ms = 8000) => until(async () => r.test((await doing()) ?? ''), 'assistant shows ' + r, ms);
  const askIt = async (t: string) => {
    await p.fill('.ask textarea', t);
    await p.keyboard.press('Enter');
  };
  if (await p.locator('.mode.on').count()) await p.click('.mode');
  await askIt('Powoli');
  await sees(/Czeka na model platny\/model/);
  await sees(/Model myśli/);
  await sees(/Dodaje elementy, przygotowane: 1/);
  await shot(p, '43-assistant-working');
  await sees(/Model sprawdza wynik/);
  await p.waitForSelector('.m.assistant:has-text("Dodane.")');
  await until(async () => !(await p.locator('.doing').count()), 'finished');
  assert.equal(await p.locator('.steps .no').count(), 0);
  assert.match((await p.locator('.took').last().textContent())!, /\d+ s/);
  await askIt('Pusto');
  await p.waitForSelector('.m.err:has-text("Model nic nie odpowiedział")');
  await askIt('Cisza');
  await sees(/nic nie przysłał od 2\d s/, 30000);
  await shot(p, '44-assistant-silent');
  await p.waitForSelector('.m.err:has-text("przestał odpowiadać")', { timeout: 15000 });
  await askIt('Cisza');
  await sees(/Czeka na model/);
  await p.click('.ask [aria-label="Zatrzymaj"]');
  await p.waitForSelector('.m.assistant:has-text("Zatrzymano.")');
  ok('the assistant shows each stage and the time, says when the model is silent, and never ends without a word');

  assert.deepEqual(errs, []);
  ok('no errors in the browser console');
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- browser', errs, '\n--- server', log.slice(-1200));
  process.exitCode = 1;
  for (const [i, c] of br.contexts().entries())
    for (const q of c.pages()) await q.screenshot({ path: path.join(tmpdir(), `kb-fail-${i}.png`) }).catch(() => {});
} finally {
  await br.close();
  srv.kill();
  mock.close();
  setTimeout(() => process.exit(), 300);
}
