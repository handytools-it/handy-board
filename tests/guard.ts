// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Permission predicates and ordinary collaboration, with a temporary database and in-memory connections. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { elsMap, metaMap, patchEl, putEl, readAll } from '../src/shared/ops';
import type { El, Role } from '../src/shared/types';

const data = mkdtempSync(path.join(tmpdir(), 'hb-guard-'));
process.env.DATA_DIR = data;
process.env.SETUP_TOKEN = 't';
const { db, run } = await import('../src/server/db');
const { Room, initialDoc } = await import('../src/server/rooms');
const { leadOps } = await import('../src/server/tools');
run(
  'INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,?,?,?)',
  'host',
  'host@example.com',
  'Host',
  'x',
  1,
  Date.now(),
);
const note = (id: string, extra: Partial<El> = {}): El => ({
  id,
  t: 'sticky',
  x: 0,
  y: 0,
  w: 180,
  h: 180,
  z: 1,
  text: id,
  ...extra,
});
const rooms: InstanceType<typeof Room>[] = [];
const tabs: Tab[] = [];
function board(id: string, els: El[] = []) {
  run(
    'INSERT INTO boards(id,title,owner_id,created,updated,doc) VALUES(?,?,?,?,?,?)',
    id,
    id,
    'host',
    Date.now(),
    Date.now(),
    initialDoc(id, els),
  );
  const r = new Room(id);
  rooms.push(r);
  return r;
}
class Sock extends EventEmitter {
  sent: Uint8Array[] = [];
  readyState = 1;
  bufferedAmount = 0;
  send(b: Uint8Array) {
    this.sent.push(b);
  }
  close() {
    this.readyState = 3;
    this.emit('close');
  }
  terminate() {
    this.close();
  }
  say(b: Uint8Array) {
    if (this.readyState === 1) this.emit('message', Buffer.from(b));
  }
}
class Tab {
  doc = new Y.Doc();
  ws = new Sock();
  online = true;
  requests = 0;
  constructor(
    public r: InstanceType<typeof Room>,
    public who: string,
    public role: Role = 'edit',
    whole = false,
  ) {
    tabs.push(this);
    this.doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== this && this.online) this.update(u);
    });
    this.connect(whole);
  }
  update(u: Uint8Array) {
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    sync.writeUpdate(e, u);
    this.ws.say(enc.toUint8Array(e));
  }
  connect(whole = false) {
    this.r.join(this.ws as any, this.who, this.who, () => this.role, this.r.epoch, whole);
    if (!whole) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeSyncStep1(e, this.doc);
      this.ws.say(enc.toUint8Array(e));
    }
    this.take();
  }
  take() {
    let n = 0;
    while (this.ws.sent.length) {
      assert.ok(++n < 100, 'synchronization terminates');
      const d = dec.createDecoder(this.ws.sent.shift()!);
      const k = dec.readVarUint(d);
      if (k === 3) Y.applyUpdateV2(this.doc, gunzipSync(dec.readVarUint8Array(d)), this);
      else if (k === 0) {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        const sub = sync.readSyncMessage(d, e, this.doc, this);
        if (sub === 0) this.requests++;
        if (enc.length(e) > 1) this.ws.say(enc.toUint8Array(e));
      }
    }
  }
  reconnect() {
    this.ws.close();
    this.ws = new Sock();
    this.online = true;
    this.connect();
  }
}
function clean(r: InstanceType<typeof Room>) {
  assert.equal(r.doc.store.pendingStructs, null);
  assert.equal(r.doc.store.pendingDs, null);
}
try {
  const r = board('collaboration');
  const a = new Tab(r, 'alice', 'edit', true),
    b = new Tab(r, 'bob');
  putEl(a.doc, note('a', { uid: 'alice' }));
  b.take();
  putEl(b.doc, note('b', { uid: 'bob' }));
  a.take();
  assert.equal(r.els().size, 2);
  // An ordinary tab has two unsent text edits; only the later packet arrives. The server asks that same tab for the missing difference.
  a.online = false;
  patchEl(a.doc, 'a', { text: 'first' });
  const before = Y.encodeStateVector(a.doc);
  patchEl(a.doc, 'a', { text: 'first and second' });
  const count = a.requests;
  a.update(Y.encodeStateAsUpdate(a.doc, before));
  clean(r);
  a.take();
  assert.equal(a.requests, count + 1);
  assert.equal(r.els().get('a')?.text, 'first and second');
  clean(r);
  b.take();
  assert.equal(readAll(b.doc).get('a')?.text, 'first and second');
  a.ws.close();
  patchEl(a.doc, 'a', { text: 'offline work' });
  patchEl(b.doc, 'b', { text: 'online work' });
  a.reconnect();
  b.take();
  assert.equal(readAll(a.doc).get('b')?.text, 'online work');
  assert.equal(readAll(b.doc).get('a')?.text, 'offline work');
  clean(r);
  console.log('  ok  two people, missing packet, bounded resynchronization and reconnect');

  // An offline deletion can arrive before the note it deletes. No deferred delete remains, and the same tab supplies the complete difference.
  a.online = false;
  putEl(a.doc, note('temporary', { uid: 'alice' }));
  const deletionBase = Y.encodeStateVector(a.doc);
  elsMap(a.doc).delete('temporary');
  a.update(Y.encodeStateAsUpdate(a.doc, deletionBase));
  clean(r);
  a.take();
  clean(r);
  assert.equal(r.els().has('temporary'), false);
  a.online = true;

  // Older saves may contain an incomplete ordinary edit. Loading and saving removes that deferred part.
  const source = new Y.Doc(),
    stored = new Y.Doc();
  putEl(source, note('saved', { uid: 'alice' }));
  const missing = Y.encodeStateVector(source);
  patchEl(source, 'saved', { text: 'saved offline' });
  Y.applyUpdate(stored, Y.encodeStateAsUpdate(source, missing));
  assert.ok(stored.store.pendingStructs);
  const loaded = board('loaded');
  loaded.destroy();
  rooms.splice(rooms.indexOf(loaded), 1);
  run('UPDATE boards SET doc=? WHERE id=?', Y.encodeStateAsUpdate(stored), 'loaded');
  const reopened = new Room('loaded');
  rooms.push(reopened);
  clean(reopened);
  assert.equal(reopened.dirty, true);
  reopened.save();
  source.destroy();
  stored.destroy();

  // A tab from the previous epoch brings its own work over and finishes the exchange.
  r.save();
  const previous = Y.encodeStateAsUpdate(r.doc);
  run(
    'UPDATE boards SET was=?,was_e=epoch,was_at=?,doc=?,epoch=epoch+1 WHERE id=?',
    previous,
    Date.now(),
    initialDoc(r.id, [...r.els().values()]),
    r.id,
  );
  const current = new Room(r.id);
  rooms.push(current);
  a.online = false;
  patchEl(a.doc, 'a', { text: 'back from the previous epoch' });
  a.ws.close();
  a.ws = new Sock();
  current.join(a.ws as any, 'alice', 'Alice', () => 'edit', r.epoch);
  a.take();
  assert.equal(current.els().get('a')?.text, 'back from the previous epoch');
  assert.equal(current.past?.doc.store.pendingStructs, null);
  assert.equal(current.past?.doc.store.pendingDs, null);
  clean(current);
  console.log('  ok  deferred deletes, stored incomplete data and previous epoch recovery');

  const p = board('private', [note('own', { uid: 'alice', pv: 'round' }), note('other', { uid: 'bob', pv: 'round' })]);
  p.doc.transact(() => metaMap(p.doc).set('priv', { id: 'round' }), 'server');
  for (const patch of [{ text: 'x' }, { desc: 'x' }, { uid: 'alice' }, { pv: null }, { 'd.answer': 'x' }])
    assert.equal(p.privateOps([{ op: 'update', id: 'other', patch: patch as Partial<El> }], 'alice'), true);
  assert.equal(p.privateOps([{ op: 'delete', id: 'other' }], 'alice'), true);
  assert.equal(p.privateOps([{ op: 'add', el: note('new', { uid: 'bob', pv: 'round' }) }], 'alice'), true);
  assert.equal(p.privateOps([{ op: 'update', id: 'own', patch: { text: 'mine' } }], 'alice'), false);
  assert.equal(p.privateOps([{ op: 'update', id: 'other', patch: { x: 200, color: 'blue' } }], 'alice'), false);
  const author = new Tab(p, 'alice'),
    guest = new Tab(p, 'guest-session-id');
  patchEl(author.doc, 'own', { text: 'my private work' });
  putEl(guest.doc, note('guest', { uid: 'guest-session-id', pv: 'round' }));
  patchEl(author.doc, 'other', { x: 220, color: 'blue' });
  assert.equal(p.els().get('own')?.text, 'my private work');
  assert.equal(p.els().get('guest')?.uid, 'guest-session-id');
  assert.equal(p.els().get('other')?.x, 220);
  // a browser that does not keep the rules: somebody else's private note stays as it was, and nobody signs one with another name
  patchEl(author.doc, 'other', { text: 'not mine', pv: undefined, uid: 'alice' });
  assert.equal(p.els().get('other')?.text, 'other');
  assert.equal(p.els().get('other')?.pv, 'round');
  assert.equal(p.els().get('other')?.uid, 'bob');
  elsMap(author.doc).delete('other');
  assert.equal(p.els().get('other')?.text, 'other');
  putEl(author.doc, note('signed', { uid: 'bob', pv: 'round' }));
  assert.equal(p.els().get('signed')?.uid, 'alice');
  assert.equal(p.els().get('signed')?.pv, 'round');
  author.take();
  const undo = new Y.UndoManager(elsMap(author.doc));
  patchEl(author.doc, 'own', { text: 'another sentence' });
  undo.undo();
  assert.equal(p.els().get('own')?.text, 'my private work');
  undo.destroy();
  const version = p.snapshot('before another edit', 'Alice')!;
  patchEl(author.doc, 'own', { text: 'newer private work' });
  assert.equal(p.restore(version, 'Someone', false), true);
  assert.equal(p.els().get('own')?.text, 'newer private work');
  assert.equal(p.restore(version, 'Host', true), true);
  assert.equal(p.els().get('own')?.text, 'my private work');

  const actor = { userId: 'alice', name: 'Alice', level: 'write' as const, role: () => 'edit' as const };
  assert.throws(() => leadOps(actor, p, [{ op: 'delete', id: 'other' }]));
  p.doc.transact(() => metaMap(p.doc).delete('priv'), 'server');
  assert.equal(p.privateOps([{ op: 'update', id: 'other', patch: { text: 'shared now' } }], 'alice'), false);
  console.log('  ok  private ownership predicates, tools, author and guest edits, layout and reveal');

  const m = board('movement', [
    note('free'),
    note('locked', { lock: 'owner', x: 1000 }),
    note('covered', { hid: true, x: 1200 }),
    note('frame', { t: 'frame', hid: true, x: 2000, w: 400, h: 400 }),
    note('inside', { x: 2050 }),
    note('private', { x: 3000, uid: 'bob', pv: 'round' }),
  ]);
  m.doc.transact(() => metaMap(m.doc).set('priv', { id: 'round' }), 'server');
  const ids = ['free', 'locked', 'covered', 'inside', 'private'];
  assert.deepEqual(
    ids.filter((id) => m.mayMove(id, false)),
    ['free', 'covered', 'private'],
  );
  assert.deepEqual(
    ids.filter((id) => m.mayMove(id, true)),
    ids,
  );
  console.log('  ok  live movement selection preserves permitted elements');
  // the trick this file is for: a change that waits for something only the leader will send must not go in with the leader's rights
  const w = board('waiting', [note('locked', { lock: 'owner' }), note('plain')]);
  const lead = new Tab(w, 'host', 'owner'),
    low = new Tab(w, 'alice');
  const ahead = new Y.Doc();
  Y.applyUpdate(ahead, Y.encodeStateAsUpdate(low.doc));
  ahead.clientID = lead.doc.clientID;
  patchEl(ahead, 'plain', { x: 1 });
  const from = Y.encodeStateVector(ahead);
  ahead.clientID = low.doc.clientID;
  ahead.transact(() => {
    patchEl(ahead, 'plain', { x: 2 });
    patchEl(ahead, 'locked', { text: 'taken', lock: undefined });
  });
  low.update(Y.encodeStateAsUpdate(ahead, from));
  clean(w);
  patchEl(lead.doc, 'plain', { x: 3 });
  assert.equal(w.els().get('locked')?.text, 'locked');
  assert.equal(w.els().get('locked')?.lock, 'owner');
  assert.equal(w.els().get('plain')?.x, 3);
  console.log('  ok  a change that waits for the leader never gets the rights of the leader');
  const ordinary = board('ordinary', [note('shared', { uid: 'bob' })]);
  const editor = new Tab(ordinary, 'alice');
  const history = new Y.UndoManager(elsMap(editor.doc));
  elsMap(editor.doc).delete('shared');
  history.undo();
  assert.equal(ordinary.els().get('shared')?.uid, 'bob');
  history.destroy();
  console.log('  ok  author undo, version restore and ordinary undo preserve authorship');
} finally {
  for (const t of tabs) {
    t.ws.close();
    t.doc.destroy();
  }
  for (const r of rooms) {
    r.save();
    r.destroy();
  }
  db.close();
  rmSync(data, { recursive: true, force: true });
}
