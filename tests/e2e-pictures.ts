// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Pictures: a small copy from afar, the whole one close up, a sign while it is coming, and a second try when it fails. */
import { chromium, type Page } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import path from 'node:path';
import { portOf } from './ports';
const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'hb-pics-'));
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const ok = (s: string) => console.log('  ok ', s);
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
/** the server closes a connection nobody used for a while, sometimes just as it is used again: then once more */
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
const until = async (f: () => Promise<any> | any, what: string) => {
  for (let i = 0; i < 160; i++) {
    if (await f()) return;
    await sleep(50);
  }
  throw new Error('timeout: ' + what);
};
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
try {
  await post('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' });
  const own = (await post('/login', { email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
  const id = (await post('/boards', { title: 'Zdjęcia' }, own)).b.id;
  const errs: string[] = [];
  const page = async () => {
    const c = await br.newContext({ locale: 'pl-PL', viewport: { width: 1360, height: 860 } });
    await c.addCookies(own.split('; ').map((x) => ({ name: x.split('=')[0], value: x.split('=')[1], url: B })));
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    const asked: string[] = [];
    p.on('request', (r) => {
      if (r.url().includes('/f/')) asked.push(r.url().split('/').pop()!);
    });
    return {
      p,
      asked,
      go: async () => {
        await p.goto(`${B}/b/${id}#debug`);
        await until(() => st(p, '!!E?.ready'), 'ready');
      },
    };
  };
  const st = (p: Page, s: string) =>
    p.evaluate((q) => (0, eval)(`(() => { const E = window.engine; return ${q}; })()`), s) as Promise<any>;
  const dir = path.join(data, 'files', id),
    files = () => readdirSync(dir).sort();
  const near = (p: Page) =>
      st(p, "(() => { const e = E.order.find((x) => x.t === 'image'); E.setCam(e.x, e.y, 1.2); })()"),
    far = (p: Page) => st(p, 'E.setCam(-3000, -2000, 0.15)');
  /** the colour in the middle of the first picture */
  const mid = (p: Page) =>
    st(
      p,
      "(() => { const e = E.order.find((x) => x.t === 'image'), s = E.toScreen({ x: e.x + e.w * 0.3, y: e.y + e.h * 0.3 }), c = document.querySelector('canvas'), k = c.width / c.getBoundingClientRect().width; return [...c.getContext('2d').getImageData(s.x * k, s.y * k, 1, 1).data].slice(0, 3).join(); })()",
    );
  const GREY = '220,226,223';

  // ---- adding a photo leaves two files
  const a = await page();
  await a.go();
  await a.p.evaluate(
    `(async () => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#C02040'; x.fillRect(0, 0, 2000, 1200); for (let i = 0; i < 4000; i++) { x.fillStyle = 'hsl(350,70%,' + (30 + Math.random() * 20) + '%)'; x.fillRect(Math.random() * 2000, Math.random() * 1200, 40, 30); } const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); await window.engine.image(new File([b], 'a.jpg', { type: 'image/jpeg' })); })()`,
  );
  await until(() => files().length === 2, 'two files');
  const [big, small] = [files().find((f) => !f.includes('.s.'))!, files().find((f) => f.includes('.s.'))!];
  const size = (f: string) => statSync(path.join(dir, f)).size;
  assert.equal(small, big.replace('.jpg', '.s.jpg'));
  assert.ok(size(small) * 5 < size(big), `${size(small)} and ${size(big)}`);
  ok(`a photo of ${Math.round(size(big) / 1024)} KB gets a small copy of ${Math.round(size(small) / 1024)} KB`);
  await a.p.waitForTimeout(400);

  // ---- from afar only the small copy travels
  const b = await page();
  let hold = true;
  const held: (() => void)[] = [];
  await b.p.route('**/f/**', async (r) => {
    if (hold) await new Promise<void>((y) => held.push(y));
    await r.continue();
  });
  await b.go();
  await near(b.p);
  await until(() => held.length > 0, 'asked for');
  await sleep(600);
  assert.equal(await mid(b.p), GREY);
  const ring = () =>
    st(
      b.p,
      "(() => { const e = E.order.find((x) => x.t === 'image'), s = E.toScreen({ x: e.x + e.w / 2, y: e.y + e.h / 2 }), c = document.querySelector('canvas'), k = c.width / c.getBoundingClientRect().width; return [...c.getContext('2d').getImageData((s.x - 24) * k, (s.y - 24) * k, 48 * k, 48 * k).data].join(); })()",
    );
  const r0 = await ring();
  await until(async () => (await ring()) !== r0, 'the ring turns');
  if (process.env.SHOTS) await b.p.screenshot({ path: process.env.SHOTS + '/loading.png' });
  hold = false;
  held.splice(0).forEach((f) => f());
  await until(async () => (await mid(b.p)) !== GREY, 'shown');
  ok('while a picture is on its way its place shows it, then the picture');
  const c = await page();
  let shut = true;
  await c.p.route(`**/${big}`, (r) => (shut ? r.abort() : r.continue()));
  await c.go();
  await far(c.p);
  await until(() => c.asked.includes(small), 'small one');
  await until(async () => (await mid(c.p)) !== GREY, 'the small copy is shown');
  const n = c.asked.filter((x) => x === big).length;
  await sleep(1500);
  assert.equal(c.asked.filter((x) => x === big).length, n, 'nobody asks for the whole one from afar');
  shut = false;
  await near(c.p);
  await until(() => c.asked.filter((x) => x === big).length > n, 'the whole one, close up');
  ok('from afar the small copy is enough, close up the whole picture comes');

  // ---- a picture from before: no copy yet
  rmSync(path.join(dir, small));
  const d = await page();
  await d.p.route(`**/${big}`, (r) => r.abort());
  await d.go();
  await far(d.p);
  await until(() => files().length === 2, 'the copy is made again');
  assert.equal(size(small) < 100000, true);
  ok('a picture without a small copy gets one from the first person who looks at it');

  // ---- it cannot be fetched, then it can
  const e = await page();
  let no = true;
  await e.p.route('**/f/**', (r) => (no ? r.abort() : r.continue()));
  await e.go();
  await near(e.p);
  await until(() => e.asked.length >= 4, 'tried again');
  await sleep(400);
  assert.equal(await mid(e.p), GREY);
  if (process.env.SHOTS) await e.p.screenshot({ path: process.env.SHOTS + '/failed.png' });
  no = false;
  await e.p.evaluate("dispatchEvent(new Event('online'))");
  await until(async () => (await mid(e.p)) !== GREY, 'comes back');
  ok('a picture that cannot be fetched says so, and comes when the network is back');

  // ---- the copy is checked
  /* the server hung up on the large one: a small request that meets the same closing connection goes once more, as a browser does */ const up =
    async (f: string, body: any, ck = own) => {
      const send = () =>
        fetch(`${B}/api/boards/${id}/files/${f}/small`, { method: 'POST', headers: { cookie: ck }, body });
      return (
        await (body.length > 1e6
          ? send()
          : send().catch(async () => {
              await new Promise((r) => setTimeout(r, 200));
              return send();
            }))
      ).status;
    };
  assert.notEqual(await up(big, Buffer.from('<svg/>')), 200);
  assert.notEqual(await up(small, Buffer.from('x')), 200);
  assert.notEqual(await up('0000000000000000.jpg', Buffer.from('x')), 200);
  /* Too big: the server may answer and hang up before it has read everything, which is a refusal too. */ assert.notEqual(
    await up(big, Buffer.alloc(2e6)).catch((e) => {
      assert.equal(
        e.cause?.code === 'ECONNRESET' || e.cause?.code === 'EPIPE' || e.cause?.code === 'UND_ERR_SOCKET',
        true,
        String(e.cause),
      );
      return 0;
    }),
    200,
  );
  assert.notEqual(await up(big, Buffer.alloc(9), ''), 200);
  const look = () => fetch(`${B}/f/${id}/${small}`);
  assert.equal(
    (
      await look().catch(async () => {
        await sleep(200);
        return look();
      })
    ).status === 200,
    false,
  );
  ok('a small copy must be a small picture, next to a picture of this board, from somebody who may edit');

  // ---- an export waits for pictures nobody has looked at
  const g = await page();
  await g.go();
  await st(g.p, 'E.setCam(90000, 90000, 1)');
  const got = g.p.waitForEvent('download');
  await g.p.click('[aria-label="Menu tablicy"]');
  await g.p.click('button:has-text("PDF")');
  await g.p.click('.pdfout .btn');
  const f = await (await got).path();
  assert.ok(statSync(f).size > 60000, `the PDF has the picture (${statSync(f).size} bytes)`);
  ok('an export to PDF waits for pictures that were not on the screen yet');
  // ---- what goes into a PDF, and how sharp it is
  {
    const at = (await st(
      g.p,
      "(E.add([{ ...E.make('frame', { text: 'Strona', w: 800, h: 400 }), id: 'pf1', x: 60000, y: 0 }, { ...E.make('sticky', { text: 'Poza ramką' }), id: 'pf2', x: 70000, y: 6000 }], false), E.frames().length)",
    )) as number;
    const take = async (what: string, how: string) => {
      await g.p.click('[aria-label="Menu tablicy"]');
      await g.p.click('.mrow button:has-text("PDF")');
      await g.p.click(`.pdfout button:has-text("${what}")`);
      await g.p.click(`.pdfout button:has-text("${how}")`);
      if (what === 'Cała tablica' && how === 'Pełna')
        if (process.env.SHOTS) await g.p.screenshot({ path: path.join(process.env.SHOTS, '33-pdf-choice.png') });
      const got = g.p.waitForEvent('download');
      await g.p.click('.pdfout > .btn');
      const f = (await (await got).path())!;
      const raw = readFileSync(f),
        t = raw.toString('latin1');
      await g.p.waitForSelector('.pdfout', { state: 'detached' });
      const x = [...t.matchAll(/^(\d{10}) 00000 n/gm)];
      x.forEach((q, i) => assert.ok(t.startsWith(`${i + 1} 0 obj`, +q[1]), 'every address in the file is right'));
      return {
        raw,
        pages: [...t.matchAll(/MediaBox\[0 0 ([\d.]+) ([\d.]+)\]/g)].map((q) => [+q[1], +q[2]]),
        px: [...t.matchAll(/\/Width (\d+)\/Height (\d+)/g)].map((q) => [+q[1], +q[2]]),
      };
    };
    const fa = await take('Tylko ramki', 'A4'),
      ff = await take('Tylko ramki', 'Pełna'),
      aa = await take('Cała tablica', 'A4'),
      af = await take('Cała tablica', 'Pełna');
    if (process.env.SHOTS) {
      writeFileSync(path.join(process.env.SHOTS, 'frames.pdf'), ff.raw);
      writeFileSync(path.join(process.env.SHOTS, 'all.pdf'), af.raw);
    }
    assert.equal(fa.pages.length, at);
    assert.equal(ff.pages.length, at);
    assert.ok(fa.pages.every((q) => Math.max(...q) === 842));
    const wide = ff.pages.find((q) => Math.abs(q[0] - 600) < 1)!;
    assert.ok(wide && Math.abs(wide[1] - 300) < 1, 'the page has the shape of the frame');
    assert.ok(
      ff.px.some((q) => q[0] >= 1600),
      'two pixels for each unit',
    );
    assert.equal(aa.pages.length, 1);
    assert.equal(af.pages.length, 1);
    assert.ok(aa.px.length === 1 && af.px.length > 1, 'a large page is made of tiles');
    const sum = af.px.reduce((n, q) => n + q[0] * q[1], 0);
    assert.ok(sum < 950e6 && Math.max(...af.pages[0]) <= 14400, `${sum} pixels`);
    await st(g.p, "(E.remove(['pf1', 'pf2']), 1)");
    await sleep(900);
    ok('a PDF of the frames or of the whole board, for A4 or in full quality');
  }

  // ---- a chosen part of the board as its picture
  const ownCk = own;
  {
    const pic = async () => {
      const p = (await g.p.evaluate(
        `(async () => { const b = await createImageBitmap(await (await fetch('/api/boards/${id}/thumb', { cache: 'no-store' })).blob()); const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0); return [b.width / b.height, [...x.getImageData(b.width / 2, b.height / 2, 1, 1).data].slice(0, 3).join()]; })()`,
      )) as [number, string];
      return p;
    };
    const open = async () => {
        await g.p.click('.top .title');
        await g.p.waitForSelector('.namec .cut img');
        await sleep(500);
      },
      save = async () => {
        await g.p.click('.namec .row.end .btn:not(.quiet)');
        await g.p.waitForSelector('.namec', { state: 'detached' });
        await sleep(900);
      },
      face = () => st(g.p, 'E.meta.face ?? null'),
      snap = async (n: string) => {
        if (process.env.SHOTS) await g.p.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
      };
    await st(g.p, "E.add([{ ...E.make('shape', { x: 40000, y: 0, w: 400, h: 400 }), color: '#112233' }], false)");
    await st(g.p, 'E.setCam(39900, -30, 1)');
    await sleep(1000);
    const first = await pic();
    assert.ok(Math.abs(first[0] - 1.6) < 0.02, `a wide board shows its beginning, not a strip: ${first[0]}`);
    assert.equal(await face(), null);
    await open();
    await snap('34-name-card');
    await g.p.click('.namec button:has-text("Całość")');
    await sleep(500);
    await save();
    assert.equal(await face(), 'all');
    assert.ok((await pic())[0] > 5, 'the whole board is a strip');
    await open();
    await g.p.click('.namec button:has-text("Weź to, co mam na ekranie")');
    await sleep(700);
    const f0 = await g.p.locator('.cut').boundingBox();
    await g.p.mouse.move(f0!.x + 200, f0!.y + 100);
    await g.p.mouse.down();
    await g.p.mouse.move(f0!.x + 240, f0!.y + 120, { steps: 5 });
    await g.p.mouse.up();
    await sleep(700);
    await snap('35-own-part');
    await g.p.click('.namec [aria-label="Przybliż"]');
    await sleep(700);
    const seen = (await g.p.evaluate(
      "(() => { const i = document.querySelector('.cut img'); return [i.style.transform, i.naturalWidth]; })()",
    )) as [string, number];
    assert.equal(seen[0], 'translate(0%, 0%) scale(1)', 'the sharp picture has replaced the moved one');
    await save();
    const own = await face();
    assert.ok(own.x > 39850 && own.x < 39990 && Math.abs(own.w / own.h - 1.6) < 0.01, JSON.stringify(own));
    assert.ok(Math.abs((await pic())[0] - 1.6) < 0.02);
    await open();
    assert.equal(await g.p.locator('.namec .seg .on').textContent(), 'Własny fragment');
    await g.p.click('.namec button:has-text("Początek")');
    await sleep(500);
    await save();
    assert.equal(await face(), null);
    for (const [q, s] of [
      ['what=1,2', 400],
      ['what=1,2,5', 400],
      ['what=x', 400],
      ['what=1e99,0,500', 400],
      ['what=0,0,500', 200],
    ] as const)
      assert.equal((await hit(`${B}/api/boards/${id}/face?${q}`, { headers: { cookie: ownCk } })).status, s, q);
    assert.notEqual((await hit(`${B}/api/boards/${id}/face`)).status, 200);
    await st(g.p, 'E.remove(E.order.filter((e) => e.x > 30000).map((e) => e.id))');
    await sleep(900);
    ok('the name and the picture of a board are chosen in one window, which shows what the list will show');
  }

  // ---- the list of boards
  await post('/boards', { title: 'Druga', template: 'kanban' }, own);
  await post('/boards', { title: 'Pusta' }, own);
  const h = await page();
  let slow = true,
    broken = false;
  const wait: (() => void)[] = [];
  const gate = async (r: any) => {
    if (broken) return r.abort();
    if (slow) await new Promise<void>((y) => wait.push(y));
    await r.continue();
  };
  await h.p.route('**/api/boards', gate);
  await h.p.route('**/thumb?**', gate);
  const shot = async (n: string) => {
    if (process.env.SHOTS) await h.p.screenshot({ path: process.env.SHOTS + `/${n}.png` });
  };
  await h.p.goto(B + '/');
  await h.p.waitForSelector('.sheets .soon');
  await sleep(500);
  await shot('home-list');
  wait.splice(0).forEach((f) => f());
  await h.p.waitForSelector('.sheets .th.wait .spin');
  assert.equal(await h.p.locator('.sheets .soon').count(), 0);
  await until(() => wait.length >= 2, 'pictures are asked for');
  await sleep(500);
  await shot('home-pictures');
  slow = false;
  wait.splice(0).forEach((f) => f());
  await until(async () => (await h.p.locator('.sheets .th.wait').count()) === 0, 'all settled');
  assert.ok((await h.p.locator('.sheets .th.ok').count()) >= 2);
  assert.equal(await h.p.locator('.sheets .th.none').count(), 1, 'an empty board has no picture and no ring');
  await sleep(300);
  await shot('home-done');
  const kept = () => {
    const t = path.join(data, 'thumbs');
    return readdirSync(path.join(t, readdirSync(t)[0])).filter((f) => f.startsWith(id + '.'));
  };
  const before = kept();
  assert.equal(before.length, 1, 'the picture is kept on the disk');
  await st(g.p, "E.add([E.make('sticky', { text: 'Nowa', x: 0, y: 900 })], false)");
  await sleep(900);
  for (const x of [a, b, c, d, e, g]) await x.p.close();
  await until(
    () => kept().length === 1 && kept()[0] !== before[0],
    'drawn anew when the last person has left, before anybody asks',
  );
  ok('the picture of a board is drawn once, when the last person leaves, and kept');
  broken = true;
  await h.p.reload();
  await h.p.waitForSelector('text=Nie udało się wczytać tablic');
  broken = false;
  await h.p.click('button:has-text("Spróbuj ponownie")');
  await until(async () => (await h.p.locator('.sheets article a').count()) >= 3, 'loaded after all');
  ok('the list of boards shows that it and its pictures are on their way, and can be tried again');
  await h.p.waitForSelector('.sheets .th.ok');
  await h.p.waitForSelector('.sheets .th.none');
  const wide = (await h.p.evaluate(
    "[...new Set([...document.querySelectorAll('.sheets .th')].map((t) => Math.round(t.offsetWidth) + 'x' + Math.round(t.offsetHeight)))]",
  )) as string[];
  assert.equal(wide.length, 1, 'every sheet has the same size, with a picture or without: ' + wide);
  // ---- a server too busy to draw: the picture is asked for again, not given up after the first refusal
  const tries = new Map<string, number>();
  const busy = async (r: import('playwright').Route) => {
    const u = r.request().url(),
      n = (tries.get(u) ?? 0) + 1;
    tries.set(u, n);
    if (n <= 2) await r.fulfill({ status: 503, body: '' });
    else await r.continue();
  };
  await h.p.unroute('**/thumb?**');
  await h.p.route('**/thumb?**', busy);
  await h.p.reload();
  await until(async () => (await h.p.locator('.sheets article a').count()) >= 3, 'the list again');
  await until(async () => (await h.p.locator('.sheets .th.wait').count()) === 0, 'settled after the refusals');
  assert.ok((await h.p.locator('.sheets .th.ok').count()) >= 2, 'the pictures came at the second asking');
  assert.equal(
    await h.p.locator('.sheets .th.none').count(),
    1,
    'and the empty board is not asked about again and again',
  );
  assert.ok([...tries.values()].some((n) => n >= 3));
  await h.p.unroute('**/thumb?**');
  ok('a picture of a board that the server could not give at once is asked for again');
  // ---- many boards: pages of twenty four, and room under the last one
  assert.equal(await h.p.locator('.pages').count(), 0, 'a few boards need no pages');
  assert.ok(
    await h.p.evaluate("Math.abs(document.querySelector('.foot-p').getBoundingClientRect().bottom - innerHeight) < 2"),
    'with few boards the foot of the page stays at the bottom of the window',
  );
  for (let i = 0; i < 50; i++) await post('/boards', { title: 'Seria ' + String(i).padStart(2, '0') }, own);
  const cards = () => h.p.locator('.sheets article').count(),
    said = () => h.p.locator('.pages small').textContent();
  await h.p.reload();
  await until(async () => (await cards()) === 24, 'the first page');
  assert.equal(await said(), '1–24 z 54');
  await shot('home-pages');
  await h.p.evaluate('scrollTo(0, 1e6)');
  await sleep(300);
  await shot('home-foot');
  assert.ok(
    await h.p.evaluate(
      "[...document.querySelectorAll('.sheets article')].at(-1).getBoundingClientRect().bottom < innerHeight - 120",
    ),
    'the last boards can be scrolled well above the edge',
  );
  await h.p.click('.pages [aria-label="Strona 3"]');
  await until(async () => (await cards()) === 6, 'the last page');
  assert.equal(await said(), '49–54 z 54');
  await until(async () => (await h.p.evaluate('scrollY')) === 0, 'from the top');
  assert.ok(await h.p.locator('.pages [aria-label="Następna strona"]').isDisabled());
  await h.p.fill('.bar input', 'Seria 0');
  await until(async () => (await cards()) === 10, 'a search looks through all pages');
  assert.equal(await h.p.locator('.pages').count(), 0);
  await h.p.fill('.bar input', '');
  await until(async () => (await said()) === '49–54 z 54', 'and without it the page from before is back');
  await h.p.setViewportSize({ width: 390, height: 800 });
  await sleep(300);
  assert.ok(await h.p.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'it fits on a phone');
  await h.p.evaluate('scrollTo(0, 1e6)');
  await sleep(300);
  await shot('home-phone');
  await h.p.click('.foot-p button:has-text("O programie")');
  await h.p.waitForSelector('dialog[open]:has-text("O programie")');
  ok('many boards come in pages, a search looks through all of them, and the page has a foot');
  assert.deepEqual(errs, []);
  console.log('E2E PICTURES OK');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  rmSync(data, { recursive: true, force: true });
}
