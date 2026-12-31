// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Two browsers doing random things to one board. Nothing may throw, and both must end up the same. SEED repeats a run. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { portOf } from './ports';

const STEPS = +(process.env.STEPS || 500),
  PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`;
let seed = +(process.env.SEED || Date.now() % 100000);
console.log('  seed', seed);
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbm-')),
    PORT: String(PORT),
    SETUP_TOKEN: 't',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
  },
});
srv.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await new Promise((r) => setTimeout(r, 100));
  }
}
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs = new Map<string, string>();
const trail: string[] = [];
try {
  // each person gets a window of their own, because a tab in the background hardly runs
  const c = await br.newContext({ viewport: { width: 1200, height: 760 }, locale: 'pl-PL' });
  const a = await c.newPage();
  const watch = (p: Page, n: string) => {
    p.on(
      'pageerror',
      (e) =>
        errs.has(e.message) ||
        errs.set(
          e.message,
          `${n} after ${trail.slice(-6).join(' | ')}\n${e.stack?.split('\n').slice(1, 4).join('\n')}`,
        ),
    );
    p.on('dialog', (d) =>
      (rnd() < 0.5 ? d.accept(pick(['3', '1-2', 'Nazwa', '5', 'https://example.com'])) : d.dismiss()).catch(() => {}),
    );
    p.on(
      'console',
      (m) =>
        m.type() === 'error' &&
        !/status of 4|Failed to load|ERR_/.test(m.text()) &&
        errs.set(m.text().slice(0, 200), n + ' ' + trail.slice(-4).join(' | ')),
    );
  };
  watch(a, 'A');
  await a.goto(B + '/setup#t');
  await a.fill('input[autocomplete=name]', 'Ala');
  await a.fill('input[type=email]', 'a@example.com');
  await a.fill('input[type=password]', 'dlugie-haslo-1');
  await a.click('button.btn');
  await a.waitForSelector('.home-p');
  const id = await a.evaluate(
    async () =>
      (
        await (
          await fetch('/api/boards', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{"title":"Małpa","template":"retro-ssc"}',
          })
        ).json()
      ).id,
  );
  await a.goto(`${B}/b/${id}#debug`);
  await a.reload();
  const b = await (
    await br.newContext({
      ...(process.env.PHONE
        ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1200, height: 760 } }),
      locale: 'pl-PL',
      storageState: await c.storageState(),
    })
  ).newPage();
  watch(b, 'B');
  await b.goto(`${B}/b/${id}#debug`);
  for (const p of [a, b]) await p.waitForFunction(() => (window as any).engine?.ready);
  const P = () => [70 + rnd() * 1100, 60 + rnd() * 680] as const;
  const keys = [
    'v',
    'h',
    'n',
    't',
    's',
    'l',
    'p',
    'm',
    'e',
    'f',
    'k',
    'Escape',
    'Enter',
    'Tab',
    'Shift+Tab',
    'Delete',
    'Control+z',
    'Control+z',
    'Control+y',
    'Control+d',
    'Control+g',
    'Control+Shift+g',
    'Control+a',
    '[',
    ']',
    'ArrowLeft',
    'ArrowDown',
    'Shift+Digit1',
    '+',
  ];
  let last = Date.now();
  const dog = setInterval(() => {
    if (Date.now() - last > 20000) {
      console.log('  BAD stuck after', trail.slice(-8).join(' | '));
      process.exit(1);
    }
  }, 1000);
  for (let i = 0; i < STEPS && errs.size < 6; i++) {
    if (process.env.TRACE && Date.now() - last > 900) console.log(i, Date.now() - last, trail[trail.length - 1]);
    last = Date.now();
    const p = rnd() < 0.6 ? a : b,
      n = p === a ? 'A' : 'B';
    const r = rnd();
    const T = (s: string) => trail.push(n + ' ' + s);
    if (r < 0.28) {
      const k = pick(keys);
      T(k);
      await p.keyboard.press(k);
    } else if (r < 0.45) {
      const [x, y] = P();
      T('click');
      await p.mouse.click(x, y);
    } else if (r < 0.52) {
      const [x, y] = P();
      T('dbl');
      await p.mouse.dblclick(x, y);
    } else if (r < 0.72) {
      const [x, y] = P(),
        [q, w] = P();
      T('drag');
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(q, w, { steps: 4 });
      if (rnd() < 0.1) await p.keyboard.press('Escape');
      await p.mouse.up();
    } else if (r < 0.8) {
      T('type');
      await p.keyboard.type(pick(['ala ma kota', 'Zażółć', 'x\ny', '123']));
    } else if (r < 0.86) {
      T('wheel');
      if (rnd() < 0.5) await p.keyboard.down('Control');
      await p.mouse.wheel(rnd() * 300 - 150, rnd() * 400 - 200);
      await p.keyboard.up('Control');
    } else {
      const bs = await p.$$(
        '.top button:visible, .rail button:visible, .ctx button:visible, .pop-b button:visible, .opts button:visible, .panel button:visible, .zoom button:visible, dialog button:visible, .vbar button:visible, .fr button:visible, .slides button:visible, .pdfv button:visible, .chip button:visible',
      );
      const e = bs.length ? pick(bs) : null;
      const s = e
        ? ((await e.getAttribute('aria-label').catch(() => '')) || (await e.innerText().catch(() => ''))).slice(0, 24)
        : '';
      if (
        e &&
        !/Wszystkie tablice|Pobierz|PDF|PNG|SVG|Markdown|JSON|Usuń konto|Kosz|Przywróć|OpenRouter|O programie/.test(s)
      ) {
        T('btn ' + s.replace(/\n/g, ' '));
        await e.click({ timeout: 600 }).catch(() => {});
      }
    }
    if (i % 60 === 59) {
      for (const q of [a, b]) {
        await q.keyboard.press('Escape');
        if (!(await q.$('.board'))) {
          errs.set(
            'page lost its board: ' + (await q.evaluate(() => document.body.innerText.slice(0, 80))),
            trail.slice(-8).join(' | '),
          );
        }
      }
      if (await a.evaluate(() => (window as any).engine?.order.length < 3))
        await a.evaluate(() => {
          const E = (window as any).engine;
          E.setTool('select');
          E.add(
            [1, 2, 3, 4].map((k) => E.make('sticky', { text: 'n' + k, x: k * 200, y: 0 })),
            false,
          );
          E.fitAll(false);
        });
    }
  }
  clearInterval(dog);
  await a.waitForTimeout(1200);
  const S = (p: Page) =>
    p.evaluate(() => {
      const E = (window as any).engine;
      return JSON.stringify(
        [...E.els].sort((x: any, y: any) => (x[0] < y[0] ? -1 : 1)).map(([k, v]: any) => [k, Object.entries(v).sort()]),
      );
    });
  for (const q of [a, b])
    if (!q.url().includes('/b/' + id)) {
      await q.goto(`${B}/b/${id}#debug`);
      await q.waitForFunction(() => (window as any).engine?.net?.synced, null, { timeout: 15000 });
      await q.waitForTimeout(600);
    }
  let [x, y] = [await S(a), await S(b)];
  const t0 = Date.now();
  while (x !== y && Date.now() - t0 < 10000) {
    await a.waitForTimeout(500);
    [x, y] = [await S(a), await S(b)];
  }
  if (x === y && Date.now() - t0 > 400) console.log(`  the boards needed ${Date.now() - t0} ms more to agree`);
  if (x !== y) {
    const A = new Map<string, any>(JSON.parse(x)),
      Bm = new Map<string, any>(JSON.parse(y));
    const d: string[] = [];
    for (const k of new Set([...A.keys(), ...Bm.keys()])) {
      const p = JSON.stringify(A.get(k)),
        q = JSON.stringify(Bm.get(k));
      if (p !== q) d.push(`${k}: ${p?.slice(0, 260)} | ${q?.slice(0, 260)}`);
    }
    const N = (p: Page) =>
      p.evaluate(() => {
        const E = (window as any).engine;
        return `${E.net.status} synced=${E.net.synced} role=${E.role} ws=${E.net.ws?.readyState} board=${!!document.querySelector('.board')} at=${location.pathname} title=${document.title} text=${document.body.innerText.slice(0, 60).replace(/\n/g, ' ')}`;
      });
    errs.set(
      'the two boards differ',
      `${x.length} vs ${y.length}; first: ${await N(a)}; second: ${await N(b)}\n      last steps: ${trail.slice(-12).join(' | ')}\n      ${d.slice(0, 4).join('\n      ')}`,
    );
  }
  const h = await fetch(B + '/api/health');
  if (!h.ok) errs.set('server down', '');
  console.log(`  ${trail.length} steps, ${await a.evaluate(() => (window as any).engine.els.size)} elements`);
  if (errs.size) {
    for (const [m, w] of errs) console.log('  BAD', m, '\n     ', w);
    process.exitCode = 1;
  } else if (/uncaught|TypeError/.test(log)) {
    console.log('  BAD server log', log.slice(0, 900));
    process.exitCode = 1;
  } else console.log('\nAll good.');
} catch (e) {
  console.error('FAILED', (e as Error).message.slice(0, 500), trail.slice(-8), log.slice(-500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  setTimeout(() => process.exit(), 200);
}
