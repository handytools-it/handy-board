// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** An error while the page is being drawn: a calm message in the language of the person instead of a white page, a way to reload, a copy of the board,
 *  and nothing of the error itself on the screen. The errors here are caused on purpose, by this test only. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  SECRET = 'SECRET-KEY-123';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbc-')),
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
const ok = (s: string) => console.log('  ok  ' + s);
const until = async (f: () => Promise<any>, what: string, ms = 15000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 80));
  }
};
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const post = async (u: string, b: any, ck = '') => {
  const r = await fetch(B + '/api' + u, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ck },
    body: JSON.stringify(b),
  });
  return {
    j: (await r.json().catch(() => null)) as any,
    ck: r.headers
      .getSetCookie()
      .map((x) => x.split(';')[0])
      .join('; '),
  };
};
const st = (p: Page, s: string) => p.evaluate(`(() => { const E = window.engine; return ${s}; })()`) as Promise<any>;
/** What the screen must never say: the words of the error, where it happened, an address. */
const calm = async (p: Page) => {
  const t = await p.innerText('body');
  assert.ok(!/TypeError|Error:|Cannot read|undefined|null|\bat \w+ \(|https?:\/\/|\.tsx?\b|\.js\b/.test(t), t);
  assert.ok(!t.includes(SECRET), 'a secret from the error is on the screen');
  assert.equal(await p.locator('[role=alert] h1').count(), 1);
};
try {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const own = (
    await post('/setup', { token: 'setup-token', name: 'Ola', email: 'ola@example.com', password: 'dlugie-haslo-1' })
  ).ck;
  assert.ok(own);
  const id = (await post('/boards', { title: 'Plan na wtorek' }, own)).j.id;
  const errs: string[] = [];
  const page = async (locale: string) => {
    const c = await br.newContext({ locale, viewport: { width: 1200, height: 900 }, acceptDownloads: true });
    await c.addCookies(
      own.split('; ').map((x) => ({ name: x.slice(0, x.indexOf('=')), value: x.slice(x.indexOf('=') + 1), url: B })),
    );
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    return p;
  };
  /** The list of boards arrives with a board that has no name: drawing the list fails. */
  const broken = async (p: Page) =>
    p.route(
      (u) => u.pathname === '/api/boards',
      async (r) => {
        if (r.request().method() !== 'GET') return r.continue();
        const a = await r.fetch(),
          l = await a.json();
        l[0].title = null;
        await r.fulfill({ response: a, json: l });
      },
    );

  // the whole page, in English
  const p = await page('en-US');
  await broken(p);
  await p.goto(B + '/');
  await p.waitForSelector('[data-caught=page]');
  assert.equal(await p.innerText('[role=alert] h1'), 'Something went wrong');
  await calm(p);
  assert.equal(await p.locator('button:has-text("Reload")').count(), 1);
  assert.equal(await p.locator('text=Download a copy').count(), 0, 'not on a board: no copy to offer');
  assert.equal(await p.locator('a:has-text("Start page")').count(), 0, 'already on the start page');
  await shot(p, '1-page');
  await p.unrouteAll();
  await p.click('button:has-text("Reload")');
  await p.waitForSelector('text=Plan na wtorek');
  assert.equal(await p.locator('[data-caught]').count(), 0);
  assert.deepEqual(errs, [], 'the error was caught, not thrown at the browser');
  ok('a failure while drawing a page gives a short message with "Reload", and reloading brings the page back');

  // going back in the browser is a way out too
  await p.goto(`${B}/b/${id}`);
  await p.waitForSelector('.top button.home');
  await broken(p);
  await p.click('.top button.home');
  await p.waitForSelector('[data-caught=page]');
  assert.equal(new URL(p.url()).pathname, '/');
  await p.goBack();
  await p.waitForSelector('.top button.home');
  assert.equal(await p.locator('[data-caught]').count(), 0);
  assert.equal(new URL(p.url()).pathname, '/b/' + id);
  await p.unrouteAll();
  await p.close();
  ok('going back leaves the message and shows the page from before');

  // in the language of the person
  const pl = await page('pl-PL');
  await broken(pl);
  await pl.goto(B + '/');
  await pl.waitForSelector('[data-caught=page]');
  assert.equal(await pl.innerText('[role=alert] h1'), 'Coś poszło nie tak');
  assert.equal(await pl.locator('button:has-text("Wczytaj ponownie")').count(), 1);
  await calm(pl);
  await shot(pl, '2-polish');
  await pl.close();
  ok('the message is in the language of the person');

  // on a board: the error carries an address with a secret, the screen says nothing of it
  const open = async (locale = 'en-US') => {
    const b = await page(locale);
    await b.goto(`${B}/b/${id}#debug`);
    await until(() => st(b, 'E && E.net.synced && E.net.status === "on"'), 'the board opens');
    return b;
  };
  const note = (text: string, n: number) => ({
    id: 'caught00' + n,
    t: 'sticky',
    x: n * 260,
    y: 0,
    w: 180,
    h: 180,
    z: n,
    color: 'yellow',
    text,
  });
  /** Drawing the board fails from now on, with an error that names an address with a key. */
  const breakIt = (b: Page) =>
    b.evaluate((s) => {
      const E = (window as any).engine;
      E.meta = new Proxy(E.meta, {
        get(t, k) {
          if (k === 'title') throw new Error(`cannot load https://example.test/b/x#k=${s}`);
          return (t as any)[k];
        },
      });
      E.emit('meta');
    }, SECRET);
  const b = await open();
  await st(b, `(E.add(${JSON.stringify([note('Zostaje na tablicy', 1)])}, false), 1)`);
  await until(() => st(b, 'E.net.sentAll()'), 'the note is sent');
  await breakIt(b);
  await b.waitForSelector('[data-caught]');
  const kind = await b.getAttribute('[data-caught]', 'data-caught');
  await calm(b);
  assert.equal(await b.getAttribute('a:has-text("Start page")', 'href'), '/');
  if (kind === 'board') await b.waitForSelector('[data-sent=yes]:has-text("Your work is saved")');
  const [file] = await Promise.all([
    b.waitForEvent('download'),
    b.click('button:has-text("Download a copy of the board")'),
  ]);
  assert.match(file.suggestedFilename(), /^Plan na wtorek\.handyboard\.json$/);
  const copy = JSON.parse(readFileSync(await file.path(), 'utf8'));
  assert.ok(
    copy.els.some((e: any) => e.text === 'Zostaje na tablicy'),
    'the copy holds the board',
  );
  await b.waitForSelector('text=The copy is in your downloads.');
  await calm(b);
  await shot(b, '3-board');
  await b.click('button:has-text("Reload")');
  await until(() => st(b, 'E && E.net.synced && E.els.get("caught001")?.text === "Zostaje na tablicy"'), 'back');
  assert.equal(await b.locator('[data-caught]').count(), 0);
  await b.close();
  ok(
    `on a board (${kind}): no word of the error, a copy of the board to download, and after "Reload" the work is there`,
  );

  // The board itself stays open under the message, so what was done without a connection still goes out. This needs the screen around the drawing of the board (Board.tsx), not only around the whole page.
  if (kind === 'board') {
    const o = await open(),
      c = o.context();
    await c.setOffline(true);
    await st(o, '(E.net.ws.close(), 1)').catch(() => {});
    await until(() => st(o, 'E.net.status === "wait"'), 'offline');
    await st(o, `(E.add(${JSON.stringify([note('Zrobione bez sieci', 2)])}, false), 1)`);
    await breakIt(o);
    await o.waitForSelector('[data-caught=board] [data-sent=no]:has-text("still being sent")');
    await calm(o);
    await o.click('button:has-text("Reload")');
    await o.waitForSelector('text=have not reached the server yet');
    assert.equal(await o.locator('button:has-text("Reload anyway")').count(), 1);
    assert.equal(await o.locator('[data-caught=board]').count(), 1, 'the page did not reload by itself');
    await shot(o, '4-unsent');
    await c.setOffline(false);
    await o.waitForSelector('[data-sent=yes]', { timeout: 30000 });
    assert.equal(await o.locator('button:has-text("Reload anyway")').count(), 0);
    const kept = (await (await fetch(`${B}/api/boards/${id}/export/json`, { headers: { cookie: own } })).json()) as any;
    assert.ok(
      kept.els.some((e: any) => e.text === 'Zrobione bez sieci'),
      'what was made offline reached the server',
    );
    await o.close();
    ok('changes made without a connection are sent from under the message, and "Reload" warns while they wait');
    // "Reload anyway" is the person's own choice, said once: the browser does not ask "Leave this page?" on top of it
    const a = await open(),
      ca = a.context();
    await ca.setOffline(true);
    await st(a, '(E.net.ws.close(), 1)').catch(() => {});
    await until(() => st(a, 'E.net.status === "wait"'), 'offline again');
    await st(a, `(E.add(${JSON.stringify([note('Tego nie szkoda', 3)])}, false), 1)`);
    await breakIt(a);
    await a.click('button:has-text("Reload")');
    await a.waitForSelector('button:has-text("Reload anyway")');
    const asks = await a.evaluate(() => {
      const ev = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.equal(asks, true, 'closing the tab now would ask: something is unsent');
    let asked = 0;
    a.on('dialog', (d) => {
      asked++;
      void d.dismiss().catch(() => {});
    });
    const left = a.waitForEvent('framenavigated', { timeout: 10000 }).then(
      () => true,
      () => false,
    );
    await a.click('button:has-text("Reload anyway")');
    assert.equal(await left, true, 'the page did reload');
    assert.equal(asked, 0, 'and the browser asked nothing');
    await ca.setOffline(false);
    await a.close();
    ok('"Reload anyway" reloads without a second question from the browser');
  } else
    console.log(
      '  --  not checked: changes made without a connection. The board is not wrapped yet (Board.tsx: <Caught board={E}> around <Stage>).',
    );
  assert.ok(!/error/i.test(log), log);
  console.log('\nAn error while drawing gives a calm message.');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
