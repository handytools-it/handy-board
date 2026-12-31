// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The demo that runs in the browser alone (`npm run build:try`, src/client/try). A plain file server gives out dist/try from a folder, with the strict rules the website will use, and no program of ours runs behind it: the test fails when anything but a file is asked for.
 *  Checked: the first visit, the main things on a board, what stays after a reload, two tabs as two people, the list of boards, files to take away and to bring back (also to and from the full program, started only for that step), a phone, the dark look, another language, the help, a browser that keeps nothing, a full disk, data from a newer version, and removing everything. */
import { chromium, type BrowserContext, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { cleanEl } from '../src/shared/valid';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}/board/`,
  ROOT = path.resolve('dist/try'),
  SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
assert.ok(existsSync(path.join(ROOT, 'index.html')), 'run `npm run build:try` first');
/** The same rules the website sets for this folder. */
const CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const asked: string[] = [],
  odd: string[] = [];
const files = createServer((q, r) => {
  const u = new URL(q.url!, 'http://x');
  let f = path.join(ROOT, decodeURIComponent(u.pathname.replace(/^\/board\//, '/')));
  if (u.pathname === '/favicon.ico') {
    r.writeHead(404).end();
    return;
  } /* the browser asks for it by itself on the plain text file the test opens */
  asked.push(u.pathname);
  if (
    q.method !== 'GET' ||
    !u.pathname.startsWith('/board/') ||
    (u.search && !(u.pathname === '/board/' && /^\?p=\d$/.test(u.search))) ||
    /^\/board\/(api|f|ws)\//.test(u.pathname)
  )
    odd.push(`${q.method} ${q.url}`);
  if (f.startsWith(ROOT) && existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !existsSync(f) || !u.pathname.startsWith('/board/')) {
    r.writeHead(404, { 'content-security-policy': CSP }).end('not here');
    return;
  }
  r.writeHead(200, {
    'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
  }).end(readFileSync(f));
}).listen(PORT);
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [],
  out: string[] = [],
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
/** `within` looks at one part only: the count on the comments button and the initials of the second person are older findings of the full program, not of this demo. */
const audit = async (p: Page, screen: string, within?: string) => {
  await p.waitForTimeout(350);
  const bad = await p.evaluate(
    async (w) =>
      (
        await (window as any).axe.run(w ? document.querySelector(w) : document, {
          runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        })
      ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`),
    within ?? null,
  );
  assert.deepEqual(bad, [], screen);
};
const watch = (p: Page, n: string) => {
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(`${n}: ${m.text()}`);
  });
  p.on('request', (r) => {
    if (!/^(blob:|data:)/.test(r.url()) && !r.url().startsWith(B)) out.push(`${n}: ${r.method()} ${r.url()}`);
    if (r.method() !== 'GET') out.push(`${n}: ${r.method()} ${r.url()}`);
  });
  p.on('websocket', (w) => out.push(`${n}: websocket ${w.url()}`));
};
/** axe is added by the test itself, so the rules of the page stay as strict as on the website. */
const ctx = async (o: { phone?: boolean; locale?: string; init?: string } = {}) => {
  const c = await br.newContext({
    viewport: o.phone ? { width: 390, height: 780 } : { width: 1300, height: 820 },
    locale: o.locale ?? 'pl-PL',
    hasTouch: !!o.phone,
    isMobile: !!o.phone,
    acceptDownloads: true,
  });
  await c.addInitScript(axe);
  if (o.init) await c.addInitScript(o.init);
  return c;
};
const open = async (c: BrowserContext, n: string, url = B) => {
  const p = await c.newPage();
  watch(p, n);
  await p.goto(url);
  return p;
};
const st = (p: Page, f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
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
/** The first visit opens the list; the board in the visitor's own language is the first on it. */
const enter = async (p: Page) => {
  await p.waitForSelector('.sheets article:not(.soon) a');
  await p.click('.sheets article:not(.soon) a >> nth=0');
  await p.waitForSelector('.board');
};
const many = (p: Page, n: number) =>
  until(async () => (await p.locator('.sheets article:not(.soon)').count()) === n, n + ' boards on the list');
const idOf = (p: Page) => p.url().match(/#\/b\/([\w-]+)/)![1];
/** The board with the engine within reach of the test. */
const board = async (p: Page, id = idOf(p)) => {
  await p.goto(`${B}#/b/${id}?debug`);
  await p.reload();
  await until(() => st(p, 'E && E.ready'), 'board ready');
  return id;
};
const kinds = (p: Page) =>
  st(
    p,
    'Object.fromEntries([...new Set(E.all.map((e) => e.t))].sort().map((t) => [t, E.all.filter((e) => e.t === t).length]))',
  );
const file = async (p: Page, url: string) =>
  p.evaluate(async (u) => {
    const r = await fetch(u);
    const b = new Uint8Array(await r.arrayBuffer());
    return {
      s: r.status,
      type: r.headers.get('content-type'),
      name: decodeURIComponent(r.headers.get('X-File') ?? ''),
      n: b.length,
      head: String.fromCharCode(...b.subarray(0, 8)),
      text: r.headers.get('content-type')?.match(/json|svg|markdown/) ? new TextDecoder().decode(b) : '',
    };
  }, url);
const PDF = (() => {
  const o = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ],
    s = 'BT /F1 24 Tf 40 100 Td (Handy PDF) Tj ET';
  o[3] = `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  let d = '%PDF-1.4\n';
  const at: number[] = [];
  o.forEach((x, i) => {
    at.push(d.length);
    d += `${i + 1} 0 obj\n${x}\nendobj\n`;
  });
  const x = d.length;
  return (
    d +
    `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`
  );
})();
let full: ReturnType<typeof spawn> | undefined;

try {
  // ---- the first visit: the list, with a welcome board in every language, nothing asked
  const c1 = await ctx(),
    p = await open(c1, 'one');
  await p.waitForSelector('.sheets article:not(.soon)');
  assert.equal(p.url(), B, 'the first visit opens the list');
  assert.deepEqual(await p.locator('.sheets article b').allInnerTexts(), [
    'Witaj w Handy Board',
    'Welcome to Handy Board',
    'Willkommen bei Handy Board',
    'Te damos la bienvenida a Handy Board',
    'Bienvenue dans Handy Board',
    'Boas-vindas ao Handy Board',
  ]);
  const six = (await req(p, 'GET', '/boards')).j as any[];
  const words = await Promise.all(six.map(async (b) => (await file(p, `/api/boards/${b.id}/export/md`)).text));
  for (const [i, w] of ['Spływ kajakowy', 'A canoe trip'].entries()) assert.ok(words[i].includes(w), w);
  assert.equal(new Set(words).size, 6, 'six different boards');
  for (const w of words.slice(2))
    assert.ok(!w.includes('A canoe trip') && !w.includes('Spływ kajakowy'), 'the others are translated');
  await enter(p);
  const id = await board(p);
  assert.ok((await st(p, 'E.all.length')) > 25, 'the welcome board shows what there is');
  assert.equal(await st(p, 'E.role'), 'owner');
  assert.equal(await st(p, 'E.me.name'), 'Osoba 1');
  await p.waitForSelector('.tr-chip');
  await shot(p, '02-pierwsze-wejscie');
  await audit(p, 'the first board');
  const start = await kinds(p);
  for (const t of ['card', 'doc', 'frame', 'line', 'shape', 'stamp', 'sticky', 'table', 'text'])
    assert.ok(start[t] > 0, 'the welcome board has a ' + t);
  ok('first visit: the list with a welcome board in six languages, no account, no question');

  // ---- work: the usual things, by hand and through the engine
  await p.mouse.dblclick(1180, 560);
  await until(() => st(p, 'E.editing'), 'a double click starts a note');
  await p.keyboard.type('Napisane ręcznie');
  await p.keyboard.press('Escape');
  await until(
    () => st(p, 'E.all.some((e) => e.t === "sticky" && e.text === "Napisane ręcznie")'),
    'the note is written',
  );
  await st(
    p,
    `(() => {
        const at = (o, x, y) => ({ ...o, x, y });
        const a = at(E.make('shape', { text: 'A', kind: 'ellipse' }), 0, 1100),
          b = at(E.make('shape', { text: 'B' }), 400, 1100);
        E.add([
          a,
          b,
          E.make('line', { from: { id: a.id }, to: { id: b.id }, a1: 'arrow' }),
          at(E.make('text', { text: 'Sam tekst', aw: true }), 0, 1300),
          at(E.make('draw', { pts: [0, 0, 40, 60, 90, 10, 140, 70], w: 140, h: 70 }), 700, 1100),
          at(E.make('frame', { text: 'Nowa ramka', w: 500, h: 300 }), 900, 1050),
          at(
            E.make('table', {
              cells: [
                ['a', 'b'],
                ['c', 'd'],
              ],
              w: 300,
            }),
            0,
            1400,
          ),
          at(E.make('doc', { text: '# Tytuł\\n\\nTreść **dokumentu**.' }), 400, 1400),
          at(E.make('card', { text: 'Zadanie', desc: 'Opis' }), 0, 1700),
          at(E.make('stamp', { text: '⭐' }), 300, 1700),
        ]);
        E.addLink('https://example.com/strona');
        return 1;
      })()`,
  );
  await until(() => st(p, 'E.all.some((e) => e.t === "link")'), 'a pasted address becomes a card');
  const made = await kinds(p);
  assert.equal(made.shape, start.shape + 2);
  assert.equal(made.line, start.line + 1);
  assert.equal(made.draw, 1);
  assert.equal(made.table, start.table + 1);
  assert.equal(made.doc, start.doc + 1);
  assert.equal(made.link, 1);
  // a picture, a GIF and a PDF: kept in this browser, with the small copy and the picture of the page
  await p.evaluate(async () => {
    const E = (window as any).engine,
      c = document.createElement('canvas');
    c.width = 900;
    c.height = 600;
    const x = c.getContext('2d')!;
    x.fillStyle = '#c24f05';
    x.fillRect(0, 0, 900, 600);
    x.fillStyle = '#fff';
    x.fillRect(100, 100, 300, 200);
    await E.image(await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png')), { x: 1700, y: 1100 });
    await E.image(
      new Blob(
        [Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (ch) => ch.charCodeAt(0))],
        { type: 'image/gif' },
      ),
      { x: 1700, y: 1800 },
    );
  });
  await until(() => st(p, 'E.all.filter((e) => e.t === "image").length === 2'), 'two pictures');
  const pic: string = await st(p, 'E.all.find((e) => e.t === "image" && e.src.endsWith(".png")).src');
  assert.match(pic, new RegExp(`^/f/${id}/[0-9a-f]{40}\\.png$`));
  const got = await file(p, pic);
  assert.equal(got.s, 200);
  assert.equal(got.type, 'image/png');
  assert.equal(got.head.slice(1, 4), 'PNG');
  await until(
    async () => (await file(p, pic.replace('.png', '.s.png'))).n < got.n,
    'a small copy lies next to the picture',
  );
  assert.equal((await file(p, `/f/${id}/nothing-here-0000.png`)).s, 404);
  await p.evaluate(async (d) => {
    await (window as any).engine.pdf(new File([d], 'Umowa.pdf', { type: 'application/pdf' }), { x: 2400, y: 1100 });
  }, PDF);
  await until(() => st(p, 'E.all.some((e) => e.t === "pdf" && e.pages === 1)'), 'a PDF on the board', 20000);
  const pdf: string = await st(p, 'E.all.find((e) => e.t === "pdf").src');
  await until(async () => (await file(p, pdf.replace('.pdf', '.p1.jpg'))).s === 200, 'the picture of the first page');
  await st(p, 'E.fitAll()');
  await shot(p, '03-praca');
  await st(p, '(E.pdfOpen = { id: E.all.find((e) => e.t === "pdf").id, page: 1 }, E.emit("ui"))');
  await p.waitForSelector('.pdfv canvas, .pdfv .textLayer', { timeout: 20000 });
  await p.keyboard.press('Escape');
  await st(p, '(E.pdfOpen = null, E.emit("ui"))');
  ok(
    'notes, shapes, text, connectors, pen, frames, tables, documents, cards, stickers, link cards, pictures, GIF, PDF with its reading view',
  );
  // groups, locks, covers, search, undo
  await st(
    p,
    '(E.sel = new Set(E.all.filter((e) => e.text === "A" || e.text === "B").map((e) => e.id)), E.group(), E.patch(E.sel, { lock: true }), E.hide([E.all.find((e) => e.text === "Zadanie").id]))',
  );
  await until(
    () => st(p, 'E.all.filter((e) => e.g && e.lock).length === 2 && E.all.some((e) => e.hid)'),
    'grouped, locked, covered',
  );
  assert.equal(await st(p, 'E.search("kajakowy").length'), 1);
  await st(p, 'E.search("")');
  const n0 = await st(p, 'E.all.length');
  await st(p, '(E.sel = new Set([E.all.find((e) => e.text === "Sam tekst").id]), E.remove())');
  await until(() => st(p, `E.all.length === ${n0 - 1}`), 'removed');
  await p.click('[aria-label^="Cofnij"]');
  await until(() => st(p, `E.all.length === ${n0}`), 'undo brings it back');
  // the mini map and the list of elements are plain parts of the page
  await p.waitForSelector('.mini, .map, canvas');
  await p.click('[aria-label="Menu tablicy"]');
  await p.click('.mi:has-text("Lista elementów")');
  await p.waitForSelector('.panel');
  await p.keyboard.press('Escape');
  ok('groups, locks, covers, search, undo, list of elements');

  // ---- what a server would do: comments, reactions, votes, hands, versions
  const note: string = await st(p, 'E.all.find((e) => e.text === "Gra miejska").id');
  assert.equal(
    (await req(p, 'POST', `/boards/${id}/comments`, { el: note, text: 'Pierwszy komentarz', x: 0, y: 0 })).s,
    200,
  );
  await until(
    () => st(p, 'E.threads.length === 1 && E.threads[0].msgs[0].by === "Osoba 1"'),
    'the comment is on the board',
  );
  const th: string = await st(p, 'E.threads[0].id'),
    mid: string = await st(p, 'E.threads[0].msgs[0].id');
  await req(p, 'POST', `/boards/${id}/comments`, { thread: th, text: 'Odpowiedź' });
  await req(p, 'PATCH', `/boards/${id}/comments/${th}/${mid}`, { text: 'Poprawiony komentarz' });
  await until(
    () =>
      st(
        p,
        'E.threads[0].msgs.length === 2 && E.threads[0].msgs[0].text === "Poprawiony komentarz" && E.threads[0].msgs[0].edited',
      ),
    'a reply and an edit',
  );
  await p.click('[aria-label="Komentarze"]');
  await p.waitForSelector('.panel :text("Poprawiony komentarz")');
  await p.keyboard.press('Escape');
  assert.equal((await req(p, 'POST', `/boards/${id}/react`, { el: note, r: '👍', on: true })).s, 200);
  await until(() => st(p, `E.els.get("${note}").rx?.[0]?.n === "Osoba 1"`), 'a reaction on a note');
  assert.equal((await req(p, 'POST', `/boards/${id}/history`, { label: 'Przed zmianami' })).s, 200);
  await st(p, `E.patch(["${note}"], { text: 'Zmienione po wersji' })`);
  await p.waitForTimeout(300);
  const snaps = (await req(p, 'GET', `/boards/${id}/history`)).j;
  assert.equal(snaps[0].label, 'Przed zmianami');
  assert.equal(snaps[0].by, 'Osoba 1');
  assert.equal((await req(p, 'POST', `/boards/${id}/history/${snaps[0].id}`)).s, 200);
  await until(() => st(p, `E.els.get("${note}").text === "Gra miejska"`), 'a version is restored');
  assert.ok(
    (await req(p, 'GET', `/boards/${id}/history`)).j.some((s: any) => /before restore/.test(s.label ?? '')),
    'the state before restoring is kept',
  );
  await p.click('[aria-label="Menu tablicy"]');
  await p.click('.mi:has-text("Historia wersji")');
  await p.waitForSelector('.panel :text("Przed zmianami")');
  ok('comments, replies, reactions, version history');

  // ---- the places where the full program has more: one sentence and one way on
  await p.click('.tr-chip');
  await p.waitForSelector('.tr-pop');
  assert.match(await p.locator('.tr-pop').innerText(), /tylko na tym urządzeniu/);
  const [dl] = await Promise.all([
    p.waitForEvent('download'),
    p.click('.tr-pop .mi:has-text("Pobierz tę tablicę jako plik")'),
  ]);
  assert.equal(dl.suggestedFilename(), 'Witaj w Handy Board.handyboard.json');
  const mine = JSON.parse(readFileSync((await dl.path())!, 'utf8'));
  assert.equal(mine.format, 'handy-board');
  assert.equal(mine.els.length, await st(p, 'E.all.length'));
  assert.equal(Object.keys(mine.files).length, 3, 'the picture, the GIF and the PDF travel in the file');
  assert.ok(
    mine.els.every((e: any) => !e.src || e.src.startsWith('file:')),
    'pictures are named, not addressed',
  );
  await p.click('button.share');
  await p.waitForSelector('dialog[open] .tr-box');
  assert.match(await p.locator('dialog[open]').innerText(), /tylko w Twojej przeglądarce/);
  assert.deepEqual(
    await p.locator('dialog[open] .tr-more a').evaluateAll((l) => l.map((a) => (a as HTMLAnchorElement).href)),
    ['https://board.handytools.it/demo', 'https://handytools.it/pl/dokumentacja/handy-board-u-siebie/'],
    'the e-mail demo and the way to install it',
  );
  await audit(p, 'share', 'dialog[open]');
  await shot(p, '04-udostepnij');
  await p.keyboard.press('Escape');
  await p.click('button.ai');
  await p.waitForSelector('.panel .tr-box');
  assert.match(await p.locator('.panel').innerText(), /potrzebują serwera/);
  assert.equal(await p.locator('.panel a').count(), 2);
  await audit(p, 'the AI panel', '.panel');
  await shot(p, '05-ai');
  await p.click('.panel [aria-label="Zamknij"]');
  const [p2] = await Promise.all([
    c1.waitForEvent('page'),
    (async () => {
      await p.click('button.share');
      await p.click('dialog[open] .btn:has-text("Otwórz drugą kartę")');
    })(),
  ]);
  watch(p2, 'two');
  await p2.waitForSelector('.board');
  assert.match(p2.url(), /#\/b\//);
  assert.ok(!p2.url().includes('?p='), 'the mark of the second person leaves the address');
  assert.equal(await p.locator('.film-go, [aria-label="Zmiany agentów"]').count(), 0);
  ok('share and AI say what is missing and lead to the e-mail demo; nothing looks broken');

  // ---- two tabs are two people on one board
  await board(p2, id);
  assert.equal(await st(p2, 'E.me.name'), 'Osoba 2');
  assert.equal(await st(p2, 'E.all.length'), await st(p, 'E.all.length'));
  await until(() => st(p, 'E.peers().some((x) => x.name === "Osoba 2")'), 'the first tab sees the second person');
  await until(() => st(p2, 'E.peers().some((x) => x.name === "Osoba 1")'), 'and the other way round');
  await st(p2, '(E.add([{ ...E.make("sticky", { text: "Od drugiej osoby" }), x: 1500, y: 1500 }]), 1)');
  await until(
    () => st(p, 'E.all.some((e) => e.text === "Od drugiej osoby")'),
    'a note of the second tab shows in the first',
  );
  await st(p, `E.patch(["${note}"], { text: 'Zmienione w pierwszej' })`);
  await until(
    () => st(p2, `E.els.get("${note}").text === "Zmienione w pierwszej"`),
    'and a change of the first in the second',
  );
  await p.bringToFront();
  await p.mouse.move(600, 400);
  await p.mouse.move(640, 420);
  await until(() => st(p2, 'E.net.live.size > 0 || E.peers().some((x) => x.cursor)'), 'the cursor of the other person');
  // a vote: every person has their own votes
  assert.equal(
    (await req(p, 'POST', `/boards/${id}/vote/start`, { per: 3, notes: true, title: 'Co wybieramy?' })).s,
    200,
  );
  await until(() => st(p2, 'E.meta.vote && E.meta.vote.on'), 'the vote starts for both');
  const second: string = await st(p, 'E.all.find((e) => e.text === "Spływ kajakowy").id');
  assert.equal((await req(p, 'POST', `/boards/${id}/vote`, { el: note, n: 2 })).j.left, 1);
  assert.equal(
    (await req(p, 'POST', `/boards/${id}/vote`, { el: second, n: 2 })).j.error !== undefined,
    true,
    'no more votes than there are',
  );
  assert.equal((await req(p2, 'POST', `/boards/${id}/vote`, { el: second, n: 3 })).j.left, 0);
  assert.deepEqual((await req(p2, 'GET', `/boards/${id}/vote`)).j, { [second]: 3 });
  await until(() => st(p, 'E.meta.vote.voters === 2 && E.meta.vote.cast === 5'), 'both are counted');
  await shot(p2, '06-druga-karta');
  assert.equal((await req(p, 'POST', `/boards/${id}/vote/stop`)).s, 200);
  await until(
    () => st(p2, `!E.meta.vote.on && E.meta.vote.results["${second}"] === 3 && E.meta.vote.results["${note}"] === 2`),
    'the results reach both',
  );
  // the rules of a vote are the ones of a server (shared/vote.ts): votes on a note that was deleted are free again, and nobody votes on what is covered
  const tmp: string = await st(
    p,
    '(() => { const e = E.make("sticky", { text: "Na chwilę", x: 2600, y: 900 }); E.add([e]); return e.id; })()',
  );
  assert.equal((await req(p, 'POST', `/boards/${id}/vote/start`, { per: 3 })).s, 200);
  await until(async () => (await req(p, 'POST', `/boards/${id}/vote`, { el: tmp, n: 3 })).j.left === 0, 'three votes');
  await st(p, `E.remove(["${tmp}"])`);
  await until(() => st(p, `!E.els.has("${tmp}")`), 'the note is deleted');
  await until(
    async () => (await req(p, 'POST', `/boards/${id}/vote`, { el: note, n: 3 })).j.left === 0,
    'votes on a deleted note are free again',
    3000,
  );
  await st(p, `E.patch(["${second}"], () => ({ hid: true }))`);
  await until(
    async () => (await req(p, 'POST', `/boards/${id}/vote`, { el: second, n: 1 })).j.error === 'gone',
    'no vote on a covered note',
    3000,
  );
  assert.equal((await req(p, 'POST', `/boards/${id}/vote`, { el: note, n: 0 })).j.left, 3, 'taking votes back works');
  await st(p, `E.patch(["${second}"], () => ({ hid: undefined }))`);
  assert.equal((await req(p, 'POST', `/boards/${id}/vote/stop`)).s, 200);
  await until(() => st(p2, '!E.meta.vote.on && !E.els.get("' + second + '").hid'), 'the second vote ends for both');
  // a question: answers and the right option stay off the board until the result, each person has their own answer
  const quiz: string = await st(
    p,
    '(() => { const e = E.make("ask", { ask: "choice", text: "Dokąd?", opts: ["Góry", "Morze"], x: 2000, y: 0 }); E.add([e]); return e.id; })()',
  );
  await until(() => st(p2, `E.els.get("${quiz}")?.t === "ask"`), 'the question reaches the other card');
  assert.deepEqual((await req(p, 'POST', `/boards/${id}/ask/${quiz}/right`, { right: ['Morze'] })).j.right, ['Morze']);
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/answer`, { value: 0 })).s, 409, 'not before it starts');
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/start`)).s, 200);
  await until(() => st(p2, `E.els.get("${quiz}").st === "on"`), 'the question opens for both');
  await p2.waitForSelector('.askbar');
  assert.equal((await req(p2, 'POST', `/boards/${id}/ask/${quiz}/answer`, { value: 1 })).j.mine, 1);
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/answer`, { value: 0 })).j.mine, 0);
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/answer`, { value: 7 })).s, 400);
  await until(() => st(p2, `E.els.get("${quiz}").n === 2`), 'both are counted');
  assert.deepEqual((await req(p2, 'GET', `/boards/${id}/ask`)).j.mine, { [quiz]: 1 });
  assert.equal(
    await st(p2, `["res", "right"].some((k) => E.els.get("${quiz}")[k] !== undefined)`),
    false,
    'nothing of the answers on the board',
  );
  await shot(p2, '06b-pytanie');
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/show`)).s, 200);
  await until(
    () =>
      st(
        p2,
        `JSON.stringify([E.els.get("${quiz}").st, E.els.get("${quiz}").res, E.els.get("${quiz}").right]) === '["done",[1,1],[1]]'`,
      ),
    'the result reaches both',
  );
  await shot(p, '06c-wynik-pytania');
  assert.equal((await req(p2, 'POST', `/boards/${id}/ask/${quiz}/answer`, { value: 0 })).s, 409);
  assert.equal((await req(p, 'POST', `/boards/${id}/ask/${quiz}/again`, { open: false })).s, 200);
  await until(
    () => st(p2, `E.els.get("${quiz}").st === undefined && E.els.get("${quiz}").res === undefined`),
    'the question is closed again',
  );
  await st(p, `E.remove(["${quiz}"])`);
  await until(() => st(p2, `!E.els.has("${quiz}")`), 'the question is gone');
  // a hand, a timer, private writing, the plan, the wheel and presenting travel with the board
  await req(p2, 'POST', `/boards/${id}/hand`, { up: true });
  await until(() => st(p, 'E.meta.hands?.[0]?.n === "Osoba 2"'), 'a raised hand');
  await req(p, 'POST', `/boards/${id}/hand`, { up: false, who: '*' });
  await until(() => st(p2, '!E.meta.hands'), 'hands down');
  await p.click('[aria-label="Warsztat"]');
  await p.click('.mi:has-text("Ustaw timer")');
  await p.waitForSelector('dialog[open]');
  await p.click('dialog[open] .btn:not(.quiet):not(.ghost)');
  await until(() => st(p2, 'E.meta.timer'), 'the timer runs for both');
  await st(p, '(E.cont(() => E.doc.getMap("meta").delete("timer")), 1)');
  await st(p, '(E.planSet({ steps: [{ id: "s1", title: "Zbieramy pomysły", min: 5, act: "write" }] }), 1)');
  await until(() => st(p2, 'E.meta.plan?.steps?.[0]?.title === "Zbieramy pomysły"'), 'the workshop plan');
  await p.click('[aria-label="Warsztat"]');
  await p.click('.mi:has-text("Koło losowania")');
  await until(() => st(p2, 'E.meta.wheel'), 'the wheel opens for both');
  await st(p, '(E.cont(() => E.doc.getMap("meta").delete("wheel")), 1)');
  await st(p, 'E.slide(0)');
  await until(
    () =>
      st(
        p2,
        'E.peers().some((x) => x.pres !== undefined) || E.watching !== null || document.querySelector(".follow, .toast")',
      ),
    'presenting is seen by the other tab',
  );
  await st(p, 'E.slide(null)');
  ok('two tabs: people, cursors, live changes, votes of each person, hands, timer, plan, wheel, presenting');
  // the second tab closes: its person leaves the board
  await p2.close();
  await until(() => st(p, '!E.peers().length'), 'the second person is gone', 15000);
  ok('a closed tab leaves the board');

  // ---- a reload keeps everything
  const before = await kinds(p),
    all = await st(p, 'E.all.length');
  await p.waitForTimeout(500);
  await p.reload();
  await until(() => st(p, 'E && E.ready'), 'ready after a reload');
  assert.deepEqual(await kinds(p), before);
  assert.equal(await st(p, 'E.all.length'), all);
  assert.equal(await st(p, 'E.threads[0].msgs.length'), 2);
  assert.equal((await file(p, pic)).s, 200);
  assert.equal(await st(p, 'E.all.find((e) => e.text === "Od drugiej osoby") !== undefined'), true);
  assert.equal(
    (await req(p, 'GET', `/boards/${id}/history`)).j.some((s: any) => s.label === 'Przed zmianami'),
    true,
  );
  ok('a reload keeps the board, its files, comments and versions');

  // ---- files to take away
  for (const [fmt, type, check] of [
    ['png', 'image/png', (f: any) => f.head.slice(1, 4) === 'PNG' && f.n > 20000],
    [
      'svg',
      'image/svg+xml',
      (f: any) => f.text.startsWith('<svg') && f.text.includes('data:image/png;base64,') && f.text.includes('Spływ'),
    ],
    [
      'md',
      'text/markdown',
      (f: any) =>
        f.text.includes('Witaj w Handy Board') &&
        f.text.includes('Spływ kajakowy') &&
        f.text.includes('Poprawiony komentarz'),
    ],
    ['json', 'application/json', (f: any) => JSON.parse(f.text).els.length === all],
  ] as const) {
    const f = await file(p, `/api/boards/${id}/export/${fmt}`);
    assert.equal(f.s, 200, fmt);
    assert.ok(f.type!.startsWith(type), fmt);
    assert.ok(check(f), fmt + ' holds the board');
    assert.ok(f.name.startsWith('Witaj w Handy Board.'), fmt);
  }
  await p.click('[aria-label="Menu tablicy"]');
  const [png] = await Promise.all([p.waitForEvent('download'), p.click('.mrow button:text-is("PNG")')]);
  assert.equal(png.suggestedFilename(), 'Witaj w Handy Board.png');
  await p.click('[aria-label="Menu tablicy"]');
  await p.click('.mrow button:text-is("PDF")');
  await p.waitForSelector('dialog[open]');
  const [pdfOut] = await Promise.all([
    p.waitForEvent('download', { timeout: 60000 }),
    p.click('dialog[open] .btn:not(.quiet):not(.ghost)'),
  ]);
  assert.match(pdfOut.suggestedFilename(), /\.pdf$/);
  ok('downloads: PNG, SVG, Markdown, JSON, PDF');

  // ---- the list of boards
  await p.click('header.top .home');
  await p.waitForSelector('.home-p .sheets article:not(.soon)');
  assert.equal(p.url(), B);
  await p.waitForSelector('.tr-n');
  assert.match(await p.locator('.tr-n').innerText(), /tylko na tym urządzeniu.*Usuń wszystko/s);
  await p.waitForSelector('.sheets .th.ok img', { timeout: 20000 });
  assert.equal(
    await p
      .locator('[aria-label="Zamknij program"], [aria-label="Wyloguj"], [role=tab]:has-text("Udostępnione")')
      .count(),
    0,
  );
  await audit(p, 'the list of boards');
  await shot(p, '07-lista');
  await p.click('.btn:has-text("Z szablonu")');
  await p.click('dialog[open] .tpl button >> nth=0');
  await p.waitForSelector('.board');
  const tid = idOf(p);
  await board(p, tid);
  assert.ok((await st(p, 'E.all.length')) > 3, 'a template fills the board');
  await p.click('header.top .home');
  await many(p, 7);
  await p.click('.btn:has-text("Nowa tablica")');
  await p.waitForSelector('.board');
  await p.click('header.top .home');
  await many(p, 8);
  assert.deepEqual(
    (await req(p, 'GET', '/boards')).j.map((b: any) => b.title).length,
    8,
    JSON.stringify((await req(p, 'GET', '/boards')).j.map((b: any) => b.title)),
  );
  const menu = async (title: string, item: string) => {
    await p.click(`.sheets article:has(b:text-is("${title}")) [aria-label="Opcje"]`);
    await p.click(`.mi:text-is("${item}")`);
  };
  await menu('Witaj w Handy Board', 'Zrób kopię');
  await p.waitForSelector('.sheets article:has(b:text-is("Witaj w Handy Board (kopia)"))');
  const copy = (await req(p, 'GET', '/boards')).j.find((b: any) => b.title.endsWith('(kopia)')).id;
  assert.equal((await file(p, pic.replace(id, copy))).s, 200, 'a copy has its own files');
  await menu('Witaj w Handy Board (kopia)', 'Przenieś do kosza');
  await until(async () => (await p.locator('.sheets article:not(.soon)').count()) === 8, 'in the trash');
  await p.click('.btn:has-text("Kosz")');
  await p.click('dialog[open] .btn:has-text("Przywróć")');
  await p.waitForSelector('dialog[open] :text("Kosz jest pusty")');
  await p.click('dialog[open] [aria-label="Zamknij"]');
  await until(async () => (await p.locator('.sheets article:not(.soon)').count()) === 9, 'back from the trash');
  // the way to the full version, and spaces that keep boards in order
  await p.click('.tr-n .lk:has-text("Pełna wersja")');
  await p.waitForSelector('dialog[open] .onward');
  assert.match(
    await p.locator('dialog[open]').innerText(),
    /Demo z e-mailem.*Własny serwer.*Program na Maca i Windows/s,
  );
  await audit(p, 'the ways on', 'dialog[open]');
  await p.keyboard.press('Escape');
  ok('the list says what the full version has and where to get it');
  await p.click('.chip.new');
  await p.fill('dialog[open] input', 'Projekt');
  await p.click('dialog[open] .btn:has-text("Utwórz")');
  await p.waitForSelector('.sphd :text("Projekt")');
  await many(p, 0);
  await p.click('.btn:has-text("Nowa tablica")');
  await p.waitForSelector('.board');
  await p.click('header.top .home');
  await many(p, 1);
  await p.click('[role=tab]:text-is("Wszystkie")');
  await many(p, 10);
  await menu('Welcome to Handy Board', 'Przenieś do…');
  await p.click('dialog[open] .btn:has-text("Przenieś")');
  await p.click('[role=tab]:text-is("Projekt")');
  await many(p, 2);
  await p.click('[role=tab]:text-is("Moje")');
  await many(p, 8);
  await p.click('[role=tab]:text-is("Projekt")');
  await many(p, 2);
  assert.equal(
    (await req(p, 'POST', '/spaces', { name: 'projekt' })).j.error !== undefined,
    true,
    'a name is used once',
  );
  await p.click('.sphd .btn:has-text("Ustawienia przestrzeni")');
  await p.waitForSelector('dialog[open] .ppl');
  assert.equal(await p.locator('dialog[open] .addp').count(), 0, 'nobody to add');
  await audit(p, 'the space', 'dialog[open]');
  await p.click('dialog[open] .btn:has-text("Usuń przestrzeń")');
  await p.fill('dialog[open] input', 'Archiwum');
  await p.click('.btn:has-text("Przenieś i usuń przestrzeń")');
  await p.waitForSelector('[role=tab]:text-is("Archiwum")');
  await p.click('[role=tab]:text-is("Archiwum")');
  await many(p, 2);
  assert.deepEqual(
    (await req(p, 'GET', '/spaces')).j.map((x: any) => [x.name, x.boards]),
    [['Archiwum', 2]],
  );
  for (const b of (await req(p, 'GET', '/boards')).j.filter((x: any) => x.space))
    await req(p, 'POST', `/boards/${b.id}/space`, { space: null });
  const arch = (await req(p, 'GET', '/spaces')).j[0].id;
  assert.equal((await req(p, 'DELETE', '/spaces/' + arch)).s, 200);
  await p.reload();
  await many(p, 10);
  assert.equal(await p.locator('[role=tab]').count(), 2);
  ok('spaces: made, filled, renamed by moving on, removed; no board is lost');
  const [again] = await Promise.all([p.waitForEvent('download'), menu('Witaj w Handy Board', 'Pobierz jako plik')]);
  const saved = (await again.path())!;
  ok(
    'the list: pictures of boards, templates, a new board, a copy with its files, trash and back, a file of any board',
  );
  // the file comes back as a new board, pictures included
  await p.setInputFiles('.home-p input[type=file]', {
    name: 'tablica.handyboard.json',
    mimeType: 'application/json',
    buffer: readFileSync(saved),
  });
  await p.waitForSelector('.board');
  const back = idOf(p);
  assert.notEqual(back, id);
  await board(p, back);
  assert.equal(await st(p, 'E.all.length'), all);
  const pic2: string = await st(p, 'E.all.find((e) => e.t === "image" && e.src.endsWith(".png")).src');
  assert.ok(pic2.startsWith(`/f/${back}/`));
  assert.equal((await file(p, pic2)).n, got.n);
  ok('a downloaded file opens as a new board with its pictures');

  // ---- the full program reads the file, and its own file opens here
  const j = JSON.parse(readFileSync(saved, 'utf8'));
  assert.equal(
    j.els.filter((e: any) => !cleanEl(e.src?.startsWith('file:') ? { ...e, src: undefined } : e)).length,
    0,
    'every element passes the checks of the full program',
  );
  const FP = portOf(import.meta.url, 1),
    F = `http://localhost:${FP}`;
  full = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbtry-')),
      PORT: String(FP),
      SETUP_TOKEN: 'setup-token',
      BASE_URL: '',
      LINK_PREVIEWS: 'off',
    },
    stdio: 'ignore',
  });
  await until(async () => (await fetch(F + '/api/health')).ok, 'the full program starts', 20000);
  const cf = await br.newContext({ locale: 'pl-PL' }),
    fp = await cf.newPage();
  await fp.goto(F + '/setup#setup-token');
  await fp.fill('input[autocomplete=name]', 'Ewa');
  await fp.fill('input[type=email]', 'ewa@example.com');
  await fp.fill('input[type=password]', 'dlugie-haslo-1');
  await fp.click('.gate button.btn, form button.btn');
  await fp.waitForSelector('[aria-label="Ustawienia"]');
  const there = await fp.evaluate(async (j) => {
    const r = await fetch('/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: j.title, els: j.els, files: j.files }),
    });
    const { id } = await r.json();
    const x = await (await fetch(`/api/boards/${id}/export/json`)).text();
    return { s: r.status, x };
  }, j);
  assert.equal(there.s, 200);
  const fromFull = JSON.parse(there.x);
  assert.equal(fromFull.els.length, j.els.length, 'the full program keeps every element');
  assert.equal(Object.keys(fromFull.files).length, 3, 'and every file');
  await cf.close();
  full.kill();
  full = undefined;
  await p.click('header.top .home');
  await p.waitForSelector('.home-p');
  await p.setInputFiles('.home-p input[type=file]', {
    name: 'z-pelnej.handyboard.json',
    mimeType: 'application/json',
    buffer: Buffer.from(there.x),
  });
  await p.waitForSelector('.board');
  await board(p);
  assert.equal(await st(p, 'E.all.length'), all);
  assert.equal(
    (await file(p, await st(p, 'E.all.find((e) => e.t === "image" && e.src.endsWith(".png")).src'))).n,
    got.n,
  );
  assert.equal((await req(p, 'POST', '/boards', { els: [{ nothing: 1 }] })).j.error, 'bad_file');
  ok('the file goes into the full program and comes back from it');

  // ---- settings: name, look, language; the help
  await p.click('header.top .home');
  await p.waitForSelector('.home-p');
  await p.click('.mat [aria-label="Ustawienia"]');
  await p.waitForSelector('.setnav');
  assert.deepEqual(await p.locator('.setnav button span').allInnerTexts(), [
    'Konto',
    'Wygląd',
    'Język',
    'Pomoc',
    'O programie',
  ]);
  await p.fill('.setpg input', 'Ola');
  await p.click('.setpg .btn:has-text("Zapisz")');
  await until(async () => (await req(p, 'GET', '/me')).j.user.name === 'Ola', 'the name is kept');
  await p.click('.setnav button:has-text("O programie")');
  assert.match(await p.locator('.setpg').innerText(), /tylko w tej przeglądarce/);
  assert.ok(!/YouTube/.test(await p.locator('.setpg').innerText()));
  assert.equal(
    await p.evaluate(async () => (await fetch(new URL('LICENSE.txt', location.href.split('#')[0]))).status),
    200,
  );
  await audit(p, 'about');
  await p.click('.setnav button:has-text("Wygląd")');
  await p.click('.setpg [role=radio]:has-text("Ciemny")');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.sheets .th.ok img', { timeout: 20000 });
  await audit(p, 'the dark list');
  await shot(p, '08-ciemny-lista');
  await p.goto(`${B}#/b/${id}?debug`);
  await p.reload();
  await until(() => st(p, 'E && E.ready'), 'dark board');
  await audit(p, 'the dark board', '.board canvas');
  await shot(p, '09-ciemny');
  await p.click('[aria-label="Menu tablicy"]');
  await p.click('.mi:text-is("Pomoc")');
  await p.waitForSelector('dialog[open] .hp-groups');
  const topics = await p
    .locator('.hp-groups [data-topic]')
    .evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.topic!));
  assert.ok(topics.includes('try') && topics.includes('note') && topics.includes('vote') && topics.includes('export'));
  for (const t of [
    'share',
    'share-local',
    'members',
    'door',
    'space',
    'ai-talk',
    'ai-key',
    'agent',
    'safe',
    'guest',
    'demo',
    'link',
    'plugins',
    'invite',
  ])
    assert.ok(!topics.includes(t), 'the help leaves out ' + t);
  await p.click('[data-topic=try]');
  await p.waitForSelector('.hp-topic h3');
  assert.match(await p.locator('.hp-topic').innerText(), /Otwórz drugą kartę/);
  await audit(p, 'the help');
  await shot(p, '10-pomoc');
  await p.keyboard.press('Escape');
  await p.evaluate(() => localStorage.setItem('kb-lang', 'de'));
  await p.goto(B);
  await p.waitForSelector('.home-p .tr-n');
  assert.ok(asked.includes('/board/lang/de.json'), 'a language is a file next to the program');
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'de');
  assert.match(await p.locator('.tr-n').innerText(), /Browser/);
  await shot(p, '11-niemiecki');
  await p.evaluate(() => localStorage.setItem('kb-lang', 'pl'));
  ok('settings without accounts and AI; the dark look; German; help with only what works here');

  // ---- a phone
  const cp = await ctx({ phone: true }),
    ph = await open(cp, 'phone');
  await ph.waitForSelector('.sheets article:not(.soon)');
  assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'the list fits a phone');
  await enter(ph);
  await board(ph);
  assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'the board fits a phone');
  await ph.waitForSelector('.tr-chip');
  await shot(ph, '12-telefon');
  await audit(ph, 'phone board', 'header.top');
  await ph.click('.tr-chip');
  await ph.waitForSelector('.tr-pop');
  assert.ok(
    await ph.evaluate(() => {
      const r = document.querySelector('.tr-pop')!.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth + 1;
    }),
    'the note about the demo fits the screen',
  );
  await shot(ph, '13-telefon-demo');
  await ph.keyboard.press('Escape');
  await ph.goto(B);
  await ph.waitForSelector('.home-p .tr-n');
  assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'the list fits a phone');
  await audit(ph, 'phone list');
  await shot(ph, '14-telefon-lista');
  await cp.close();
  ok('a phone, 390 pixels wide');

  // ---- a browser that keeps nothing: the demo still works, and says so
  const cm = await ctx({ init: 'Object.defineProperty(window, "indexedDB", { get: () => undefined });' }),
    pm = await open(cm, 'memory');
  await enter(pm);
  await pm.waitForSelector('.tr-chip');
  await pm.evaluate(() => {
    location.hash = '';
  });
  await pm.waitForSelector('.home-p .tr-n');
  assert.match(await pm.locator('.tr-n').innerText(), /nie pozwala tu niczego zapisać/);
  await shot(pm, '15-bez-zapisu');
  await cm.close();
  ok('no database in the browser: works in the tab and says that nothing is kept');
  // ---- a full disk: the change waits, the person is told
  const cq = await ctx({
      init: 'window.__full = false; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (window.__full) throw new DOMException("no room", "QuotaExceededError"); return put.apply(this, a); };',
    }),
    pq = await open(cq, 'full');
  await enter(pq);
  await board(pq);
  await pq.evaluate(() => {
    (window as any).__full = true;
  });
  await st(pq, '(E.add([{ ...E.make("sticky", { text: "Bez miejsca" }), x: 0, y: 2000 }]), 1)');
  await pq.waitForSelector('.toast:has-text("nie ma już miejsca"), [role=status]:has-text("nie ma już miejsca")', {
    timeout: 8000,
  });
  assert.equal(
    await pq.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = c.height = 50;
      const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
      const r = await fetch(`/api/boards/${location.hash.match(/b\/([\w-]+)/)![1]}/files`, { method: 'POST', body: b });
      return r.status;
    }),
    413,
  );
  await pq.evaluate(() => {
    (window as any).__full = false;
  });
  await pq.waitForTimeout(5600);
  await pq.reload();
  await until(
    () => st(pq, 'E && E.ready && E.all.some((e) => e.text === "Bez miejsca")'),
    'the change that waited is saved once there is room',
  );
  await cq.close();
  ok('no room left: said plainly, and the change is saved when room comes back');
  // ---- data written by a newer version of the program
  const cn = await ctx(),
    pn = await cn.newPage();
  await pn.goto(B + 'LICENSE.txt');
  await pn.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.open('handy-board-try', 99);
        r.onupgradeneeded = () => r.result.createObjectStore('boards');
        r.onsuccess = () => {
          r.result.close();
          ok();
        };
      }),
  );
  const po = await open(cn, 'newer');
  await po.waitForSelector('.board, .home-p');
  await po.evaluate(() => {
    location.hash = '';
  });
  await po.waitForSelector('.tr-n');
  assert.match(await po.locator('.tr-n').innerText(), /nowszą wersję programu/);
  await cn.close();
  ok('data of a newer version is left alone, and the page says why');

  // ---- remove everything
  await p.goto(B);
  await p.waitForSelector('.home-p .tr-n');
  await p.click('.tr-n .lk:has-text("Usuń wszystko")');
  await p.waitForSelector('dialog[open]');
  await shot(p, '16-usun');
  await audit(p, 'the question before removing');
  await p.click('dialog[open] .btn.danger, dialog[open] .btn.red, dialog[open] footer .btn:last-child');
  await p.waitForSelector('.gate h1:has-text("Wszystko usunięte")');
  assert.deepEqual(
    await p.evaluate(async () => ({
      db: (await indexedDB.databases()).map((d) => d.name),
      keys: Object.keys(localStorage).filter((k) => k.startsWith('kb-')),
    })),
    { db: [], keys: [] },
  );
  await audit(p, 'after removing');
  await p.click('.gate .btn');
  await enter(p);
  await board(p);
  assert.equal((await req(p, 'GET', '/boards')).j.length, 6, 'starting again gives the fresh boards');
  assert.equal(await st(p, 'E.me.name'), 'Osoba 1');
  ok('remove everything: the database and the settings go, nothing is made again until asked');

  assert.deepEqual(odd, [], 'only files were asked for');
  assert.deepEqual(out, [], 'nothing left the page');
  assert.ok(!asked.some((a) => /\/(api|f|ws)\//.test(a)));
  assert.deepEqual(
    errs.filter((e) => !/Failed to load resource.*404|net::ERR_ABORTED/.test(e)),
    [],
    'no errors on the pages',
  );
  ok('nothing but static files was fetched: ' + new Set(asked).size + ' files');
  console.log('\nThe demo in the browser works.');
} catch (e) {
  console.error(e);
  for (const c of br.contexts())
    for (const q of c.pages()) {
      console.error(
        'at',
        q.url(),
        JSON.stringify(
          await q
            .evaluate(() =>
              [...document.querySelectorAll('.toast, [role=status], [role=alert], .pop, dialog[open]')].map((x) =>
                (x as HTMLElement).innerText.slice(0, 200),
              ),
            )
            .catch(() => ''),
        ),
      );
    }
  console.error('pages:', errs.slice(-8));
  console.error('requests:', odd.slice(-5), out.slice(-5));
  process.exitCode = 1;
} finally {
  await br.close().catch(() => {});
  files.close();
  full?.kill();
}
