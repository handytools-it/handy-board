// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A board that is open in this tab, in the place of the room a server would hold (server/rooms.ts). It keeps the document, writes it to the browser's own database and passes every change to other tabs of the same browser, so two tabs work on one board like two people. */
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { LIVE } from '../../shared/live';
import { hiddenIds, coverOf } from '../../shared/layout';
import type { Get } from '../../shared/geometry';
import { type El, newId, type Step } from '../../shared/types';
import { elsMap, metaMap, patchEl, putEl, readAll, readMeta, readThreads, tidyThreads } from '../../shared/ops';
import { cleanEl } from '../../shared/valid';
import type { Pipe } from './patch';
import * as store from './store';

/** The most a board may weigh, as on a server (MAX_BOARD_MB). Pictures and PDFs are counted apart. */
export const MAX_BOARD = 10 * 1024 * 1024;
export type Row = {
  id: string;
  title: string;
  created: number;
  updated: number;
  deleted?: number;
  /** the space it lies in */ space?: string;
};
export type Snap = {
  id: string;
  at: number;
  label: string | null;
  by: string | null;
  auto: boolean;
  count: number;
  data: string;
};
const BEFORE = 'przed przywróceniem / before restore',
  AUTO = 24,
  KEPT = 100;
/** This tab. A lock with its name is held as long as the tab lives, so other tabs can tell a closed tab from a quiet one. */
export const TAB = newId();
const locks = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
void locks?.request('hb-try-tab-' + TAB, () => new Promise(() => {}));
/** Told when writing to the browser fails: `full` when there is no room left. */
let trouble: (why: 'full' | 'fail') => void = () => {};
export const onTrouble = (f: typeof trouble) => {
  trouble = f;
};

const msg = (kind: number, f: (e: enc.Encoder) => void) => {
  const e = enc.createEncoder();
  enc.writeVarUint(e, kind);
  f(e);
  return enc.toUint8Array(e);
};
const stamp = () => Date.now().toString(36).padStart(9, '0');
/** Who a presence message speaks about: client id, clock, and whether that client has left. */
const people = (b: Uint8Array) => {
  const out: [number, number, boolean][] = [];
  try {
    const d = dec.createDecoder(b);
    dec.readVarUint(d);
    const i = dec.createDecoder(dec.readVarUint8Array(d));
    for (let n = dec.readVarUint(i); n > 0; n--) {
      const id = dec.readVarUint(i),
        clock = dec.readVarUint(i);
      out.push([id, clock, dec.readVarString(i) === 'null']);
    }
  } catch {
    /* not a presence message */
  }
  return out;
};
const leaving = (l: Map<number, number>) =>
  msg(1, (e) => {
    const i = enc.createEncoder();
    enc.writeVarUint(i, l.size);
    for (const [id, clock] of l) {
      enc.writeVarUint(i, id);
      enc.writeVarUint(i, clock + 1);
      enc.writeVarString(i, 'null');
    }
    enc.writeVarUint8Array(e, enc.toUint8Array(i));
  });

