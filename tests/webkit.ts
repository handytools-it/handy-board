// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The main paths in WebKit, the engine of Safari and of every browser on iPhone. Needs WebKitWebDriver (Debian/Ubuntu: webkit2gtk-driver, xvfb). */
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const FX = path.resolve('tests/fixtures');
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbw-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const x = spawn('Xvfb', [':97', '-screen', '0', '1400x1000x24'], { stdio: 'ignore' });
const drv = spawn('WebKitWebDriver', [`--port=${portOf(import.meta.url, 1)}`], {
  env: {
    ...process.env,
    DISPLAY: ':97',
    no_proxy: '*',
    http_proxy: '',
    https_proxy: '',
    HTTP_PROXY: '',
    HTTPS_PROXY: '',
    WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1',
    LIBGL_ALWAYS_SOFTWARE: '1',
  },
  stdio: 'ignore',
});
const ok = (s: string) => console.log('  ok  ' + s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(f: () => Promise<T>, what: string, ms = 10000): Promise<T> => {
  const t = Date.now();
  let last: any;
  for (;;) {
    try {
      const v = await f();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    if (Date.now() - t > ms) throw new Error(`timeout: ${what}${last ? ` (${last.message})` : ''}`);
    await sleep(80);
  }
};
class Wd {
  id = '';
  async cmd(m: string, p: string, b?: any) {
    const r = await fetch(`http://127.0.0.1:${portOf(import.meta.url, 1)}${p}`, {
      method: m,
      body: b === undefined ? (m === 'POST' ? '{}' : undefined) : JSON.stringify(b),
    });
    const j: any = await r.json();
    if (j.value?.error) throw new Error(`${j.value.error}: ${j.value.message}`);
    return j.value;
  }
  async open() {
    const v = await until(
      () =>
        this.cmd('POST', '/session', {
          capabilities: {
            alwaysMatch: {
              'webkitgtk:browserOptions': {
                binary: [
                  '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser',
                  '/usr/lib/webkit2gtk-4.1/MiniBrowser',
                ].find(existsSync),
                args: ['--automation'],
              },
            },
          },
        }),
      'webdriver session',
      15000,
    );
    this.id = v.sessionId;
    return v.capabilities;
  }
  s(m: string, p: string, b?: any) {
    return this.cmd(m, `/session/${this.id}${p}`, b);
  }
  go(u: string) {
    return this.s('POST', '/url', { url: u });
  }
  js(code: string) {
    return this.s('POST', '/execute/sync', { script: code, args: [] });
  }
  E(expr: string) {
    return this.js(`const E = window.engine; return (${expr});`);
  }
  async el(css: string) {
    const v = await until(() => this.s('POST', '/element', { using: 'css selector', value: css }), css);
    return Object.values(v as any)[0] as string;
  }
  async click(css: string) {
    const e = await this.el(css);
    try {
      await this.s('POST', `/element/${e}/click`);
    } catch {
      await this.js(`document.querySelector(${JSON.stringify(css)}).click()`);
    }
  }
  async type(css: string, t: string) {
    const e = await this.el(css);
    await this.s('POST', `/element/${e}/value`, { text: t });
  }
  keys(t: string) {
    return this.s('POST', '/actions', {
      actions: [
        {
          type: 'key',
          id: 'k',
          actions: [...t].flatMap((c) => [
            { type: 'keyDown', value: c },
            { type: 'keyUp', value: c },
          ]),
        },
      ],
    });
  }
  mouse(...a: any[]) {
    return this.s('POST', '/actions', {
      actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: a }],
    });
  }
  to(x: number, y: number, d = 0) {
    return { type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: d };
  }
  dn = { type: 'pointerDown', button: 0 };
  upp = { type: 'pointerUp', button: 0 };
  async shot(n: string) {
    if (SHOTS) {
      await sleep(400);
      writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(await this.s('GET', '/screenshot'), 'base64'));
    }
  }
  at(sel: string, dx = 0.5, dy = 0.5) {
    return this.js(
      `const E = window.engine; const e = ${sel}; const s = E.toScreen({ x: e.x + e.w * ${dx}, y: e.y + e.h * ${dy} }); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top };`,
    ) as Promise<{ x: number; y: number }>;
  }
}
const w = new Wd();
const ESC = '\uE00C',
  ENTER = '\uE007';
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const caps = await w.open();
  console.log(`  ${caps.browserName} ${caps.browserVersion}`);
  await w.s('POST', '/window/rect', { width: 1360, height: 860 });
  await w.go(B + '/setup#setup-token');
  await w.type('input[autocomplete=name]', 'Adam');
  await w.type('input[type=email]', 'p@example.com');
  await w.type('input[type=password]', 'dlugie-haslo-1');
  await w.click('button.btn');
  await w.el('.sheets article');
  await w.shot('w0-home');
  ok('sign-up and home page');
  const id = await w.s('POST', '/execute/async', {
    script: `const d = arguments[arguments.length - 1]; fetch('/api/boards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"title":"Safari"}' }).then((r) => r.json()).then((j) => d(j.id));`,
    args: [],
  });
  await w.go(`${B}/b/${id}#debug`);
  await until(() => w.E('E && E.ready'), 'board');
  await w.js(
    `window.errs = []; addEventListener('error', (e) => errs.push(e.message)); addEventListener('unhandledrejection', (e) => errs.push(String(e.reason && e.reason.message || e.reason)));`,
  );
  await w.keys('n');
  await w.mouse(w.to(420, 300), w.dn, w.upp);
  await w.el('.te [contenteditable]');
  await sleep(150);
  await w.keys('Zażółć gęślą');
  await until(() => w.E(`E.order[0]?.text === 'Zażółć gęślą'`), 'typed text');
  await w.keys(ENTER + 'druga');
  await until(() => w.E(`E.order[0].text === 'Zażółć gęślą\\ndruga'`), 'second line').catch(async (e) => {
    throw new Error(e.message + ' got ' + JSON.stringify(await w.E('E.order[0].text')));
  });
  await w.keys(ESC);
  ok('typing in a note, Polish letters, line break');
  const N = 'E.order[0]';
  const p = await w.at(N);
  await w.mouse(w.to(p.x, p.y), w.dn, w.to(p.x + 150, p.y + 90, 200), w.upp);
  const q = await w.at(N);
  assert.ok(Math.abs(q.x - p.x - 150) < 12, `moved ${q.x - p.x}`);
  ok('dragging');
  await w.keys('t');
  await w.mouse(w.to(300, 640), w.dn, w.upp);
  await w.el('.te [contenteditable]');
  await sleep(150);
  await w.keys('Tytuł');
  await w.keys(ESC);
  await until(() => w.E(`E.order.some((e) => e.t === 'text' && e.text === 'Tytuł' && e.w > 40)`), 'text');
  ok('text element');
  await w.js(
    `const i = document.querySelector('.rail input[type=file]'); i.hidden = false; i.style.cssText = 'position:fixed;top:0;left:200px;z-index:999;display:block';`,
  );
  await w.type('.rail input[type=file]', path.join(FX, 'zasady.pdf'));
  await until(() => w.E(`E.order.some((e) => e.t === 'pdf' && e.pages === 4)`), 'pdf', 25000);
  await sleep(600);
  await w.shot('w1-pdf-board');
  ok('PDF is added and drawn');
  await w.js(`const E = window.engine; E.edit(E.order.find((e) => e.t === 'pdf').id);`);
  await until(
    () =>
      w.js(
        `return !!document.querySelector('.pg canvas') && [...document.querySelectorAll('.textLayer')].some((t) => t.textContent.includes('Zasady'))`,
      ),
    'reading view',
    15000,
  );
  await w.shot('w2-pdf-view');
  await w.click('.pdfv [aria-label="Zamknij"], .pdfv [aria-label="Close"]');
  ok('PDF reading view with text layer');
  await w.type('.rail input[type=file]', path.join(FX, 'ruch.gif'));
  await until(() => w.E(`E.order.some((e) => e.src?.endsWith('.gif'))`), 'gif');
  await w.E(`E.sel.clear(), E.zoomTo(E.order.find((e) => e.src?.endsWith('.gif')), { anim: false })`);
  const seen = new Set<number>();
  for (let i = 0; i < 10; i++) {
    seen.add(
      await w.js(
        `const E = window.engine; const e = E.order.find((x) => x.src?.endsWith('.gif')); const c = document.querySelector('canvas'); const k = c.width / E.size.w; const a = E.toScreen({ x: e.x, y: e.y + e.h / 2 }), b = E.toScreen({ x: e.x + e.w, y: 0 }); const d = c.getContext('2d').getImageData(a.x * k, a.y * k, (b.x - a.x) * k, 1).data; let i = 0; while (i < d.length && d[i] > 120) i += 4; return i;`,
      ),
    );
    await sleep(110);
  }
  assert.ok(seen.size >= 4, [...seen].join());
  ok('GIF plays');
  await w.js(
    `const E = window.engine; const d = new DataTransfer(); d.setData('text/plain', 'Raz\\nDwa\\nTrzy'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true }));`,
  );
  await until(() => w.E(`E.order.filter((e) => ['Raz', 'Dwa', 'Trzy'].includes(e.text)).length === 3`), 'paste');
  ok('pasting a list');
  await w.E(
    `E.add([{ ...E.make('frame', { text: 'Slajd', w: 640, h: 360 }), x: 0, y: 3000 }, E.make('sticky', { text: 'Na slajdzie', x: 60, y: 3060 })], false), E.slide(0)`,
  );
  await w.el('.slides');
  await sleep(700);
  await w.shot('w3-slide');
  await w.E('E.slide(null)');
  ok('presenting');
  await w.E(`E.pending = { x: 0, y: 0 }, E.emit('ui')`);
  await w.type('.tbox textarea', 'Komentarz z Safari');
  await w.keys(ENTER);
  await until(() => w.E(`E.threads.length === 1`), 'comment');
  await w.E('E.openThread(null)');
  ok('comments');
  await w.click('.top .pop [aria-expanded]');
  await w.shot('w4-menu');
  await w.keys(ESC);
  await w.click('.share');
  await w.el('dialog[open]');
  await w.shot('w5-share');
  await w.click('dialog .ib');
  await until(async () => !(await w.js(`return !!document.querySelector('dialog[open]')`)), 'dialog closes');
  ok('menus and dialogs');
  await w.s('POST', '/window/rect', { width: 500, height: 860 });
  await w.go(`${B}/b/${id}#debug`);
  await w.js('location.reload()').catch(() => {});
  await until(() => w.E('E && E.ready'), 'board, narrow');
  await until(
    () =>
      w.js(
        "return !document.querySelector('.wait') && !!document.querySelector('.rail') && !document.querySelector('.ro')",
      ),
    'the interface notices that the board is open, also after a quick reload',
  );
  ok('the interface is ready after a quick reload');
  await w.shot('w6-narrow');
  const pdf = await w.s('POST', '/execute/async', {
    script: `const d = arguments[arguments.length - 1]; const c = document.createElement('canvas'); d(typeof c.toBlob === 'function' && typeof createImageBitmap === 'function');`,
    args: [],
  });
  assert.ok(pdf);
  assert.deepEqual(await w.js('return window.errs ?? []'), []);
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- page errors', await w.js('return window.errs ?? []').catch(() => '?'));
  await w.shot('w-fail').catch(() => {});
  process.exitCode = 1;
} finally {
  await w.s('DELETE', '').catch(() => {});
  drv.kill();
  x.kill();
  srv.kill();
  setTimeout(() => process.exit(), 300);
}
