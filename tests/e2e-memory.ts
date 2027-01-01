// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A board that is large for the device: many photos do not fill the memory, and thousands of lines are not drawn when they are off the screen.
 *  MEASURE=1 prints the numbers without judging them, HB_ROOT=folder takes the built program from another folder: the two together give the numbers of an older version. */
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import path from 'node:path';
const PORT = 4520,
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'hb-mem-')),
  MEASURE = !!process.env.MEASURE;
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const T0 = Date.now();
const ok = (s: string) => console.log('  ok ', s, `(${Math.round((Date.now() - T0) / 1000)} s)`);
const num = (s: string, v: unknown) => console.log('  #  ', s, typeof v === 'string' ? v : JSON.stringify(v));
/** judged only on the version under test: an older one is only measured */
const must = (v: unknown, s: string) => {
  if (!MEASURE) assert.ok(v, s);
};
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  cwd: process.env.HB_ROOT || process.cwd(),
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
const hit = (u: string, o?: RequestInit) => fetch(u, o).catch(() => fetch(u, o));
const post = async (p: string, b: any, ck = '') => {
  const r = await hit(B + '/api' + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ck },
    body: JSON.stringify(b),
  });
  return {
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
    b: (await r.json().catch(() => null)) as any,
  };
};
const until = async (f: () => Promise<any> | any, what: string, tries = 400) => {
  for (let i = 0; i < tries; i++) {
    if (await f()) return;
    await sleep(50);
  }
  throw new Error('timeout: ' + what);
};
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const GREY = [220, 226, 223];
try {
  await post('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' });
  const own = (await post('/login', { email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
  const errs: string[] = [];
  const page = async (id: string, o: Parameters<typeof br.newContext>[0] = {}, look?: string) => {
    const c: BrowserContext = await br.newContext({
      locale: 'pl-PL',
      viewport: { width: 1360, height: 860 },
      acceptDownloads: true,
      ...o,
    });
    await c.addCookies(own.split('; ').map((x) => ({ name: x.split('=')[0], value: x.split('=')[1], url: B })));
    await c.addInitScript('globalThis.__name = (f) => f'); // the runner of the tests names functions with it
    if (look) await c.addInitScript(`localStorage.setItem('kb-look', ${JSON.stringify(look)})`);
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${B}/b/${id}#debug`);
    await until(() => st(p, '!!E?.ready'), 'ready');
    return p;
  };
  const st = (p: Page, s: string) =>
    p.evaluate((q) => (0, eval)(`(() => { const E = window.engine; return ${q}; })()`), s) as Promise<any>;
  const frames = (p: Page, n = 2) =>
    p.evaluate(
      (k) =>
        new Promise<void>((r) => {
          const f = () => (k-- > 0 ? requestAnimationFrame(f) : r());
          f();
        }),
      n,
    );
  /** the colours of a piece of the screen, by places on the board */
  const look = (p: Page, x: number, y: number, w = 1, h = 1) =>
    st(
      p,
      `(() => { const s = E.toScreen({ x: ${x}, y: ${y} }), c = document.querySelector('canvas'), k = c.width / c.getBoundingClientRect().width; return [...c.getContext('2d').getImageData(Math.round(s.x * k), Math.round(s.y * k), Math.max(1, Math.round(${w} * E.cam.z * k)), Math.max(1, Math.round(${h} * E.cam.z * k))).data]; })()`,
    ) as Promise<number[]>;
  const isGrey = (d: number[]) => GREY.every((v, i) => Math.abs(d[i] - v) <= 3);
  /** how far the lightest and the darkest point of a row of the screen are apart: large where fine stripes can be told apart */
  const contrast = (d: number[]) => {
    const l = [];
    for (let i = 0; i < d.length; i += 4) l.push(0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]);
    return Math.round(Math.max(...l) - Math.min(...l));
  };
  /** time the page worked, in milliseconds, while something was done */
  const work = async (p: Page, f: () => Promise<void>) => {
    const s = await p.context().newCDPSession(p);
    await s.send('Performance.enable');
    const t = async () =>
      ((await s.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')?.value ?? 0) * 1000;
    const a = await t();
    await f();
    const b = await t();
    await s.detach();
    return b - a;
  };

  // ================= many photos =================
  const N = 36;
  const id = (await post('/boards', { title: 'Zdjęcia' }, own)).b.id;
  const a = await page(id);
  // a photo with one plain half and one half of stripes eight points wide: a copy that is not the whole picture loses them.
  // A frame around all of them is one page of a PDF. A note very far away keeps the photos off the screen when the board opens, so nobody has their small copies yet.
  await a.evaluate(
    async ([n]) => {
      for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas');
        c.width = 2000;
        c.height = 1500;
        const g = c.getContext('2d')!;
        g.fillStyle = `hsl(${(i * 37) % 360},75%,45%)`;
        g.fillRect(0, 0, 2000, 1500);
        g.fillStyle = '#FFF0A0';
        g.fillRect(1000, 300, 900, 900);
        g.fillStyle = '#000';
        for (let s = 1000; s < 1900; s += 16) g.fillRect(s, 300, 8, 900);
        const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/jpeg', 0.9));
        await (window as any).engine.image(new File([b], 'a.jpg', { type: 'image/jpeg' }), {
          x: (i % 6) * 1200,
          y: Math.floor(i / 6) * 900,
        });
      }
    },
    [N],
  );
  const gif = readFileSync('tests/fixtures/ruch.gif').toString('base64');
  await a.evaluate(async (b64) => {
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await (window as any).engine.image(new File([raw], 'r.gif', { type: 'image/gif' }), { x: -3000, y: 0 });
  }, gif);
  await until(async () => (await st(a, "E.order.filter((e) => e.t === 'image').length")) === N + 1, 'photos added');
  await st(
    a,
    "(E.add([{ ...E.make('frame', { text: 'Zdjęcia', w: 6800, h: 5100 }), id: 'fr1', x: -400, y: -300 }, { ...E.make('sticky', { text: 'Daleko' }), id: 'far1', x: 3e6, y: 0 }], false), 1)",
  );
  await sleep(1500);
  const photos = (await st(
    a,
    "E.order.filter((e) => e.t === 'image' && !e.src.endsWith('.gif')).sort((p, q) => p.y - q.y || p.x - q.x).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h, src: e.src }))",
  )) as { x: number; y: number; w: number; h: number; src: string }[];
  const moving = (await st(
    a,
    "(() => { const e = E.order.find((e) => e.src?.endsWith('.gif')); return { x: e.x, y: e.y, w: e.w, h: e.h }; })()",
  )) as { x: number; y: number; w: number; h: number };
  assert.equal(photos.length, N);
  await a.context().close();

  // a tablet: a finger for a pointer, so the smaller budget
  const t = await page(id, {
    viewport: { width: 1000, height: 760 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const pics = () => t.evaluate(() => (window as any).handyPics()) as Promise<Record<string, number>>;
  /** how many times each file has come */
  const came = new Map<string, number>();
  t.on('requestfinished', (r) => {
    const u = new URL(r.url()).pathname;
    came.set(u, (came.get(u) ?? 0) + 1);
  });
  const whole = (e: { src: string }, times = 1) =>
    until(() => (came.get(e.src) ?? 0) >= times, `the whole photo, ${times}. time`);
  const Z = 0.8;
  const plain = (e: { x: number; y: number; w: number; h: number }) => look(t, e.x + e.w * 0.3, e.y + e.h * 0.3);
  const stripes = (e: { x: number; y: number; w: number; h: number }) =>
    look(t, e.x + e.w * 0.55, e.y + e.h * 0.5, e.w * 0.1, 0).then(contrast);
  const plays = async () => {
    const h = () => look(t, moving.x, moving.y, moving.w, moving.h).then((d) => d.join());
    const h0 = await h();
    await until(async () => (await h()) !== h0, 'the GIF moves', 100);
  };
  await st(t, `E.setCam(${moving.x - 20}, ${moving.y - 20}, ${Z})`);
  await until(async () => !isGrey(await look(t, moving.x + moving.w / 2, moving.y + moving.h / 2)), 'the GIF is shown');
  await plays();
  const colours: number[][] = [];
  for (const e of photos) {
    await st(t, `E.setCam(${e.x - 20}, ${e.y - 20}, ${Z})`);
    await whole(e);
    await until(async () => !isGrey(await plain(e)), 'a photo is shown');
    colours.push((await plain(e)).slice(0, 3));
  }
  await frames(t, 3);
  await sleep(300);
  const after = await pics();
  num(`after going through ${N} photos of 3 million pixels each, one after another, in memory:`, after);
  must(after.budget === 32e6, 'a device with a finger for a pointer gets the smaller budget');
  must(after.full <= 14, `${after.full} whole photos are held, the budget is for 10 and the screen shows up to 4`);
  must(after.px <= 32e6 + 4 * 3e6 + 16e6, `${after.px} pixels`);
  ok(`after ${N} large photos only ${after.full} stay in memory whole`);

  // ---- a photo that was let go comes back without a grey flash, and whole
  {
    let hold = true;
    const held: (() => void)[] = [];
    await t.route('**/f/**', async (r) => {
      if (hold) await new Promise<void>((y) => held.push(y));
      await r.continue().catch(() => {});
    });
    // one that was looked at long ago: its small copy stands in, or a rough one where the small one never came or had to leave
    const of = (e: { src: string }) =>
      t.evaluate((s) => (window as any).handyPics(s), e.src) as Promise<{
        full: boolean;
        small: boolean;
        rough: boolean;
      }>;
    let n = 24;
    if (!MEASURE)
      for (n = 0; n < N; n++) {
        const x = await of(photos[n]);
        if (!x.full && (x.rough || x.small)) break;
      }
    assert.ok(n < N, 'a photo that was let go and left a copy');
    const e = photos[n];
    await st(t, `E.setCam(${e.x - 20}, ${e.y - 20}, ${Z})`);
    await frames(t, 2);
    const at0 = await plain(e);
    await sleep(500);
    const at1 = await plain(e),
      rough = await stripes(e);
    const same = (d: number[]) => colours[n].every((v, i) => Math.abs(d[i] - v) <= 16);
    num('a photo from before again, before its file is back: its colour at once and after half a second, expected', [
      at0.slice(0, 3),
      at1.slice(0, 3),
      colours[n],
    ]);
    must(same(at0) && same(at1), 'a copy stands in for a photo that was let go: no grey place, no loading sign');
    must((came.get(e.src) ?? 0) === 1, 'the photo itself had left the memory');
    if (!MEASURE) assert.partialDeepStrictEqual(await of(e), { full: false, small: true });
    hold = false;
    held.splice(0).forEach((f) => f());
    await t.unroute('**/f/**');
    if (!MEASURE) await whole(e, 2); // an older version never let it go
    const sharp = await stripes(e);
    num('how well its fine stripes can be told apart: with the copy that stands in, and when the photo is back', [
      rough,
      sharp,
    ]);
    if (!MEASURE) assert.partialDeepStrictEqual(await of(e), { full: true, small: true });
    ok('a photo that left the memory comes back into view without a blink, and then in full');
  }

  // ---- the GIF, which was let go as well, plays again
  await st(t, `E.setCam(${moving.x - 20}, ${moving.y - 20}, ${Z})`);
  await until(async () => !isGrey(await look(t, moving.x + moving.w / 2, moving.y + moving.h / 2)), 'the GIF is back');
  await plays();
  ok('a GIF keeps playing, also after it had to leave the memory for a while');

  // ---- a PDF gets every photo whole, however little memory there is
  const tiles = async (p: Page, what: string, how: string) => {
    await p.click('[aria-label="Menu tablicy"]');
    await p.click('.mrow button:has-text("PDF")');
    await p.click(`.pdfout button:has-text("${what}")`);
    await p.click(`.pdfout button:has-text("${how}")`);
    const got = p.waitForEvent('download', { timeout: 240000 });
    await p.click('.pdfout > .btn');
    const raw = readFileSync((await (await got).path())!);
    await p.waitForSelector('.pdfout', { state: 'detached' });
    const s = raw.toString('latin1');
    let grey = 0,
      edges = 0,
      px = 0,
      n = 0;
    for (const m of s.matchAll(/\/Filter\/DCTDecode\/Length (\d+)>>stream\n/g)) {
      const from = m.index! + m[0].length;
      const r = (await p.evaluate(
        async (b64) => {
          const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const b = await createImageBitmap(new Blob([raw], { type: 'image/jpeg' }));
          const c = document.createElement('canvas');
          c.width = b.width;
          c.height = b.height;
          const x = c.getContext('2d')!;
          x.drawImage(b, 0, 0);
          const d = x.getImageData(0, 0, b.width, b.height).data;
          let grey = 0,
            edges = 0;
          const lum = (i: number) => 0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2];
          for (let y = 0; y < b.height; y += 2)
            for (let q = 0; q < b.width; q++) {
              const i = (y * b.width + q) * 4;
              if (Math.abs(d[i] - 220) <= 3 && Math.abs(d[i + 1] - 226) <= 3 && Math.abs(d[i + 2] - 223) <= 3) grey++;
              if (q + 5 < b.width && Math.abs(lum(i) - lum(i + 20)) > 110) edges++;
            }
          c.width = c.height = 0;
          return [grey, edges, b.width * b.height];
        },
        raw.subarray(from, from + +m[1]).toString('base64'),
      )) as number[];
      grey += r[0];
      edges += r[1];
      px += r[2];
      n++;
    }
    return { grey, edges, px, n, kb: Math.round(raw.length / 1024) };
  };
  const tight = await tiles(t, 'Tylko ramki', 'Pełna'),
    tightA4 = await tiles(t, 'Tylko ramki', 'A4'),
    during = await pics();
  num(
    'PDF in full quality from the device with little memory (grey: places of missing photos, edges: fine stripes found)',
    tight,
  );
  num('PDF for A4 from the same device', tightA4);
  num('in memory after both exports', during);
  const f = await page(id);
  const roomy = await tiles(f, 'Tylko ramki', 'Pełna'),
    roomyA4 = await tiles(f, 'Tylko ramki', 'A4');
  num('PDF in full quality from a computer with all photos in memory', roomy);
  num('PDF for A4 from that computer', roomyA4);
  assert.ok(tight.grey < 200 && tightA4.grey < 200, 'no photo is missing in a PDF');
  assert.ok(roomy.edges > N * 20000, `the stripes of the photos are in the PDF (${roomy.edges})`);
  assert.ok(tight.edges > roomy.edges * 0.97, `every photo is whole in the PDF: ${tight.edges} of ${roomy.edges}`);
  assert.equal(tight.px, roomy.px);
  must(during.px <= 32e6 + 16e6 + 4 * 3e6, `an export does not leave the memory full: ${during.px}`);
  await f.context().close();
  ok(`a PDF made with little memory has all ${N} photos as sharp as one made with plenty`);

  // ---- leaving the board
  await t.click('.top .home');
  await until(async () => !(await t.evaluate(() => location.pathname.startsWith('/b/'))), 'left');
  await sleep(600);
  const left = await pics();
  num('in memory after going back to the list of boards', left);
  must(left.known === 0 && left.px === 0, 'nothing of the board stays in memory when it is left');
  ok('leaving the board lets go of all its pictures');
  await t.context().close();

  // ================= thousands of lines =================
  const big = (await post('/boards', { title: 'Tysiące' }, own)).b.id;
  const build = `(() => {
    const l = [], STY = ['straight', 'curve', 'elbow'];
    let z = 1;
    for (let r = 0; r < 50; r++) for (let c = 0; c < 50; c++)
      l.push({ ...E.make('sticky', { text: 'K ' + r + ' ' + c, w: 160, h: 120, color: ['yellow', 'white', 'blue'][c % 3] }), id: 'n' + r + '_' + c, x: c * 260, y: r * 200, z: z++ });
    for (let r = 0; r < 50; r++) for (let c = 0; c < 49; c++)
      l.push({ ...E.make('line', { from: { id: 'n' + r + '_' + c }, to: { id: 'n' + r + '_' + (c + 1) }, ls: STY[(r + c) % 3], a1: 'triangle' }), id: 'h' + r + '_' + c, z: z++ });
    for (let c = 0; c < 50; c++)
      l.push({ ...E.make('line', { from: { id: 'n0_' + c }, to: { id: 'n49_' + c }, ls: 'curve', a0: 'dot', a1: 'arrow', sw: 3 }), id: 'v' + c, z: z++ });
    for (let i = 0; i < 500; i++) {
      const r = (i * 7) % 50, c = (i * 13) % 50;
      l.push({ ...E.make('draw', { pts: [10, 10, 60, 40, 110, 20, 150, 90], w: 160, h: 120 }), id: 'd' + i, x: c * 260, y: r * 200, z: z++ });
    }
    E.add(l, false);
    return l.length;
  })()`;
  const b0 = await page(big);
  const made = await st(b0, build);
  await until(async () => (await st(b0, 'E.order.length')) === made, 'board of thousands');
  await sleep(2500);
  await b0.context().close();
  const lines = made - 2500 - 500;
  for (const [name, lookOf] of [
    ['by day', undefined],
    ['in the dark', '{"id":"dark"}'],
  ] as const) {
    const p = await page(big, {}, lookOf);
    const drawn = () =>
      p.evaluate(() => ({ ...(window as any).handyDrawn })) as Promise<{ all: number; lines: number }>;
    await st(p, 'E.setCam(3000, 3000, 1)');
    await frames(p, 3);
    const d = await drawn();
    const pan = await work(p, async () => {
      for (let i = 0; i < 60; i++) {
        await st(p, `E.setCam(${3000 + i * 4}, 3000, 1)`);
        await frames(p, 1);
      }
    });
    const change = await work(p, async () => {
      for (let i = 0; i < 40; i++) {
        await st(p, `(E.patch(['n15_12'], { x: ${12 * 260 + i} }), 1)`);
        await frames(p, 1);
      }
    });
    num(`${made} elements, ${lines} of them lines, ${name}: drawn on a screen of 1360 by 860`, d);
    num(`  the page works for one step of moving the view (ms), and for one step of moving a note (ms)`, [
      Math.round(pan / 60),
      Math.round(change / 40),
    ]);
    must(d.lines > 10 && d.lines < 200, `${d.lines} lines drawn`);
    must(d.all < 400, `${d.all} elements drawn`);
    if (!lookOf) {
      // the list of elements is open while a note is dragged
      await p.keyboard.press('o');
      await p.waitForSelector('.list.ol li');
      await st(p, 'E.setCam(3000, 3000, 1)');
      await frames(p, 2);
      const s = (await st(p, 'E.toScreen({ x: 12 * 260 + 30, y: 16 * 200 + 30 })')) as { x: number; y: number };
      const box = (await p.locator('canvas').first().boundingBox())!;
      const drag = await work(p, async () => {
        await p.mouse.move(box.x + s.x, box.y + s.y);
        await p.mouse.down();
        for (let i = 1; i <= 40; i++) {
          await p.mouse.move(box.x + s.x + i * 3, box.y + s.y + i);
          await frames(p, 1);
        }
        await p.mouse.up();
      });
      num(
        '  with the list of elements open, the page works for one step of dragging a note (ms)',
        Math.round(drag / 40),
      );
      await st(p, "(E.patch(['n0_0'], { text: 'Zmieniony tekst' }), 1)");
      await until(
        () =>
          p.evaluate(() =>
            [...document.querySelectorAll('.list.ol li')].some((x) => x.textContent === 'Zmieniony tekst'),
          ),
        'the list follows',
        100,
      );
      const moved = (await st(p, "E.els.get('n16_12').x")) as number;
      assert.ok(moved > 12 * 260 + 60, 'the note was dragged');
      ok('the list of elements is right again as soon as the hand lets go');
    }
    await p.context().close();
  }
  ok(`of ${lines} lines only the ones on the screen are drawn, by day and in the dark`);

  // ---- a line whose ends are off the screen, but which reaches into it
  {
    const edge = (await post('/boards', { title: 'Brzeg' }, own)).b.id;
    for (const lookOf of [undefined, '{"id":"dark"}']) {
      const p = await page(edge, {}, lookOf);
      if (!lookOf) {
        await st(
          p,
          `(E.add([
            { ...E.make('line', { from: { x: 100, y: -4 }, to: { x: 300, y: -4 }, ls: 'straight', sw: 12 }), id: 'thick' },
            { ...E.make('line', { from: { x: 400, y: -6 }, to: { x: 600, y: -6 }, ls: 'straight', a1: 'bar' }), id: 'bar' },
            { ...E.make('shape', { w: 100, h: 100 }), id: 'ea', x: 700, y: -140 },
            { ...E.make('shape', { w: 100, h: 100 }), id: 'eb', x: 1000, y: -140 },
            { ...E.make('line', { from: { id: 'ea', side: 'bottom' }, to: { id: 'eb', side: 'bottom' }, ls: 'curve' }), id: 'dip' },
            { ...E.make('line', { from: { x: 1100, y: -14 }, to: { x: 1300, y: -14 }, ls: 'straight', text: 'Bardzo długi podpis tej linii, który łamie się na kilka wierszy, bo jest naprawdę długi' }), id: 'label' },
            { ...E.make('line', { from: { x: 100, y: -400 }, to: { x: 300, y: -400 }, ls: 'straight' }), id: 'far' },
          ], false), 1)`,
        );
        await sleep(1200);
      }
      await until(async () => (await st(p, 'E.order.length')) === 7, 'lines at the edge');
      await st(p, 'E.setCam(0, 0, 1)');
      await frames(p, 3);
      /** how many points of a piece of the screen are not the bare board */
      const ink = async (x: number, y: number, w: number, h: number) => {
        const d = await look(p, x, y, w, h),
          bg = (await look(p, 30, 300)).slice(0, 3);
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (bg.some((v, k) => Math.abs(d[i + k] - v) > 40)) n++;
        return n;
      };
      const seen = {
        thick: await ink(150, 0, 100, 2),
        bar: await ink(596, 0, 8, 2),
        dip: await ink(780, 30, 240, 60),
        label: await ink(1100, 1, 200, 14),
      };
      const d = (await p.evaluate(() => ({ ...(window as any).handyDrawn }))) as { all: number; lines: number };
      num(
        `lines with both ends above the screen, ${lookOf ? 'in the dark' : 'by day'}: points of ink on the screen, and lines drawn`,
        [seen, d],
      );
      assert.ok(seen.thick > 100, 'half of a thick line');
      assert.ok(seen.bar > 2, 'the bar at the end of a line');
      assert.ok(seen.dip > 100, 'the bend of a curve');
      assert.ok(seen.label > 30, 'the label of a line');
      must(d.lines === 4, 'the line far above is not drawn');
      await p.context().close();
    }
    ok('a thick line, the head of a line, the bend of a curve and a label show also when the ends are off the screen');
  }
  assert.deepEqual(errs, []);
  console.log(MEASURE ? '\nmeasured' : '\nmemory and drawing of large boards: all ok');
} finally {
  await br.close();
  srv.kill();
  rmSync(data, { recursive: true, force: true });
}