export class Room {
  doc = new Y.Doc();
  pipes = new Set<Pipe>();
  /** bytes of the board as it would be saved now */ size = 0;
  private ch: BroadcastChannel | null = null;
  private wait: Uint8Array[] = [];
  private t = 0;
  private n = 0;
  private watch = 0;
  private snapAt = 0;
  /** rows of this board in the database that this tab has read or written itself, and their bytes: when the database holds exactly these, the tab knows everything in it */ private rows = 0;
  private bytes = 0;
  /** people of other tabs: tab, then client id and clock */ private far = new Map<string, Map<number, number>>();
  /** what this tab last said about its own people */ private own = new Map<number, [number, Uint8Array]>();
  private constructor(public id: string) {}
  /** The board for reading only, for a picture or a copy: the open one when there is one, otherwise read from the database and forgotten again. */
  static async look(id: string): Promise<Room> {
    return rooms.get(id) ?? Room.open(id, true);
  }
  static async open(id: string, quiet = false): Promise<Room> {
    const row = await store.get<Row>('boards', id);
    if (!row || (row.deleted && !quiet)) throw new Error('gone');
    const r = new Room(id);
    for (const u of await store.all<Uint8Array>('docs', id + '/')) {
      try {
        Y.applyUpdate(r.doc, u, 'load');
      } catch (e) {
        console.warn('a damaged part of the board was skipped', e);
      }
      r.rows++;
      r.bytes += u.length;
    }
    if (quiet) return r;
    tidyThreads(r.doc);
    r.size = Y.encodeStateAsUpdate(r.doc).length;
    r.snapAt = (await store.all<Snap>('snaps', id + '/')).reduce((m, s) => Math.max(m, s.at), 0);
    r.doc.on('update', (u: Uint8Array, origin: unknown) => {
      const m = msg(0, (e) => sync.writeUpdate(e, u));
      for (const p of r.pipes) if (p !== origin) p.give(m);
      if (origin === 'load' || origin === 'far') return;
      r.ch?.postMessage({ t: 'u', u });
      r.wait.push(u);
      r.size += u.length;
      if (!r.t) r.t = window.setTimeout(() => void r.save(), 150);
    });
    if (typeof BroadcastChannel === 'function') {
      r.ch = new BroadcastChannel('hb-try-' + id);
      r.ch.onmessage = (e) => r.heard(e.data);
      r.ch.postMessage({ t: 'hi', tab: TAB, sv: Y.encodeStateVector(r.doc) });
    }
    if (locks)
      r.watch = window.setInterval(() => {
        if (r.far.size)
          void locks.query().then((q) => {
            const held = new Set((q.held ?? []).map((l) => l.name));
            for (const tab of [...r.far.keys()]) if (!held.has('hb-try-tab-' + tab)) r.lost(tab);
          });
      }, 4000);
    return r;
  }
  /** Another tab of this browser says something. */
  private heard(m: { t: string; tab?: string; u?: Uint8Array; sv?: Uint8Array; m?: Uint8Array }) {
    if (m.t === 'u' && m.u) {
      try {
        Y.applyUpdate(this.doc, m.u, 'far');
        this.size = Math.max(this.size, 0) + m.u.length;
      } catch (e) {
        console.warn(e);
      }
    } else if ((m.t === 'hi' || m.t === 'sv') && m.sv) {
      const u = Y.encodeStateAsUpdate(this.doc, m.sv);
      if (u.length > 2) this.ch?.postMessage({ t: 'u', u });
      if (m.t === 'hi') {
        this.ch?.postMessage({ t: 'sv', sv: Y.encodeStateVector(this.doc) });
        for (const [, b] of this.own.values()) this.ch?.postMessage({ t: 'a', tab: TAB, m: b });
      }
    } else if (m.t === 'a' && m.m && m.tab) {
      const l = this.far.get(m.tab) ?? new Map<number, number>();
      for (const [id, clock, left] of people(m.m))
        if (left) l.delete(id);
        else l.set(id, clock);
      if (l.size) this.far.set(m.tab, l);
      else this.far.delete(m.tab);
      this.tell(m.m);
    } else if (m.t === 'l' && m.m) this.tell(m.m);
    else if (m.t === 'bye' && m.tab) this.lost(m.tab);
    else if (m.t === 'gone') this.end();
  }
  private tell(b: Uint8Array, skip?: Pipe) {
    for (const p of this.pipes) if (p !== skip) p.give(b);
  }
  /** A tab was closed without saying so: its people leave the board here. */
  private lost(tab: string) {
    const l = this.far.get(tab);
    if (!l) return;
    this.far.delete(tab);
    this.tell(leaving(l));
  }
  /** The board of this tab comes in: the same greeting and the same first exchange a server gives. */
  join(p: Pipe) {
    const whole = /[?&]w=1\b/.test(p.url);
    this.pipes.add(p);
    p.hear = (b) => this.hear(p, b);
    p.left = () => {
      this.pipes.delete(p);
      if (this.own.size) {
        const b = leaving(new Map([...this.own].map(([id, [clock]]) => [id, clock])));
        this.own.clear();
        this.ch?.postMessage({ t: 'a', tab: TAB, m: b });
      }
    };
    p.open();
    p.give(
      msg(9, (e) =>
        enc.writeVarString(
          e,
          JSON.stringify({ t: 'hello', now: Date.now(), epoch: 0, role: 'owner', crowd: false, still: false }),
        ),
      ),
    );
    // the only person here owns the board, so the AI panel opens (and says what the demo does not have)
    p.give(msg(9, (e) => enc.writeVarString(e, JSON.stringify({ t: 'ai', on: true }))));
    if (whole) p.give(msg(0, (e) => sync.writeSyncStep2(e, this.doc)));
    this.ch?.postMessage({ t: 'hi', tab: TAB, sv: Y.encodeStateVector(this.doc) });
  }
  private hear(p: Pipe, b: Uint8Array) {
    const d = dec.createDecoder(b),
      k = dec.readVarUint(d);
    if (k === 0) {
      if (dec.peekVarUint(d) === 2 && this.size + b.length > MAX_BOARD) {
        void this.save();
        return p.close(4413);
      }
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.readSyncMessage(d, e, this.doc, p);
      if (enc.length(e) > 1) p.give(enc.toUint8Array(e));
    } else if (k === 1) {
      for (const [id, clock, left] of people(b))
        if (left) this.own.delete(id);
        else this.own.set(id, [clock, b]);
      this.tell(b, p);
      this.ch?.postMessage({ t: 'a', tab: TAB, m: b });
    } else if (k === LIVE) {
      this.tell(b, p);
      this.ch?.postMessage({ t: 'l', m: b });
    }
  }
  /** Writes what has changed since the last time. A write that fails is kept and tried again. */
  async save() {
    clearTimeout(this.t);
    this.t = 0;
    if (!this.wait.length) return;
    const u = this.wait.length > 1 ? Y.mergeUpdates(this.wait) : this.wait[0];
    this.wait = [];
    const now = Date.now();
    try {
      await store.put('docs', `${this.id}/${stamp()}${TAB}${this.n++}`, u);
      this.rows++;
      this.bytes += u.length;
      const row = await store.get<Row>('boards', this.id);
      if (row)
        await store.put('boards', this.id, { ...row, title: readMeta(this.doc).title || row.title, updated: now });
      if (this.rows > 30) await this.pack();
      if (now - this.snapAt > 15 * 60e3) await this.snapshot(null, null, true);
    } catch (e) {
      this.wait.unshift(u);
      trouble(e instanceof store.Full ? 'full' : 'fail');
      if (!this.t) this.t = window.setTimeout(() => void this.save(), 5000);
    }
  }
  /** Many small rows become one. When the database holds only what this tab knows, the row is the board as it is now, without the traces of old edits. */
  private pack() {
    return store.pack<Uint8Array>('docs', this.id + '/', this.id + '/0', (l) => {
      let m = Y.mergeUpdates(l);
      if (l.length === this.rows && l.reduce((n, x) => n + x.length, 0) === this.bytes) {
        const lean = Y.encodeStateAsUpdate(this.doc);
        if (lean.length < m.length) m = lean;
        this.size = lean.length;
      }
      this.rows = 1;
      this.bytes = m.length;
      return m;
    });
  }
  els(): Map<string, El> {
    return readAll(this.doc);
  }
  meta() {
    return readMeta(this.doc);
  }
  /** What exports and pictures may show: the same rule as on a server. Notes from private writing stay hidden until they are revealed; without `all`, covered things are left out. */
  view(all = true) {
    const els = this.els();
    const pv = this.meta().priv?.id;
    if (pv)
      for (const [k, e] of els)
        if (e.pv === pv)
          els.set(k, {
            ...(Object.fromEntries(Object.entries(e).filter(([q]) => !q.startsWith('d.'))) as unknown as El),
            text: '(private)',
            desc: undefined,
            by: undefined,
            who: undefined,
            due: undefined,
            tags: undefined,
            cells: e.cells && [['(private)']],
            href: undefined,
            rx: undefined,
          });
    const get: Get = (i) => els.get(i);
    const hidden = hiddenIds(els.values(), get);
    let threads = readThreads(this.doc);
    if (!all) {
      threads = threads.filter((t) => !t.el || (!hidden.has(t.el) && !els.get(t.el)?.hid));
      hidden.forEach((i) => els.delete(i));
      for (const [k, e] of els) if (e.hid && e.t !== 'frame') els.set(k, coverOf(e));
    }
    return { els, get, hidden, meta: this.meta(), threads };
  }
  async snapshot(label: string | null, by: string | null, auto = false) {
    const els = [...this.els().values()];
    this.snapAt = Date.now();
    if (auto && !els.length) return;
    const s: Snap = {
      id: stamp() + newId(),
      at: this.snapAt,
      label,
      by,
      auto,
      count: els.length,
      data: JSON.stringify(els),
    };
    await store.put('snaps', `${this.id}/${s.id}`, s);
    const l = await store.all<Snap>('snaps', this.id + '/');
    const old = [
      ...l.filter((x) => x.auto).slice(0, -AUTO),
      ...l.filter((x) => !x.auto && x.label === BEFORE).slice(0, -20),
    ];
    for (const x of old) await store.del('snaps', `${this.id}/${x.id}`);
  }
  async snapshots() {
    return (await store.all<Snap>('snaps', this.id + '/')).reverse();
  }
  async restore(snap: string, by: string) {
    const s = await store.get<Snap>('snaps', `${this.id}/${snap}`);
    if (!s) return false;
    let raw: unknown[];
    try {
      raw = JSON.parse(s.data);
    } catch {
      return false;
    }
    const els = raw.flatMap((e) => cleanEl(e) ?? []);
    await this.snapshot(BEFORE, by);
    this.doc.transact(() => {
      const m = elsMap(this.doc);
      const keep = new Set(els.map((e) => e.id));
      for (const k of [...m.keys()]) if (!keep.has(k)) m.delete(k);
      for (const e of els) {
        const cur = m.get(e.id);
        if (!(cur instanceof Y.Map)) putEl(this.doc, e);
        else {
          for (const k of [...cur.keys()]) if (!(k in e)) cur.delete(k);
          patchEl(this.doc, e.id, e);
        }
      }
    }, 'server');
    return true;
  }
  /** How many versions a person saved by hand. */
  async saved() {
    return (await store.all<Snap>('snaps', this.id + '/')).filter((x) => !x.auto).length >= KEPT;
  }
  /** The board is gone (moved to the trash or deleted with everything): whoever has it open is told, here and in other tabs. */
  end(far = false) {
    if (far) this.ch?.postMessage({ t: 'gone' });
    clearTimeout(this.t);
    clearInterval(this.watch);
    this.wait = [];
    for (const p of [...this.pipes]) p.close(4404);
    this.ch?.close();
    this.ch = null;
    rooms.delete(this.id);
  }
  bye() {
    this.ch?.postMessage({ t: 'bye', tab: TAB });
  }
}

