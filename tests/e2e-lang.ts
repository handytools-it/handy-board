// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Languages: picked from the browser, changed by hand, and added from a file by the administrator. */
import { choose } from './pick';
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  dir = mkdtempSync(path.join(tmpdir(), 'kbg-'));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), SETUP_TOKEN: 'setup-token', BASE_URL: '' },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [];
const ok = (s: string) => console.log('  ok  ' + s);
const until = async (f: () => Promise<any>, what: string, ms = 10000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
  }
};
const T = (c: string) => JSON.parse(readFileSync(`src/lang/${c}.json`, 'utf8')).texts as Record<string, string>;
const shot = async (p: Page, n: string) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` });
};
/** Words cut off or sticking out: a button or a menu item whose text does not fit in it. */
const tight = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, .mi, .seg button, .tabb a.btn')]
      .filter(
        (e) =>
          e.offsetParent &&
          e.clientWidth > 0 &&
          e.textContent!.trim().length > 1 &&
          (e.scrollWidth > e.clientWidth + 2 || e.getBoundingClientRect().right > innerWidth + 1),
      )
      .map((e) => `${e.className} "${e.textContent!.trim().slice(0, 40)}"`),
  );
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const open = async (locale: string, width = 1360) => {
    const c = await br.newContext({
      viewport: { width, height: 820 },
      locale,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    await c.addInitScript('globalThis.__name = (f) => f');
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    return p;
  };
  const p = await open('de-AT');
  const de = T('de');
  await p.goto(B + '/setup#setup-token');
  await p.fill('input[autocomplete=name]', 'Anna');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await shot(p, 'setup-de');
  await p.click('button.btn');
  await p.waitForSelector('.home-p');
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'de');
  assert.ok(await until(() => p.getByText(de['Start here']).first().isVisible(), 'the first board in German'));
  ok('the browser speaks German, so does the app and the first board');
  const id = await p.evaluate(
    async () =>
      (
        await (
          await fetch('/api/boards', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ title: 'Test', template: 'retro-ssc', lang: 'de' }),
          })
        ).json()
      ).id,
  );
  const bad: string[] = [];
  const set = async (c: string) => {
    await p.evaluate((c) => localStorage.setItem('kb-lang', c), c);
  };
  const tour = async (c: string) => {
    const t = T(c);
    await set(c);
    await p.goto(B + '/');
    await p.waitForSelector('.home-p');
    await shot(p, `home-${c}`);
    const see = async (n: string) => {
      await p.waitForTimeout(120);
      for (const x of await tight(p)) bad.push(`${c} ${n}: ${x}`);
      await shot(p, `${n}-${c}`);
    };
    await see('home');
    await p.goto(`${B}/b/${id}#debug`);
    await p.reload();
    await until(() => p.evaluate('window.engine?.ready'), 'board');
    await see('board');
    await p.click(`.top [aria-label="${t['Workshop']}"]`);
    await see('workshop');
    await p.keyboard.press('Escape');
    await p.click(`.rail [aria-label="${t['Insert']}"]`);
    await see('insert');
    await p.keyboard.press('Escape');
    await p.evaluate(
      `(() => { const E = window.engine; const s = { ...E.make('sticky', { text: 'A' }), x: 0, y: 1600 }; E.add([s]); E.select([s.id]); E.fit?.(); })()`,
    );
    await p.waitForSelector('.ctx');
    await see('selected');
    await p.keyboard.press('Escape');
    await p.goto(B + '/');
    await p.click(`[aria-label="${t['Settings']}"]`);
    for (const n of ['AI models', 'Agents and API', 'Plugins', 'People', 'Look', 'Account', 'Language']) {
      await p.click(`.setnav button:has-text("${t[n]}")`);
      await see('set-' + n.split(' ')[0]);
    }
  };
  for (const c of ['de', 'es', 'fr', 'pt-BR']) await tour(c);
  assert.deepEqual(bad, []);
  ok('German, Spanish, French and Portuguese fit on every main screen');
  assert.equal(
    await p.evaluate(
      async () =>
        (
          await (
            await fetch('/api/boards', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ lang: 'fr' }),
            })
          ).json()
        ).id.length > 0,
    ),
    true,
  );

  // an administrator adds Italian: only some texts, one of them broken
  await p.goto(B + '/');
  await set('en');
  await p.reload();
  const italian = async () => {
    await p.click('[aria-label="Settings"], [aria-label="Impostazioni"]');
    await p
      .locator('.setnav button')
      .filter({ hasText: /^(Language|Lingua)$/ })
      .click();
  };
  await italian();
  await p.click('text=Add a language');
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('text=Download the pattern')]);
  const pattern = JSON.parse(readFileSync(await d.path(), 'utf8'));
  assert.deepEqual(Object.keys(pattern.texts), Object.keys(T('en')));
  assert.match(pattern.note, /never the keys/);
  await p.click('text=Copy the instruction');
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /YOUR LANGUAGE/);
  ok('the pattern and the instruction for AI');
  const send = async (x: any) => {
    const f = path.join(dir, 'it.json');
    writeFileSync(f, typeof x === 'string' ? x : JSON.stringify(x));
    await p.setInputFiles('input[name=language]', f);
  };
  await send('{ nope');
  await p.waitForSelector('text=This file is not JSON.');
  await send({ ...pattern });
  await p.waitForSelector('text=is built into the app');
  await send({
    ...pattern,
    code: 'it',
    name: 'Italiano',
    texts: {
      Settings: 'Impostazioni',
      Language: 'Lingua',
      'New board': '<img src=x onerror="window.hacked=1">',
      'Remove {1}?': 'Rimuovere?',
    },
  });
  await p.waitForSelector('text=Added: Italiano.');
  await p.waitForSelector('text=Left out, because they lost marks like {1}: 1.');
  await shot(p, 'added');
  await p.click('text=Switch to this language');
  await p.waitForSelector('[aria-label="Impostazioni"]');
  assert.ok(await p.getByText('<img src=x', { exact: false }).count(), 'shown as plain text');
  assert.equal(await p.evaluate('window.hacked'), undefined);
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'it');
  ok('an own language works, the rest is in English, and it is only text');
  await italian();
  await p.click('[aria-label="Delete the language: Italiano"]');
  await p.click('.dlg button.danger, .dlg .btn:has-text("Delete")');
  await until(async () => (await p.evaluate(() => document.documentElement.lang)) === 'en', 'back to English');
  await p.waitForSelector('[aria-label="Settings"]');
  ok('a deleted language gives way to English');

  await p.click('text=From a template');
  await p.waitForSelector('.tpl-l');
  await p.fill('.tpl-l input', 'Disney');
  assert.equal(await p.locator('.tpl button').count(), 1);
  await p.fill('.tpl-l input', 'zzz');
  await p.waitForSelector('text=There is no such template');
  await p.fill('.tpl-l input', '');
  assert.equal(await p.innerText('.tpl button >> nth=0 >> b'), 'Workshop kick-off');
  await choose(p, '.tpl-l .sel > button', 'de');
  await p.waitForSelector(`.tpl b:has-text("${T('de')['Workshop kick-off']}")`);
  await p.click('.tpl button >> nth=0');
  await p.waitForSelector('.board');
  await until(
    () =>
      p
        .evaluate(
          (w) => (window as any).__kb?.E?.all?.some((e: any) => e.text === w) ?? document.title.includes(w),
          T('de')['Goal of the session'],
        )
        .then(
          (x) =>
            x ||
            p
              .locator('.board')
              .innerText()
              .then((t) => t.includes(T('de')['Workshop kick-off']!)),
        ),
    'a board in German',
  );
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
  await p.goto(p.url().split('#')[0] + '#debug');
  await p.reload();
  await until(() => p.evaluate('window.engine?.ready'), 'board');
  assert.deepEqual(
    await p.evaluate(
      "(() => { const E = window.engine, q = E.meta.plan; return { n: q?.steps.length, ok: !!q?.steps.every((s) => E.els.get(s.frame)?.t === 'frame'), on: !!q?.on }; })()",
    ),
    { n: 3, ok: true, on: false },
  );
  ok('a template in another language than the app');
  ok('a workshop template brings its plan');
  const long = await p.evaluate(() =>
    fetch('/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ template: 'okr-workshop', lang: 'en' }),
    }).then((r) => r.json()),
  );
  await p.goto(`${B}/b/${long.id}#debug`);
  await until(() => p.evaluate('window.engine?.ready'), 'the long board');
  assert.ok(
    await p.evaluate(
      '(() => { const E = window.engine, b = E.content(); return E.cam.z > 0.15 && E.cam.x <= b.x && E.cam.x + E.size.w / E.cam.z > b.x + 700; })()',
    ),
    'starts at the beginning, large enough to read',
  );
  ok('a very long board opens at its beginning');

  const from = await open('pl-PL');
  await from.goto(B + '/?lang=en&x=1#y');
  await from.waitForSelector('text=Sign in');
  assert.equal(from.url(), B + '/?x=1#y', 'the address is tidied up');
  await from.goto(B + '/');
  await from.waitForSelector('text=Sign in');
  await from.goto(B + '/?lang=%3Cb%3E');
  await from.waitForSelector('text=Sign in');
  await from.context().close();
  const g = await open('ja-JP');
  await g.goto(B + '/');
  await g.waitForSelector('text=Sign in');
  await choose(g, '.langpick .sel > button', 'es');
  await g.waitForSelector(`button:has-text("${T('es')['Sign in']}")`);
  await shot(g, 'login-es');
  ok('a stranger picks a language before signing in');
  assert.equal(
    (
      await fetch(B + '/api/lang', {
        method: 'POST',
        body: JSON.stringify({
          ...pattern,
          texts: { Settings: 'x' },
        }) /* small: the server hangs up on a stranger's large one before reading it */,
      })
    ).status,
    401,
  );
  assert.equal((await fetch(B + '/api/lang/it', { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(B + '/api/lang/xx')).status, 404);
  ok('only an administrator adds and deletes languages');
  assert.deepEqual(errs, []);
  console.log('LANGUAGES OK');
} catch (e) {
  console.error(e);
  console.error(log.replace(/setup#\S+/g, 'setup#…').slice(-1500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
