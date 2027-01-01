// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { WebSocket } from 'ws';
import { mayAgents } from './access';
import { hostsOf, waitingOf } from './door';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as aw from 'y-protocols/awareness';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { gzipSync, gunzipSync } from 'node:zlib';
import { one, all, run, tx } from './db';
import { type Change, type El, type Meta, type Op, type Role, type Thread, newId, roleRank } from '../shared/types';
import { tidyAsk } from './ask';
import { moveNews } from './move';
import { ASK_FREE, ASK_HELD, ASK_SERVER, bare } from '../shared/ask';
import {
  changesMap,
  threadsMap,
  elsMap,
  leadOnly,
  MIXED,
  mix,
  metaMap,
  patchEl,
  putEl,
  readAll,
  readEl,
  readMeta,
  readThreads,
  tidyThreads,
  undoes,
} from '../shared/ops';
import { type Live, cleanChange, cleanEl, cleanPeer, okId } from '../shared/valid';
import { LIVE, idle, liveMessage, readLive } from '../shared/live';
import { PROTO, PING } from '../shared/proto';
import type { Get } from '../shared/geometry';
import { WALL, coverOf, held, hiddenIds, underCover } from '../shared/layout';
import { agree, Journal } from './journal';
import { DEMO_HOST, DEMO_MAIL } from './auth';
import { env } from './env';
import { seen } from './awake';

interface Conn {
  ws: WebSocket;
  who: string;
  name: string;
  role: () => Role | null;
  last: Role;
  ids: Set<number>;
  alive: boolean;
  left: number;
  /** a tab opened before the light channel: it forgets people who do not repeat themselves */ old: boolean;
  from: number;
  n: number;
  bytes: number;
  asks: number;
  repairing: boolean;
  /** may show movement, and when that was last looked up */ can: boolean;
  canAt: number;
  /** leads the meeting: owns or manages the board, or is a co-host. Looked up with every change this person sends */ lead: boolean;
}
/** Called when the last person has left a board and it is saved. */
let quiet: (id: string) => void = () => {};
export const onQuiet = (f: (id: string) => void) => {
  quiet = f;
};
/** What else has to end when somebody may have lost a board: an answer of the assistant that still streams, an agent that waits for a message. Called with the board, or with nothing when any board may be concerned. */
const lost = new Set<(board?: string) => void>();
export const onRecheck = (f: (board?: string) => void) => {
  lost.add(f);
};
/** From this many people on, a board keeps only what a crowd can use. */
export const CROWD = 50;
/** Above this many people what somebody drags is not shown on its way. The others see who is moving it, and get the result. */
export const LIVELY = 20;
/** How many pictures all the people of one board fetch at the same moment, together. Each gets an equal part, at least one and at most six (`atOnce` in the client's pics.ts). Whoever hosts from their own computer sends everything through one line: a free tunnel refuses what is above 200 requests, and when pictures take all the room, nobody gets in and whoever lost the connection does not come back (tests/entry.ts). */
export const PICTURES = 80;
export const picturesFor = (people: number) => Math.max(1, Math.min(6, Math.floor(PICTURES / Math.max(1, people))));
const MSG = { sync: 0, aware: 1, live: LIVE, whole: 3, many: 4, json: 9 };
const NOTHING = Y.encodeStateAsUpdate(new Y.Doc());
const PONG = new Uint8Array([PING]);
/** The level of packing for what is made while people wait or work (measured on a board of 5 MB: 20 to 30 ms instead of 110 to 150). */
const QUICK = 1;
/** How many deleted elements a room remembers, and how long after it was opened a tab may still bring back private notes of others that the server had not written down. */
const GONE = 5000,
  RETURN = 2 * 60e3;
/** The program is closing: connections are cut, and whatever still changes a board is written at once. */
let closing = false;
const BEFORE = 'przed przywróceniem / before restore';
/** How much the versions of a board may take. Counted apart: those that people save by hand, and those the program makes by itself (after a quarter of an hour of work, at the end of a meeting, before going back to a version). The first kind is refused when there is no room. The second kind makes room by dropping the oldest. A demo account has one small shelf for the versions saved by hand on all its boards. */
const MOST_KEPT = 200e6,
  DEMO_KEPT = 20e6,
  DEMO_AUTO = 8e6;
const demoOwner = (board: string): string | null => {
  const b = one<{ owner_id: string; email: string | null }>(
    'SELECT b.owner_id,u.email FROM boards b LEFT JOIN users u ON u.id=b.owner_id WHERE b.id=?',
    board,
  );
  return b?.email?.endsWith(DEMO_MAIL) ? b.owner_id : null;
};
/** Is there room for one more version saved by hand, of this many bytes? */
export function keeps(board: string, more: number): boolean {
  const demo = demoOwner(board);
  const used = demo
    ? one<{ n: number | null }>(
        'SELECT sum(length(s.data)) n FROM snapshots s JOIN boards b ON b.id=s.board_id WHERE b.owner_id=? AND s.auto=0 AND s.label IS NOT ?',
        demo,
        BEFORE,
      )
    : one<{ n: number | null }>(
        'SELECT sum(length(data)) n FROM snapshots WHERE board_id=? AND auto=0 AND label IS NOT ?',
        board,
        BEFORE,
      );
  return (used?.n ?? 0) + more <= (demo ? DEMO_KEPT : MOST_KEPT);
}

/** Leading a meeting is not the same as editing the board. Whoever has the role 'owner' leads: the owner, somebody who manages the board in its space, a co-host. Everybody else who edits takes part. */
export const leads = (r: Role | null | undefined) => r === 'owner';
/** A change that came from a browser, and one from the browser of somebody who does not lead. What the server, an agent or a tool writes was checked where it was asked for. */
const browser = (o: any) => !!o && typeof o === 'object' && 'ws' in o;
const follows = (o: any) => browser(o) && !o.lead;
/** A shared type hidden in a field where a plain value belongs. It reads like the plain value, and it can change afterwards without the field being "changed", so no check would see that. Only what people type (text, desc) is such a type. */
const nested = (v: unknown, f = '') =>
  v instanceof Y.AbstractType && !(v instanceof Y.Text && (f === 'text' || f === 'desc'));
