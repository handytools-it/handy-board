// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A gesture is shown at once and written down once: other people watch it through the light channel, the document gets only the result. */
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
import { elsMap, readEl } from '../src/shared/ops';
import { LIVE, liveMessage, readLive } from '../src/shared/live';
import type { Live } from '../src/shared/valid';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbl-'));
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
/** A program on the wire. `old` talks like a tab opened before this version: no light channel, the cursor in presence, every step of a move written to the document. */
class Man {
  doc = new Y.Doc();
  ups = 0;
  clock = 0;
  ws!: WebSocket;
  lives = new Map<number, Live>();
  peers = new Map<number, any>();
  told = new Map<number, number>();
  constructor(
    public ck: string,
    public id: string,
    public old = false,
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
      const w = (this.ws = new WebSocket(`ws://localhost:${PORT}/ws/${this.id}${this.old ? '' : '?v=2'}`, {
        headers: { cookie: this.ck },
      }));
      w.binaryType = 'arraybuffer';
      w.on('error', no);
      w.on('open', () => {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        sync.writeSyncStep1(e, this.doc);
        w.send(enc.toUint8Array(e));
        yes();
      });
      const take = (m: Uint8Array) => {
        const d = dec.createDecoder(m),
          k = dec.readVarUint(d);
        if (k === 4) {
          for (let n = dec.readVarUint(d); n > 0; n--) take(dec.readVarUint8Array(d));
        } else if (k === 0) {
          const e = enc.createEncoder();
          enc.writeVarUint(e, 0);
          if (sync.readSyncMessage(d, e, this.doc, this) === 2) this.ups++;
          if (enc.length(e) > 1) w.send(enc.toUint8Array(e));
        } else if (k === 1) {
          const a = dec.createDecoder(dec.readVarUint8Array(d));
          for (let n = dec.readVarUint(a); n > 0; n--) {
            const i = dec.readVarUint(a);
            dec.readVarUint(a);
            this.peers.set(i, JSON.parse(dec.readVarString(a)));
            this.told.set(i, (this.told.get(i) ?? 0) + 1);
          }
        } else if (k === LIVE) {
          for (let n = dec.readVarUint(d); n > 0; n--) {
            const [i, l] = readLive(d);
            this.lives.set(i, l);
          }
        }
      };
      w.on('message', (m: ArrayBuffer) => take(new Uint8Array(m)));
    });
  }
  here(o: any) {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, this.doc.clientID);
    enc.writeVarUint(s, ++this.clock);
    enc.writeVarString(s, JSON.stringify({ name: 'x', color: '#157A6E', ...o }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    this.ws.send(enc.toUint8Array(e));
  }
  say(l: Live | any) {
    this.ws.send(liveMessage([[this.doc.clientID, l]]));
  }
  el(i: string) {
    const m = elsMap(this.doc).get(i);
    return m ? readEl(m, i) : null;
  }
  size() {
    return Y.encodeStateAsUpdate(this.doc).length;
  }
}
const note = (id: string, x: number, y: number, o: any = {}) => ({
  id,
  t: 'sticky',
  x,
  y,
  w: 180,
  h: 180,
  z: 1,
  text: id,
  color: 'yellow',
  ...o,
});
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
try {
  await req('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' });
  const own = (await req('/login', { email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
  const els = [
    note('n1', 0, 0),
    note('n2', 300, 0),
    note('n3', 600, 0),
    note('n4', 0, 300),
    note('n5', 300, 300),
    { id: 'f1', t: 'frame', x: 0, y: 600, w: 500, h: 400, z: 0, text: 'Ramka' },
    note('k1', 60, 660, { z: 2 }),
    { id: 'l1', t: 'line', x: 0, y: 0, w: 0, h: 0, z: 3, from: { id: 'n1' }, to: { id: 'n2' } },
  ];
  const id = (await req('/boards', { title: 'Ruch', els }, own)).b.id;
  await req(`/boards/${id}/links`, { role: 'edit', on: true }, own);
  await req(`/boards/${id}/links`, { role: 'view', on: true }, own);
  const links = (await req(`/boards/${id}/share`, undefined, own, 'GET')).b.links;
  const key = (r: string) => links.find((l: any) => l.role === r).token;
  const guest = async (name: string, role = 'edit') => (await req(`/boards/${id}/enter`, { key: key(role), name })).ck;
  const errs: string[] = [];
  const page = async (ck: string) => {
    const c = await br.newContext({ locale: 'pl-PL', viewport: { width: 1360, height: 860 } });
    await c.addCookies(ck.split('; ').map((x) => ({ name: x.split('=')[0], value: x.split('=')[1], url: B })));
    const p = await c.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${B}/b/${id}#debug`);
    await until(() => st(p, '!!E?.ready'), 'ready');
    return p;
  };
  const st = (p: Page, s: string) =>
    p.evaluate((q) => (0, eval)(`(() => { const E = window.engine; return ${q}; })()`), s) as Promise<any>;
  const at = (p: Page, i: string, kx = 0.5, ky = 0.5) =>
    st(
      p,
      `(() => { const e = E.els.get('${i}'); const s = E.toScreen({ x: e.x + e.w * ${kx}, y: e.y + e.h * ${ky} }); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
    ) as Promise<{ x: number; y: number }>;
  const a = await page(own),
    b = await page(await guest('Ola'));
  const man = new Man(await guest('Program'), id);
  await man.open();
  await until(() => man.el('n1'), 'the program has the board');
  const xy = (p: Page, i: string) => st(p, `(() => { const e = E.els.get('${i}'); return e ? [e.x, e.y] : null; })()`);
  /** Presses on an element and drags it in steps, without letting go. */
  const drag = async (
    p: Page,
    i: string,
    dx: number,
    dy: number,
    o: { steps?: number; alt?: boolean; kx?: number; ky?: number } = {},
  ) => {
    const s = await at(p, i, o.kx, o.ky);
    if (o.alt) await p.keyboard.down('Alt');
    await p.mouse.move(s.x, s.y);
    await p.mouse.down();
    const n = o.steps ?? 10;
    for (let k = 1; k <= n; k++) {
      await p.mouse.move(s.x + (dx * k) / n, s.y + (dy * k) / n);
      await sleep(16);
    }
    if (o.alt) await p.keyboard.up('Alt');
  };
  const z = await st(a, 'E.cam.z');

  // ---- one move, one change
  const size0 = man.size(),
    ups0 = man.ups;
  const seen = new Set<number>();
  let watching = true;
  const look = (async () => {
    while (watching) {
      seen.add((await xy(b, 'n1'))[1]);
      await sleep(8);
    }
  })();
  const t0 = Date.now();
  await drag(a, 'n1', 0, -150, { steps: 40 });
  const took = Date.now() - t0;
  await until(async () => (await xy(b, 'n1'))[1] < -100 / z, 'the other person sees the note where it is held');
  watching = false;
  await look;
  assert.deepEqual([man.el('n1')!.x, man.el('n1')!.y], [0, 0]);
  assert.equal(man.ups, ups0, 'nothing is written while the note is held');
  assert.equal(await st(a, 'E.net.aware.getLocalState().mv.join()'), 'n1');
  await until(
    async () => String(await xy(b, 'n1')) === String(await xy(a, 'n1')),
    'both screens show the held note at the same place',
  );
  await a.mouse.up();
  await until(() => man.el('n1')!.y !== 0, 'the result is written');
  await sleep(200);
  assert.equal(man.ups, ups0 + 1, 'the whole move is one change');
  const grew = man.size() - size0;
  assert.ok(grew <= 60, `a move adds ${grew} bytes to the document`);
  assert.deepEqual(await xy(b, 'n1'), [man.el('n1')!.x, man.el('n1')!.y]);
  assert.deepEqual(await xy(a, 'n1'), await xy(b, 'n1'));
  assert.equal(await st(b, 'E.pulls.size'), 0);
  assert.equal(await st(a, 'E.net.aware.getLocalState().mv'), undefined);
  assert.ok(seen.size >= 8, `the other screen showed the note in ${seen.size} places`);
  ok(`a held note moves on the other screen (${seen.size} places in ${took} ms) and is written once, ${grew} bytes`);
  await st(a, 'E.step(false)');
  await until(async () => (await xy(b, 'n1'))[1] === 0, 'undo');
  assert.deepEqual(await xy(a, 'n1'), [0, 0]);
  await st(a, 'E.step(true)');
  await until(async () => (await xy(b, 'n1'))[1] !== 0, 'redo');
  await st(a, 'E.step(false)');
  await until(async () => (await xy(b, 'n1'))[1] === 0, 'undo again');
  ok('undo takes the whole move back in one step');

  // ---- calling it off
  let ups = man.ups;
  await drag(a, 'n1', 200, 100);
  await until(async () => (await xy(b, 'n1'))[0] > 0, 'seen');
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await until(async () => (await xy(b, 'n1'))[0] === 0, 'back on the other screen');
  assert.deepEqual(await xy(a, 'n1'), [0, 0]);
  await sleep(150);
  assert.equal(man.ups, ups);
  ok('Escape puts the note back and writes nothing');
  let count = await st(a, 'E.els.size');
  await drag(a, 'n1', 200, 100, { alt: true });
  assert.equal(await st(a, 'E.els.size'), count + 1);
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await until(async () => (await st(b, 'E.els.size')) === count, 'the copy is gone');
  assert.equal(await st(a, 'E.els.size'), count);
  assert.equal(await st(a, 'E.undo.canRedo()'), false);
  await drag(a, 'n1', 0, -200, { alt: true });
  await a.mouse.up();
  await until(async () => (await st(b, 'E.els.size')) === count + 1, 'the copy is there');
  const copy = await st(a, '[...E.sel][0]');
  assert.ok((await xy(b, copy))[1] < 0);
  await st(a, 'E.step(false)');
  await until(async () => (await st(b, 'E.els.size')) === count, 'undone');
  ok('a copy made by dragging goes away with Escape, and with one undo');
  ups = man.ups;
  await st(a, "E.select(['n1'])");
  const s1 = await at(a, 'n1');
  const T = (k: string, i: number, x: number, y: number) =>
    st(
      a,
      `E.${k}({ id: ${i}, x: ${x}, y: ${y}, button: 0, touch: true, pen: false, shift: false, alt: false, meta: false })`,
    );
  const cv = await st(
    a,
    '(() => { const r = document.querySelector("canvas").getBoundingClientRect(); return [r.left, r.top]; })()',
  );
  await T('down', 1, s1.x - cv[0], s1.y - cv[1]);
  await T('move', 1, s1.x - cv[0] + 90, s1.y - cv[1] + 40);
  assert.ok((await xy(a, 'n1'))[0] > 0);
  await T('down', 2, 500, 500);
  assert.deepEqual(await xy(a, 'n1'), [0, 0]);
  await T('up', 1, 0, 0);
  await T('up', 2, 0, 0);
  await sleep(150);
  assert.equal(man.ups, ups);
  ok('a second finger turns a drag into zooming and the note goes back');

  // ---- what belongs together moves together
  ups = man.ups;
  await st(a, 'E.select([])');
  await drag(a, 'f1', 0, 150, { kx: 0.2, ky: -0.03 });
  await until(async () => (await xy(b, 'k1'))[1] > 660, 'the note in the frame is seen moving');
  assert.equal(man.el('k1')!.y, 660);
  await a.mouse.up();
  await until(() => man.el('k1')!.y > 660, 'written');
  await sleep(150);
  assert.equal(man.ups, ups + 1);
  assert.equal(man.el('k1')!.y - 660, man.el('f1')!.y - 600);
  ok('a frame takes its content along, on the other screen too, in one change');
  await st(a, "E.select(['n4'])");
  ups = man.ups;
  await drag(a, 'n4', 120, 120, { kx: 1, ky: 1 });
  await until(async () => (await st(b, "E.els.get('n4').w")) > 180, 'the other person sees it grow');
  assert.equal(man.el('n4')!.w, 180);
  await a.mouse.up();
  await until(() => man.el('n4')!.w > 180, 'written');
  await sleep(150);
  assert.equal(man.ups, ups + 1);
  assert.equal(await st(b, "E.els.get('n4').w"), man.el('n4')!.w);
  ok('resizing is seen live and written once');

  // ---- somebody else touches what is held
  await st(a, "E.select(['n2'])");
  await drag(a, 'n2', 0, 200);
  await until(() => st(b, "!!E.busy('n2')"), 'held for the others');
  await st(b, "E.remove(['n2'])");
  assert.ok(man.el('n2'), 'who sees it held cannot delete it');
  await b.waitForSelector('text=właśnie to edytuje');
  await drag(b, 'n2', 200, 0);
  await b.mouse.up();
  assert.equal(await st(b, 'E.laid.size'), 0, 'nor pull it away');
  man.doc.transact(() => {
    elsMap(man.doc).delete('n2');
    elsMap(man.doc).delete('l1');
  });
  await until(async () => !(await st(a, "E.els.has('n2')")), 'gone while held');
  await a.mouse.move(700, 500);
  await a.mouse.up();
  await sleep(200);
  assert.equal(man.el('n2'), null);
  assert.equal(man.el('l1'), null, 'its line went with it');
  ok('nobody else can move or delete what somebody is dragging');
  ok('an element deleted by somebody else while it is held stays deleted');
  await st(a, "E.select(['n3'])");
  await drag(a, 'n3', 0, 200);
  elsMap(man.doc).get('n3')!.set('lock', true);
  await until(async () => (await st(a, "E.els.get('n3').lock")) === true, 'locked while held');
  await a.mouse.up();
  await sleep(200);
  assert.deepEqual([man.el('n3')!.x, man.el('n3')!.y], [600, 0]);
  assert.deepEqual(await xy(a, 'n3'), [600, 0]);
  await st(b, "E.patch(['n3'], { lock: undefined })");
  ok('an element locked by somebody else while it is held stays where it was');
  await st(a, "E.select(['n5'])");
  await drag(a, 'n5', 0, 200);
  elsMap(man.doc).get('n5')!.set('x', 900);
  await sleep(200);
  assert.equal(await st(a, "E.doc.getMap('els').get('n5').get('x')"), 900, 'moved by the other');
  await a.mouse.up();
  await until(() => man.el('n5')!.y > 300, 'written');
  await until(
    async () =>
      String(await xy(a, 'n5')) === String([man.el('n5')!.x, man.el('n5')!.y]) &&
      String(await xy(b, 'n5')) === String(await xy(a, 'n5')),
    'the same place everywhere',
  );
  ok('when two people move the same note, both screens end with the same place');
  await st(a, "E.select(['n1'])");
  await drag(a, 'n1', 0, 100);
  await st(a, 'E.net.ws.close()');
  await sleep(100);
  await a.mouse.up();
  await until(() => man.el('n1')!.y > 0, 'the result arrives after the connection is back');
  assert.deepEqual(await xy(b, 'n1'), await xy(a, 'n1'));
  await st(a, 'E.step(false)');
  await until(() => man.el('n1')!.y === 0, 'undone');
  ok('a connection lost in the middle of a move loses nothing');

  // ---- presence is not trusted
  const me = man.doc.clientID;
  man.here({ mv: ['n1'], sel: ['n1'] });
  man.say({ x: 5, y: 6, d: [333, 0] });
  await until(async () => (await xy(b, 'n1'))[0] === 333, 'an editor shows a move');
  assert.equal(man.el('n1')!.x, 0);
  man.say({
    x: 5,
    y: 6,
    p: { n1: { x: 444, text: 'podmienione', color: 'red', hid: true, lock: true }, 'nie ma': { x: 1 } },
  });
  await until(async () => (await xy(b, 'n1'))[0] === 444, 'changes by element');
  assert.deepEqual(
    await st(b, "(() => { const e = E.els.get('n1'); return [e.text, e.color, !!e.hid, !!e.lock]; })()"),
    ['n1', 'yellow', false, false],
    'only places and sizes are shown, never content',
  );
  man.say({ x: 5, y: 6 });
  await until(async () => (await xy(b, 'n1'))[0] === 0, 'over');
  man.here({});
  const viewer = new Man(await guest('Widz', 'view'), id);
  await viewer.open();
  await until(() => viewer.el('n1'), 'the viewer has the board');
  viewer.here({ mv: ['n1'], lead: Date.now(), ed: { id: 'n1', at: Date.now(), since: Date.now() } });
  viewer.say({ x: 7, y: 8, d: [500, 500], p: { n1: { x: 999 } } });
  await until(() => man.lives.get(viewer.doc.clientID)?.x === 7, 'the cursor of a viewer is passed on');
  assert.deepEqual(man.lives.get(viewer.doc.clientID), { x: 7, y: 8 });
  const vp = man.peers.get(viewer.doc.clientID);
  assert.equal(vp.mv, undefined);
  assert.equal(vp.ed, undefined);
  assert.equal(vp.name, 'Widz');
  assert.deepEqual(await xy(b, 'n1'), [0, 0]);
  ok('who cannot edit cannot show a move; an editor shows places and sizes only');
  viewer.say({ x: 1, y: 1, p: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ['e' + i, { x: i }])) });
  man.say({ x: 9, y: 9, p: Object.fromEntries(Array.from({ length: 200 }, (_, i) => ['e' + i, { x: i }])) });
  await until(() => viewer.lives.get(me)?.x === 9, 'passed on');
  assert.equal(Object.keys(viewer.lives.get(me)!.p!).length, 60);
  assert.equal(man.lives.get(viewer.doc.clientID)?.x, 7, 'a message that is too long is dropped');
  const other = new Man(await guest('Obcy'), id);
  await other.open();
  other.ws.send(liveMessage([[me, { x: 1, y: 2, d: [9, 9] }]]));
  await sleep(200);
  assert.equal(viewer.lives.get(me)?.x, 9);
  man.here({ mv: Array.from({ length: 900 }, (_, i) => 'e' + i) });
  await until(() => viewer.peers.get(me)?.mv, 'the list of moved elements');
  assert.equal(viewer.peers.get(me).mv.length, 300);
  man.here({});
  man.say({});
  ok('a preview is limited to 60 changed or 300 moved elements, and nobody speaks for another person');

  // ---- a tab opened before this version
  const old = new Man(await guest('Stara karta'), id, true);
  await old.open();
  await until(() => old.el('n1'), 'the old tab has the board');
  old.here({ cursor: { x: 50, y: 50 } });
  const before = await a.locator('.cur').count();
  await until(async () => (await a.locator('.cur').count()) >= 1, 'its cursor is shown');
  void before;
  for (let k = 1; k <= 10; k++) {
    elsMap(old.doc)
      .get('n1')!
      .set('x', k * 10);
    await sleep(20);
  }
  await until(async () => (await xy(b, 'n1'))[0] === 100, 'its moves arrive');
  assert.deepEqual(await xy(a, 'n1'), [100, 0]);
  await st(a, "E.select(['n1'])");
  await drag(a, 'n1', 0, 120);
  await a.mouse.up();
  await until(() => old.el('n1')!.y > 0, 'it gets the result of a new tab');
  assert.equal(old.el('n1')!.x, man.el('n1')!.x);
  assert.ok(old.lives.size > 0, 'the light channel reaches it and is ignored by its code');
  ok('an old tab keeps working: it writes every step, sees results, and its cursor is shown');
  // ---- somebody who only watches
  const quiet = new Man(await guest('Cicha'), id);
  await quiet.open();
  const q = quiet.doc.clientID;
  quiet.here({});
  await until(() => st(a, "E.peers().some((p) => p.name === 'Cicha')"), 'the quiet person is on the list');
  for (let k = 0; k < 3; k++) {
    await sleep(12000);
    quiet.here({});
  }
  assert.ok(
    await st(a, "E.peers().some((p) => p.name === 'Cicha')"),
    'still on the list after more than half a minute without a word',
  );
  assert.equal(man.told.get(q), 1, 'the server passed the person on once');
  assert.ok(old.told.get(q)! >= 3, 'an old tab is told every time, so it keeps the person too');
  quiet.ws.close();
  await until(
    async () => !(await st(a, "E.peers().some((p) => p.name === 'Cicha')")),
    'gone when the connection closes',
  );
  ok('a person who says nothing new stays on the list, and nothing is sent about them');
  assert.deepEqual(errs, []);
  console.log('E2E LIVE OK');
} catch (e) {
  console.error(e, '\n', log.slice(-2000));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
