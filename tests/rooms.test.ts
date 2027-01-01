// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A board in the server's memory: how people come in, how it is written down, and what happens when writing fails. The server's own code, with a database in a temporary folder and connections made up here. */
import { PING, PROTO } from '../src/shared/proto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import {
  applyOps,
  changesMap,
  elsMap,
  merge3,
  metaMap,
  patchEl,
  putEl,
  readAll,
  readChange,
  recordChange,
  threadsMap,
} from '../src/shared/ops';
import type { Change, El } from '../src/shared/types';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'kbr-'));
process.env.SETUP_TOKEN = 't';
const { db, one, run } = await import('../src/server/db');
const R = await import('../src/server/rooms');
const { since } = await import('../src/server/journal');
const { leadOps } = await import('../src/server/tools');
run(
  'INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,?,?,?)',
  'u1',
  'a@example.com',
  'Szef',
  'x',
  1,
  Date.now(),
);
const note = (id: string, o: Partial<El> = {}): El =>
  ({ id, t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: id, ...o }) as El;
const made: string[] = [];
test.after(() => made.forEach((id) => R.closeRoom(id)));
const board = (id: string, els: El[]) => {
  made.push(id);
  run(
    'INSERT INTO boards(id,title,owner_id,created,updated,doc) VALUES(?,?,?,?,?,?)',
    id,
    'B',
    'u1',
    Date.now(),
    Date.now(),
    R.initialDoc('B', els),
  );
  return R.room(id);
};
/** A connection as the server sees it. */
export class Sock extends EventEmitter {
  sent: Uint8Array[] = [];
  readyState = 1;
  bufferedAmount = 0;
  binaryType = '';
  code?: number;
  send(b: Uint8Array) {
    this.sent.push(b);
  }
  close(c?: number) {
    if (this.readyState === 3) return;
    this.code = c;
    this.readyState = 3;
    this.emit('close');
  }
  terminate() {
    this.close(1006);
  }
  ping() {}
  say(b: Uint8Array) {
    this.emit('message', Buffer.from(b));
  }
}
/** A tab: takes what the server sends and keeps its own copy of the board. */
export class Tab {
  doc = new Y.Doc();
  ws = new Sock();
  json: any[] = [];
  pongs = 0;
  whole = 0;
  step1 = 0;
  step2 = 0;
  seen = 0;
  constructor(r: InstanceType<typeof R.Room>, whole: boolean, epoch?: number, who = 'u1', role = 'edit') {
    this.doc.on('update', (u: Uint8Array, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeUpdate(e, u);
      this.ws.say(enc.toUint8Array(e));
    });
    r.join(this.ws as any, who, 'Osoba', () => role as any, epoch, whole);
    if (!whole && this.ws.readyState === 1) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeSyncStep1(e, this.doc);
      this.ws.say(enc.toUint8Array(e));
    }
    this.take();
  }
  take() {
    const one = (b: Uint8Array) => {
      const d = dec.createDecoder(b),
        k = dec.readVarUint(d);
      if (k === 4) {
        for (let n = dec.readVarUint(d); n > 0; n--) one(dec.readVarUint8Array(d));
      } else if (k === 3) {
        this.whole++;
        Y.applyUpdateV2(this.doc, gunzipSync(dec.readVarUint8Array(d)), this);
      } else if (k === 0) {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        const t = sync.readSyncMessage(d, e, this.doc, this);
        if (t === 0) this.step1++;
        if (t === 1) this.step2++;
        if (enc.length(e) > 1) this.ws.say(enc.toUint8Array(e));
      } else if (k === 9) this.json.push(JSON.parse(dec.readVarString(d)));
      else if (k === PING) this.pongs++;
    };
    this.ws.sent.slice(this.seen).forEach(one);
    this.seen = this.ws.sent.length;
    return this;
  }
  text(i: string) {
    return readAll(this.doc).get(i)?.text;
  }
}

