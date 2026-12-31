// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What a crowd sees, and who leads. More people than anybody can follow: cursors go away, edits still reach everybody, and everything comes back when the crowd leaves. */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { chromium, type Page } from 'playwright';
import { elsMap, putEl } from '../src/shared/ops';
import { LIVE, liveMessage, readLive } from '../src/shared/live';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbw-'));
let log = '';
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const ok = (s: string) => console.log('  ok  ' + s);
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
srv.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
const req = async (p: string, b?: any, ck = '', m = 'POST') => {
  const r = await fetch(B + '/api' + p, {
    method: m,
    headers: { 'content-type': 'application/json', cookie: ck },
    body: b === undefined ? undefined : JSON.stringify(b),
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
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await sleep(50);
  }
  throw new Error('timeout: ' + what);
};
class Man {
  doc = new Y.Doc();
  crowd = false;
  frames = 0;
  clock = 0;
  ws!: WebSocket;
  lives = 0;
  constructor(
    public ck: string,
    public id: string,
  ) {
    this.doc.on('update', (u: Uint8Array, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeUpdate(e, u);
      this.ws.send(enc.toUint8Array(e));
    });
  }
  open() {
    return new Promise<void>((yes, no) => {
      const w = (this.ws = new WebSocket(`ws://localhost:${PORT}/ws/${this.id}`, { headers: { cookie: this.ck } }));
      w.binaryType = 'arraybuffer';
      w.on('error', no);
      w.on('open', () => {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        sync.writeSyncStep1(e, this.doc);
        w.send(enc.toUint8Array(e));
        yes();
      });
      w.on('message', (m: ArrayBuffer) => {
        this.frames++;
        const d = dec.createDecoder(new Uint8Array(m)),
          k = dec.readVarUint(d);
        if (k === 0) {
          const e = enc.createEncoder();
          enc.writeVarUint(e, 0);
          sync.readSyncMessage(d, e, this.doc, this);
          if (enc.length(e) > 1) w.send(enc.toUint8Array(e));
        } else if (k === LIVE) {
          for (let n = dec.readVarUint(d); n > 0; n--) if (readLive(d)[1].x !== undefined) this.lives++;
        } else if (k === 9) {
          const j = JSON.parse(dec.readVarString(d));
          if (typeof j.crowd === 'boolean') this.crowd = j.crowd;
        }
      });
    });
  }
  say(l: any) {
    this.ws.send(liveMessage([[this.doc.clientID, l]]));
  }
  here(o: any) {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, this.doc.clientID);
    enc.writeVarUint(s, ++this.clock);
    enc.writeVarString(s, JSON.stringify(o && { name: 'x', color: '#157A6E', ...o }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    this.ws.send(enc.toUint8Array(e));
  }
}
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
try {
  await req('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' });
  const own = (await req('/login', { email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
  const id = (await req('/boards', { title: 'Tłum' }, own)).b.id;
  await req(`/boards/${id}/links`, { role: 'edit', on: true }, own);
  const key = (await req(`/boards/${id}/share`, undefined, own, 'GET')).b.links.find(
    (l: any) => l.role === 'edit',
  ).token;
  const man = async (i: number) => {
    const m = new Man((await req(`/boards/${id}/enter`, { key, name: 'Osoba ' + i })).ck, id);
    await m.open();
    return m;
  };
  const c = await br.newContext({ locale: 'pl-PL', viewport: { width: 1360, height: 860 } });
  await c.addCookies(own.split('; ').map((x) => ({ name: x.split('=')[0], value: x.split('=')[1], url: B })));
  const p: Page = await c.newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/b/${id}#debug`);
  const st = (s: string) =>
    p.evaluate((q) => (0, eval)(`(() => { const E = window.engine; return ${q}; })()`), s) as Promise<any>;
  await until(() => st('!!E?.ready'), 'ready');
  const spot = { cursor: await st('({ x: E.view().x + 300, y: E.view().y + 200 })') };
  // a tab that is closing says goodbye and may still say one more thing about itself; a tab after a break in the network comes back as itself
  const back = await man(900),
    seen = () => st(`E.peers().some((q) => q.id === ${back.doc.clientID})`);
  back.here(spot);
  await until(seen, 'somebody came');
  back.here(null);
  await until(async () => !(await seen()), 'and said goodbye');
  back.here(spot);
  await until(seen, 'and spoke once more');
  back.ws.close();
  await until(async () => !(await seen()), 'a closed tab leaves nobody behind');
  await back.open();
  back.here(spot);
  await until(seen, 'back after a break');
  back.say({ x: 77, y: 78 });
  await until(() => st(`E.net.live.get(${back.doc.clientID})?.x === 77`), 'the cursor of somebody who came back moves');
  back.ws.close();
  await until(async () => !(await seen()), 'gone again');
  ok('who closes the board is gone at once, and who comes back after a break is seen moving');
  const l: Man[] = [];
  for (let i = 0; i < 20; i++) l.push(await man(i));
  l[0].here(spot);
  await p.waitForSelector('.cur');
  ok('twenty people: cursors are seen');
  assert.equal(await st('E.net.still'), true);
  putEl(l[0].doc, {
    id: 'big',
    t: 'sticky',
    x: spot.cursor.x,
    y: spot.cursor.y,
    w: 180,
    h: 180,
    z: 1,
    text: 'Plan',
    color: 'yellow',
  } as any);
  await until(() => st("E.els.has('big')"), 'a note');
  const x0 = await st("E.els.get('big').x");
  l[0].here({ ...spot, mv: ['big'] });
  l[0].say({ x: 10, y: 10, d: [400, 0] });
  await p.waitForSelector('.held:has-text("Osoba 0 edytuje")');
  await sleep(200);
  assert.equal(await st("E.els.get('big').x"), x0);
  assert.equal(await st('E.pulls.size'), 0);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/moving.png' });
  await st("E.remove(['big'])");
  assert.ok(await st("E.els.has('big')"));
  l[0].here(spot);
  await until(async () => (await p.locator('.held').count()) === 0, 'let go');
  await st("E.remove(['big'])");
  await until(() => !elsMap(l[0].doc).has('big'), 'free again');
  ok('more than twenty people: a drag is not shown on its way, only who is editing what, and nobody else can take it');
  while (l.length < 60) l.push(await man(l.length));
  await until(() => st('E.net.crowd'), 'the board knows it is a crowd');
  assert.ok(l.every((m) => m.crowd));
  await until(async () => (await p.locator('.cur').count()) === 0, 'cursors gone');
  l[1].here(spot);
  l.forEach((m) => (m.lives = 0));
  await p.mouse.move(500, 400);
  await p.mouse.move(520, 410);
  await sleep(500);
  assert.equal(await p.locator('.cur').count(), 0);
  assert.equal(await st('E.net.aware.getLocalState().cursor'), undefined);
  assert.equal(l[3].lives, 0, 'no cursor on the light channel either');
  l[2].here({ ...spot, lead: 1 });
  await sleep(500);
  assert.equal(await p.locator('.cur').count(), 0, 'somebody who only edits does not lead, whatever they say');
  const two = await st("E.peers().find((q) => q.name === 'Osoba 2').uid"),
    host = (on: boolean) =>
      p.evaluate(
        async ([u, b]) =>
          (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b })).status,
        [`/api/boards/${id}/host`, JSON.stringify({ id: two, on })] as const,
      );
  assert.equal(await host(true), 200);
  await sleep(300);
  l[2].here({ ...spot, lead: 2 });
  await p.waitForSelector('.cur');
  assert.equal(await p.locator('.cur').count(), 1);
  assert.equal(await host(false), 200);
  await until(async () => (await p.locator('.cur').count()) === 0, 'and no longer when co-hosting is taken away');
  ok('sixty people: cursors are neither sent nor shown, only the one of the person who leads');
  l.slice(3, 9).forEach((m) => m.here(spot));
  await sleep(700);
  for (const w of [390, 1300]) {
    await p.setViewportSize({ width: w, height: 800 });
    await p.waitForTimeout(300);
    const c = await p
      .locator('.top .people .av')
      .evaluateAll((l) => l.filter((x) => (x as HTMLElement).offsetWidth > 0).map((x) => x.textContent));
    assert.equal(c.length, 4);
    assert.match(c[3]!, /^\+\d+$/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } /* three people and how many more */
  await p.click('.top .people');
  await p.waitForSelector('text=kursory są ukryte');
  await p.keyboard.press('Escape');
  l.forEach((m) => (m.frames = 0));
  const t = Date.now();
  for (let k = 0; k < 10; k++) {
    l.forEach((m, i) => {
      if (k === 0)
        putEl(m.doc, {
          id: 'n' + i,
          t: 'sticky',
          x: i * 200,
          y: 0,
          w: 180,
          h: 180,
          z: i,
          text: '',
          color: 'yellow',
        } as any);
      else
        elsMap(m.doc)
          .get('n' + i)!
          .set('text', 'litery'.slice(0, k % 6) + i);
    });
    await sleep(60);
  }
  const all = (d: Y.Doc) =>
    JSON.stringify([...elsMap(d)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, v.get('text')]));
  await until(
    () => l.every((m) => all(m.doc) === all(l[0].doc) && elsMap(m.doc).size === 60),
    'the same board for all',
  );
  await until(() => st("E.order.filter((e) => e.t === 'sticky').length === 60"), 'in the browser too');
  const s = (Date.now() - t) / 1000;
  assert.ok(l[5].frames < s * 8 + 5, `${l[5].frames} messages in ${s} s`);
  ok(`sixty people write at once: everybody has the same board, ${l[5].frames} messages each instead of about 600`);
  await st('E.fitAll(false)');
  await st("(window.__g = 0, E.on(['els'], () => { window.__g = Math.max(window.__g, E.glides.size); }), 1)");
  elsMap(l[3].doc).get('n3')!.set('y', 300);
  await until(() => st("E.els.get('n3').y === 300 && E.glides.size === 0"), 'the note arrives');
  assert.equal(await st('window.__g'), 1, 'it travels the last bit');
  assert.equal(await st('E.pulls.size'), 0);
  l[4].doc.transact(() => {
    for (let i = 0; i < 40; i++)
      elsMap(l[4].doc)
        .get('n' + i)!
        .set('y', 500);
  });
  await until(() => st("E.els.get('n39').y === 500 && E.glides.size === 0"), 'forty notes arrive');
  assert.ok((await st('window.__g')) <= 12, 'many at once do not travel');
  ok('in a crowd a moved note is not shown on its way: it arrives in one step and travels the last bit');
  l.splice(5).forEach((m) => m.ws.terminate());
  await until(async () => !(await st('E.net.crowd')), 'no crowd any more');
  l[0].here(spot);
  await until(async () => (await p.locator('.cur').count()) >= 1, 'cursors are back');
  await p.mouse.move(520, 420);
  await p.mouse.move(540, 430);
  await until(() => l[0].lives > 0, 'and sent again');
  ok('when the crowd leaves, cursors come back');
  await st(
    `E.cont(() => E.doc.getMap('meta').set('wheel', { on: true, names: Array.from({ length: 200 }, (_, i) => 'Osoba ' + i) }))`,
  );
  await p.waitForSelector('.wheelbox .disc');
  assert.equal(await st('E.meta.wheel.names.length'), 200, 'nobody is left out');
  assert.equal(await p.locator('.disc text').count(), 0);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/wheel200.png' });
  ok('the wheel takes two hundred people, without names nobody could read');
  // who leads: the person who started and the owner; when the first one has gone, any editor, so nobody gets stuck
  await st("E.cont(() => E.doc.getMap('meta').delete('wheel'))");
  const c2 = await br.newContext({ locale: 'pl-PL', viewport: { width: 1200, height: 800 } }),
    g = await c2.newPage();
  g.on('pageerror', (e) => errs.push(e.message));
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.waitForSelector('.joins');
  assert.equal(await g.textContent('.joins'), 'Tłum');
  if (process.env.SHOTS) await g.screenshot({ path: process.env.SHOTS + '/join.png' });
  assert.equal(
    (
      await fetch(`${B}/api/boards/${id}/peek`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"key":"zly"}',
      })
    ).status,
    403,
  );
  await g.fill('.gate form input', 'Ola');
  await g.click('.gate form .btn');
  await g.waitForSelector('.top');
  ok('the page for joining says which board it is, only to somebody with the link');
  const code = async (ck: string, u: string, b: any = {}) =>
    (
      await fetch(`${B}/api/boards/${id}${u}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ck },
        body: JSON.stringify(b),
      })
    ).status;
  putEl(l[1].doc, { id: 'txt', t: 'text', x: 0, y: 400, w: 200, h: 60, z: 1, text: 'Instrukcja' } as any);
  await until(() => st("E.els.has('txt')"), 'a text');
  assert.equal(
    await code(l[0].ck, '/vote/start', { per: 2, notes: true }),
    403,
    'somebody who only edits does not start a vote',
  );
  assert.equal(await code(own, '/vote/start', { per: 2, notes: true }), 200);
  await g.waitForSelector('.vbar');
  assert.equal(await g.locator('.btn:has-text("Zakończ głosowanie")').count(), 0);
  if (process.env.SHOTS) await g.screenshot({ path: process.env.SHOTS + '/vote-other.png' });
  assert.equal(await code(l[1].ck, '/vote/stop'), 403);
  assert.equal(await code(l[1].ck, '/vote', { el: 'n1', n: 1 }), 200);
  assert.notEqual(await code(l[1].ck, '/vote', { el: 'txt', n: 1 }), 200, 'only notes');
  await until(
    async () => (await p.locator('.vbar .btn:has-text("Zakończ głosowanie")').count()) === 1,
    'the owner can always end it',
  );
  l[0].ws.terminate();
  await sleep(300);
  assert.equal(
    await g.locator('.vbar .btn:has-text("Zakończ głosowanie")').count(),
    0,
    'also not when somebody has gone',
  );
  await p.click('.vbar .btn:has-text("Zakończ głosowanie")');
  await until(() => st('E.meta.vote.on === false'), 'ended by the owner');
  await p.waitForSelector('.panel');
  await p.click('.panel header [aria-label="Zamknij"]');
  /* whoever ended the vote gets its results */ ok(
    'a vote is about notes; it is started and ended by those who lead the board, never by somebody who only edits',
  );
  await st(
    "(E.planSet({ steps: [{ id: 'krok1', title: 'Pierwszy', min: 0, act: 'talk' }, { id: 'krok2', title: 'Drugi', min: 0, act: 'talk' }] }), 1)",
  );
  await until(() => st('E.meta.plan?.steps.length === 2'), 'a plan');
  await st('E.planGo(0)');
  await p.waitForSelector('.stepbar .next');
  await g.waitForSelector('.stepbar:has-text("Pierwszy")');
  assert.equal(await g.locator('.stepbar .next').count(), 0);
  await p.click('.stepbar .next');
  await g.waitForSelector('.stepbar:has-text("Drugi")');
  await st('E.planGo(null)');
  ok('only the person who leads the workshop has "Next"');
  // one link for everybody, and still a way to keep one person out
  const share = async () => (await p.evaluate(async (u) => (await fetch(u)).json(), `/api/boards/${id}/share`)) as any,
    shot = (q: typeof p, n: string) =>
      process.env.SHOTS ? q.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null;
  const enter = (name: string, ck = '') => req(`/boards/${id}/enter`, { key, name }, ck),
    door = async (ck: string) =>
      ((await (await fetch(`${B}/api/boards/${id}/door`, { headers: { cookie: ck } })).json()) as any).state;
  const ola = (await share()).guests.find((x: any) => x.name === 'Ola');
  assert.ok(ola?.here, 'the host sees who came in with the link');
  assert.equal(await code(l[1].ck, '/out', { id: ola.id }), 403, 'only the host');
  assert.equal(await code(l[1].ck, '/admit', { id: '*' }), 403);
  assert.equal(await code(l[1].ck, '/door', { on: false }), 403);
  await p.click('.top .people');
  await shot(p, 'people');
  await p.click('[aria-label="Wyproś: Ola"]');
  await p.waitForSelector('text=Wyprosić: Ola?');
  await shot(p, 'out');
  await p.click('.btn:has-text("Wyproś")');
  await g.waitForSelector('.cover:has-text("Nie masz już dostępu")');
  await g.goto(`${B}/b/${id}#k=${key}`);
  await g.reload();
  await g.waitForSelector('text=zamknęła Ci dostęp');
  await shot(g, 'out-guest');
  assert.equal((await share()).links.find((x: any) => x.role === 'edit').token, key, 'the link stays the same');
  assert.equal(l[1].ws.readyState, 1, 'the others stay');
  assert.equal((await fetch(`${B}/api/boards/${id}`, { headers: { cookie: l[1].ck } })).status, 200);
  assert.equal(
    (await enter('Osoba 1', l[1].ck)).b.wait,
    false,
    'somebody who lost the connection comes back with the same link, no waiting',
  );
  assert.equal(await door(l[1].ck), 'in');
  ok('the host shows one person out: the link stays the same, the others stay and come back with it');
  const c3 = await br.newContext({ locale: 'pl-PL', viewport: { width: 1200, height: 800 } }),
    h = await c3.newPage();
  await h.goto(`${B}/b/${id}#k=${key}`);
  await h.fill('.gate form input', ' ola');
  await h.click('.gate form .btn');
  await h.waitForSelector('text=Zaraz wejdziesz');
  await p.waitForSelector('.door:has-text("Takie imię ma ktoś wyproszony")');
  assert.equal(
    await h.evaluate(async (u) => (await fetch(u)).status, `/api/boards/${id}`),
    403,
    'nothing of the board before the host agrees',
  );
  const w = await enter('Nowa osoba');
  assert.equal(w.b.wait, true);
  assert.equal(await door(w.ck), 'wait');
  await p.waitForSelector('.door:has-text("Nowa osoba")');
  await shot(p, 'door');
  await shot(h, 'wait');
  await p.click('.door .lk');
  await until(async () => (await door(w.ck)) === 'in', 'let in');
  assert.ok(
    await h.locator('text=Zaraz wejdziesz').count(),
    'letting everybody in leaves out the name of somebody shown out',
  );
  await p.click('[aria-label="Nie wpuszczaj:  ola"], [aria-label="Nie wpuszczaj: ola"]');
  await h.waitForSelector('text=zamknęła Ci dostęp');
  await c3.close();
  ok('new people wait at the door; the host lets them in or not, and sees a name of somebody shown out');
  await p.keyboard.press('Escape');
  await p.click('.top button:has-text("Udostępnij")');
  await p.waitForSelector('text=Wyproszeni');
  await p.locator('text=Wyproszeni').scrollIntoViewIfNeeded();
  await shot(p, 'share');
  await p.locator('li:has-text("Ola") button:has-text("Odblokuj")').last().click();
  await p.waitForSelector('text=Ola może wrócić');
  await p.click('label:has-text("Poczekalnia") input');
  await until(async () => !(await share()).door, 'door open');
  await p.keyboard.press('Escape');
  await g.click('text=Spróbuj ponownie');
  await g.waitForSelector('.top');
  ok('the block can be lifted: the person comes back with the link they have');
  await p.click('.top [aria-label="Warsztat"]');
  await p.click('.mi:has-text("Głosowanie i wyniki")');
  await p.waitForSelector('.vstart');
  assert.ok(await p.isVisible('.vstart .seg button.on:has-text("Karteczki")'), 'notes are the default');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/vote-start.png' });
  assert.deepEqual(errs, []);
  assert.equal(log, '');
  l.forEach((m) => m.ws.terminate());
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, log.slice(-600));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  setTimeout(() => process.exit(), 200);
}
