// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as aw from 'y-protocols/awareness';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import type { Role } from '../../shared/types';
import type { Live } from '../../shared/valid';
import { LIVE, idle, liveMessage, readLive } from '../../shared/live';
import { PROTO, PING } from '../../shared/proto';
import { MIXED, apart, elsMap, mix, patchEl } from '../../shared/ops';
import { leavingNow, ownLeave } from '../leave';
import { atOnce } from './pics';

const ASK = new Uint8Array([PING]);
/** An answer to "are you there?" that takes longer than this means a dead connection. On a slow line it may take up to MOST_WAIT. */
const WAIT = 6000,
  MOST_WAIT = 30e3;
/** The app with its own window asks in its own words before it closes (handyLeave); there the browser's question would only stop the window from closing. */
const APP = typeof navigator !== 'undefined' && / Electron\//.test(navigator.userAgent);
/** The browser's own "leave this page?". The one system dialog of the program: nothing else can stop a closing tab. */
const warn = (e: BeforeUnloadEvent) => {
  if (ownLeave()) return;
  e.preventDefault();
  e.returnValue = true;
};
/** Live connection to the board. Local edits are applied at once, sent in 40 ms batches, and kept until the server is back. */
export class Net {
  ws?: WebSocket;
  aware: aw.Awareness;
  status: 'on' | 'wait' | 'gone' = 'wait';
  synced = false;
  crowd = false;
  /** more people than a drag is shown to on its way, see LIVELY on the server */ still = false;
  /** who waits to be let in; only the owner is told */ door: {
    id: string;
    name: string;
    at: number;
    again?: boolean;
  }[] = [];
  /** the owner lets this person bring their own AI, or it is their own board */ ai = false;
  /** co-hosts, by the id of a person */ hosts: string[] = [];
  /** The server speaks another version of this connection than the page: the program was updated while the page was open. The page works on and asks to be loaded again. */
  old = false;
  /** The server cannot write the board down right now (its disk is full). The page says so while it lasts. */
  unsaved = false;
  offset = 0;
  private epoch = -1;
  /** Cursors and drags of other people, from the light channel. Never part of the document. */
  live = new Map<number, Live>();
  /** Messages wait here while the packed board is being unpacked, so they are taken in the order they came. */
  private line: Promise<void> | null = null;
  private tries = 0;
  private out: Uint8Array[] = [];
  private t = 0;
  private stop = false;
  private rt = 0;
  private keep = 0;
  /** Changes that may not have reached the server: made without a connection, or sent just before it broke. `kept` says the server took them over when it had a fresh copy of the board. */
  private away = 0;
  private sent = 0;
  private kept = false;
  /** The server answers "are you there?" (PING in shared/proto.ts). `asked`: when the question still without an answer went out, 0 when there is none; `more`: something was sent after it; `owed`: something was sent that no answer covers yet. */
  private pings = false;
  /** Without a connection, and something made here is not on the server for certain. Unlike `away`, which also counts what was merely sent a moment before the connection broke, this is exact where the server answers questions. */
  private lag = false;
  private asked = 0;
  private more = false;
  private owed = false;
  private pt = 0;
  /** How long an answer may take. A connection cut for being late and late again at once is slow, not dead: each time it gets twice as long, so a full line is not made fuller by coming in again and again. */
  private wait = WAIT;
  private heard = Date.now();
  private beat = Date.now();
  private warns = false;
  private cut: (() => void) | null = null;
  /** Writing changed here that the server has not confirmed yet, field by field: first what the field held when both sides last agreed, then what was sent since. When the connection comes back and somebody else changed the same table or text meanwhile, both are put together (`mend`), instead of one of them winning. */
  private own = new Map<string, { id: string; k: string; was: unknown[]; mark?: number }>();
  constructor(
    public id: string,
    public doc: Y.Doc,
    private on: { status(): void; role(r: Role): void; synced(): void; live(): void },
  ) {
    this.aware = new aw.Awareness(doc);
    doc.on('update', (u: Uint8Array, o: any) => {
      if (o === this) return;
      if (this.status !== 'on') {
        this.away++;
        this.lag = true;
      }
      this.out.push(u);
      if (!this.t) this.t = window.setTimeout(() => this.push(), 40);
      this.guard();
    });
    elsMap(doc).observeDeep((evs, tr) => {
      if (tr.origin === this) return;
      for (const ev of evs)
        if (ev.path.length === 1)
          ev.changes.keys.forEach((c, k) => {
            const id = String(ev.path[0]),
              at = id + '/' + k;
            // a text that is already a shared one (Y.Text) is put together by Yjs itself
            if (MIXED.has(k) && !this.own.has(at) && !(c.oldValue instanceof Y.AbstractType))
              this.own.set(at, { id, k, was: [c.oldValue] });
          });
    });
    this.aware.on('update', ({ added, updated, removed }: any, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 1);
      enc.writeVarUint8Array(e, aw.encodeAwarenessUpdate(this.aware, [...added, ...updated, ...removed]));
      this.send(e);
    });
    this.aware.on('change', ({ removed }: any) => removed.forEach((i: number) => this.live.delete(i)));
    // the server passes on what people say about themselves only when it changes, and says when somebody has gone. So while the connection is open nobody is dropped for being quiet
    this.keep = window.setInterval(() => {
      const n = Date.now(),
        slept = n - this.beat > 30e3;
      this.beat = n;
      if (this.ws?.readyState === 1) {
        this.aware.meta.forEach((m, i) => {
          if (i !== this.doc.clientID) m.lastUpdated = n;
        });
        // the computer slept, or the server has been quiet for long: a connection that looks open may be dead
        if (slept || n - this.heard > 45e3) this.ask();
      }
    }, 10e3);
    window.addEventListener('online', this.now);
    window.addEventListener('pagehide', this.leave);
    document.addEventListener('visibilitychange', this.now);
    this.connect();
  }
  private now = () => {
    if (this.status === 'wait' && !document.hidden && (!this.ws || this.ws.readyState > 1)) {
      clearTimeout(this.rt);
      this.tries = 0;
      this.connect();
    } else if (this.status === 'on' && !document.hidden) this.ask();
  };
  private field(d: Y.Doc, id: string, k: string): unknown {
    const v = elsMap(d).get(id)?.get(k);
    return v instanceof Y.Text ? v.toString() : v;
  }
  /** The server has everything that was sent before the question it has just answered. */
  private agreed() {
    for (const [at, o] of this.own) {
      if (o.mark === undefined) continue;
      o.was.splice(0, o.mark);
      o.mark = undefined;
      if (o.was.length === 1 && !this.out.length) this.own.delete(at);
    }
  }
  /** The whole board as the server had it before it got what was done here without a connection. Every field of writing that both sides changed is put together from the two versions. */
  private mend(u: Uint8Array) {
    const theirs = new Y.Doc();
    Y.applyUpdate(theirs, u);
    const mine = [...this.own.values()].map((o) => ({
      ...o,
      now: this.field(this.doc, o.id, o.k),
      key: (elsMap(this.doc).get(o.id)?.get(o.k) as any)?._item?.id,
    }));
    Y.applyUpdate(this.doc, u, this);
    this.own.clear();
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    this.doc.transact(() => {
      for (const { id, k, was, now, key } of mine) {
        if (now === undefined || !elsMap(theirs).has(id) || !elsMap(this.doc).has(id)) continue;
        const cur = this.field(theirs, id, k),
          it = (elsMap(theirs).get(id)?.get(k) as any)?._item?.id;
        // one and the same shared text on both sides: Yjs has done it. Something sent from here just before the break: the server has no other version
        if ((key && it && key.client === it.client && key.clock === it.clock) || was.some((w) => same(w, cur)))
          continue;
        // of what was sent just before the break the server may have got a part: the other person started from the version nearest to theirs
        const base = was.reduce((b, w) => (apart(w, cur) < apart(b, cur) ? w : b));
        patchEl(this.doc, id, { [k]: mix(k, base, now, cur) } as any);
      }
    }, 'mend');
    theirs.destroy();
  }
  /** "Are you there?" No answer in six seconds, while nothing is still on its way out and nothing comes in: the connection is dead, however open it looks. The page then says "Offline" and connects again. */
  private ask() {
    const ws = this.ws;
    if (!this.pings || ws?.readyState !== 1) return;
    if (this.asked) {
      this.more = true;
      return;
    }
    this.asked = Date.now();
    this.more = false;
    if (!this.out.length) for (const o of this.own.values()) o.mark = o.was.length - 1;
    ws.send(ASK);
    clearTimeout(this.pt);
    this.pt = window.setTimeout(() => this.late(ws), this.wait);
  }
  private late(ws: WebSocket) {
    if (this.ws !== ws || !this.asked || this.stop) return;
    const n = Date.now();
    // a slow line that is still sending or still bringing something is not a dead one, for half a minute
    // and while a board is still on its way, the answer waits behind it
    const busy = ws.bufferedAmount || n - this.heard < WAIT || this.status !== 'on';
    if (busy && n - this.asked < MOST_WAIT) {
      this.pt = window.setTimeout(() => this.late(ws), 3000);
      return;
    }
    this.wait = Math.min(MOST_WAIT, this.wait * 2);
    this.cut?.();
  }
  /** There is something here that the server does not have, as far as the page can tell: made without a connection, waiting to be sent, or sent and not answered yet. */
  get owes() {
    if (this.stop) return false;
    if (this.status !== 'on') return this.lag || this.out.length > 0;
    return this.out.length > 0 || (this.pings ? this.owed : Date.now() - this.sent < 1500);
  }
  /** The browser asks "leave this page?" only while something here has not reached the server: the listener is there only for that time. Never in the app with a window. */
  private guard() {
    const need = !APP && this.owes;
    if (need === this.warns) return;
    this.warns = need;
    if (need) window.addEventListener('beforeunload', warn);
    else window.removeEventListener('beforeunload', warn);
  }
  private leave = () => {
    this.push();
    aw.removeAwarenessStates(this.aware, [this.doc.clientID], 'leave');
  };
  private send(e: enc.Encoder) {
    if (this.ws?.readyState === 1) this.ws.send(enc.toUint8Array(e) as Uint8Array<ArrayBuffer>);
  }
  say(l: Live) {
    if (this.ws?.readyState === 1) this.ws.send(liveMessage([[this.doc.clientID, l]]) as Uint8Array<ArrayBuffer>);
  }
  /** Sends what waits now, so that the result of a gesture arrives before the news that the gesture is over. */
  flush() {
    if (this.t) this.push();
  }
  /** Everything done here has been handed to the connection. The short wait covers its way to the server; false when something new came up meanwhile. */
  async sentAll(): Promise<boolean> {
    if (this.status !== 'on') return false;
    this.flush();
    const n = this.sent;
    for (let i = 0; i < 100 && this.ws?.bufferedAmount; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 700));
    return this.status === 'on' && !this.t && this.sent === n && !this.ws?.bufferedAmount;
  }
  private push() {
    clearTimeout(this.t);
    this.t = 0;
    if (!this.out.length || this.ws?.readyState !== 1) {
      this.out = [];
      return;
    }
    const u = this.out.length > 1 ? Y.mergeUpdates(this.out) : this.out[0];
    this.out = [];
    this.sent = Date.now();
    for (const o of this.own.values()) o.was.push(this.field(this.doc, o.id, o.k));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    sync.writeUpdate(e, u);
    this.send(e);
    this.told();
  }
  /** Something went to the server: it is owed until the server answers the question sent after it. A server that does not answer such questions gets a second and a half. */
  private told() {
    this.owed = true;
    this.ask();
    if (!this.pings) window.setTimeout(() => this.guard(), 1600);
    this.guard();
  }
  /** Many people on the board: cursors are not sent and not shown, see Room.crowd on the server. */
  private many(on: boolean, still: boolean) {
    if (this.crowd === on && this.still === still) return;
    const more = on && !this.crowd;
    this.crowd = on;
    this.still = still;
    if (more) {
      const { cursor: _c, sel: _s, mv: _m, ...rest } = this.aware.getLocalState() ?? {};
      this.aware.setLocalState(rest);
      this.live.clear();
    }
    this.on.status();
  }
  private set(s: Net['status']) {
    if (this.status !== s) {
      this.status = s;
      this.on.status();
    }
    this.guard();
  }
  private connect() {
    // a tab that has nothing yet takes the whole board as one packed piece, the same for everybody; a tab that comes back asks only for what it lacks
    if (this.stop) return;
    const whole = !this.synced && typeof DecompressionStream === 'function' && Y.encodeStateVector(this.doc).length < 2;
    const ws = (this.ws = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${this.id}?v=${PROTO}${whole ? '&w=1' : ''}${this.epoch < 0 ? '' : '&e=' + this.epoch}`,
    ));
    ws.binaryType = 'arraybuffer';
    this.line = null;
    // with writing here that the server may not have, the whole board is asked for, not only what is new: see `mend`
    let both = false;
    ws.onopen = () => {
      this.tries = 0;
      if (!whole) {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        both = this.synced && this.own.size > 0;
        sync.writeSyncStep1(e, both ? new Y.Doc() : this.doc);
        this.send(e);
      }
      const s = this.aware.getLocalState();
      if (s) this.aware.setLocalState({ ...s });
    };
    const unpack = async (b: Uint8Array) => {
      const u = new Uint8Array(
        await new Response(
          new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip')),
        ).arrayBuffer(),
      );
      if (this.ws === ws) Y.applyUpdateV2(this.doc, u, this);
    };
    ws.onmessage = (m) => {
      const b = new Uint8Array(m.data);
      if (b[0] !== 3 && !this.line) return take(b);
      const l: Promise<void> = (this.line = (this.line ?? Promise.resolve())
        .then(() => (this.ws !== ws ? undefined : b[0] === 3 ? unpack(b.subarray(1 + lenOf(b))) : take(b)))
        .catch((e) => {
          console.warn('ws message', e);
          ws.close();
        })
        .then(() => {
          if (this.line === l) this.line = null;
        }));
    };
    const lenOf = (b: Uint8Array) => {
      const d = dec.createDecoder(b.subarray(1));
      dec.readVarUint(d);
      return d.pos;
    };
    const take = (b: Uint8Array) => {
      this.heard = Date.now();
      const d = dec.createDecoder(b);
      const k = dec.readVarUint(d);
      if (k === PING) {
        const again = this.more;
        if (Date.now() - this.asked < WAIT) this.wait = WAIT;
        this.asked = 0;
        this.agreed();
        clearTimeout(this.pt);
        if (again) this.ask();
        else {
          this.owed = false;
          this.guard();
        }
        return;
      }
      if (k === 4) {
        for (let n = dec.readVarUint(d); n > 0; n--) take(dec.readVarUint8Array(d));
        return;
      } // several messages of one moment, sent as one
      if (k === 0) {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        let t: number;
        if (both && b[1] === 1) {
          both = false;
          dec.readVarUint(d);
          t = 1;
          this.mend(dec.readVarUint8Array(d));
        } else t = sync.readSyncMessage(d, e, this.doc, this);
        if (enc.length(e) > 1) {
          this.send(e);
          // the answer to "what do you lack?" carries what was made here without a connection
          if (t === 0) this.told();
        }
        if (t === 1) {
          this.away = 0;
          this.lag = false;
          this.set('on');
          if (!this.synced) {
            this.synced = true;
            this.on.synced();
          }
        }
      } else if (k === 1) aw.applyAwarenessUpdate(this.aware, dec.readVarUint8Array(d), this);
      else if (k === LIVE) {
        for (let n = dec.readVarUint(d); n > 0; n--) {
          const [id, l] = readLive(d);
          if (id === this.doc.clientID) continue;
          if (idle(l)) this.live.delete(id);
          else this.live.set(id, l);
        }
        this.on.live();
      } else if (k === 9) {
        const j = JSON.parse(dec.readVarString(d));
        if (j.t === 'hello') {
          this.offset = j.now - Date.now();
          this.epoch = j.epoch;
          this.many(!!j.crowd, !!j.still);
          atOnce(j.pics);
          this.on.role(j.role);
          this.pings = typeof j.v === 'number';
          if (this.pings && this.owed) this.ask();
          const old = typeof j.v === 'number' && j.v !== PROTO;
          if (old !== this.old) {
            this.old = old;
            this.on.status();
          }
        } else if (j.t === 'crowd') {
          this.many(!!j.crowd, !!j.still);
          atOnce(j.pics);
        } else if (j.t === 'role') this.on.role(j.role);
        else if (j.t === 'unsaved') {
          this.unsaved = j.on === true;
          this.on.status();
        } else if (j.t === 'stale') this.kept = true;
        else if (j.t === 'move') dispatchEvent(new CustomEvent('hb-move', { detail: j }));
        else if (j.t === 'talk') dispatchEvent(new Event('kb-talk'));
        else if (j.t === 'door') {
          this.door = j.list;
          this.on.status();
        } else if (j.t === 'ai') {
          this.ai = j.on === true;
          this.on.status();
        } else if (j.t === 'hosts') {
          this.hosts = j.list;
          this.on.status();
        }
      }
    };
    const gone = (e: { code: number }) => {
      if (this.ws !== ws || this.stop) return;
      this.unsaved = false;
      this.live.clear();
      aw.removeAwarenessStates(
        this.aware,
        [...this.aware.getStates().keys()].filter((c) => c !== this.doc.clientID),
        this,
      );
      if (Date.now() - this.sent < 3000) this.away++;
      if (this.pings ? this.owed : Date.now() - this.sent < 3000) this.lag = true;
      this.asked = 0;
      this.more = this.owed = false;
      clearTimeout(this.pt);
      if (e.code === 4409) {
        this.stop = true;
        this.guard();
        if (this.away && !this.kept) sessionStorage.setItem('kb-lost', '1');
        leavingNow();
        location.reload();
        return;
      } // the server has a fresh copy of this board, see Room.epoch. It has taken over what this tab had not sent (Room.carry); when it could not, Board.tsx says so
      if (e.code === 4413) {
        this.stop = true;
        this.guard();
        sessionStorage.setItem('kb-full', '1');
        leavingNow();
        location.reload();
        return;
      } // no room for the last change: load what the server has, Board.tsx says why
      if (e.code === 4403) {
        fetch(`/api/boards/${this.id}`)
          .then((r) => {
            if (this.stop) return;
            if (r.ok) this.connect();
            else {
              this.stop = true;
              this.set('gone');
            }
          })
          .catch(() => {
            this.rt = window.setTimeout(() => this.connect(), 2000);
          });
        return;
      } // a new password gives this browser a new session: then it simply comes back
      if (e.code === 4404) {
        this.stop = true;
        this.set('gone');
        return;
      }
      this.set('wait');
      this.rt = window.setTimeout(
        () => this.connect(),
        Math.min(8000, 400 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6),
      );
    };
    ws.onclose = gone;
    // a connection that looks open and is dead (the computer slept, the network changed): not waited for, the page says "Offline" and tries again at once
    this.cut = () => {
      if (this.ws !== ws || this.stop) return;
      gone({ code: 0 });
      ws.onmessage = ws.onclose = null;
      this.ws = undefined;
      try {
        ws.close();
      } catch {
        /* it was gone already */
      }
      clearTimeout(this.rt);
      this.tries = 0;
      this.connect();
    };
  }
  destroy() {
    this.push();
    this.stop = true;
    this.guard();
    clearTimeout(this.pt);
    clearTimeout(this.rt);
    clearInterval(this.keep);
    window.removeEventListener('online', this.now);
    window.removeEventListener('pagehide', this.leave);
    document.removeEventListener('visibilitychange', this.now);
    aw.removeAwarenessStates(this.aware, [this.doc.clientID], 'leave');
    this.ws?.close();
    this.aware.destroy();
  }
}
