// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A board that lives for years, and a backup put back while people still have the board open. */
import { chromium } from 'playwright';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbl-')),
  file = path.join(data, 'board.db');
const env = { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' };
let srv: ChildProcess;
let log = '';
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
const start = async (program = 'dist/server.mjs') => {
  srv = spawn(process.execPath, ['--no-warnings', program], { env });
  srv.stderr!.on('data', (d) => (log += d));
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
};
const stop = () =>
  new Promise((r) => {
    srv.on('exit', r);
    srv.kill();
  });
const db = <T>(f: (d: DatabaseSync) => T) => {
  const d = new DatabaseSync(file);
  try {
    return f(d);
  } finally {
    d.close();
  }
};
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  await start();
  const p = await (await br.newContext({ locale: 'pl-PL' })).newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/setup#t');
  await p.fill('input[autocomplete=name]', 'Ala');
  await p.fill('input[type=email]', 'a@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.sheets article');
  const id = await p.evaluate(
    async () =>
      (
        await (
          await fetch('/api/boards', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{"title":"Stara","template":"kano"}',
          })
        ).json()
      ).id,
  );
  const E = (f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => E('E.ready'), 'board');
  await p.evaluate(
    async (i) =>
      fetch(`/api/boards/${i}/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"text":"Zostaje","x":0,"y":0}',
      }),
    id,
  );
  await until(() => E('E.threads.length === 1'), 'comment');
  await p.waitForTimeout(900);
  const print =
    'JSON.stringify([...E.els].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, Object.entries(v).sort()]))';
  await stop();
  // the server is down, the person goes on working: a new note and a new text. Meanwhile the board gets a fresh, slim copy
  await until(() => E('E.net.status === "wait"'), 'the tab sees it is alone');
  const some = await E("E.order.find((e) => e.t === 'sticky').id");
  await E(
    `(E.add([E.make('sticky', { text: 'Bez sieci', x: 7000, y: 0 })]), E.patch([${JSON.stringify(some)}], { text: 'Pisane bez sieci' }), 1)`,
  );
  const mine = await E("E.order.find((e) => e.text === 'Bez sieci').id");
  const [before, after] = db((d) => {
    const row = d.prepare('SELECT doc FROM boards WHERE id=?').get(id) as any;
    const docs = [0, 1, 2, 3].map(() => {
      const x = new Y.Doc();
      Y.applyUpdate(x, new Uint8Array(row.doc));
      return x;
    });
    const all = docs[0];
    docs.slice(1).forEach((x) => {
      x.on('update', (u: Uint8Array) => Y.applyUpdate(all, u));
    });
    const ids = [...all.getMap('els').keys()];
    for (let i = 0; i < 60000; i++) {
      const x = docs[1 + (i % 3)];
      (x.getMap('els').get(ids[(i * 7) % ids.length]) as Y.Map<any>)?.set('x', i % 900);
    }
    const u = Y.encodeStateAsUpdate(all);
    d.prepare('UPDATE boards SET doc=?, updated=? WHERE id=?').run(u, Date.now() - 3 * 864e5, id);
    return [u.length, ids.length];
  });
  const want = db((d) => {
    const x = new Y.Doc();
    Y.applyUpdate(x, new Uint8Array((d.prepare('SELECT doc FROM boards WHERE id=?').get(id) as any).doc));
    return JSON.stringify(
      [...Object.entries(x.getMap('els').toJSON()).map(([k, v]: any) => [k, v.x]), [mine, 7000]].sort(),
    );
  });
  await start();
  const now = db((d) => d.prepare('SELECT length(doc) n, epoch FROM boards WHERE id=?').get(id)) as any;
  assert.equal(now.epoch, 1, `${before} ${now.n}`);
  assert.ok(now.n < before / 8, `${before} -> ${now.n}`);
  await until(
    () => E(`E?.ready && JSON.stringify([...E.els].map(([k, v]) => [k, v.x]).sort()) === ${JSON.stringify(want)}`),
    'the open tab starts over with the slim copy',
  );
  assert.equal(await E('E.els.size'), after + 1);
  await until(() => E('E.threads.length === 1 && E.threads[0].msgs[0].text === "Zostaje"'), 'comments kept');
  ok(`a worn board shrinks from ${(before / 1024).toFixed(0)} to ${(now.n / 1024).toFixed(0)} KB, nothing is lost`);
  assert.equal(await E(`E.els.get(${JSON.stringify(some)}).text`), 'Pisane bez sieci');
  assert.equal(await E("E.order.filter((e) => e.text === 'Bez sieci').length"), 1);
  assert.equal(await p.locator('.toast').count(), 0, 'nothing to warn about');
  await p.reload();
  await until(() => E('E?.ready'), 'again');
  assert.equal(await E("E.order.filter((e) => e.text === 'Bez sieci').length"), 1);
  ok('what the person did while the server was away is on the fresh copy, once');
  // the backup below is a copy of one file, so everything written so far has to be in that file first
  await p.waitForTimeout(900);
  const kept = await E(print);
  await stop();
  db((d) => d.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
  copyFileSync(file, file + '.copy');
  await start();
  await until(() => E('E.net.status === "on"'), 'online again');
  await E("E.add([E.make('sticky', { text: 'Po kopii', x: 5000, y: 0 })])");
  await p.waitForTimeout(1100);
  await stop();
  for (const s of ['', '-wal', '-shm']) rmSync(file + s, { force: true });
  copyFileSync(file + '.copy', file);
  execFileSync(process.execPath, ['--no-warnings', 'dist/server.mjs', 'after-restore'], { env });
  await start();
  await until(
    async () => (await E('E?.ready && !E.order.some((e) => e.text === "Po kopii")')) && (await E(print)) === kept,
    'the restored board wins',
  );
  await p.waitForSelector('text=Tablica została odświeżona na serwerze');
  await p.waitForTimeout(1200);
  assert.equal(await E(print), kept);
  ok('an open tab does not undo a restored backup, and the person is told that the last changes may be gone');

  // ---- the program is updated while a page is open. "The next version" is this very server with a higher number for the live connection
  const shape = () => db((d) => (d.prepare('PRAGMA user_version').get() as any).user_version as number);
  const built = readFileSync('dist/server.mjs', 'utf8');
  assert.equal(
    shape(),
    +/var SHAPE = (\d+);/.exec(built)![1],
    'a database from before the number gets it at the start',
  );
  const next = built.replace(/var PROTO = \d+;/, 'var PROTO = 99;');
  assert.notEqual(next, built);
  writeFileSync('dist/server-next.mjs', next);
  const dialogs: string[] = [];
  p.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await until(() => E('E.net.status === "on"'), 'online');
  assert.equal(
    await p.locator('text=Program na serwerze został zmieniony').count(),
    0,
    'the same version: nothing is said',
  );
  await stop();
  await until(() => E('E.net.status === "wait"'), 'alone again');
  await E("E.add([E.make('sticky', { text: 'Przed odświeżeniem', x: 9000, y: 0 })])");
  await start('dist/server-next.mjs');
  await p.waitForSelector('text=Program na serwerze został zmieniony');
  // somebody is in the middle of a word: it is put down and sent before the page loads again
  await E("(E.edit(E.order.find((e) => e.text === 'Przed odświeżeniem').id), 1)");
  await p.waitForSelector('[contenteditable]');
  await p.keyboard.press('End');
  await p.keyboard.type(' i w pół słowa');
  await p.click('.draft button:has-text("Odśwież")');
  await p.waitForLoadState('load');
  await until(() => E('E?.ready'), 'the page came back');
  assert.equal(
    await E('E.order.filter((e) => /^Przed odświeżeniem i w pół słowa$/.test(e.text)).length'),
    1,
    'what was written offline and what was being typed are both there',
  );
  assert.deepEqual(dialogs, [], 'no window of the browser');
  ok('a page left open over an update says in plain words that it should be refreshed, and loses nothing on the way');

  // ---- the data of a newer version is left alone
  await stop();
  db((d) => d.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA user_version=' + (shape() + 1)));
  const rows = () => db((d) => JSON.stringify(d.prepare('SELECT id, length(doc) n, updated, epoch FROM boards').all()));
  const was = rows();
  const refused = spawnSync(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(refused.status, 78, refused.stderr.slice(0, 300));
  assert.match(refused.stderr, /written by a newer version of Handy Board[\s\S]*Nothing was changed/);
  assert.equal(rows(), was);
  db((d) => d.exec('PRAGMA user_version=0'));
  await start();
  assert.equal(shape(), +/var SHAPE = (\d+);/.exec(built)![1]);
  ok('data written by a newer version is refused with a plain message and not touched; older data gets its number');
  assert.deepEqual(errs, []);
  assert.ok(!/uncaught|TypeError/.test(log), log.slice(0, 500));
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', (e as Error).stack?.slice(0, 1200), log.slice(-500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv!?.kill();
  rmSync('dist/server-next.mjs', { force: true });
  setTimeout(() => process.exit(), 300);
}