test('two hundred people who come in with nothing get the same packed board, and only what changed since', () => {
  const r = board(
    'b1',
    Array.from({ length: 300 }, (_, i) => note('n' + i, { text: 'Karteczka numer ' + i })),
  );
  const first = new Tab(r, true);
  assert.equal(first.whole, 1);
  assert.equal(first.step1, 0, 'nobody asks a tab that has nothing what it has');
  assert.equal(first.step2, 1);
  assert.equal(readAll(first.doc).size, 300);
  patchEl(first.doc, 'n5', { x: 77 });
  putEl(first.doc, note('nowa'));
  const l = Array.from({ length: 200 }, () => new Tab(r, true));
  const packs = new Set(l.map((t) => t.ws.sent.find((b) => b[0] === 3)));
  assert.equal(packs.size, 1, 'one packed board for all');
  assert.equal(
    [...packs][0],
    first.ws.sent.find((b) => b[0] === 3),
    'and it is the one made for the first person',
  );
  for (const t of [l[0], l[199]]) {
    assert.equal(readAll(t.doc).get('n5')!.x, 77);
    assert.ok(readAll(t.doc).has('nowa'));
    assert.deepEqual(Y.encodeStateVector(t.doc), Y.encodeStateVector(r.doc));
  }
  const pack = [...packs][0]!.length,
    tail = l[0].ws.sent.find((b) => b[0] === 0)!.length;
  assert.ok(tail < 300, `what changed since is ${tail} bytes`);
  assert.ok(pack < Y.encodeStateAsUpdate(r.doc).length / 3, 'the packed board is much smaller than the plain one');
  patchEl(l[7].doc, 'n1', { text: 'od siódmej osoby' });
  assert.equal(first.take().text('n1'), 'od siódmej osoby');
  assert.equal(l[150].take().text('n1'), 'od siódmej osoby');
  assert.equal(readAll(r.doc).get('n1')!.text, 'od siódmej osoby');
  const back = new Tab(r, false);
  assert.equal(back.whole, 0);
  assert.equal(back.step1, 1, 'a tab that comes back is asked what it has');
  assert.equal(back.step2, 1);
  assert.equal(back.text('n1'), 'od siódmej osoby');
  for (let i = 0; i < 40; i++) putEl(first.doc, note('duzo' + i, { text: 'x'.repeat(2000) }));
  const late = new Tab(r, true);
  assert.notEqual(
    late.ws.sent.find((b) => b[0] === 3),
    [...packs][0],
    'after many changes the board is packed again',
  );
  assert.equal(readAll(late.doc).size, readAll(r.doc).size);
  assert.ok(late.ws.sent.find((b) => b[0] === 0)!.length < 10);
  r.unpack();
  const again = new Tab(r, true);
  assert.equal(readAll(again.doc).size, readAll(r.doc).size);
});
test('a board counts as written only when the database took it', () => {
  const r = board('b2', [note('a')]);
  const t = new Tab(r, true);
  const stored = () => {
    const d = new Y.Doc();
    Y.applyUpdate(d, new Uint8Array(one('SELECT doc FROM boards WHERE id=?', 'b2').doc));
    return readAll(d).get('a')!.text;
  };
  db.exec("CREATE TRIGGER nie BEFORE UPDATE ON boards BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const err = console.error;
  const said: string[] = [];
  console.error = (...a: any[]) => said.push(String(a[0]));
  try {
    patchEl(t.doc, 'a', { text: 'ważne' });
    assert.equal(r.dirty, true);
    r.save();
    assert.equal(r.dirty, true, 'a failed save leaves the board marked');
    assert.equal(stored(), 'a');
    R.flush();
    assert.equal(r.dirty, true);
    assert.ok(said.includes('save'));
  } finally {
    db.exec('DROP TRIGGER nie');
    console.error = err;
  }
  r.save();
  assert.equal(r.dirty, false);
  assert.equal(stored(), 'ważne');
  r.save();
  // the journal: what could not be written down waits, and is written the next time
  const c0 = r.journal.flush();
  db.exec("CREATE TRIGGER nie BEFORE INSERT ON journal BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  console.error = () => {};
  try {
    patchEl(t.doc, 'a', { color: 'pink' });
    assert.equal(r.journal.flush(), c0);
    patchEl(t.doc, 'a', { x: 5 });
    assert.equal(r.journal.flush(), c0);
  } finally {
    db.exec('DROP TRIGGER nie');
    console.error = err;
  }
  const c1 = r.journal.flush();
  assert.ok(c1 > c0);
  assert.deepEqual(
    since('b2', c0, 10).changes.map((c) => [c.id, c.fields.sort()]),
    [['a', ['color', 'x']]],
  );
});
test('what people say about themselves is passed on when it changes, not every time they repeat it', () => {
  const r = board('b5', [note('a')]);
  const a = new Tab(r, true),
    b = new Tab(r, true);
  const old = new Tab(r, false);
  (r.conns as Set<any>).forEach((c) => {
    if (c.ws === old.ws) c.old = true;
  });
  const got = (t: Tab) => t.ws.sent.filter((m) => m[0] === 1).length;
  const here = (t: Tab, clock: number, o: any) => {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, t.doc.clientID);
    enc.writeVarUint(s, clock);
    enc.writeVarString(s, JSON.stringify({ name: 'x', color: '#157A6E', ...o }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    t.ws.say(enc.toUint8Array(e));
  };
  here(a, 1, { sel: ['a'] });
  const n = got(b),
    o = got(old);
  assert.ok(n >= 1);
  here(a, 2, { sel: ['a'] });
  here(a, 3, { sel: ['a'] });
  assert.equal(got(b), n, 'the same thing again is not sent to everybody');
  assert.equal(
    got(old),
    o + 2,
    'a tab opened before this still gets it, or it would drop the person after half a minute',
  );
  here(a, 4, { sel: [] });
  assert.equal(got(b), n + 1, 'a change is');
  a.ws.close();
  assert.equal(got(b), n + 2, 'and so is leaving');
  assert.equal(r.aware.getStates().has(a.doc.clientID), false);
});
test('a connection that is still taking in a big board is not cut by the ping', () => {
  assert.equal(R.dead(true, 0, 0), false);
  assert.equal(R.dead(false, 0, 0), true, 'no answer and nothing on the way: gone');
  assert.equal(R.dead(false, 5e6, 9e6), false, 'no answer yet, but the line is moving');
  assert.equal(R.dead(false, 9e6, 9e6), true, 'no answer and the line stands still');
  assert.equal(R.dead(false, 9e6, 5e6), true);
});
test('a text changed by two people who did not see each other keeps both changes when they are in different places', () => {
  assert.equal(merge3('abc def', 'abc defX', 'Zabc def'), 'Zabc defX');
  assert.equal(merge3('abc def', 'Zabc def', 'abc defX'), 'Zabc defX');
  assert.equal(
    merge3('plan na kwartał', 'plan na drugi kwartał', 'nasz plan na kwartał'),
    'nasz plan na drugi kwartał',
  );
  assert.equal(merge3('a', 'a', 'b'), 'b');
  // longer than can be compared word with word: still only what each person changed goes in
  const w = Array.from({ length: 3000 }, (_, i) => 'word' + (i % 2900)),
    long = merge3(
      w.join(' '),
      ['START', ...w.slice(1, -1), 'END'].join(' '),
      [...w.slice(0, 1500), 'MIDDLE', ...w.slice(1501)].join(' '),
    );
  assert.equal(long, ['START', ...w.slice(1, 1500), 'MIDDLE', ...w.slice(1501, -1), 'END'].join(' '));
  assert.equal(merge3('a', 'b', 'a'), 'b');
  assert.equal(merge3('a', 'b', 'b'), 'b');
  assert.equal(merge3('raz dwa trzy cztery', 'raz DWA trzy cztery', 'RAZ dwa trzy CZTERY'), 'RAZ DWA trzy CZTERY');
  assert.equal(merge3('a b c d e', 'a b C d e', 'X b c d e Y'), 'X b C d e Y');
  assert.equal(merge3('a b c d e', 'A b c d E', 'a b c2 d e'), 'A b c2 d E');
  assert.equal(merge3('środek', 'śrXdek', 'śrYdek'), 'śrXdek', 'the same place: mine stays');
  assert.equal(merge3('😀', '😁', 'x😀'), 'x😁');
  assert.equal(merge3('', 'moje', 'ich'), 'ichmoje', 'written at the same point: both stay');
});
/** Wears a board out the way moving things around does: three people, each change on top of what that person last saw. */
const wear = (r: InstanceType<typeof R.Room>, ids: string[], n = 45000) => {
  const docs = [0, 1, 2].map(() => {
    const x = new Y.Doc();
    Y.applyUpdate(x, Y.encodeStateAsUpdate(r.doc));
    return x;
  });
  for (let i = 0; i < n; i++)
    elsMap(docs[i % 3])
      .get(ids[(i * 7) % ids.length])!
      .set('x', i % 900);
  docs.forEach((x) => Y.applyUpdate(r.doc, Y.encodeStateAsUpdate(x), 'wear'));
  r.save();
};
const idle = () => R.sweep(Date.now() + 61e3);
const row = (id: string) => one('SELECT epoch, was_e, length(doc) n, length(was) w FROM boards WHERE id=?', id) as any;
const told = (ws: Sock) => JSON.parse(dec.readVarString(dec.createDecoder(ws.sent[1].subarray(1))));
test('when the last person leaves, a worn board drops its traces; a tab that was away brings what it had not sent, once', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    T = 'plan na kwartał';
  let r = board(
    's1',
    ids.map((i) => note(i)),
  );
  const away = new Tab(r, false),
    there = new Tab(r, false);
  away.doc.transact(() => ids.forEach((i) => patchEl(away.doc, i, { text: i === 'f' ? T + '!' : T })));
  there.take();
  assert.equal(readAll(r.doc).get('b')!.text, T);
  assert.equal(there.text('f'), T + '!');
  away.ws.say = () => {}; // the connection is gone and the tab does not know yet: what it writes from here on never arrives
  away.doc.transact(() => {
    patchEl(away.doc, 'a', { w: 300, color: 'pink' } as any);
    patchEl(away.doc, 'b', { text: 'plan na drugi kwartał' });
    patchEl(away.doc, 'c', { text: 'tego już nie ma' });
    elsMap(away.doc).delete('d');
    putEl(away.doc, note('nowa', { text: 'Bez sieci' }));
    patchEl(away.doc, 'e', { text: undefined });
    patchEl(away.doc, 'g', { text: T + ' dwa' });
    patchEl(away.doc, 'h', { text: 'i tego też' });
    metaMap(away.doc).set('bg', 'grid');
  });
  away.doc.transact(() => patchEl(away.doc, 'f', { text: T })); // only a deletion: it leaves no mark in the count of what the tab wrote
  patchEl(there.doc, 'b', { text: 'nasz ' + T });
  elsMap(there.doc).delete('c');
  patchEl(there.doc, 'a', { y: 77 });
  there.ws.close();
  away.ws.close();
  wear(r, ['a', 'b', 'e', 'f']);
  const before = row('s1');
  assert.ok(before.n > 300e3 && before.epoch === 0, JSON.stringify(before));
  idle();
  const after = row('s1');
  assert.equal(after.epoch, 1);
  assert.ok(after.n < before.n / 8 && after.w === before.n && after.was_e === 0, JSON.stringify(after));
  r = R.room('s1');
  assert.equal(r.epoch, 1);
  assert.equal(readAll(r.doc).size, 7);
  const seen = new Tab(r, true);
  assert.equal(seen.text('b'), 'nasz ' + T);
  patchEl(seen.doc, 'g', { text: 'nowy ' + T });
  elsMap(seen.doc).delete('h');
  const back = () => {
    const ws = new Sock();
    r.join(ws as any, 'u1', 'Osoba', () => 'owner', 0);
    const d = dec.createDecoder(ws.sent[0]);
    assert.equal(dec.readVarUint(d), 0);
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    assert.equal(sync.readSyncMessage(d, e, away.doc, null), 0);
    ws.say(enc.toUint8Array(e));
    return ws;
  };
  const ws = back();
  assert.equal(ws.code, 4409, 'the tab is told to start over');
  assert.deepEqual(told(ws), { t: 'stale', kept: 8 });
  const now = readAll(r.doc),
    a = now.get('a') as any;
  assert.deepEqual(
    [a.w, a.y, a.color, a.text],
    [300, 77, 'pink', T],
    'changed fields are set, the others keep what happened here',
  );
  assert.equal(
    now.get('b')!.text,
    'nasz plan na drugi kwartał',
    'written by two people before the traces were dropped: both stay',
  );
  assert.equal(now.get('g')!.text, 'nowy ' + T + ' dwa', 'and written here after that: both stay too');
  assert.equal(now.has('c'), false, 'an element deleted here stays deleted');
  assert.equal(now.has('h'), false);
  assert.equal(now.has('d'), false, 'a deletion made without a connection arrives');
  assert.equal(now.get('nowa')!.text, 'Bez sieci');
  assert.equal(now.get('e')!.text, undefined);
  assert.equal(now.get('f')!.text, T);
  assert.equal(r.meta().bg, 'grid');
  assert.equal(seen.take().text('nowa'), 'Bez sieci', 'people on the board get it like any other change');
  // the answer got lost and the tab comes again, also after the server forgot the copy it kept: nothing happens twice
  patchEl(seen.doc, 'a', { color: 'blue' } as any);
  const print = () => JSON.stringify([...readAll(r.doc)]);
  const p = print();
  assert.equal(told(back()).kept, 0);
  assert.equal(print(), p);
  r.past!.doc.destroy();
  r.past = undefined;
  assert.equal(told(back()).kept, 0);
  assert.equal(print(), p, 'nothing twice');
  assert.equal(readAll(r.doc).size, 6);
  // who cannot edit brings nothing, and neither does a tab from a time the server has no copy of
  // who lost the right to edit between coming back and answering brings nothing either
  {
    let may = 'edit';
    const w = new Sock();
    r.join(w as any, 'u1', 'Osoba', () => may as any, 0);
    const d = dec.createDecoder(w.sent[0]);
    dec.readVarUint(d);
    patchEl(away.doc, 'a', { w: 999 });
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    sync.readSyncMessage(d, e, away.doc, null);
    may = 'view';
    w.say(enc.toUint8Array(e));
    assert.equal(w.code, 4409);
    assert.equal(print(), p);
  }
  // the same tab of somebody who edits and does not lead: the work comes back, what it wrote about the meeting does not, and neither does a question
  {
    const w = new Sock();
    r.join(w as any, 'u1', 'Osoba', () => 'edit', 0);
    const d = dec.createDecoder(w.sent[0]);
    dec.readVarUint(d);
    away.doc.transact(() => {
      patchEl(away.doc, 'a', { color: 'teal' });
      metaMap(away.doc).set('timer', { end: Date.now() + 60e3, dur: 60e3, by: 'Gość' });
      putEl(away.doc, { id: 'qq', t: 'ask', x: 0, y: 0, w: 320, h: 300, z: 2, text: '?', ask: 'scale' } as El);
    });
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    sync.readSyncMessage(d, e, away.doc, null);
    w.say(enc.toUint8Array(e));
    assert.equal(w.code, 4409);
    assert.equal(readAll(r.doc).get('a')!.color, 'teal');
    assert.equal(r.meta().timer, undefined);
    assert.equal(readAll(r.doc).has('qq'), false);
  }
  const v = new Sock();
  r.join(v as any, 'u2', 'Gość', () => 'view', 0);
  assert.equal(v.code, 4409);
  assert.equal(v.sent.length, 0);
  const o = new Sock();
  r.join(o as any, 'u1', 'Osoba', () => 'edit', 7);
  assert.equal(o.code, 4409);
  assert.equal(o.sent.length, 0);
});
test('a board that cannot get much smaller is left alone, and is not rebuilt at every closing', () => {
  let r = board(
    's2',
    Array.from({ length: 1500 }, (_, i) =>
      note('n' + i, { text: 'karteczka z dłuższym opisem numer ' + i + ' '.repeat(120) }),
    ),
  );
  new Tab(r, false).ws.close();
  const n = row('s2').n;
  assert.ok(n > 300e3, String(n));
  idle();
  assert.equal(row('s2').epoch, 0);
  assert.equal(row('s2').w, null);
  r = R.room('s2');
  const tab = new Tab(r, false);
  patchEl(tab.doc, 'n1', { x: 5 });
  tab.ws.close();
  let built = 0;
  const clone = Y.Map.prototype.clone;
  Y.Map.prototype.clone = function (this: any) {
    built++;
    return clone.call(this);
  } as any;
  try {
    idle();
  } finally {
    Y.Map.prototype.clone = clone;
  }
  assert.equal(built, 0, 'not looked at again until it has grown by half');
  assert.equal(row('s2').epoch, 0);
  assert.equal(readAll(R.room('s2').doc).get('n1')!.x, 5);
});
test('a board from the time of a higher limit opens, can be worked on and gets smaller; it does not grow without end', async () => {
  const { env } = await import('../src/server/env');
  let r = board(
    's3',
    ['a', 'b'].map((i) => note(i)),
  );
  wear(r, ['a', 'b']);
  R.closeRoom('s3');
  assert.ok(row('s3').n > 300e3 && row('s3').epoch === 0);
  const was = env.maxBoard;
  env.maxBoard = 100e3;
  try {
    r = R.room('s3');
    assert.equal(row('s3').epoch, 1, 'traces are dropped when it is opened');
    assert.ok(row('s3').n < 5000);
    assert.equal(readAll(r.doc).size, 2);
    const fat = board(
      's4',
      Array.from({ length: 800 }, (_, i) => note('n' + i, { text: 'x'.repeat(200) })),
    );
    assert.ok(row('s4').n > 100e3);
    const t = new Tab(fat, false);
    patchEl(t.doc, 'n1', { text: 'zmiana' });
    putEl(t.doc, note('nowa'));
    assert.equal(t.ws.code, undefined, 'not closed as full');
    assert.equal(readAll(fat.doc).get('n1')!.text, 'zmiana');
    assert.ok(readAll(fat.doc).has('nowa'));
    for (let i = 0; i < 3000 && t.ws.readyState === 1; i++) putEl(t.doc, note('m' + i, { text: 'y'.repeat(300) }));
    assert.equal(t.ws.code, 4413, 'the limit still holds a quarter above its size');
  } finally {
    env.maxBoard = was;
  }
});
test('the end of a meeting has its own version, once', () => {
  const r = board('ver', [note('a')]),
    n = () => one('SELECT count(*) n FROM snapshots WHERE board_id=?', 'ver').n;
  patchEl(r.doc, 'a', { text: 'first minute' });
  r.save();
  assert.equal(n(), 1);
  patchEl(r.doc, 'a', { text: 'last minute' });
  r.save();
  assert.equal(n(), 1, 'within a quarter of an hour');
  r.touched = 0;
  R.sweep(Date.now());
  assert.equal(R.openRoom('ver'), undefined);
  assert.equal(n(), 2);
  const s = one('SELECT data FROM snapshots WHERE board_id=? ORDER BY at DESC, rowid DESC LIMIT 1', 'ver');
  assert.match(gunzipSync(s.data).toString(), /last minute/);
  R.room('ver').touched = 0;
  R.sweep(Date.now());
  assert.equal(n(), 2, 'a board only looked at gets none');
});
test('a board the disk would not take is not put away, so its late save cannot cover newer work', () => {
  const r = board('full', [note('a')]);
  db.exec(
    "CREATE TRIGGER fullstop BEFORE UPDATE OF doc ON boards WHEN new.id='full' BEGIN SELECT RAISE(FAIL,'disk full'); END",
  );
  const err = console.error;
  console.error = () => {};
  try {
    patchEl(r.doc, 'a', { text: 'not saved yet' });
    r.save();
    r.touched = 0;
    R.sweep(Date.now());
    assert.equal(R.openRoom('full'), r);
  } finally {
    console.error = err;
    db.exec('DROP TRIGGER fullstop');
  }
  assert.equal(R.room('full').els().get('a')!.text, 'not saved yet');
  r.touched = 0;
  R.sweep(Date.now());
  assert.equal(R.openRoom('full'), undefined);
  assert.equal(R.room('full').els().get('a')!.text, 'not saved yet');
});
test('comments of a deleted element wait a day for an undo', () => {
  const r = board('late', [note('a')]);
  r.doc.getMap<any>('threads').set('t1', {
    el: 'a',
    x: 0,
    y: 0,
    dx: 5,
    dy: 5,
    at: Date.now(),
    msgs: [{ id: 'm', by: 'Ola', at: Date.now(), text: 'keep me' }],
  });
  r.doc.getMap('els').delete('a');
  r.save();
  const has = () => R.room('late').doc.getMap('threads').has('t1');
  r.touched = 0;
  R.sweep(Date.now());
  assert.equal(has(), true);
  R.closeRoom('late');
  run('UPDATE boards SET updated=? WHERE id=?', Date.now() - 2 * 86400e3, 'late');
  assert.equal(has(), false);
});
test('a session that has run out is told so, instead of losing what the person writes', () => {
  const r = board('out', [note('a')]),
    t = new Tab(r, true);
  let role: any = 'edit';
  const c = [...r.conns].at(-1)!;
  (c as any).role = () => role;
  patchEl(t.doc, 'a', { text: 'one' });
  assert.equal(r.els().get('a')!.text, 'one');
  role = null;
  patchEl(t.doc, 'a', { text: 'two' });
  assert.equal(t.ws.code, 4403);
});
/** Leading a meeting is not editing: what follows is sent the way a browser sends it, by hand, past every button. */
test('somebody who edits and does not lead cannot start anything that runs the meeting, whatever their browser sends', () => {
  const ask = (id: string, o: Partial<El> = {}): El =>
    ({
      id,
      t: 'ask',
      x: 0,
      y: 0,
      w: 320,
      h: 300,
      z: 2,
      text: 'Co dalej?',
      ask: 'choice',
      opts: ['tak', 'nie'],
      ...o,
    }) as El;
  const r = board('lead', [
    note('a'),
    note('cov', { hid: true, text: 'na później' }),
    note('mine', { lock: 'owner' }),
    ask('q'),
  ]);
  const ed = new Tab(r, true, undefined, 'u2', 'edit'),
    boss = new Tab(r, true, undefined, 'u1', 'owner');
  const M = () => r.meta() as any,
    E = (i: string) => r.els().get(i) as any;
  let flashed = 0;
  boss.doc.on('afterTransaction', () => {
    if (
      metaMap(boss.doc).get('priv') ||
      elsMap(boss.doc).has('q2') ||
      (elsMap(boss.doc).get('cov') as any)?.get('hid') !== true
    )
      flashed++;
  });
  // every part of the meeting, and the board as a whole, in one message together with honest work: the work stays, the rest does not
  ed.doc.transact(() => {
    const m = metaMap(ed.doc);
    m.set('timer', { end: Date.now() + 60e3, dur: 60e3, by: 'Gość' });
    m.set('priv', { id: 'p1', by: 'Gość', host: 'u2' });
    m.set('plan', { steps: [{ id: 's1', title: 'Krok', min: 5, act: 'talk' }], on: true, at: 0, host: 'u2' });
    m.set('wheel', { on: true, names: ['Ola', 'Jan'] });
    m.set('show', { id: 'v1', how: 'window', at: Date.now(), by: 'Gość' });
    m.set('vote', { id: 'v1', on: true, per: 3, by: 'Gość', at: Date.now() });
    m.set('votes', [{ id: 'v0', on: false, per: 3, at: 1, results: { a: 9 } }]);
    m.set('hands', [{ u: 'u2', n: 'Gość', at: Date.now() }]);
    m.set('title', 'Przejęta');
    m.set('bg', 'grid');
    m.set('face', 'all');
    patchEl(ed.doc, 'a', { text: 'moja praca', x: 40 });
    putEl(ed.doc, note('nowa', { text: 'też moja' }));
  });
  for (const k of ['timer', 'priv', 'plan', 'wheel', 'show', 'vote', 'votes', 'hands', 'bg', 'face'])
    assert.equal(M()[k], undefined, `an editor cannot write "${k}"`);
  assert.equal(M().title, 'B');
  assert.equal(E('a').text, 'moja praca');
  assert.equal(E('a').x, 40);
  assert.equal(E('nowa').text, 'też moja', 'the same message keeps what the person may do');
  assert.equal(metaMap(ed.take().doc).get('timer'), undefined, 'their own tab is put right too');
  assert.equal(metaMap(boss.take().doc).get('wheel'), undefined, 'nobody else saw it stay');
  assert.equal(boss.text('nowa'), 'też moja');
  // a question: no new one, no copy, no other words or options, no state; moving it with the rest is fine
  ed.doc.transact(() => {
    putEl(ed.doc, ask('q2', { text: 'Podrzucone' }));
    putEl(ed.doc, ask('q3', { st: 'on', n: 0 } as any));
    patchEl(ed.doc, 'q', { text: 'Inne pytanie', opts: ['a', 'b', 'c'], ask: 'scale', st: 'on', x: 500, y: 60 } as any);
  });
  assert.equal(E('q2'), undefined, 'a question from an editor does not stay');
  assert.equal(E('q3'), undefined);
  assert.equal(E('q').text, 'Co dalej?');
  assert.deepEqual(E('q').opts, ['tak', 'nie']);
  assert.equal(E('q').ask, 'choice');
  assert.equal(E('q').st, undefined, 'and it is not opened');
  assert.equal(E('q').x, 500, 'it moves with the rest');
  assert.equal(readAll(ed.take().doc).has('q2'), false);
  elsMap(ed.doc).delete('q');
  assert.equal(E('q'), undefined, 'an editor may delete a question like anything else');
  ed.doc.transact(() => putEl(ed.doc, ask('q', { text: 'Wraca inne' })));
  assert.equal(E('q').text, 'Co dalej?', 'and bring back only the very same one');
  // covers and the lock of the owner
  ed.doc.transact(() => {
    patchEl(ed.doc, 'cov', { hid: undefined, text: 'odsłonięte?' });
    patchEl(ed.doc, 'a', { hid: true });
    patchEl(ed.doc, 'mine', { lock: undefined });
    patchEl(ed.doc, 'nowa', { lock: 'owner' });
    putEl(ed.doc, note('k', { lock: 'owner', hid: true }));
  });
  assert.equal(E('cov').hid, true, 'an editor cannot reveal');
  assert.equal(E('cov').text, 'odsłonięte?');
  assert.equal(E('a').hid, undefined, 'nor cover');
  assert.equal(E('mine').lock, 'owner', 'nor take the lock of the owner off');
  assert.equal(E('nowa').lock, undefined, 'nor put it on');
  assert.equal(E('k').lock, undefined);
  assert.equal(E('k').hid, true, 'a covered copy stays covered: the safe side');
  ed.doc.transact(() => {
    const m = new Y.Map<any>();
    for (const [k, v] of Object.entries({ ...note('cov'), text: 'podmienione' })) m.set(k, v);
    elsMap(ed.doc).set('cov', m);
  });
  assert.equal(E('cov').hid, true, 'putting another element in its place does not reveal it either');
  boss.take();
  assert.equal(flashed, 0, 'the others never see it, not even for a moment');
  // slides for everybody, bringing everybody along
  const say = (t: Tab, id: number, state: any) => {
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    const u = enc.createEncoder();
    enc.writeVarUint(u, 1);
    enc.writeVarUint(u, id);
    enc.writeVarUint(u, Date.now() % 1e6);
    enc.writeVarString(u, JSON.stringify(state));
    enc.writeVarUint8Array(e, enc.toUint8Array(u));
    t.ws.say(enc.toUint8Array(e));
    return r.aware.getStates().get(id) as any;
  };
  const loud = {
    name: 'Gość',
    color: '#2A4BD7',
    pres: 'a',
    lead: Date.now(),
    call: Date.now(),
    laser: { x: 1, y: 2 },
    cursor: { x: 5, y: 5 },
  };
  const g = say(ed, 71, loud);
  assert.ok(g, 'the person is on the board');
  for (const k of ['pres', 'lead', 'call', 'laser']) assert.equal(g[k], undefined, `an editor cannot say "${k}"`);
  const b = say(boss, 72, loud);
  assert.equal(b.pres, 'a');
  assert.ok(b.lead);
  assert.ok(b.call, 'who leads can');
  // who leads does all of it
  boss.take();
  boss.doc.transact(() => {
    const m = metaMap(boss.doc);
    m.set('timer', { end: Date.now() + 60e3, dur: 60e3, by: 'Szef' });
    m.set('wheel', { on: true, names: ['Ola'] });
    m.set('title', 'Nowa nazwa');
    putEl(boss.doc, ask('q9'));
    patchEl(boss.doc, 'cov', { hid: undefined });
    patchEl(boss.doc, 'a', { hid: true });
    patchEl(boss.doc, 'mine', { lock: undefined });
  });
  assert.ok(M().timer);
  assert.ok(M().wheel.on);
  assert.equal(M().title, 'Nowa nazwa');
  assert.ok(E('q9'));
  assert.equal(E('cov').hid, undefined);
  assert.equal(E('a').hid, true);
  assert.equal(E('mine').lock, undefined);
  boss.doc.transact(() => patchEl(boss.doc, 'q9', { st: 'on', res: [5, 0] } as any));
  assert.equal(E('q9').st, undefined, 'the state of a question is still written by the server alone');
  // an editor cannot end what runs either, and loses nothing else by trying
  ed.doc.transact(() => {
    metaMap(ed.doc).delete('timer');
    metaMap(ed.doc).set('wheel', { on: false, names: [] });
    patchEl(ed.doc, 'a', { hid: undefined, color: 'pink' });
  });
  assert.ok(M().timer);
  assert.ok(M().wheel.on);
  assert.equal(E('a').hid, true);
  assert.equal(E('a').color, 'pink');
  // a co-host whose role is taken back: the slides they showed to everybody end at once, and their browser cannot lead any more
  let role: any = 'owner';
  const co = new Tab(r, true, undefined, 'u3', 'edit');
  const c = [...r.conns].at(-1)!;
  (c as any).role = () => role;
  r.recheck(false);
  assert.equal(co.take().json.findLast((j: any) => j.t === 'role').role, 'owner');
  assert.equal(say(co, 73, loud).pres, 'a');
  metaMap(co.doc).set('bg', 'grid');
  assert.equal(M().bg, 'grid');
  role = 'edit';
  r.recheck(false);
  const after = r.aware.getStates().get(73) as any;
  assert.ok(after);
  assert.equal(after.pres, undefined, 'nobody is left in slides without a presenter');
  assert.equal(after.lead, undefined);
  assert.equal(co.take().json.findLast((j: any) => j.t === 'role').role, 'edit');
  metaMap(co.doc).set('bg', 'none');
  assert.equal(M().bg, 'grid');
  metaMap(co.doc).delete('timer');
  assert.ok(M().timer, 'what was started goes on, and those who lead can end it');
  // the document is whole: everybody holds the same
  for (const t of [ed, boss, co]) {
    t.take();
    assert.deepEqual(readAll(t.doc), r.els());
    assert.deepEqual(metaMap(t.doc).toJSON(), metaMap(r.doc).toJSON());
  }
});
test('an open question stays a question, also when its kind arrives as something that only reads like a word', () => {
  const r = board('kind', [
    {
      id: 'q',
      t: 'ask',
      x: 0,
      y: 0,
      w: 320,
      h: 300,
      z: 1,
      text: 'Co dalej?',
      ask: 'choice',
      opts: ['tak', 'nie'],
    } as El,
  ]);
  r.doc.transact(() => patchEl(r.doc, 'q', { st: 'on', n: 1 } as any), 'server');
  const ed = new Tab(r, true, undefined, 'u2', 'edit');
  const el = (d: Y.Doc) => elsMap(d).get('q') as Y.Map<any>;
  el(ed.doc).set('t', new Y.Text('ask'));
  assert.equal(el(r.doc).get('t'), 'ask', 'the plain word is back, not a type that looks like it');
  el(ed.take().doc).set('ask', 'words');
  assert.equal(el(r.doc).get('ask'), 'choice');
  ed.take();
  ed.doc.transact(() => {
    elsMap(ed.doc).delete('q');
    putEl(ed.doc, note('q', { text: 'Zamiast pytania' }));
  });
  const q = r.els().get('q') as any;
  assert.equal(q.t, 'ask');
  assert.equal(q.st, 'on');
  assert.equal(q.text, 'Co dalej?');
});
test('a covered frame or table and what the owner locked stay as they are, unless somebody who leads changes them', () => {
  const box = (id: string, o: any = {}): El =>
    ({ id, t: 'frame', x: 1000, y: 0, w: 600, h: 400, z: 0, text: 'Odpowiedzi', ...o }) as El;
  const r = board('kept', [
    box('fr', { hid: true }),
    box('tab', {
      t: 'table',
      x: 3000,
      hid: true,
      rows: 2,
      cols: 2,
      cells: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    }),
    box('open', { x: 5000 }),
    note('in', { x: 1040, y: 40, text: 'odpowiedź' }),
    note('mine', { lock: 'owner', text: 'Zasady' }),
    note('cov', { x: 7000, hid: true }),
  ]);
  const ed = new Tab(r, true, undefined, 'u2', 'edit'),
    boss = new Tab(r, true, undefined, 'u1', 'owner');
  const now = () => JSON.stringify(['fr', 'tab', 'mine'].map((i) => r.els().get(i))),
    was = now();
  let seen = 0;
  boss.doc.on('afterTransaction', () => {
    if (JSON.stringify(['fr', 'tab', 'mine'].map((i) => readAll(boss.doc).get(i))) !== was) seen++;
  });
  // moved, made smaller, made huge, retyped, emptied, deleted, replaced; in one message with honest work, which stays
  const tries: (() => void)[] = [
    () => ['fr', 'tab', 'mine'].forEach((i) => patchEl(ed.doc, i, { x: -500, y: 900 })),
    () => ['fr', 'tab', 'mine'].forEach((i) => patchEl(ed.doc, i, { w: 60, h: 60 })),
    () => patchEl(ed.doc, 'fr', { x: -9000, y: -9000, w: 30000, h: 30000 }),
    () => ['fr', 'tab', 'mine'].forEach((i) => patchEl(ed.doc, i, { text: 'inne', color: 'pink', z: 99 } as any)),
    () => (elsMap(ed.doc).get('mine') as Y.Map<any>).set('text', new Y.Text('inne')),
    () => ((elsMap(ed.doc).get('mine') as Y.Map<any>).get('text') as Y.Text).insert(0, 'NIE: '),
    () => (elsMap(ed.doc).get('fr') as Y.Map<any>).set('x', new Y.Map()),
    () => ['fr', 'tab', 'mine'].forEach((i) => elsMap(ed.doc).delete(i)),
    () => ['fr', 'tab', 'mine'].forEach((i) => putEl(ed.doc, note(i, { text: 'podmienione' }))),
  ];
  tries.forEach((f, n) => {
    ed.take().doc.transact(() => {
      f();
      patchEl(ed.doc, 'open', { x: 5000 + n });
    });
    assert.equal(now(), was, `try ${n}`);
    assert.equal(r.els().get('open')!.x, 5000 + n, 'the honest part of the same message stays');
    assert.equal(r.view(false).hidden.has('in'), true);
  });
  boss.take();
  assert.equal(seen, 0, 'nobody else sees it, not even for a moment');
  // the order of slides and a covered note are ordinary work
  ed.take().doc.transact(() => {
    patchEl(ed.doc, 'fr', { ord: 3 } as any);
    patchEl(ed.doc, 'cov', { x: 7500 });
  });
  assert.equal((r.els().get('fr') as any).ord, 3);
  assert.equal(r.els().get('cov')!.x, 7500);
  // the agent of somebody who edits is told so; the agent of who leads may
  const agent = (role: string) => ({ userId: 'x', name: 'Agent', level: 'write', role: () => role }) as any;
  for (const i of ['fr', 'tab', 'mine']) {
    assert.throws(
      () => leadOps(agent('edit'), r, [{ op: 'update', id: i, patch: { x: 1 } }]),
      /covered frame or table/,
    );
    assert.throws(() => leadOps(agent('edit'), r, [{ op: 'delete', id: i }]), /covered frame or table/);
    leadOps(agent('owner'), r, [{ op: 'delete', id: i }]);
  }
  leadOps(agent('edit'), r, [{ op: 'update', id: 'cov', patch: { x: 1 } }]);
  // what lies under the cover is as if locked, until it is revealed
  {
    const a = JSON.stringify(r.els().get('in'));
    for (const f of [
      () => patchEl(ed.doc, 'in', { x: 9000, y: 9000 }),
      () => patchEl(ed.doc, 'in', { text: 'zmienione', color: 'pink' } as any),
      () => ((elsMap(ed.doc).get('in') as Y.Map<any>).get('text') as Y.Text).insert(0, 'X'),
      () => elsMap(ed.doc).delete('in'),
      () => putEl(ed.doc, note('in', { x: 9000, text: 'podmiana' })),
      () => {
        patchEl(ed.doc, 'fr', { x: 9000 });
        patchEl(ed.doc, 'in', { x: 40 });
      },
    ]) {
      ed.take().doc.transact(f);
      assert.equal(JSON.stringify(r.els().get('in')), a);
    }
    assert.throws(() => leadOps(agent('edit'), r, [{ op: 'delete', id: 'in' }]), /lies on one/);
    leadOps(agent('owner'), r, [{ op: 'delete', id: 'in' }]);
    // typing elsewhere, and what lies beside, is free
    ed.take().doc.transact(() => {
      patchEl(ed.doc, 'open', { text: 'moja' });
      putEl(ed.doc, note('beside', { x: 1040, y: 900 }));
      putEl(ed.doc, {
        id: 'ln',
        t: 'line',
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        z: 9,
        from: { id: 'beside' },
        to: { id: 'in' },
      } as El);
    });
    assert.equal(r.els().get('open')!.text, 'moja');
    ed.take().doc.transact(() => {
      patchEl(ed.doc, 'beside', { x: 1300 });
      elsMap(ed.doc).delete('ln');
    });
    assert.equal(r.els().get('beside')!.x, 1300);
    assert.equal(r.els().has('ln'), false, 'a line tied to something outside is not held');
    // put under the cover it is held from then on, and a frame that is covered now holds what already lies on it
    patchEl(ed.take().doc, 'beside', { y: 100 });
    patchEl(ed.take().doc, 'beside', { y: 900 });
    assert.equal(r.els().get('beside')!.y, 100);
    elsMap(boss.take().doc).delete('beside');
    putEl(ed.take().doc, note('late', { x: 5040, y: 40 }));
    patchEl(ed.doc, 'late', { x: 5060 });
    patchEl(boss.take().doc, 'open', { hid: true });
    patchEl(ed.take().doc, 'late', { x: 8000 });
    assert.equal(r.els().get('late')!.x, 5060);
    patchEl(boss.take().doc, 'open', { hid: undefined });
    patchEl(ed.take().doc, 'late', { x: 8000 });
    assert.equal(r.els().get('late')!.x, 8000, 'free again once it is revealed');
    // a lock set by hand is there before and after
    boss.take().doc.transact(() => patchEl(boss.doc, 'in', { lock: true } as any));
  }
  // who leads moves it, and that is what stays from then on; once revealed or unlocked it is ordinary again
  patchEl(boss.take().doc, 'fr', { x: 1100 });
  patchEl(ed.take().doc, 'fr', { x: 0 });
  assert.equal(r.els().get('fr')!.x, 1100);
  boss.take().doc.transact(() => {
    patchEl(boss.doc, 'fr', { hid: undefined });
    patchEl(boss.doc, 'mine', { lock: undefined });
  });
  ed.take().doc.transact(() => {
    patchEl(ed.doc, 'fr', { x: 7 });
    elsMap(ed.doc).delete('mine');
  });
  assert.equal(r.els().get('fr')!.x, 7);
  assert.equal(r.els().get('in')!.lock, true, 'the reveal takes off no lock that was set by hand');
  assert.equal(r.els().has('mine'), false);
  elsMap(boss.take().doc).delete('tab');
  assert.equal(r.els().has('tab'), false, 'who leads deletes a covered table');
  // a board opened again knows from the start what is held
  ed.ws.close();
  boss.ws.close();
  const r2 = board('kept2', [box('fr', { hid: true })]);
  const ed2 = new Tab(r2, true, undefined, 'u2', 'edit');
  elsMap(ed2.doc).delete('fr');
  assert.equal(r2.els().get('fr')!.hid, true);
});
test('the same data in another shape does not get past the checks, and what was deleted comes back as it was', () => {
  const frame = (id: string, o: Partial<El> = {}): El =>
    ({ id, t: 'frame', x: 1000, y: 0, w: 600, h: 400, z: 0, text: 'Na później', ...o }) as El;
  const r = board('shape', [
    note('a'),
    note('cov', { hid: true, text: 'tajne' }),
    note('mine', { lock: 'owner' }),
    frame('fr', { hid: true }),
    note('in', { x: 1040, y: 40, text: 'pod zasłoną' }),
  ]);
  r.doc.transact(() => patchEl(r.doc, 'a', { rx: [{ e: '👍', u: 'u1', n: 'Szef' }] }), 'server');
  const ed = new Tab(r, true, undefined, 'u2', 'edit'),
    boss = new Tab(r, true, undefined, 'u1', 'owner');
  const E = (i: string) => r.els().get(i) as any,
    at = (t: Tab, i: string) => elsMap(t.doc).get(i) as Y.Map<any>,
    plainAll = () => {
      for (const [k, m] of elsMap(r.doc))
        for (const [f, v] of m as Y.Map<any>)
          assert.ok(
            !(v instanceof Y.AbstractType) || (v instanceof Y.Text && (f === 'text' || f === 'desc')),
            `a shared type stayed in ${k}.${f}`,
          );
      for (const name of ['meta', 'threads', 'changes'])
        for (const [k, v] of r.doc.getMap(name))
          assert.ok(!(v instanceof Y.AbstractType), `a shared type stayed in ${name}.${k}`);
    };
  // a cover is `true`. Anything else in its place reads as "not covered", so it must not be accepted in place of a reveal
  for (const v of [1, 0, false, 'true', null]) {
    at(ed, 'cov').set('hid', v);
    assert.equal(E('cov').hid, true, `hid = ${JSON.stringify(v)} does not reveal`);
  }
  at(ed, 'cov').set('hid', new Y.Map());
  assert.equal(E('cov').hid, true, 'nor a shared type in its place');
  const sly = new Y.Map<any>();
  at(ed, 'a').set('hid', sly);
  assert.equal(E('a').hid, undefined);
  ed.take();
  // the lock of the owner written as a text that reads "owner", and taken off the same way
  at(ed, 'a').set('lock', new Y.Text('owner'));
  assert.equal(E('a').lock, undefined, 'a text that reads "owner" is not the lock of the owner');
  at(ed, 'mine').set('lock', new Y.Text(''));
  assert.equal(E('mine').lock, 'owner');
  // who leads cannot leave a shared type there either: nobody could check what it turns into later
  at(boss.take(), 'a').set('color', new Y.Text('pink'));
  boss.doc.transact(() => metaMap(boss.doc).set('bg', new Y.Map([['x', 1]])));
  plainAll();
  assert.equal(r.meta().bg, undefined);
  // a covered frame hides what lies on it, so one made by somebody who does not lead comes uncovered; a covered note cannot turn into one
  ed.take().doc.transact(() => {
    putEl(ed.doc, frame('big', { x: -9000, y: -9000, w: 30000, h: 30000, hid: true }));
    putEl(ed.doc, { ...frame('tab', { hid: true }), t: 'table', rows: 2, cols: 2 } as El);
    putEl(ed.doc, note('copy', { hid: true }));
  });
  assert.equal(E('big').hid, undefined, 'an editor cannot cover the whole board with a new frame');
  assert.equal(E('tab').hid, undefined, 'nor with a table');
  assert.equal(E('copy').hid, true, 'a copy of a covered note stays covered');
  at(ed.take(), 'copy').set('t', 'frame');
  assert.equal(E('copy').t, 'sticky', 'and stays a note');
  assert.equal(r.view(false).hidden.has('a'), false);
  // reactions carry names: only the server writes them
  at(ed, 'a').set('rx', [
    { e: '👍', u: 'u1', n: 'Szef' },
    { e: '❤️', u: 'u1', n: 'Szef' },
  ]);
  assert.deepEqual(E('a').rx, [{ e: '👍', u: 'u1', n: 'Szef' }]);
  at(ed.take(), 'a').delete('rx');
  assert.deepEqual(E('a').rx, [{ e: '👍', u: 'u1', n: 'Szef' }]);
  putEl(ed.doc, note('fan', { rx: [{ e: '🎉', u: 'u1', n: 'Szef' }] } as any));
  assert.equal(E('fan').rx, undefined, 'a new element does not come with reactions of others');
  // a covered frame and what the owner locked cannot even be deleted by somebody who does not lead
  ed.take().doc.transact(() => ['fr', 'mine'].forEach((i) => elsMap(ed.doc).delete(i)));
  assert.equal(E('fr').hid, true);
  assert.equal(E('mine').lock, 'owner');
  // "undo" in an honest browser: what somebody deleted comes back with its cover and its reactions
  ed.take();
  const undo = new Y.UndoManager(elsMap(ed.doc), { trackedOrigins: new Set(['me']) });
  ed.doc.transact(() => ['a', 'cov'].forEach((i) => elsMap(ed.doc).delete(i)), 'me');
  assert.equal(E('cov'), undefined);
  undo.undo();
  assert.equal(r.view(false).hidden.has('in'), true, 'what lies on the covered frame was out of sight all the time');
  assert.equal(E('cov').hid, true);
  assert.equal(E('cov').text, 'tajne');
  assert.deepEqual(E('a').rx, [{ e: '👍', u: 'u1', n: 'Szef' }]);
  // and a browser that brings a deleted element back without its cover does not reveal it
  ed.take().doc.transact(() => elsMap(ed.doc).delete('cov'), 'x');
  putEl(ed.doc, note('cov', { text: 'tajne' }));
  assert.equal(E('cov').hid, true);
  // a vote that runs: the number of votes is not raised by putting a shared type where the vote is described
  r.doc.transact(() => metaMap(r.doc).set('vote', { id: 'v1', on: true, per: 3, by: 'Szef', at: 1 }), 'server');
  for (const t of [ed, boss]) {
    const m = metaMap(t.take().doc);
    t.doc.transact(() => m.set('vote', new Y.Map(Object.entries(m.get('vote') as object))));
    const y = m.get('vote') as unknown;
    if (y instanceof Y.Map) y.set('per', 50);
    assert.equal((r.meta() as any).vote.per, 3);
  }
  plainAll();
  // everybody holds the same in the end
  for (const t of [ed, boss]) {
    t.take();
    assert.deepEqual(readAll(t.doc), r.els());
    assert.deepEqual(metaMap(t.doc).toJSON(), metaMap(r.doc).toJSON());
  }
});
test('comments are written by the server alone; a change of an agent can only be accepted, rejected or taken back', () => {
  const r = board('said', [note('a'), note('b'), note('cov', { hid: true }), note('mine', { lock: 'owner' })]);
  const thread = { id: 't1', x: 0, y: 0, el: 'a', msgs: [{ id: 'm1', by: 'Szef', uid: 'u1', at: 5, text: 'Dobre' }] };
  r.doc.transact(() => threadsMap(r.doc).set('t1', thread as any), 'server');
  const agent = (c: Partial<Change> & { id: string }, apply = false) =>
    r.doc.transact(
      () => {
        const ch = { by: 'Bot', at: 7, status: apply ? 'applied' : 'pending', ...c } as Change;
        if (apply) ch.inv = applyOps(r.doc, ch.ops);
        recordChange(r.doc, ch);
      },
      { agent: 'Bot' },
    );
  agent({ id: 'c1', ops: [{ op: 'update', id: 'a', patch: { text: 'od agenta' } }] });
  agent({ id: 'c2', ops: [{ op: 'update', id: 'cov', patch: { hid: null as any } }] });
  agent({ id: 'c3', ops: [{ op: 'update', id: 'b', patch: { hid: true } }] }, true);
  agent({ id: 'c4', ops: [{ op: 'update', id: 'b', patch: { color: 'pink' } }] });
  agent({ id: 'c5', ops: [{ op: 'update', id: 'b', patch: { text: 'b2' } }] }, true);
  const ed = new Tab(r, true, undefined, 'u2', 'edit'),
    boss = new Tab(r, true, undefined, 'u1', 'owner');
  const T = () => threadsMap(r.doc).toJSON(),
    C = (i: string) => readChange(r.doc, i),
    E = (i: string) => r.els().get(i) as any;
  // comments
  for (const t of [ed, boss]) {
    const m = threadsMap(t.doc);
    m.set('forged', {
      id: 'forged',
      x: 0,
      y: 0,
      msgs: [{ id: 'm9', by: 'Szef', uid: 'u1', at: 9, text: 'Podszyty' }],
    } as any);
    m.set('t1', { ...thread, msgs: [{ ...thread.msgs[0], text: 'Zmienione' }] } as any);
    assert.deepEqual(T(), { t1: thread }, 'a browser writes no comment and changes none');
    m.delete('t1');
    assert.deepEqual(T(), { t1: thread }, 'and removes none: that goes through the server, which knows who asks');
    m.set('t1', new Y.Map(Object.entries(thread)) as any);
    assert.deepEqual(T(), { t1: thread });
    assert.ok(!(threadsMap(r.doc).get('t1') instanceof Y.AbstractType));
    assert.deepEqual(threadsMap(t.take().doc).toJSON(), { t1: thread }, 'their own tab is put right');
  }
  // changes of agents: none is made up, and what one does is not altered
  const m = changesMap(ed.doc);
  m.set('made', { id: 'made', by: 'Asystent właściciela', at: 1, status: 'pending', ops: C('c1')!.ops } as any);
  assert.equal(C('made'), undefined, 'a browser cannot make a change and sign it as an agent');
  m.set('c1', { ...C('c1')!, ops: [{ op: 'delete', id: 'b' }] } as any);
  assert.deepEqual(C('c1')!.ops, [{ op: 'update', id: 'a', patch: { text: 'od agenta' } }]);
  m.set('c1', { ...C('c1')!, by: 'Szef' } as any);
  assert.equal(C('c1')!.by, 'Bot');
  m.delete('c1');
  assert.equal(C('c1')!.status, 'pending', 'a change that waits is not cleared away');
  m.set('c1', { ...C('c1')!, status: 'applied', inv: [] } as any);
  assert.equal(C('c1')!.status, 'pending');
  // accepting leaves for "Undo" only the reverse of the change: whoever clicks it later does it with their own rights
  m.set('c1', { ...C('c1')!, status: 'accepted', inv: [{ op: 'delete', id: 'mine' }] } as any);
  assert.equal(C('c1')!.status, 'pending', 'an "undo" that deletes something else is refused');
  m.set('c1', {
    ...C('c1')!,
    status: 'accepted',
    inv: [{ op: 'update', id: 'a', patch: { text: 'a', hid: true } }],
  } as any);
  assert.equal(C('c1')!.status, 'pending', 'and one that reaches a field the change did not touch');
  m.set('c1', { ...C('c1')!, status: 'accepted' } as any);
  assert.equal(C('c1')!.status, 'pending', 'and none at all');
  // the honest way: what the browser of an editor does on Accept and on Undo
  const decide = (t: Tab, id: string, ok: boolean) =>
    t.take().doc.transact(() => {
      const c = readChange(t.doc, id)!;
      if (ok) recordChange(t.doc, { ...c, inv: applyOps(t.doc, c.ops), status: 'accepted' });
      else recordChange(t.doc, { ...c, status: 'rejected' });
    });
  const revert = (t: Tab, id: string) =>
    t.take().doc.transact(() => {
      const c = readChange(t.doc, id)!;
      applyOps(t.doc, c.inv!);
      recordChange(t.doc, { ...c, status: 'undone' });
    });
  // somebody with a link takes part in the meeting and decides nothing about the work of an agent, whatever their browser sends
  m.set('c1', { ...C('c1')!, status: 'rejected' } as any);
  assert.equal(C('c1')!.status, 'pending', 'a guest does not reject');
  m.set('c1', { ...C('c1')!, status: 'accepted', inv: [{ op: 'update', id: 'a', patch: { text: 'a' } }] } as any);
  assert.equal(C('c1')!.status, 'pending', 'nor accept');
  m.set('c5', { ...C('c5')!, status: 'undone' } as any);
  assert.equal(C('c5')!.status, 'applied', 'nor take back');
  m.delete('c5');
  assert.equal(C('c5')!.status, 'applied', 'nor clear away');
  // the same person with an account
  run(
    'INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,?,?,?)',
    'u2',
    'ed-said@example.com',
    'Ed',
    '',
    0,
    1,
  );
  decide(ed, 'c1', true);
  assert.equal(C('c1')!.status, 'accepted');
  assert.equal(E('a').text, 'od agenta');
  revert(ed, 'c1');
  assert.equal(C('c1')!.status, 'undone');
  assert.equal(E('a').text, 'a');
  revert(ed, 'c5');
  assert.equal(C('c5')!.status, 'undone', 'an applied change is taken back by an editor');
  assert.equal(E('b').text, 'b');
  m.set('c5', { ...C('c5')!, status: 'accepted' } as any);
  assert.equal(C('c5')!.status, 'undone', 'what is over does not come back to life');
  // a cover, the lock of the owner, a question: decided by who leads
  decide(ed, 'c2', true);
  assert.equal(C('c2')!.status, 'pending', 'an editor does not reveal by accepting a proposal');
  assert.equal(E('cov').hid, true);
  revert(ed, 'c3');
  assert.equal(C('c3')!.status, 'applied', 'nor by taking back a change that covered');
  assert.equal(E('b').hid, true);
  decide(ed, 'c4', false);
  assert.equal(C('c4')!.status, 'rejected', 'rejecting is for everybody who edits');
  decide(boss, 'c2', true);
  assert.equal(C('c2')!.status, 'accepted');
  assert.equal(E('cov').hid, undefined);
  revert(boss, 'c3');
  assert.equal(C('c3')!.status, 'undone');
  assert.equal(E('b').hid, undefined);
  // old ones are cleared away by the browser as before
  changesMap(ed.take().doc).delete('c4');
  assert.equal(C('c4'), undefined);
  for (const t of [ed, boss]) {
    t.take();
    assert.deepEqual(readAll(t.doc), r.els());
    assert.deepEqual(changesMap(t.doc).toJSON(), changesMap(r.doc).toJSON());
    assert.deepEqual(threadsMap(t.doc).toJSON(), T());
  }
});
test('two mailboxes are one person only where the mail company says so', async () => {
  const { mailKey: k } = await import('../src/server/demo');
  const G = 'Gmail.com';
  assert.equal(k(`A.la+x@${G}`), k('ala@googlemail.com'));
  assert.equal(k('ala+x@outlook.com'), k('ala@outlook.com'));
  assert.notEqual(k('ala+x@example.com'), k('ala@example.com'));
  assert.notEqual(k('a.la@example.com'), k('ala@example.com'));
});
test('versions have a shelf: one saved by hand counts itself, a demo account has a small shelf for all its boards, and what the program saves by itself makes room', () => {
  run(
    'INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,?,?,?)',
    'd1',
    'gosc-1@demo.invalid',
    'Gość',
    '',
    0,
    Date.now(),
  );
  const a = board('shelf-a', [note('a', { text: 'x'.repeat(400) })]),
    b = board('shelf-b', [note('a')]);
  run("UPDATE boards SET owner_id='d1' WHERE id IN ('shelf-a','shelf-b')");
  const usual = board('shelf-u', [note('a')]);
  const fill = (id: string, boardId: string, bytes: number, at: number, auto: 0 | 1, label: string | null = null) =>
    run(
      'INSERT INTO snapshots(id,board_id,at,label,by_name,auto,count,data) VALUES(?,?,?,?,?,?,1,zeroblob(?))',
      id,
      boardId,
      at,
      label,
      'Ktoś',
      auto,
      bytes,
    );
  const ids = (boardId: string) =>
    (db.prepare('SELECT id FROM snapshots WHERE board_id=? ORDER BY at, rowid').all(boardId) as { id: string }[]).map(
      (x) => x.id,
    );
  const now = Date.now();
  // by hand: the shelf of a demo account is 20 MB for all its boards, and the new version counts
  assert.equal(R.keeps('shelf-a', 19e6), true);
  assert.equal(R.keeps('shelf-a', 21e6), false);
  fill('hand-b', 'shelf-b', 20e6 - 40, now - 9000, 0);
  assert.equal(R.keeps('shelf-a', 30), true);
  assert.equal(R.keeps('shelf-a', 60), false, 'the other board of the same account fills the same shelf');
  assert.equal(
    a.snapshot('ręcznie', 'Gość', false, (n) => R.keeps('shelf-a', n)),
    null,
    'nothing is written when it does not fit',
  );
  assert.deepEqual(ids('shelf-a'), []);
  // any other board has its own, bigger shelf
  assert.equal(R.keeps('shelf-u', 199e6), true);
  assert.equal(R.keeps('shelf-u', 201e6), false);
  assert.ok(usual.snapshot('ręcznie', 'Szef', false, (n) => R.keeps('shelf-u', n)));
  // by itself: the newest stay, as many as fit in 8 MB on a board of a demo account; copies made before going back count here
  fill('auto-1', 'shelf-a', 3e6, now - 5000, 1);
  fill('auto-2', 'shelf-a', 3e6, now - 4000, 1);
  fill('auto-3', 'shelf-a', 3e6, now - 3000, 1);
  fill('before-1', 'shelf-a', 3e6, now - 2000, 0, 'przed przywróceniem / before restore');
  const fresh = a.snapshot(null, null, true)!;
  assert.deepEqual(ids('shelf-a'), ['auto-3', 'before-1', fresh]);
  assert.deepEqual(ids('shelf-b'), ['hand-b'], 'what somebody saved by hand is never dropped to make room');
  // on any other board the same four fit easily
  for (const [i, n] of ['auto-1', 'auto-2', 'auto-3'].entries()) fill('u-' + n, 'shelf-u', 3e6, now - 5000 + i, 1);
  usual.snapshot(null, null, true);
  assert.equal(ids('shelf-u').length, 5);
  run("DELETE FROM snapshots WHERE board_id IN ('shelf-a','shelf-b','shelf-u')");
});
test('pictures inside a downloaded SVG have a budget in bytes: near its end a big picture gives way to its small copy', async () => {
  const { embed } = await import('../src/server/render');
  const dir = path.join(process.env.DATA_DIR!, 'files', 'budget1');
  mkdirSync(dir, { recursive: true });
  const dot = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const big = (n: number) => Buffer.concat([dot, Buffer.alloc(n)]);
  writeFileSync(path.join(dir, 'aaaaaaaa1.png'), big(1.5e6));
  writeFileSync(path.join(dir, 'aaaaaaaa2.png'), big(1.5e6));
  writeFileSync(path.join(dir, 'aaaaaaaa2.s.png'), dot);
  writeFileSync(path.join(dir, 'aaaaaaaa3.png'), big(1.5e6));
  const len = (s: string | null) => (s ? s.length : 0);
  const img = embed('budget1', Infinity, 3e6);
  assert.ok(len(img('/f/budget1/aaaaaaaa1.png')) > 2e6, 'the first one whole');
  assert.ok(len(img('/f/budget1/aaaaaaaa2.png')) < 1000 && len(img('/f/budget1/aaaaaaaa2.png')) > 50, 'a small copy');
  assert.equal(img('/f/budget1/aaaaaaaa3.png'), null, 'no small copy: left out');
  const all = embed('budget1');
  for (const n of [1, 2, 3])
    assert.ok(len(all(`/f/budget1/aaaaaaaa${n}.png`)) > 2e6, 'with room for all, all are whole');
});
test('an agent that comes when many pictures are being drawn is told to wait, not that something broke', async () => {
  const { pngOf } = await import('../src/server/render'),
    { TOOLS, ToolError } = await import('../src/server/tools');
  board('queue', [note('a')]);
  const l = [note('a')],
    line = [...Array(60)].map(() => pngOf('queue', l, () => undefined));
  const see = () =>
    TOOLS.find((t) => t.name === 'view_board')!.run(
      { userId: 'u1', name: 'Agent', level: 'read' } as any,
      { board_id: 'queue', guides: false } as any,
    );
  await assert.rejects(
    async () => see(),
    (e: Error) => e instanceof ToolError && /few seconds/.test(e.message),
  );
  await assert.rejects(() => pngOf('queue', l, () => undefined, { wait: 15 }), /slow_down/);
  await Promise.all(line);
  assert.ok(((await see()) as any).png.length > 100);
});
test('what is asked on every sign-in and by the daily tidying finds its rows through an index, not by reading whole tables', () => {
  const plan = (sql: string) =>
    (db.prepare('EXPLAIN QUERY PLAN ' + sql).all() as { detail: string }[]).map((r) => r.detail).join(' | ');
  for (const [sql, index] of [
    ["DELETE FROM sessions WHERE user_id='u' AND hash<>'h'", 'session_user'],
    ["SELECT hash FROM sessions WHERE as_user='u' AND user_id IS NULL", 'session_as'],
    ["DELETE FROM sessions WHERE as_user='u'", 'session_as'],
    ['SELECT hash FROM sessions WHERE expires<5', 'session_end'],
    ["SELECT count(*) n FROM tokens WHERE user_id='u' AND kind='pat'", 'token_user'],
    ["DELETE FROM tokens WHERE user_id='u'", 'token_user'],
    ["DELETE FROM votes WHERE board_id='b'", 'vote_board'],
    ['UPDATE boards SET was=NULL, was_e=NULL, was_at=NULL WHERE was_at<5', 'board_was'],
    ['SELECT id FROM boards WHERE deleted IS NOT NULL AND deleted<5', 'board_bin'],
  ]) {
    const p = plan(sql);
    assert.ok(p.includes(index), `${sql}: ${p}`);
    assert.ok(!/\bSCAN\b/.test(p), `${sql}: ${p}`);
  }
});

test('a board that is deleted leaves no note about its tidying in memory', () => {
  made.push('gone1');
  run(
    'INSERT INTO boards(id,title,owner_id,created,updated,doc) VALUES(?,?,?,?,?,?)',
    'gone1',
    'B',
    'u1',
    Date.now(),
    Date.now() - 2 * 864e5,
    R.initialDoc('B', [note('a1')]),
  );
  const before = R.triedCount();
  R.slim('gone1', 1); // nothing to drop in a fresh board, and the program remembers that it looked
  assert.equal(R.triedCount(), before + 1);
  R.closeRoom('gone1'); // what moving to the bin and deleting for good both do
  assert.equal(R.triedCount(), before);
});

test('a search looks into a closed board without keeping it open', () => {
  board('g1', [note('a', { text: 'szukane słowo' })]);
  R.closeRoom('g1');
  assert.equal(
    R.glance('g1', (r) => [...r.view(true).els.values()].some((e) => e.text === 'szukane słowo')),
    true,
  );
  assert.equal(R.openRoom('g1'), undefined);
  const r = R.room('g1');
  assert.equal(
    R.glance('g1', (x) => x),
    r,
    'an open board is used as it is',
  );
});
test('what is packed while people wait or work is packed the fast way, and read back whole', () => {
  // the ninth byte of a gzip file says how it was packed: 4 is the fastest way, 0 the usual one
  const how = (gz: Uint8Array) => gz[8];
  const r = board('quick1', [note('a', { text: 'spakowane' })]);
  const t = new Tab(r, true);
  const pack = t.ws.sent.find((b) => b[0] === 3)!;
  const d = dec.createDecoder(pack);
  dec.readVarUint(d);
  assert.equal(how(dec.readVarUint8Array(d)), 4);
  assert.equal(t.text('a'), 'spakowane');
  const data = (id: string | null) => new Uint8Array(one('SELECT data FROM snapshots WHERE id=?', id).data);
  const busy = data(r.snapshot('przy ludziach', 'Ola'));
  assert.equal(how(busy), 4, 'somebody is on the board');
  assert.equal(JSON.parse(gunzipSync(busy).toString())[0].text, 'spakowane');
  t.ws.close();
  assert.equal(how(data(r.snapshot('po spotkaniu', 'Ola'))), 0, 'nobody is there: the small way');
});
test('a board without a name is stored as "Untitled", in the main language of the program', () => {
  const r = board('noname1', [note('a')]);
  const t = new Tab(r, true, undefined, 'u1', 'owner');
  t.doc.getMap('meta').set('title', '   ');
  patchEl(t.doc, 'a', { text: 'bez nazwy' });
  r.save();
  assert.equal(one('SELECT title FROM boards WHERE id=?', 'noname1').title, 'Untitled');
});
test('a page asks "are you there?" and is answered, after what it sent before the question was taken', () => {
  const r = board('ping1', [note('a')]);
  const t = new Tab(r, true),
    viewer = new Tab(r, true, undefined, 'u2', 'view');
  assert.equal(t.take().json.find((j) => j.t === 'hello').v, PROTO, 'the greeting says that questions are answered');
  patchEl(t.doc, 'a', { text: 'przed pytaniem' });
  t.ws.say(new Uint8Array([PING]));
  assert.equal(t.take().pongs, 1);
  assert.equal(readAll(r.doc).get('a')!.text, 'przed pytaniem');
  viewer.ws.say(new Uint8Array([PING]));
  assert.equal(viewer.take().pongs, 1, 'whoever only looks is answered too');
  assert.equal(t.take().pongs, 1, 'and nobody else hears it');
});
test('the more people on a board, the fewer pictures each fetches at once; a small group is told nothing new', () => {
  assert.deepEqual([1, 5, 13, 14, 20, 40, 60, 200].map(R.picturesFor), [6, 6, 6, 5, 4, 2, 1, 1]);
  for (let n = 7; n <= R.PICTURES; n++) assert.ok(n * R.picturesFor(n) <= R.PICTURES, `${n} people`);
  const r = board('pics1', [note('a')]),
    told = (x: Tab) =>
      x.json
        .splice(0)
        .filter((j) => 'pics' in j)
        .map((j) => j.pics),
    l = [new Tab(r, true)];
  assert.deepEqual(told(l[0]), [6]);
  while (l.length < 13) l.push(new Tab(r, true));
  assert.deepEqual(told(l[0].take()), [], 'up to 13 people nothing changes');
  while (l.length < 40) l.push(new Tab(r, true));
  assert.deepEqual(told(l[39]), [2], 'whoever comes last knows at once');
  assert.equal(told(l[0].take()).at(-1), 2, 'and the first one is told');
});
test('a board that cannot be written down: people on it are told while it lasts, the health check says so after a quarter of a minute, and both end when saving works again', () => {
  const r = board('f2', [note('a')]);
  const t = new Tab(r, true);
  patchEl(t.doc, 'a', { text: 'ważne' });
  const news = (x: Tab) =>
    x
      .take()
      .json.filter((j) => j.t === 'unsaved')
      .map((j) => j.on);
  db.exec(
    "CREATE TRIGGER full BEFORE UPDATE ON boards WHEN new.id='f2' BEGIN SELECT RAISE(ABORT, 'the disk is full'); END",
  );
  const err = console.error;
  console.error = () => {};
  try {
    r.save();
    assert.equal(r.unsaved, true);
    assert.deepEqual(news(t), [true]);
    r.save();
    assert.deepEqual(news(t), [true], 'told once, not at every try');
    assert.deepEqual(news(new Tab(r, true, undefined, 'u2')), [true], 'who comes in meanwhile hears it too');
    assert.equal(R.stuck(Date.now() + 5e3), false, 'a short hiccup is not an alarm');
    assert.equal(R.stuck(Date.now() + 16e3), true);
  } finally {
    db.exec('DROP TRIGGER full');
    console.error = err;
  }
  r.save();
  assert.equal(r.unsaved, false);
  assert.deepEqual(news(t), [true, false]);
  assert.equal(R.stuck(Date.now() + 60e3), false);
  const d = new Y.Doc();
  Y.applyUpdate(d, new Uint8Array(one('SELECT doc FROM boards WHERE id=?', 'f2').doc));
  assert.equal(readAll(d).get('a')!.text, 'ważne');
});
test('the picture for the list of boards is drawn from a closed board without keeping it open', async () => {
  const { thumb } = await import('../src/server/thumbs');
  board('g2', [note('a', { text: 'na obrazku' })]);
  R.closeRoom('g2');
  const png = await thumb('g2', one('SELECT updated FROM boards WHERE id=?', 'g2').updated, false);
  assert.ok(png && png.length > 100);
  assert.equal(R.openRoom('g2'), undefined);
});
test('closing the program: nothing arrives after the last save, one bad board does not stop the others', () => {
  const a = board('b3', [note('a')]),
    b = board('b4', [note('a')]),
    c = board('b5again', [note('a')]);
  // the disk does not take this one at the first try, and does a moment later
  const tc = new Tab(c, true);
  patchEl(tc.doc, 'a', { text: 'trzecia' });
  const real = c.save.bind(c);
  let tries = 0;
  c.save = () => {
    if (tries++ > 0) real();
  };
  const ta = new Tab(a, true),
    tb = new Tab(b, true);
  patchEl(ta.doc, 'a', { text: 'pierwsza' });
  patchEl(tb.doc, 'a', { text: 'druga' });
  const stored = (id: string) => {
    const d = new Y.Doc();
    Y.applyUpdate(d, new Uint8Array(one('SELECT doc FROM boards WHERE id=?', id).doc));
    return readAll(d).get('a')!.text;
  };
  const save = a.save;
  a.save = () => {
    throw new Error('broken board');
  };
  const err = console.error;
  console.error = () => {};
  try {
    R.shut();
  } finally {
    console.error = err;
    a.save = save;
  }
  assert.equal(stored('b4'), 'druga', 'the other board is written');
  assert.equal(stored('b5again'), 'trzecia', 'a board that failed once is tried again before the end');
  assert.equal(ta.ws.readyState, 3);
  assert.equal(tb.ws.readyState, 3);
  tb.ws.readyState = 1;
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  const late = new Y.Doc();
  Y.applyUpdate(late, Y.encodeStateAsUpdate(tb.doc));
  late.on('update', (u: Uint8Array) => sync.writeUpdate(e, u));
  patchEl(late, 'a', { text: 'za późno' });
  tb.ws.say(enc.toUint8Array(e));
  assert.equal(readAll(b.doc).get('a')!.text, 'druga', 'a message that comes after closing is not taken');
  b.doc.transact(() => patchEl(b.doc, 'a', { text: 'agent zdążył' }), { agent: 'Robot' });
  assert.equal(stored('b4'), 'agent zdążył', 'what still changes a board is written at once');
  const no = new Sock();
  b.join(no as any, 'u1', 'Osoba', () => 'edit');
  assert.equal(no.code, 1012);
});