/** The entries of a part of the document that a change touched, also when it reached inside one. */
const touched = (evs: Y.YEvent<any>[]) => {
  const s = new Set<string>();
  for (const ev of evs)
    if (ev.path.length) s.add(String(ev.path[0]));
    else for (const k of ev.keys.keys()) s.add(k);
  return s;
};
/** A board saved before these checks may hold shared types where plain values belong. They become the values they read as, once, when the board is opened. */
function plain(d: Y.Doc) {
  const fix: (() => void)[] = [];
  elsMap(d).forEach((m) => {
    if (m instanceof Y.Map)
      m.forEach((v, f) => {
        if (nested(v, f)) fix.push(() => m.set(f, (v as Y.AbstractType<any>).toJSON()));
      });
  });
  for (const m of [metaMap(d), threadsMap(d), changesMap(d)] as Y.Map<any>[])
    m.forEach((v, k) => {
      if (v instanceof Y.AbstractType) fix.push(() => m.set(k, v.toJSON()));
    });
  if (fix.length) d.transact(() => fix.forEach((f) => f()), 'load');
}
/** No update may leave work for a later sender's transaction. Clear it before observers and encoders run, including when decoding fails. */
function receive(d: Y.Doc, u: Uint8Array, origin: unknown = 'load'): boolean {
  let pending = false;
  d.transact(() => {
    try {
      Y.applyUpdate(d, u, origin);
    } finally {
      pending = !!(d.store.pendingStructs || d.store.pendingDs);
      d.store.pendingStructs = null;
      d.store.pendingDs = null;
    }
  }, origin);
  return pending;
}
/** Private cards may still be arranged and styled in the ordinary interface. Everything else, including new plugin fields, belongs to their author. */
const PRIVATE_FREE = new Set([
  'x',
  'y',
  'w',
  'h',
  'r',
  'z',
  'ord',
  'color',
  'stroke',
  'sw',
  'dash',
  'fs',
  'font',
  'bold',
  'italic',
  'align',
  'valign',
  'tc',
  'aw',
  'kind',
  'mh',
  'g',
  'lock',
]);
/** The fields that say where an element lies and whether it covers anything. */
const PLACE: ReadonlySet<string> = new Set(['t', 'x', 'y', 'w', 'h', 'r', 'z', 'from', 'to', 'way', 'hid']);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export class Room {
  doc = new Y.Doc();
  aware = new aw.Awareness(this.doc);
  conns = new Set<Conn>();
  private timer?: NodeJS.Timeout;
  private first = 0;
  private bots = new Map<string, { a: aw.Awareness; t: NodeJS.Timeout }>();
  dirty = false;
  touched = Date.now();
  /** Grows when the stored document was replaced (slimmed down, or restored from a backup). A tab that still holds the old one starts over instead of merging it back. */
  epoch: number;
  /** Bytes of the stored document, bytes that came in since, and the most this board may hold. */
  private size = 0;
  private grown = 0;
  private most: number;
  journal: Journal;
  /** The owner, when this is a board of a demo account: such boards take fewer people, and what happens on them keeps the visit going. */
  demo: string | null;
  /** What only the server writes on each question, as it last wrote it. An editor's browser sends raw changes of the document, so without this a person with the right to edit could put any result, or any state, on a question. */
  private asks = new Map<string, El>();
  /** What is covered (with its kind: a covered note must not turn into a covered frame), and what only somebody who leads may unlock: an editor's browser cannot change either. Both are remembered after an element is deleted, so "undo" brings it back as it was and not as the browser says. */
  private hids = new Map<string, string>();
  private owned = new Set<string>();
  /** What only somebody who leads changes (`held` in layout.ts), as it was last left by one of them, by the server or by an agent that asked first. From anybody else it comes back whole, also after they delete it. */
  private kept = new Map<string, Record<string, unknown>>();
  /** The same for what lies under covers right now (`underCover`). Found again only after something moved, came, went or changed under a cover: with many people typing, looking through the whole board at every letter would be too much. */
  private shut = new Map<string, Record<string, unknown>>();
  private stale = true;
  private under(): Map<string, Record<string, unknown>> {
    if (this.stale) {
      this.stale = false;
      this.shut = new Map();
      if ([...this.kept.values()].some((e) => e.hid === true)) {
        const els = this.els(),
          m = elsMap(this.doc);
        for (const k of underCover(els.values(), (i) => els.get(i)))
          this.shut.set(k, (m.get(k) as Y.Map<unknown>).toJSON());
      }
    }
    return this.shut;
  }
  /** Whether only somebody who leads may change this element right now. */
  leadHas(id: string): boolean {
    return this.kept.has(id) || this.under().has(id);
  }
  private privateId?: string;
  private authors = new Map<string, string>();
  /** Private entries that are on the board now. What a deleted one said is not remembered; `authors` still knows whose it was. */
  private privates = new Map<string, Record<string, unknown>>();
  private privateOf(id: string) {
    const e = this.privates.get(id);
    return this.privateId && e?.pv === this.privateId ? e : undefined;
  }
  /** Shared by tools, REST and decisions about undo. */
  privateOps(ops: Op[], who: string): boolean {
    return ops.some((o) => {
      const id = o.op === 'add' ? o.el.id : o.id;
      const e = this.privateOf(id);
      const p = o.op === 'add' ? o.el : o.op === 'update' ? o.patch : undefined;
      if (e && e.uid !== who && (o.op !== 'update' || Object.keys(o.patch).some((k) => !PRIVATE_FREE.has(k))))
        return true;
      return (
        !!p &&
        !!this.privateId &&
        p.pv === this.privateId &&
        (p.uid ?? e?.uid) !== who &&
        this.authors.get(id) !== (p.uid ?? e?.uid)
      );
    });
  }
  /** Reactions carry names, so only the server writes them. Remembered after a deletion too, for the same reason. */
  private rxs = new Map<string, unknown>();
  /** Deleted elements that are still remembered, oldest first. Only so many: somebody who adds and deletes without end must not fill the memory of the server. */
  private gone = new Set<string>();
  private forget(id: string) {
    this.privates.delete(id);
    this.gone.delete(id);
    this.gone.add(id);
    if (this.gone.size <= GONE) return;
    const [old] = this.gone;
    this.gone.delete(old);
    if (elsMap(this.doc).has(old)) return;
    for (const m of [this.authors, this.hids, this.rxs, this.asks]) m.delete(old);
    this.owned.delete(old);
  }
  private opened = Date.now();
  constructor(public id: string) {
    const q =
      'SELECT b.doc,b.title,b.epoch,b.owner_id,b.updated,u.email FROM boards b LEFT JOIN users u ON u.id=b.owner_id WHERE b.id=?';
    let b = one(q, id);
    if (!b) throw new Error('no board');
    try {
      if (b.doc?.length > env.maxBoard && slim(id, env.maxBoard)) b = one(q, id);
    } catch (e) {
      console.error('slim', id, e);
    }
    // a board that is already bigger than the limit (made when the limit was higher) still opens and can be worked on: it may grow by a quarter, up to what the old limit let through
    this.epoch = b.epoch;
    this.size = b.doc?.length ?? 0;
    this.demo = b.email?.endsWith(DEMO_MAIL) ? b.owner_id : null;
    this.most = this.demo
      ? Math.min(env.maxBoard, 4 * 1024 * 1024)
      : Math.max(env.maxBoard, Math.min(this.size * 1.25, 45 * 1024 * 1024));
    let discarded = false;
    if (b.doc) {
      discarded = receive(this.doc, new Uint8Array(b.doc));
      plain(this.doc);
    }
    if (metaMap(this.doc).get('title') !== b.title) metaMap(this.doc).set('title', b.title);
    /* comments of a deleted element wait a day: whoever deleted it may still undo that */ tidyThreads(
      this.doc,
      Date.now() - b.updated > 86400e3,
    );
    tidyAsk(id, this.els());
    this.privateId = this.meta().priv?.id;
    for (const e of this.els().values()) {
      if (e.uid) this.authors.set(e.id, e.uid);
      if (e.pv) this.privates.set(e.id, (elsMap(this.doc).get(e.id) as Y.Map<unknown>).toJSON());
      if (e.t === 'ask') this.asks.set(e.id, e);
      if (e.hid) this.hids.set(e.id, e.t);
      if (e.lock === 'owner') this.owned.add(e.id);
      if (e.rx) this.rxs.set(e.id, e.rx);
      if (held(e)) this.kept.set(e.id, (elsMap(this.doc).get(e.id) as Y.Map<unknown>).toJSON());
    }
    this.aware.setLocalState(null);
    agree(id, (k) => elsMap(this.doc).has(k));
    this.journal = new Journal(id, elsMap(this.doc));
    // a change to a question that did not come from the server keeps the server's state, and the options people are answering to.
    // From somebody who does not lead, a question also keeps its words and stays a question, a new question does not stay, and nothing is covered, revealed, or locked for the owner. A covered frame or table, what lies on it, and what the owner locked stay as they are.
    // From any browser: no shared type inside a plain field, and no reaction, which only the server writes
    // what is under a cover is looked up before a change is let in: afterwards it could lie somewhere else already
    this.doc.on('beforeTransaction', (tr: Y.Transaction) => {
      if (follows(tr.origin)) this.under();
    });
    elsMap(this.doc).observeDeep((evs, tr) => {
      const ids = new Set<string>(),
        born = new Set<string>();
      for (const ev of evs) {
        if (ev.path.length) {
          const k = String(ev.path[0]);
          ids.add(k);
          if (this.shut.has(k) || (ev.path.length === 1 && [...ev.keys.keys()].some((f) => PLACE.has(f))))
            this.stale = true;
        } else
          for (const [k, c] of ev.keys) {
            this.stale = true;
            ids.add(k);
            if (c.action === 'add') born.add(k);
          }
      }
      const m = elsMap(this.doc),
        ours = tr.origin === 'server' || tr.origin === 'load',
        web = browser(tr.origin),
        low = follows(tr.origin),
        fix: [string, Record<string, unknown>][] = [],
        drop: string[] = [],
        back: [string, Record<string, unknown>][] = [];
      for (const k of ids) {
        const raw = m.get(k),
          keep = this.kept.get(k) ?? (low ? this.shut.get(k) : undefined),
          secret = this.privateOf(k),
          foreign = low && secret && secret.uid !== tr.origin.who;
        if (foreign && !(raw instanceof Y.Map)) {
          back.push([k, secret]);
          continue;
        }
        if (low && keep) {
          if (raw instanceof Y.Map) {
            const now = raw.toJSON() as Record<string, unknown>,
              p: Record<string, unknown> = {};
            for (const f of new Set([...Object.keys(keep), ...Object.keys(now)]))
              if (f !== 'id' && (nested(raw.get(f), f) || (f !== 'ord' && !same(now[f], keep[f]))))
                p[f] = keep[f] ?? null;
            if (Object.keys(p).length) fix.push([k, p]);
          } else back.push([k, keep]);
          continue;
        }
        if (!low) {
          const now = raw instanceof Y.Map ? (raw.toJSON() as Record<string, unknown>) : null;
          if (now && held(now as unknown as El)) this.kept.set(k, now);
          else this.kept.delete(k);
        }
        if (!(raw instanceof Y.Map)) {
          this.forget(k);
          continue;
        }
        const p: Record<string, unknown> = {},
          odd = new Set<string>();
        if (low) {
          // who wrote an element stays as it was; on a new one it is whoever sends it, when the note is private. An ordinary note may come back signed by somebody else: an undo after the server started again
          // (and a private one right after the server started again: what it had not written down yet comes back from any tab that received it, not only from the author's)
          const mine = raw.get('uid') === tr.origin.who,
            round = !!this.privateId && raw.get('pv') === this.privateId,
            returned = born.has(k) && !this.authors.has(k) && Date.now() - this.opened < RETURN;
          if (born.has(k) && round && !mine && this.authors.has(k) && this.authors.get(k) !== tr.origin.who) {
            // a deleted private note of somebody else is not written again in their name
            drop.push(k);
            continue;
          }
          if (born.has(k) && !this.authors.has(k)) {
            if (round && !mine && !returned) p.uid = tr.origin.who;
          } else if (raw.get('uid') !== this.authors.get(k) && raw.get('uid') !== tr.origin.who)
            p.uid = this.authors.get(k) ?? null;
          if (foreign) {
            const now = raw.toJSON();
            for (const f of new Set([...Object.keys(secret), ...Object.keys(now)]))
              if (f !== 'id' && !PRIVATE_FREE.has(f) && (nested(raw.get(f), f) || !same(now[f], secret[f])))
                p[f] = secret[f] ?? null;
          } else if (secret && raw.get('uid') !== secret.uid) p.uid = secret.uid;
          if (!secret && p.uid !== tr.origin.who && round && !mine && !returned) p.pv = null;
        }
        if (web) {
          raw.forEach((v, f) => {
            if (nested(v, f)) {
              odd.add(f);
              p[f] = null;
            }
          });
          const rx = raw.get('rx'),
            had = this.rxs.get(k);
          if (rx !== had && !same(rx, had)) p.rx = had ?? null;
        } else if (raw.get('rx')) this.rxs.set(k, raw.get('rx'));
        else this.rxs.delete(k);
        const kind = this.hids.get(k),
          hid = kind !== undefined,
          own = this.owned.has(k);
        if (low) {
          // a new element may come covered, like a copy of a covered note. A new covered frame or table may not: it would cover everything that lies on it
          const fresh = born.has(k) && !hid && !own;
          if (fresh ? raw.get('hid') !== undefined && WALL.has(raw.get('t')) : (raw.get('hid') === true) !== hid)
            p.hid = (!fresh && hid) || null;
          if (hid && raw.get('t') !== kind) p.t = kind;
          if (raw.get('lock') === 'owner' ? !own : own) p.lock = own ? 'owner' : null;
        }
        if (!('hid' in p) && !('t' in p)) {
          if (raw.get('hid') === true) this.hids.set(k, raw.get('t'));
          else this.hids.delete(k);
        }
        if (!('lock' in p)) {
          if (raw.get('lock') === 'owner') this.owned.add(k);
          else this.owned.delete(k);
        }
        const quest = this.asks.get(k);
        // a question does not stop being one because a browser gave it another kind: only who leads changes that, and nobody while it is open
        if (raw.get('t') !== 'ask' && (ours || !quest || (!low && !quest.st))) this.asks.delete(k);
        else if (ours) {
          const e = readEl(raw, k);
          if (e) this.asks.set(k, e);
        } else {
          const was = quest as Record<string, any> | undefined,
            now = raw.toJSON() as Record<string, any>;
          if (low && !was) {
            drop.push(k);
            continue;
          }
          const held = low
            ? [...new Set([...Object.keys(was!), ...Object.keys(now)])].filter(
                (f) => f !== 'id' && !ASK_FREE.includes(f),
              )
            : was?.st
              ? ['t', ...ASK_SERVER, ...ASK_HELD]
              : ASK_SERVER;
          for (const f of held) if (odd.has(f) || !same(now[f], was?.[f])) p[f] = was?.[f] ?? null;
          if (!Object.keys(p).length) {
            const e = readEl(raw, k);
            if (e) this.asks.set(k, e);
          }
        }
        if (Object.keys(p).length) fix.push([k, p]);
        else {
          if (raw.get('uid')) this.authors.set(k, raw.get('uid'));
          else this.authors.delete(k);
          if (raw.get('pv')) this.privates.set(k, raw.toJSON());
          else this.privates.delete(k);
        }
      }
      if (fix.length || drop.length || back.length)
        this.doc.transact(() => {
          for (const [k, e] of back) putEl(this.doc, { ...e, id: k } as unknown as El);
          for (const k of drop) m.delete(k);
          for (const [k, p] of fix) patchEl(this.doc, k, p as Partial<El>);
        }, 'server');
    });
    // What the board is called and how a meeting is run (the timer, the plan, private writing, the wheel, results shown to all) is written by people who lead, by the server and by tools that asked first.
    // A running vote and the queue of hands are written by the server only: a browser that raised the number of votes for a moment could cast more than everybody else.
    // A shared type is never a setting, whoever sends it: what is inside one changes without the setting being written again
    const kept: Record<string, unknown> = metaMap(this.doc).toJSON();
    metaMap(this.doc).observeDeep((evs, tr) => {
      const m = metaMap(this.doc),
        ours = tr.origin === 'server' || tr.origin === 'load',
        low = follows(tr.origin),
        back: string[] = [];
      for (const k of touched(evs)) {
        const now: any = m.get(k),
          was: any = kept[k];
        if (
          now instanceof Y.AbstractType ||
          (!same(now, was) && (low || (!ours && (k === 'hands' || (k === 'vote' && (was?.on || now?.on))))))
        )
          back.push(k);
        else {
          kept[k] = now;
          if (k === 'priv') this.privateId = this.meta().priv?.id;
        }
      }
      if (back.length)
        this.doc.transact(() => {
          for (const k of back)
            if (kept[k] === undefined) m.delete(k);
            else m.set(k, kept[k]);
        }, 'server');
    });
    // Comments are written by the server alone: a browser sends them to an address, and the name comes from who is signed in.
    this.hold(threadsMap(this.doc), () => false);
    // Changes of agents are made by the server as well. A browser accepts or rejects one that waits, takes back one that was applied, and clears old ones away
    this.hold(changesMap(this.doc), (now, was, o) => this.decided(now, was, follows(o), (o as Conn)?.who));
    metaMap(this.doc).observe((ev, tr) => {
      if (ev.keysChanged.has('priv'))
        this.journal.touch(
          [...this.els().values()].filter((e) => e.pv).map((e) => e.id),
          tr.origin,
        );
    });
    this.doc.on('update', (u: Uint8Array, origin: any) => {
      if (this.pack) {
        this.tail.push(u);
        this.tailBytes += u.length;
      }
      // what people send is counted when it comes in; this is what the server, the tools and the API write
      if (!browser(origin)) this.grown += u.length;
      this.changed();
      if (this.held) {
        this.held.push(u);
        return;
      }
      if (this.conns.size > 10) {
        this.news.push(u);
        this.soon();
        return;
      }
      this.send(wrap(u), origin?.ws ? origin : null);
    });
    if (discarded) this.changed();
    // every tab repeats what it says about itself four times a minute, to show it is still there. Only real changes are passed on to everybody: two hundred people repeating themselves to two hundred would be most of the traffic of a quiet board
    this.aware.on('change', ({ added, updated, removed }: any) => {
      for (const i of [...added, ...updated, ...removed]) this.moved.add(i);
    });
    this.aware.on('update', ({ added, updated, removed }: any, origin: any) => {
      /* somebody who left and speaks again counts as updated, not added */ if (origin?.ids) {
        [...added, ...updated].forEach((i: number) => origin.ids.add(i));
        removed.forEach((i: number) => origin.ids.delete(i));
      }
      removed.forEach((i: number) => this.lives.delete(i));
      updated.forEach((i: number) => {
        if (!this.moved.has(i)) this.same.add(i);
      });
      this.soon();
    });
  }
  /** Keeps a part of the document that browsers do not write freely. What a browser changed there and `may` does not let through goes back to what the server last knew, in the same step. */
  private hold<T>(m: Y.Map<T>, may: (now: T | undefined, was: T | undefined, origin: unknown) => boolean) {
    const kept = new Map<string, T>(m.entries());
    m.observeDeep((evs, tr) => {
      const back: string[] = [];
      for (const k of touched(evs)) {
        const now = m.get(k),
          was = kept.get(k);
        if (now instanceof Y.AbstractType || (browser(tr.origin) && !same(now, was) && !may(now, was, tr.origin)))
          back.push(k);
        else if (now === undefined) kept.delete(k);
        else kept.set(k, now);
      }
      if (back.length)
        this.doc.transact(() => {
          for (const k of back) {
            const was = kept.get(k);
            if (was === undefined) m.delete(k);
            else m.set(k, was);
          }
        }, 'server');
    });
  }
  /** What a browser may do to a change of an agent: accept or reject one that waits, take back one that was applied or accepted, clear away one that is over. It cannot make one, alter what one does, or leave anything but the reverse of the change for "Undo": that would run with the rights of whoever clicks it. A change that reaches into what only leaders do is decided by somebody who leads, and a guest decides about none. */
  private decided(raw: Change | undefined, old: Change | undefined, low: boolean, who = ''): boolean {
    const was = old && cleanChange(old, 'x');
    if (!was) return !raw;
    /* somebody who came with a link and has no account takes part in the meeting and does not decide about the work of an agent, unless they co-host */ const guest =
      low && !one('SELECT 1 FROM users WHERE id=?', who);
    if (!raw) return was.status !== 'pending' && !guest;
    const now = cleanChange(raw, 'x');
    const core = (c: Change) => ({ ...c, status: '', inv: 0 }); // compared the way everybody reads them: a browser writes back the checked form
    if (!now || !same(core(now), core(was))) return false;
    if (now.status === was.status) return same(now.inv, was.inv);
    if (guest) return false;
    if (was.status === 'pending' && now.status === 'rejected') return !now.inv;
    if (low && leadOnly([...now.ops, ...(now.inv ?? [])], (id) => this.asks.has(id) || this.leadHas(id))) return false;
    if (low && this.privateOps([...now.ops, ...(now.inv ?? [])], who)) return false;
    if (was.status === 'pending') return now.status === 'accepted' && !!now.inv && undoes(now.ops, now.inv);
    return (was.status === 'applied' || was.status === 'accepted') && now.status === 'undone' && same(now.inv, was.inv);
  }
  /** What one person's message changed, together with what the server put right in it. The others get both as one change, so a timer, a question or a reveal from somebody who does not lead never shows up on their screens, not even for a moment. The sender has their own part already and gets only the correction. */
  private held: Uint8Array[] | null = null;
  private from(c: Conn | null, f: () => void) {
    this.held = [];
    try {
      f();
    } finally {
      const h = this.held;
      this.held = null;
      if (h.length) {
        if (this.conns.size > 10) {
          this.news.push(h.length > 1 ? Y.mergeUpdates(h) : h[0]);
          this.soon();
        } else if (h.length === 1) this.send(wrap(h[0]), c);
        else {
          const all = wrap(Y.mergeUpdates(h)),
            rest = wrap(h.length > 2 ? Y.mergeUpdates(h.slice(1)) : h[1]);
          for (const x of this.conns) this.put(x, x === c ? rest : all);
        }
      }
    }
  }
  /** Edits and moves since the last time. In a small group they go out at once. In a larger one they go out together, twenty times a second, and in a crowd five times: with two hundred people one message for each letter and each move would keep the server and the network busy with nothing else. */
  private news: Uint8Array[] = [];
  private moved = new Set<number>();
  private same = new Set<number>();
  private beat?: NodeJS.Timeout;
  private beatAt = 0;
  private soon() {
    if (this.beat) return;
    const wait = this.conns.size > 10 ? this.beatAt + (this.crowd ? 200 : 50) - Date.now() : 0;
    if (wait <= 0) this.tell();
    else this.beat = setTimeout(() => this.tell(), wait);
  }
  private tell() {
    clearTimeout(this.beat);
    this.beat = undefined;
    this.beatAt = Date.now();
    const parts: Uint8Array[] = [];
    const say = (l: number[]) => {
      const e = enc.createEncoder();
      enc.writeVarUint(e, MSG.aware);
      enc.writeVarUint8Array(e, aw.encodeAwarenessUpdate(this.aware, l));
      return enc.toUint8Array(e);
    };
    if (this.news.length) {
      const u = this.news.length > 1 ? Y.mergeUpdates(this.news) : this.news[0];
      this.news = [];
      const m = enc.createEncoder();
      enc.writeVarUint(m, MSG.sync);
      sync.writeUpdate(m, u);
      parts.push(enc.toUint8Array(m));
    }
    if (this.moved.size) {
      parts.push(say([...this.moved]));
      this.moved.clear();
    }
    if (this.stirred.size) {
      parts.push(liveMessage([...this.stirred].map((i) => [i, this.lives.get(i) ?? {}])));
      this.stirred.clear();
    }
    // edits first, then what people say about themselves, then the light channel: a tab reads them in this order. Together they are one message, because with many people the number of messages costs more than their size
    if (parts.length === 1) this.send(parts[0]);
    else if (parts.length) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, MSG.many);
      enc.writeVarUint(e, parts.length);
      parts.forEach((b) => enc.writeVarUint8Array(e, b));
      const all = enc.toUint8Array(e);
      for (const c of this.conns)
        if (c.old) parts.forEach((b) => this.put(c, b));
        else this.put(c, all);
    }
    if (this.same.size) {
      const olds = [...this.conns].filter((c) => c.old),
        l = [...this.same].filter((i) => this.aware.getStates().has(i));
      this.same.clear();
      if (olds.length && l.length) {
        const b = say(l);
        olds.forEach((c) => this.put(c, b));
      }
    }
  }
  /** The light channel: cursors and drags in progress. Checked like everything people say about themselves, passed on in the same order as edits, never stored. Who cannot edit shows no movement, above LIVELY people movement is not passed on at all, and above CROWD cursors neither. */
  private lives = new Map<number, Live>();
  private stirred = new Set<number>();
  /** Whether this person may edit, looked up at most once a second: cursors and drags come twenty times a second, and the answer sits in the database. What is written to the document is checked every time (see join). */
  private can(c: Conn) {
    const now = Date.now();
    if (now - c.canAt > 1000) {
      c.canAt = now;
      const role = c.role();
      c.can = roleRank[role ?? 'view'] >= roleRank.edit;
      c.lead = leads(role);
    }
    return c.can;
  }
  /** Whether this person's drag is shown to others while it lasts: only for what the document would let them move. */
  mayMove(id: string, lead: boolean): boolean {
    return lead || !this.leadHas(id);
  }
  private hear(d: dec.Decoder, c: Conn) {
    if (dec.readVarUint(d) !== 1) return;
    const [id, l] = readLive(d);
    if (!c.ids.has(id)) return;
    const s = this.aware.getStates().get(id) as any;
    if (this.still || !this.can(c)) l.d = l.p = undefined;
    if (l.p) {
      l.p = Object.fromEntries(Object.entries(l.p).filter(([k]) => this.mayMove(k, c.lead)));
      if (!Object.keys(l.p).length) l.p = undefined;
    }
    // what a person drags is checked when they say it (see `presence`); this is for an element locked or covered during the drag
    if (l.d && (s?.mv ?? []).some((k: string) => !this.mayMove(k, c.lead))) l.d = undefined;
    if (this.crowd && !s?.pres && !s?.lead) l.x = l.y = undefined;
    if (idle(l)) {
      if (!this.lives.delete(id)) return;
    } else this.lives.set(id, l);
    if (this.demo) seen(this.demo);
    if (this.conns.size > 10) {
      this.stirred.add(id);
      this.soon();
    } else this.send(liveMessage([[id, l]]), c);
  }
  send(b: Uint8Array, skip: Conn | null = null) {
    for (const c of this.conns) if (c !== skip) this.put(c, b);
  }
  /** Somebody who does not take what is sent to them would make the server keep it all in memory. They are cut off; an honest browser comes back and catches up. */
  /** More people than anybody can follow by eye: cursors and marks of what others selected are left out, except for the person who presents or brings the others along. */
  crowd = false;
  still = false;
  private pics = picturesFor(1);
  private calm?: NodeJS.Timeout;
  private count() {
    const on = this.conns.size > (this.crowd ? CROWD - 10 : CROWD);
    const still = this.conns.size > (this.still ? LIVELY - 4 : LIVELY);
    const pics = picturesFor(this.conns.size),
      told = this.pics;
    this.pics = pics;
    if (on === this.crowd && still === this.still) {
      if (pics !== told) this.json({ t: 'crowd', crowd: on, still, pics });
      return;
    }
    if (still && !this.still)
      for (const [i, l] of this.lives)
        if (l.d || l.p) {
          l.d = l.p = undefined;
          if (idle(l)) this.lives.delete(i);
          this.stirred.add(i);
        }
    if (on && !this.crowd) {
      this.lives.clear();
      this.stirred.clear();
    }
    this.crowd = on;
    this.still = still;
    if (this.stirred.size) this.soon();
    this.json({ t: 'crowd', crowd: on, still, pics });
  }
  private put(c: Conn, b: Uint8Array) {
    if (c.ws.readyState !== 1) return;
    if (c.ws.bufferedAmount > Math.max(8e6, this.size * 1.5)) {
      c.ws.terminate();
      return;
    }
    c.ws.send(b);
  }
  /** No room for `more` bytes. Small changes still go through for a while, so people can delete things and make room. */
  full(more = 0) {
    const over = () => {
      const n = this.size + this.grown + more;
      return n > this.most * 1.5 || (n > this.most && (more === 0 || more > 2000));
    };
    if (!over()) return false;
    this.size = Y.encodeStateAsUpdate(this.doc).length;
    this.grown = 0;
    return over();
  }
  /** A guest signed in during private writing: what they wrote in this round is theirs under the account too. */
  becomes(guest: string, uid: string) {
    const l = this.privateId ? [...this.els().values()].filter((e) => e.uid === guest && e.pv === this.privateId) : [];
    if (l.length) this.doc.transact(() => l.forEach((e) => patchEl(this.doc, e.id, { uid })), 'server');
  }
  json(o: any, to?: Conn) {
    const e = enc.createEncoder();
    enc.writeVarUint(e, MSG.json);
    enc.writeVarString(e, JSON.stringify(o));
    const b = enc.toUint8Array(e);
    if (to) this.put(to, b);
    else this.send(b);
  }

  /** The whole board, packed once and given as it is to everybody who comes in with nothing, and what has changed since. Two hundred people coming in at once cost the server one packing, not two hundred. It is packed again when the changes add up, and forgotten when nobody has come for a while. */
  private pack?: Uint8Array;
  private tail: Uint8Array[] = [];
  private tailBytes = 0;
  packedAt = 0;
  private whole(): [Uint8Array, Uint8Array] {
    if (!this.pack || this.tailBytes > 60e3 || this.tail.length > 500) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, MSG.whole);
      // packed the fast way: on a board of 5 MB the careful way stops everybody for over 100 ms, the fast one for about 25, and the piece is a sixth bigger
      enc.writeVarUint8Array(e, gzipSync(Y.encodeStateAsUpdateV2(this.doc), { level: QUICK }));
      this.pack = enc.toUint8Array(e);
      this.tail = [];
      this.tailBytes = 0;
    }
    if (this.tail.length > 1) this.tail = [Y.mergeUpdates(this.tail)];
    this.packedAt = Date.now();
    return [this.pack, step2(this.tail[0] ?? NOTHING)];
  }
  unpack() {
    this.pack = undefined;
    this.tail = [];
    this.tailBytes = 0;
  }

  private changed() {
    this.dirty = true;
    this.touched = Date.now();
    const now = Date.now();
    if (!this.first) this.first = now;
    if (closing) {
      this.save();
      this.journal.flush();
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), Math.max(0, Math.min(700, this.first + 3000 - now)));
  }
  /** Writes the board down. It counts as written only when the database took it: after a failure the board stays marked and is tried again. */
  save() {
    if (!this.dirty) return;
    clearTimeout(this.timer);
    try {
      const title = this.meta().title.trim() || 'Untitled';
      const now = Y.encodeStateAsUpdate(this.doc);
      // jdoc says which changes of the journal this content holds; -1 when the journal could not be written, so after a crash integrations read the whole board again
      this.journal.flush();
      run(
        'UPDATE boards SET doc=?, title=?, updated=?, jdoc=CASE WHEN ? THEN jseq ELSE -1 END WHERE id=?',
        now,
        title,
        Date.now(),
        this.journal.done ? 1 : 0,
        this.id,
      );
      this.dirty = false;
      this.fresh = true;
      this.first = 0;
      this.size = now.length;
      this.grown = 0;
      if (this.failedAt) {
        this.failedAt = 0;
        this.json({ t: 'unsaved', on: false });
      }
    } catch (e) {
      console.error('save', this.id, e);
      if (!this.failedAt) {
        this.failedAt = Date.now();
        this.json({ t: 'unsaved', on: true });
      }
      this.timer = setTimeout(() => this.save(), 5000);
      this.timer.unref?.();
      return;
    }
    try {
      const last = one('SELECT max(at) t FROM snapshots WHERE board_id=?', this.id)?.t ?? 0;
      if (Date.now() - last > 15 * 60e3) this.snapshot(null, null, true);
    } catch (e) {
      console.error('snapshot', this.id, e);
    }
  }
  /** Since when the board could not be written down (a full disk, a locked file); 0 when all is well. People on the board are told while it lasts, and `/api/health` says so after a quarter of a minute. */
  failedAt = 0;
  /** True while something is saved that no version holds yet. */
  private fresh = false;
  /** The last people have left, or the program closes: what they made after the last automatic version gets one too. Otherwise the end of every meeting would be missing from the history. */
  keep() {
    if (this.fresh)
      try {
        this.snapshot(null, null, true);
      } catch (e) {
        console.error('snapshot', this.id, e);
      }
  }
  /** Not everything is on the disk yet. */
  get unsaved() {
    return this.dirty;
  }
  els(): Map<string, El> {
    return readAll(this.doc);
  }
  meta(): Meta {
    return readMeta(this.doc);
  }
  /** Who is typing where right now. A hold ends after a minute without a keystroke. */
  /** Who is editing what right now: typing in it, or dragging it. */
  typing(): Map<string, string> {
    const m = new Map<string, string>();
    this.aware.getStates().forEach((s) => {
      const p = cleanPeer(s);
      if (!p) return;
      for (const i of p.mv ?? []) if (!m.has(i)) m.set(i, p.name);
      if (p.ed && Date.now() - p.ed.at < 60e3) m.set(p.ed.id, p.name);
    });
    return m;
  }
  /** What agents and exports may see: notes from private writing stay hidden until people reveal them. */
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

  /** `room` is asked, with the size of the new version, before anything is written: a version saved by hand is refused when it does not fit. */
  snapshot(label: string | null, by: string | null, auto = false, room?: (bytes: number) => boolean) {
    const els = [...this.els().values()];
    if (auto && !els.length) return null;
    // while people are on the board the version is packed the fast way, so nobody's drag stops for it; with nobody there, the small way
    const data = gzipSync(JSON.stringify(els), this.conns.size ? { level: QUICK } : undefined);
    if (room && !room(data.length)) return null;
    const id = newId();
    run(
      'INSERT INTO snapshots(id,board_id,at,label,by_name,auto,count,data) VALUES(?,?,?,?,?,?,?,?)',
      id,
      this.id,
      Date.now(),
      label,
      by,
      auto ? 1 : 0,
      els.length,
      data,
    );
    if (!this.dirty) this.fresh = false;
    run(
      'DELETE FROM snapshots WHERE board_id=? AND auto=1 AND id NOT IN (SELECT id FROM snapshots WHERE board_id=? AND auto=1 ORDER BY at DESC LIMIT 60)',
      this.id,
      this.id,
    );
    if (auto || label === BEFORE) {
      // what the program saved by itself: the newest stay, as many as fit; the one just made always stays
      const most = demoOwner(this.id) ? DEMO_AUTO : MOST_KEPT;
      let sum = 0;
      for (const s of all<{ id: string; n: number }>(
        'SELECT id,length(data) n FROM snapshots WHERE board_id=? AND (auto=1 OR label=?) ORDER BY at DESC, rowid DESC',
        this.id,
        BEFORE,
      )) {
        sum += s.n;
        if (sum > most && s.id !== id) run('DELETE FROM snapshots WHERE id=?', s.id);
      }
    }
    return id;
  }
  /** What the owner has locked stays as it is now, unless the owner goes back. */
  restore(snap: string, by: string, owner = false) {
    const s = one('SELECT data,at FROM snapshots WHERE id=? AND board_id=?', snap, this.id);
    if (!s) return false;
    const els: El[] = JSON.parse(gunzipSync(s.data).toString())
      .flatMap((e: any) => cleanEl(e) ?? [])
      .map((e: El) => (e.st === 'on' ? bare(e) : e));
    this.snapshot(BEFORE, by);
    run(
      'DELETE FROM snapshots WHERE board_id=? AND label=? AND id NOT IN (SELECT id FROM snapshots WHERE board_id=? AND label=? ORDER BY at DESC LIMIT 20)',
      this.id,
      BEFORE,
      this.id,
      BEFORE,
    );
    this.doc.transact(() => {
      const m = elsMap(this.doc);
      const keep = new Set(els.map((e) => e.id));
      const held = new Set(
        owner
          ? []
          : [...this.els().values()].filter((e) => this.leadHas(e.id) || !!this.privateOf(e.id)).map((e) => e.id),
      );
      for (const k of [...m.keys()]) if (!keep.has(k) && !held.has(k)) m.delete(k);
      for (const e of els) {
        if (held.has(e.id) || (!owner && this.privateId && e.pv === this.privateId)) continue;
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

  /** People speak only for themselves: the name comes from the server, those who cannot edit cannot hold notes, and only who leads shows slides to others or pulls them along. */
  private vet(u: Uint8Array, c: Conn): Uint8Array | null {
    const d = dec.createDecoder(u);
    const n = Math.min(dec.readVarUint(d), 20);
    const out: [number, number, string][] = [];
    const role = c.role(),
      edit = roleRank[role ?? 'view'] >= roleRank.edit,
      lead = leads(role);
    for (let i = 0; i < n; i++) {
      const id = dec.readVarUint(d),
        clock = dec.readVarUint(d),
        s = JSON.parse(dec.readVarString(d));
      if ([...this.bots.values()].some((b) => b.a.clientID === id)) continue;
      const other = [...this.conns].find((x) => x !== c && x.ids.has(id));
      if (other) {
        if (other.who !== c.who) continue;
        other.ids.delete(id);
        c.ids.add(id);
      } // the same tab after a reconnect
      if (!c.ids.has(id) && c.ids.size >= 4) continue;
      if (s === null) {
        out.push([id, clock, 'null']);
        continue;
      }
      const p = cleanPeer({ ...s, name: c.name });
      if (!p) continue;
      p.uid = c.who;
      p.agent = undefined;
      if (!edit) p.ed = p.mv = undefined;
      else if (p.mv) p.mv = p.mv.filter((k) => this.mayMove(k, lead));
      if (!lead) p.pres = p.lead = p.call = p.laser = undefined;
      if (this.crowd) {
        if (!p.pres && !p.lead) p.cursor = undefined;
        p.sel = p.mv = undefined;
      }
      if (this.demo && c.name !== DEMO_HOST && JSON.stringify(p) !== JSON.stringify(this.aware.getStates().get(id)))
        seen(this.demo);
      /* a browser left alone repeats the same thing */ out.push([id, clock, JSON.stringify(p)]);
    }
    if (!out.length) return null;
    const e = enc.createEncoder();
    enc.writeVarUint(e, out.length);
    for (const [id, clock, s] of out) {
      enc.writeVarUint(e, id);
      enc.writeVarUint(e, clock);
      enc.writeVarString(e, s);
    }
    return enc.toUint8Array(e);
  }
  /** `whole`: the tab has nothing of this board yet and can unpack, so it gets the packed board and what changed since, instead of asking for the difference. */
  join(ws: WebSocket, who: string, name: string, role: () => Role | null, epoch?: number, whole = false, old = false) {
    if (closing) return ws.close(1012);
    if (epoch !== undefined && epoch !== this.epoch)
      return roleRank[role() ?? 'view'] >= roleRank.edit ? this.carry(ws, who, name, role, epoch) : ws.close(4409);
    const c: Conn = {
      ws,
      who,
      name,
      role,
      last: role()!,
      ids: new Set(),
      alive: true,
      left: 0,
      old,
      from: Date.now(),
      n: 0,
      bytes: 0,
      asks: 0,
      repairing: false,
      can: false,
      canAt: 0,
      lead: false,
    };
    c.lead = leads(c.last);
    this.conns.add(c);
    this.count();
    ws.binaryType = 'nodebuffer';
    this.json(
      {
        t: 'hello',
        role: c.last,
        now: Date.now(),
        epoch: this.epoch,
        crowd: this.crowd,
        still: this.still,
        pics: this.pics,
        v: PROTO,
      },
      c,
    );
    const mv = moveNews();
    if (mv) this.json(mv, c);
    if (this.failedAt) this.json({ t: 'unsaved', on: true }, c);
    this.hosts(c);
    this.ai(c);
    if (c.last === 'owner') this.door(c);
    let e = enc.createEncoder();
    if (whole) this.whole().forEach((b) => ws.send(b));
    else {
      enc.writeVarUint(e, MSG.sync);
      sync.writeSyncStep1(e, this.doc);
      ws.send(enc.toUint8Array(e));
    }
    const ids = [...this.aware.getStates().keys()];
    if (ids.length) {
      e = enc.createEncoder();
      enc.writeVarUint(e, MSG.aware);
      enc.writeVarUint8Array(e, aw.encodeAwarenessUpdate(this.aware, ids));
      ws.send(enc.toUint8Array(e));
    }
    if (this.lives.size) ws.send(liveMessage(this.lives));
    ws.on('pong', () => {
      c.alive = true;
    });
    ws.on('message', (data: Buffer) => {
      // ten seconds of a very busy person is about 600 messages; whoever sends many times more is not a browser
      if (closing) return;
      const now = Date.now();
      if (now - c.from > 10e3) {
        c.from = now;
        c.n = c.bytes = c.asks = 0;
      }
      c.bytes += data.length;
      if (++c.n > 4000 || c.bytes > 80e6) {
        ws.close(4429);
        return;
      }
      try {
        const d = dec.createDecoder(new Uint8Array(data));
        const kind = dec.readVarUint(d);
        if (kind === MSG.sync) {
          const sub = dec.readVarUint(d);
          if (sub === 0) {
            if (++c.asks > 10) {
              ws.close(4429);
              return;
            }
            const o = enc.createEncoder();
            enc.writeVarUint(o, MSG.sync);
            sync.readSyncStep1(d, o, this.doc);
            this.put(c, enc.toUint8Array(o));
          } else {
            const u = dec.readVarUint8Array(d);
            const can = c.role();
            if (!can) {
              this.json({ t: 'bye' }, c);
              ws.close(4403);
              return;
            }
            if (roleRank[can] >= roleRank.edit) {
              if (this.full(u.length)) {
                ws.close(4413);
                return;
              }
              this.grown += u.length;
              seen(this.demo);
              c.lead = leads(can);
              let pending = false;
              this.from(c, () => {
                pending = receive(this.doc, u, c);
              });
              if (pending) {
                // One request is outstanding at a time. An incomplete answer cannot start an endless exchange.
                if (c.repairing && sub === 1) {
                  ws.close(1011);
                  return;
                }
                if (!c.repairing) {
                  c.repairing = true;
                  const e = enc.createEncoder();
                  enc.writeVarUint(e, MSG.sync);
                  sync.writeSyncStep1(e, this.doc);
                  this.put(c, enc.toUint8Array(e));
                }
              } else if (sub === 1) c.repairing = false;
            }
          } // viewers' writes are dropped here, whatever the client sends
        } else if (kind === MSG.aware) {
          const u = dec.readVarUint8Array(d);
          const ok = u.length < 20000 && this.vet(u, c);
          if (ok) aw.applyAwarenessUpdate(this.aware, ok, c);
        } else if (kind === MSG.live && data.length < 20000) this.hear(d, c);
        else if (kind === PING) this.put(c, PONG);
      } catch (err) {
        console.warn('ws message', (err as Error).message);
      }
    });
    ws.on('close', () => {
      this.conns.delete(c);
      this.count();
      aw.removeAwarenessStates(this.aware, [...c.ids], null);
      this.touched = Date.now();
      if (!this.conns.size && !closing) {
        clearTimeout(this.calm);
        this.calm = setTimeout(() => {
          if (this.conns.size || closing || rooms.get(this.id) !== this) return;
          this.save();
          if (!this.dirty) quiet(this.id);
        }, 500);
        this.calm.unref?.();
      }
    });
    ws.on('error', () => ws.terminate());
  }
  /** Tells the host who waits at the door. */
  /** Who runs the board together with its owner: everybody sees it on the list of people. */
  hosts(to?: Conn) {
    const list = hostsOf(this.id).map((h) => h.id);
    if (to && !list.length) return;
    for (const c of to ? [to] : this.conns) this.json({ t: 'hosts', list }, c);
  }
  /** Whether this person may bring their own AI: the window shows or hides it at once. */
  private ai(to?: Conn) {
    for (const c of to ? [to] : this.conns) this.json({ t: 'ai', on: mayAgents(c.who, this.id) }, c);
  }
  door(to?: Conn) {
    const list = waitingOf(this.id);
    for (const c of to ? [to] : this.conns) if (c.last === 'owner') this.json({ t: 'door', list }, c);
  }
  /** Somebody stopped leading: what they showed to everybody ends now, for everybody, whatever their browser does. */
  private hush(c: Conn) {
    const out: [number, number, string][] = [];
    for (const id of c.ids) {
      const s: any = this.aware.getStates().get(id);
      if (!s || (!s.pres && !s.lead && !s.call && !s.laser)) continue;
      const { pres: _p, lead: _l, call: _c, laser: _z, ...rest } = s;
      out.push([id, (this.aware.meta.get(id)?.clock ?? 0) + 1, JSON.stringify(rest)]);
    }
    if (!out.length) return;
    const e = enc.createEncoder();
    enc.writeVarUint(e, out.length);
    for (const [id, clock, s] of out) {
      enc.writeVarUint(e, id);
      enc.writeVarUint(e, clock);
      enc.writeVarString(e, s);
    }
    aw.applyAwarenessUpdate(this.aware, enc.toUint8Array(e), 'server');
  }
  /** Re-checks everybody's access after sharing changes. */
  recheck(tell = true) {
    if (this.conns.size) {
      this.hosts();
      this.ai();
    }
    for (const c of this.conns) {
      c.canAt = 0;
      const r = c.role();
      if (!r) {
        this.json({ t: 'bye' }, c);
        c.ws.close(4403);
      } else if (r !== c.last) {
        const led = leads(c.last);
        c.last = r;
        c.lead = leads(r);
        this.json({ t: 'role', role: r }, c);
        if (r === 'owner') this.door(c);
        else if (led) this.hush(c);
      }
    }
    if (tell) for (const f of lost) f(this.id);
  }

  /** Shows an agent on the board as a participant with its own cursor. */
  bot(name: string, state: { x?: number; y?: number; doing?: string }) {
    let b = this.bots.get(name);
    if (!b) {
      b = { a: new aw.Awareness(new Y.Doc()), t: undefined as any };
      this.bots.set(name, b);
    }
    clearTimeout(b.t);
    const old = (b.a.getLocalState() ?? {}) as any;
    b.a.setLocalState({
      name,
      color: '#DD5F0C',
      agent: true,
      cursor: state.x !== undefined ? { x: state.x, y: state.y } : old.cursor,
      doing: state.doing,
    });
    aw.applyAwarenessUpdate(this.aware, aw.encodeAwarenessUpdate(b.a, [b.a.clientID]), 'bot');
    b.t = setTimeout(() => {
      aw.removeAwarenessStates(this.aware, [b!.a.clientID], 'bot');
      b!.a.destroy();
      this.bots.delete(name);
    }, 25000);
    b.t.unref?.();
  }
  unbot(name: string) {
    const b = this.bots.get(name);
    if (!b) return;
    clearTimeout(b.t);
    aw.removeAwarenessStates(this.aware, [b.a.clientID], 'bot');
    b.a.destroy();
    this.bots.delete(name);
  }
  /** Nobody is here any more. After the last save, a board that has grown by half since it was last looked at loses its traces; a tab that was away then comes back through carry(). */
  rest() {
    this.save();
    if (this.dirty) return false;
    tidyAsk(this.id, this.els()); // after the save: by then the result of a question is on the disk, and its answers may go
    this.keep();
    const n = this.size;
    if (!this.dirty && !closing && n > 300e3 && n > (tried.get(this.id) ?? 0) * 1.5)
      try {
        const u = lean(this.doc, n);
        tried.set(this.id, u ? u.length : n);
        if (u)
          run(
            'UPDATE boards SET was=doc, was_e=epoch, was_at=?, doc=?, epoch=epoch+1 WHERE id=? AND epoch=?',
            Date.now(),
            u,
            this.id,
            this.epoch,
          );
      } catch (e) {
        console.error('slim', this.id, e);
      }
    this.destroy();
    return true;
  }
  /** The document as it was before its traces were dropped, held while tabs from that time come back. */
  past?: { e: number; doc: Y.Doc; els: Map<string, El>; at: number; owe?: boolean };
  /** A tab that was away while the traces were dropped still holds the old document, and maybe changes that never got here. It is asked for them the usual way, they go into a copy of the old document, and what that changed is laid on the board. Then the tab starts over. What the copy already has changes nothing, so nothing is taken twice. */
  private carry(ws: WebSocket, who: string, name: string, role: () => Role | null, epoch: number) {
    if (this.past?.e !== epoch) {
      const b = one('SELECT was FROM boards WHERE id=? AND was_e=?', this.id, epoch);
      if (!b?.was) return ws.close(4409);
      const doc = new Y.Doc();
      receive(doc, new Uint8Array(b.was));
      this.past?.doc.destroy();
      this.past = { e: epoch, doc, els: readAll(doc), at: 0 };
    }
    const o = this.past!;
    o.at = Date.now();
    const bye = setTimeout(() => ws.close(4409), 15e3);
    bye.unref?.();
    ws.binaryType = 'nodebuffer';
    ws.on('error', () => {});
    ws.on('close', () => clearTimeout(bye));
    let retry = false;
    const ask = () => {
      const e = enc.createEncoder();
      enc.writeVarUint(e, MSG.sync);
      sync.writeSyncStep1(e, o.doc);
      ws.send(enc.toUint8Array(e));
    };
    ask();
    ws.on('message', (data: Buffer) => {
      try {
        const d = dec.createDecoder(new Uint8Array(data));
        if (dec.readVarUint(d) !== MSG.sync || dec.readVarUint(d) !== 1 || this.past !== o) return;
        if (roleRank[role() ?? 'view'] < roleRank.edit) return ws.close(4409);
        const u = dec.readVarUint8Array(d);
        if (this.full(u.length)) return ws.close(4413);
        const result = this.lay(o, u, { ws, who, name, lead: leads(role()) });
        if (result.pending) {
          if (!retry) {
            retry = true;
            ask();
            return;
          }
        } else if (!result.safe)
          return ws.close(1011); // not on the disk yet: the tab keeps its work, and comes back with it in a moment
        else this.json({ t: 'stale', kept: result.kept }, { ws } as Conn);
      } catch (e) {
        console.warn('carry', this.id, (e as Error).message);
      }
      ws.close(4409);
    });
  }
  /** Field by field: an element the tab made is added once, one it deleted goes, a changed field is set, a text is merged with what was written here meanwhile. An element that somebody deleted meanwhile stays deleted, as always. */
  private lay(o: NonNullable<Room['past']>, u: Uint8Array, by: unknown) {
    const names = ['els', 'meta', 'threads', 'changes'],
      hit = names.map(() => new Set<string>());
    const offs = names.map((n, i) => {
      const m = o.doc.getMap<any>(n),
        f = (evs: Y.YEvent<any>[]) =>
          evs.forEach((ev) =>
            (ev.path.length ? [String(ev.path[0])] : [...ev.keys.keys()]).forEach((k) => hit[i].add(String(k))),
          );
      m.observeDeep(f);
      return () => m.unobserveDeep(f);
    });
    let pending = false;
    try {
      pending = receive(o.doc, u);
    } finally {
      offs.forEach((f) => f());
    }
    let n = 0;
    const live = elsMap(this.doc);
    this.from(null, () =>
      this.doc.transact(() => {
        for (const id of hit[0]) {
          if (!okId(id)) continue;
          const was = o.els.get(id) as any,
            now = readEl(elsMap(o.doc).get(id)!, id) as any,
            cur = readEl(live.get(id)!, id) as any;
          if (!now) {
            o.els.delete(id);
            if (was && cur) {
              live.delete(id);
              n++;
            }
            continue;
          }
          o.els.set(id, now);
          if (!was) {
            if (!cur) {
              putEl(this.doc, now);
              n++;
            }
            continue;
          }
          if (!cur) continue;
          const p: Record<string, any> = {};
          for (const k of new Set([...Object.keys(was), ...Object.keys(now)]))
            if (JSON.stringify(was[k]) !== JSON.stringify(now[k]))
              p[k] = (MIXED.has(k) ? mix(k, was[k], now[k], cur[k]) : now[k]) ?? null;
          if (Object.keys(p).length) {
            patchEl(this.doc, id, p);
            n++;
          }
        }
        names.slice(1).forEach((name, i) => {
          const from = o.doc.getMap<any>(name),
            to = this.doc.getMap<any>(name);
          for (const k of hit[i + 1]) {
            const v = from.get(k);
            if (v instanceof Y.AbstractType) continue;
            if (v === undefined ? to.has(k) : JSON.stringify(to.get(k)) !== JSON.stringify(v)) {
              if (v === undefined) to.delete(k);
              else to.set(k, v);
              n++;
            }
          }
        });
      }, by),
    );
    if (n || o.owe)
      try {
        this.journal.flush(); // it has a transaction of its own, so it goes first
        tx(() => {
          this.save();
          if (!this.dirty)
            run('UPDATE boards SET was=? WHERE id=? AND was_e=?', Y.encodeStateAsUpdate(o.doc), this.id, o.e);
        });
        o.owe = this.dirty;
      } catch (e) {
        console.error('carry', this.id, e);
        o.owe = this.dirty = true;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.save(), 5000);
        this.timer.unref?.();
      }
    return { kept: n, pending, safe: !o.owe }; // both or none: a crash in between must neither lose the work nor take it twice
  }
  destroy() {
    clearTimeout(this.beat);
    this.save();
    clearTimeout(this.timer);
    this.journal.flush();
    this.past?.doc.destroy();
    for (const b of this.bots.values()) {
      clearTimeout(b.t);
      b.a.destroy();
    }
    this.aware.destroy();
    this.doc.destroy();
  }
}

export const rooms = new Map<string, Room>();
/** One person may have a board open in many tabs, but not in hundreds. */
/** How many people with a link are on boards right now. */
export const guestsNow = () => {
  const s = new Set<string>();
  for (const r of rooms.values()) for (const c of r.conns) if (c.last !== 'owner') s.add(c.who);
  return s.size;
};
/** One board, open or not: an agent may wait on a board nobody looks at. */
export const recheckBoard = (id: string) => {
  rooms.get(id)?.recheck(false);
  for (const f of lost) f(id);
};
/** The same for the open boards of one owner only: a change in one space costs the others nothing. */
export const recheckOwned = (owner: string) => {
  if (rooms.size)
    for (const { id } of all<{ id: string }>('SELECT id FROM boards WHERE owner_id=?', owner))
      rooms.get(id)?.recheck(false);
  for (const f of lost) f();
};
export const recheckAll = () => {
  for (const r of rooms.values()) r.recheck(false);
  for (const f of lost) f();
};
export const crowded = (id: string, who: string) => {
  const r = rooms.get(id);
  if (!r) return false;
  let n = 0;
  for (const c of r.conns) if (c.who === who) n++;
  return n >= 20 || r.conns.size >= 1000;
};
/** A board of a demo account has no place for one more person. The owner always gets in. */
export const packed = (id: string, who: string) => {
  const r = rooms.get(id);
  if (!r?.demo || r.demo === who) return false;
  const s = new Set<string>();
  for (const c of r.conns) if (c.who !== r.demo && c.who !== who) s.add(c.who);
  return s.size >= env.demoPeople - 1;
};
export const room = (id: string) => {
  let r = rooms.get(id);
  if (!r) rooms.set(id, (r = new Room(id)));
  r.touched = Date.now();
  return r;
};
export const openRoom = (id: string) => rooms.get(id);
/** Looks at a board without keeping it in memory when nobody has it open: a search over 150 boards holds one of them at a time. */
export function glance<T>(id: string, f: (r: Room) => T): T {
  const open = rooms.get(id);
  if (open) return f(open);
  const r = new Room(id);
  try {
    return f(r);
  } finally {
    r.destroy();
  }
}
export function closeRoom(id: string) {
  const r = rooms.get(id);
  if (r) {
    for (const c of r.conns) c.ws.close(4404);
    r.destroy();
    rooms.delete(id);
  }
  // a board that goes to the bin or for good: nothing about it stays in memory
  tried.delete(id);
}
/** How many boards have a note about their last tidying. For tests. */
export const triedCount = () => tried.size;
/** One board that cannot be written does not keep the others from being written. */
export const flush = () =>
  rooms.forEach((r) => {
    try {
      r.save();
      r.journal.flush();
    } catch (e) {
      console.error('flush', r.id, e);
    }
  });
/** Before the program closes: connections are cut first, so nothing arrives after the last save. A tab keeps what it could not send and brings it when the server is back. */
export const shut = () => {
  closing = true;
  for (const r of rooms.values()) for (const c of r.conns) c.ws.terminate();
  flush();
  // a board the disk would not take a moment ago gets one more try before the program ends; what still fails is named in the log. Open tabs keep their copy and bring it back
  const left = [...rooms.values()].filter((r) => r.unsaved);
  if (left.length) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    flush();
    const lost = left.filter((r) => r.unsaved).map((r) => r.id);
    if (lost.length) console.error('not written at the end:', lost.join(', '));
  }
  for (const r of rooms.values()) r.keep();
};
/** The same news for everybody on every open board. */
export const tellAll = (news: object) => {
  for (const r of rooms.values()) r.json(news);
};
/** Some board could not be written down for longer than this. */
export const stuck = (now = Date.now(), ms = 15e3) => {
  for (const r of rooms.values()) if (r.failedAt && now - r.failedAt > ms) return true;
  return false;
};
/** A connection that did not answer the last ping is dead, unless it is still taking in what was sent to it: a big board on a slow line fills the line for longer than the time between two pings. */
export const dead = (alive: boolean, left: number, was: number) => !alive && !(left > 0 && left < was);
/** Every 25 seconds: connections that stopped answering go, what is kept only for people coming in is forgotten after a minute, and a board nobody has been on for a minute is closed. */
export function sweep(now = Date.now()) {
  for (const [id, r] of rooms) {
    for (const c of r.conns) {
      const left = c.ws.bufferedAmount;
      if (dead(c.alive, left, c.left)) {
        c.ws.terminate();
        continue;
      }
      c.left = left;
      c.alive = false;
      c.ws.ping();
    }
    if (r.packedAt && now - r.packedAt > 60e3) {
      r.packedAt = 0;
      r.unpack();
    }
    if (r.past && now - r.past.at > 60e3) {
      r.past.doc.destroy();
      r.past = undefined;
    }
    if (!r.conns.size && now - r.touched > 60e3) {
      /* a board the disk would not take stays in memory and is tried again: a second copy of it would work on an older state */ if (
        r.rest()
      )
        rooms.delete(id);
    }
  }
}
setInterval(() => sweep(), 25000).unref();

const wrap = (u: Uint8Array) => {
  const e = enc.createEncoder();
  enc.writeVarUint(e, MSG.sync);
  sync.writeUpdate(e, u);
  return enc.toUint8Array(e);
};
const step2 = (u: Uint8Array) => {
  const e = enc.createEncoder();
  enc.writeVarUint(e, MSG.sync);
  enc.writeVarUint(e, 1);
  enc.writeVarUint8Array(e, u);
  return enc.toUint8Array(e);
};
export function initialDoc(title: string, els: El[], meta: Partial<Meta> = {}, threads: Thread[] = []): Uint8Array {
  const d = new Y.Doc();
  d.transact(() => {
    metaMap(d).set('title', title);
    for (const [k, v] of Object.entries(meta)) metaMap(d).set(k, v);
    els.forEach((e) => putEl(d, e));
    threads.forEach((t) => threadsMap(d).set(t.id, t));
  });
  return Y.encodeStateAsUpdate(d);
}
/** Bytes a board had when its traces were last looked at. It is looked at again only when it has grown by half, so a board that cannot get smaller is not rebuilt at every closing. */
const tried = new Map<string, number>();
/** The same content as a new document, without the traces of how it came to be. Null when anything would differ, or when less than two fifths would be saved. */
function lean(old: Y.Doc, size: number): Uint8Array | null {
  const d = new Y.Doc();
  d.transact(() => {
    elsMap(old).forEach((m, k) => {
      if (m instanceof Y.Map) elsMap(d).set(k, m.clone());
    });
    for (const n of ['meta', 'threads', 'changes'])
      old.getMap(n).forEach((v, k) => {
        d.getMap(n).set(k, v);
      });
  });
  const u = Y.encodeStateAsUpdate(d);
  const text = (x: Y.Doc) =>
    JSON.stringify(
      [...readAll(x)]
        .map(([k, v]) => [k, Object.entries(v).sort((a, z) => (a[0] < z[0] ? -1 : 1))] as const)
        .sort((a, z) => (a[0] < z[0] ? -1 : 1)),
    );
  const same = text(old) === text(d);
  d.destroy();
  return same && u.length <= size * 0.6 ? u : null;
}
/** Moving things around leaves traces in a document. They are dropped, and the content stays, when the last person has left (Room.rest), when a board is opened that is over the limit, and once a day for boards nobody opened. The document from before is kept until the next time, two weeks at most, for tabs that were away (Room.carry). */
export function slim(id: string, over = 300e3): boolean {
  if (rooms.has(id)) return false;
  const b = one('SELECT doc,updated,epoch FROM boards WHERE id=?', id);
  if (!b?.doc || b.doc.length < over || b.doc.length < (tried.get(id) ?? 0) * 1.5) return false;
  const old = new Y.Doc();
  receive(old, new Uint8Array(b.doc));
  const u = lean(old, b.doc.length);
  old.destroy();
  tried.set(id, u ? u.length : b.doc.length);
  if (!u) return false;
  run(
    'UPDATE boards SET was=doc, was_e=epoch, was_at=?, doc=?, epoch=epoch+1 WHERE id=? AND updated=?',
    Date.now(),
    u,
    id,
    b.updated,
  );
  return true;
}
export { all, changesMap };
