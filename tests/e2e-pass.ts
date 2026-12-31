// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The password for the links of a board: the owner sets, changes and removes it; somebody new has to type it, somebody known does not; it cannot be guessed at speed, and nobody else learns it or sets it. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  PW = 'dlugie-haslo-1',
  dir = mkdtempSync(path.join(tmpdir(), 'kbps-'));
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
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const page = async (phone = false) => {
  const p = await (
    await br.newContext({
      locale: 'pl-PL',
      viewport: phone ? { width: 390, height: 780 } : { width: 1200, height: 900 },
    })
  ).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  return p;
};
const post = async (u: string, b: any, ck = '') => {
  const r = await fetch(B + '/api' + u, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ck },
    body: JSON.stringify(b),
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
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const own = (await post('/setup', { token: 'setup-token', name: 'Ola', email: 'ola@example.com', password: PW })).ck;
  assert.ok(own);
  const id = (await post('/boards', { title: 'Tajny plan' }, own)).j.id;
  await post(`/boards/${id}/links`, { role: 'edit', on: true }, own);
  const share = async (ck: string) =>
    (await fetch(`${B}/api/boards/${id}/share`, { headers: { cookie: ck } })).json() as any;
  const key = (await share(own)).links[0].token;
  const enter = (name: string, password?: string, ck = '') =>
    post(`/boards/${id}/enter`, { key, name, ...(password === undefined ? {} : { password }) }, ck);
  const old = await enter('Stary gość');
  assert.equal(old.s, 200);

  // the owner sets it in the window
  const p = await page();
  await p
    .context()
    .addCookies(
      own.split('; ').map((x) => ({ name: x.slice(0, x.indexOf('=')), value: x.slice(x.indexOf('=') + 1), url: B })),
    );
  await p.goto(`${B}/b/${id}`);
  await p.click('button.share');
  await p.click('label:has-text("Hasło do linków")');
  await p.fill('.lpass input', 'abc');
  assert.ok(await p.isDisabled('.lpass .btn'), 'too short');
  await p.fill('.lpass input', ' Zielony Smok ');
  await shot(p, '1-set');
  await p.click('.lpass .btn');
  await p.waitForSelector('.lpass', { state: 'detached' });
  await p.waitForSelector('dialog .ok:has-text("Hasło ustawione")');
  await p.waitForSelector('dialog p:has-text("podaje imię i hasło")');
  assert.equal((await share(own)).pass, true);
  assert.ok(await p.isChecked('label:has-text("Hasło do linków") input'));
  await shot(p, '2-on');
  ok('the owner sets a password in the sharing window');
  const kept = new DatabaseSync(path.join(dir, 'board.db'), { readOnly: true })
    .prepare('SELECT pass FROM boards WHERE id=?')
    .get(id) as any;
  assert.ok(kept.pass && !kept.pass.includes('Smok'));
  assert.ok(!JSON.stringify(await share(own)).includes(kept.pass));
  ok('the server keeps a hash and tells nobody');

  // somebody new
  assert.deepEqual(
    (await post(`/boards/${id}/peek`, { key })).j,
    { title: '', pass: true },
    'not even the name of the board',
  );
  for (const [w, e] of [
    [undefined, 'link_pass'],
    ['', 'link_pass'],
    ['zielony smok', 'bad_link_pass'],
    ['x', 'bad_link_pass'],
  ] as const) {
    const r = await enter('Nowa', w);
    assert.equal(r.s, 403);
    assert.equal(r.j.error, e);
    assert.equal(r.ck, '', 'no way in');
  }
  const g = await page(true);
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.fill('.gate form label:nth-of-type(1) input', 'Nowa');
  await g.waitForSelector('.gate input[type=password]');
  assert.ok(!(await g.innerText('.gate')).includes('Tajny plan'));
  await shot(g, '3-ask');
  await g.fill('.gate input[type=password]', 'zle haslo');
  await g.click('.gate form .btn');
  await g.waitForSelector('.gate .err:has-text("nie pasuje")');
  await shot(g, '4-wrong');
  await g.fill('.gate input[type=password]', 'Zielony Smok');
  await g.click('.gate form .btn');
  await g.waitForSelector('[aria-label="Menu tablicy"]');
  await g.reload();
  await g.waitForSelector('[aria-label="Menu tablicy"]');
  await g.goto(`${B}/?`);
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.waitForSelector('[aria-label="Menu tablicy"]');
  ok('somebody new types it once; the wrong one is refused in plain words');

  // somebody known, and people without the right to set it
  assert.equal((await enter('Stary gość', undefined, old.ck)).s, 200);
  assert.equal((await fetch(`${B}/api/boards/${id}`, { headers: { cookie: old.ck } })).status, 200);
  assert.equal((await enter('Ola', undefined, own)).s, 200);
  ok('whoever was on the board before, and people who have it, are not asked');
  assert.equal((await post(`/boards/${id}/pass`, { password: null }, old.ck)).s, 403);
  assert.equal((await post(`/boards/${id}/pass`, { password: null })).s, 401);
  assert.equal((await share(old.ck)).pass, false, 'an editor is not told');
  for (const w of ['abc', '    ', 'x'.repeat(101), 5])
    assert.equal((await post(`/boards/${id}/pass`, { password: w }, own)).s, 400);
  ok('only the owner sets it');

  // changed, together with the waiting room, and taken away
  await p.click('.lrow:has-text("Hasło do linków") .btn:has-text("Zmień")');
  await p.fill('.lpass input', 'nowe-haslo');
  await p.click('.lpass .btn:has-text("Ustaw")');
  await p.waitForSelector('.lpass', { state: 'detached' });
  assert.equal((await enter('Ktoś', 'Zielony Smok')).j.error, 'bad_link_pass');
  await post(`/boards/${id}/door`, { on: true }, own);
  assert.equal((await enter('Ktoś', 'zle')).s, 403);
  assert.deepEqual(
    (await enter('Ktoś', 'nowe-haslo')).j,
    { ok: true, wait: true },
    'the password first, then the waiting room',
  );
  await post(`/boards/${id}/door`, { on: false }, own);
  ok('after a change the old one does not work; it goes together with the waiting room');

  // guessing at speed, many at once; the right one does not use up tries
  for (let i = 0; i < 70; i++) if (i % 10 === 0) assert.equal((await enter('Dobra ' + i, 'nowe-haslo')).s, 200);
  const many = await Promise.all(Array.from({ length: 90 }, (_, i) => enter('Zgaduje', 'proba' + i)));
  const slow = many.filter((r) => r.s === 429).length;
  assert.ok(slow >= 30, 'refused: ' + slow);
  assert.equal((await enter('Zgaduje', 'nowe-haslo')).s, 429);
  assert.equal((await enter('Stary gość', undefined, old.ck)).s, 200, 'known people are not touched');
  ok('guessing is stopped, also with many tries at once');
  await p.click('label:has-text("Hasło do linków")');
  await p.waitForFunction(async (u) => !(await (await fetch(u)).json()).pass, `/api/boards/${id}/share`);
  assert.equal((await enter('Bez hasła')).s, 200);
  assert.equal((await post(`/boards/${id}/peek`, { key })).j.title, 'Tajny plan');
  ok('without the password the link works as before');
  assert.deepEqual(errs, []);
  assert.ok(!/error/i.test(log), log);
  console.log('\nThe password for links works.');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