const rooms = new Map<string, Promise<Room>>();
/** The board, opened once in this tab and kept while the tab lives. */
export const room = (id: string): Promise<Room> => {
  let r = rooms.get(id);
  if (!r) {
    r = Room.open(id);
    rooms.set(id, r);
    r.catch(() => rooms.delete(id));
  }
  return r;
};
export const closeRoom = async (id: string) => {
  const r = await rooms.get(id)?.catch(() => null);
  if (r) {
    await r.save();
    r.end(true);
  } else if (typeof BroadcastChannel === 'function') {
    const c = new BroadcastChannel('hb-try-' + id);
    c.postMessage({ t: 'gone' });
    c.close();
  }
};
export const socket = (p: Pipe) => {
  const id = p.url.match(/\/ws\/([\w-]+)/)?.[1];
  if (!id) return p.close(4404);
  room(id).then(
    (r) => {
      if (p.readyState === 0) r.join(p);
    },
    () => p.close(4404),
  );
};
/** What waits is written before the tab goes away or is put aside. */
const flush = () => {
  for (const r of rooms.values())
    void r.then(
      (x) => x.save(),
      () => {},
    );
};
addEventListener('pagehide', () => {
  flush();
  for (const r of rooms.values())
    void r.then(
      (x) => x.bye(),
      () => {},
    );
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
});
/** A new board as a first batch of the document, the same way a server makes it. */
export function firstDoc(title: string, els: El[], steps: Step[] = []): Uint8Array {
  const d = new Y.Doc();
  d.transact(() => {
    metaMap(d).set('title', title);
    if (steps.length) metaMap(d).set('plan', { steps });
    els.forEach((e) => putEl(d, e));
  });
  return Y.encodeStateAsUpdate(d);
}
