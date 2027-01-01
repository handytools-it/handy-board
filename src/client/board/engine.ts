// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { camOf } from '../moving';
import { customOf, inWords, setCustom, starting } from '../../shared/custom';
import { TINTS as COLORS, tint } from '../tint';
import * as Y from 'yjs';
import {
  type El,
  type ElType,
  type Meta,
  type Role,
  type Thread,
  type Change,
  type Op,
  type Plan,
  type Shown,
  type Step,
  type Vote,
  type Side,
  type ShapeKind,
  type LineStyle,
  DEFAULTS,
  FRAME_SIZES,
  newId,
  roleRank,
  isNote,
} from '../../shared/types';
import { takesVotes, votable, votesUsed } from '../../shared/vote';
import {
  applyOps,
  changesMap,
  elsMap,
  leadOnly,
  maxZ,
  metaMap,
  patchEl,
  putEl,
  readChange,
  readChanges,
  readEl,
  readMeta,
  kept,
  readThread,
  recordChange,
  undoOps,
  threadsMap,
} from '../../shared/ops';
import { MAX_TEXT, type Live, cleanEl, cleanPeer } from '../../shared/valid';
import {
  type Box,
  type Get,
  type Pt,
  SIDES,
  bounds,
  center,
  hit,
  inside,
  pinAt,
  pinTo,
  overlaps,
  rot,
  route,
  segDist,
  sidePoint,
  union,
  contains,
} from '../../shared/geometry';
import {
  arrange,
  freeSpot,
  held,
  hiddenIds,
  underCover,
  inFrame,
  laidOn,
  layoutGraph,
  parseMermaid,
  slideOrder,
  WALL,
} from '../../shared/layout';
import { cellBox, reseat, room, rowsFor } from '../../shared/place';
import { normalize, tableLayout, textBox } from '../../shared/draw';
import { Net } from './net';
import { api } from '../api';
import { forgetPictures, leaveSmall } from './pics';
import { videoOf, webUrl } from '../../shared/link';
import { byName, L, plural } from '../i18n';
import { sure } from '../ui';
import { type AskKind } from '../../shared/types';
import { bare, kindOf } from '../../shared/ask';
import { memo } from '../memo';

export type Tool =
  | 'select'
  | 'hand'
  | 'sticky'
  | 'text'
  | 'shape'
  | 'line'
  | 'pen'
  | 'marker'
  | 'eraser'
  | 'frame'
  | 'card'
  | 'table'
  | 'doc'
  | 'stamp'
  | 'custom'
  | 'ask'
  | 'vote';
type Chan = 'ui' | 'cam' | 'els' | 'aware' | 'meta' | 'over' | 'cur';
export type Handle =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rot'
  | 'from'
  | 'to'
  | `c-${Side}`
  | `p-${number}`
  | `m-${number}`;
export const LOCAL = 'local';
export interface Peer {
  id: number;
  name: string;
  color: string;
  uid?: string;
  agent?: boolean;
  cursor?: Pt;
  rx?: { e: string; at: number };
  view?: Box;
  sel?: string[];
  doing?: string;
  call?: number;
  ed?: Hold;
  pres?: string;
  lead?: number;
  laser?: Pt;
  mv?: string[];
}
/** "I am typing here": since when, and when the last key was pressed. */
interface Hold {
  id: string;
  since: number;
  at: number;
}
const HOLD = 60e3,
  GLIDE = 160;
const snap = (v: number) => Math.round(v);
export type NoteSize = 's' | 'm' | 'l';
/** Heights of small, medium and large notes. */
export const NOTE: Record<NoteSize, number> = { s: 120, m: 180, l: 270 };
const WIDE = 1.78;
const shiftWay = (e: El, dx: number, dy: number) =>
  e.way ? { way: e.way.map((v, i) => snap(v + (i % 2 ? dy : dx))) } : {};
/** The same element, moved. A line glued at both ends stays where its elements are. */
const shifted = (e: El, dx: number, dy: number): Partial<El> => {
  const mv = (q?: El['from']) => (q && !q.id ? { x: snap((q.x ?? 0) + dx), y: snap((q.y ?? 0) + dy) } : q);
  return e.t === 'line'
    ? { from: mv(e.from), to: mv(e.to), ...shiftWay(e, dx, dy) }
    : { x: snap(e.x + dx), y: snap(e.y + dy) };
};

type Gest =
  | { k: 'pan'; sx: number; sy: number; cx: number; cy: number; moved: boolean; tap?: boolean }
  | { k: 'pinch'; d: number; z: number; wx: number; wy: number }
  | { k: 'press'; p: Pt; ids: string[]; hit?: string; was: boolean; shift: boolean; dup: boolean }
  | { k: 'move'; p: Pt; start: Map<string, El>; box: Box; others: Box[]; dup: boolean }
  | { k: 'marquee'; p: Pt; add: Set<string> }
  | { k: 'swipe'; sx: number; sy: number }
  | { k: 'laser' }
  | { k: 'resize'; h: Handle; start: Map<string, El>; box: Box; p: Pt; kids?: El[] }
  | { k: 'cell'; row: boolean; i: number; t: El; kids: El[]; p: Pt }
  | { k: 'rot'; id: string; c: Pt }
  | { k: 'create'; p: Pt }
  | { k: 'draw'; pts: number[]; id: string; hl: boolean }
  | { k: 'erase'; ids: Set<string> }
  | { k: 'end'; id: string; which: 'from' | 'to' }
  | { k: 'bend'; id: string; i: number; way: number[]; add: boolean; at: Pt }
  | { k: 'link'; from: string; side: Side; p: Pt; id?: string };

export class Engine {
  doc = new Y.Doc();
  net: Net;
  undo: Y.UndoManager;
  els = new Map<string, El>();
  /** everything, back to front */
  all: El[] = [];
  /** what this person sees: `all` without hidden elements */
  order: El[] = [];
  hidden = new Set<string>();
  /** what lies on covered frames and tables: as if locked for everybody who does not lead */
  private under = new Set<string>();
  showHidden = false;
  meta: Meta = { title: '' };
  private talks: Thread[] = [];
  changes: Change[] = [];
  cam = { x: 0, y: 0, z: 1 };
  size = { w: 800, h: 600 };
  sel = new Set<string>();
  tool: Tool = 'select';
  role: Role = 'view';
  opt = {
    color: 'yellow',
    kind: 'round' as ShapeKind,
    ls: 'elbow' as LineStyle,
    stroke: 'ink',
    sw: 4,
    stamp: '👍',
    font: 'sans' as El['font'],
    hl: 'yellow',
    fr: 'free',
    wide: false,
    size: 'm' as NoteSize,
    loose: false,
    custom: '',
    ask: 'choice' as AskKind,
  };
  editing: { id: string; cell?: [number, number]; fresh?: boolean } | null = null;
  /** the document being edited fills the screen */ docBig = false;
  cardOpen: string | null = null;
  /** the open card was made a moment ago, so closing it empty takes it away */ cardFresh = false;
  playing: string | null = null;
  g: Gest | null = null;
  guides: { x?: number; y?: number; a: number; b: number }[] = [];
  marquee: Box | null = null;
  ghost: El | null = null;
  hover: string | null = null;
  hoverSide: Side | null = null;
  follow: number | null = null;
  present: number | null = null;
  watching: number | null = null;
  laser = false;
  trails = new Map<number, { x: number; y: number; t: number }[]>();
  pdfOpen: { id: string; page: number } | null = null;
  private ed: Hold | null = null;
  private busyMap = new Map<string, Peer>();
  private beat = 0;
  private seenAt: Record<string, number> | null = null;
  private flips = new Map<string, number>();
  saveCard: (() => unknown) | null = null;
  myVotes: Record<string, number> = {};
  /** my own answers to the questions that are open now; nobody else's ever get here */ myAsk: Record<
    string,
    number | string[]
  > = {};
  /** the open question I am answering in the window, the notices about questions I closed, and what is read out to people who do not see the screen */ askAt:
    string | null = null;
  askShut = new Set<string>();
  askNews = '';
  draftHidden = false;
  pending: { x: number; y: number; el?: string } | null = null;
  thread: string | null = null;
  found: string[] = [];
  /** open and resolved comments, without those whose element was deleted */
  get threads() {
    return this.talks.filter((t) => kept(t, (i) => this.els.has(i)));
  }
  /** a comment being dragged: where it is now and what it would be pinned to */
  pin: { id: string; x: number; y: number; el?: string } | null = null;
  /** keys pressed between a click and the moment the text editor is on screen */
  typed = '';
  /** how many times each part has changed; see useBoard */
  ver: Record<Chan, number> = { ui: 0, cam: 0, els: 0, aware: 0, meta: 0, over: 0, cur: 0 };
  space = false;
  ready = false;
  private subs = new Map<Chan, Set<() => void>>();
  private ptr = new Map<number, Pt>();
  private queued = new Set<Chan>();
  private lastTap = { t: 0, x: 0, y: 0 };
  private clip: El[] = [];
  private pastes = 0;
  private raf = 0;
  private anim = 0;
  private lastCursor = 0;
  /** clears messages, for example when slides take the whole screen */
  hush: () => void = () => {};
  toast: (s: string, act?: { label: string; run: () => void }) => void = () => {};

  constructor(
    public id: string,
    public me: {
      id: string;
      name: string;
      guest: boolean;
      /** looks at a board of the demo as the person who runs the server: no AI there */ host?: boolean;
    },
  ) {
    const em = elsMap(this.doc);
    em.observeDeep((evs, tr) => {
      const far = !tr.local && this.net.still && this.ready ? new Map(this.els) : null;
      for (const ev of evs) {
        if (ev.target === em)
          ev.changes.keys.forEach((c, k) => {
            if (c.action === 'delete') {
              this.els.delete(k);
              if (this.sel.delete(k)) this.emit('ui');
              if (this.editing?.id === k) this.editing = null;
              if (this.cardOpen === k) this.cardOpen = null;
              if (this.ed?.id === k) this.free();
              if (this.pdfOpen?.id === k) this.pdfOpen = null;
              if (this.playing === k) this.playing = null;
            } else this.load(k);
          });
        else this.load(String(ev.path[0]));
      }
      if (far)
        this.arrive(
          far,
          evs.flatMap((ev) => (ev.target === em ? [] : [String(ev.path[0])])),
        );
      this.resort();
      this.emit('els');
      if (this.talks.length && evs.some((ev) => ev.target === em)) this.emit('meta');
    });
    metaMap(this.doc).observe(() => {
      const v0 = this.meta.vote?.id,
        on0 = this.meta.vote?.on,
        s0 = this.planStep()?.id;
      this.meta = readMeta(this.doc);
      const s1 = this.planStep();
      if (s1?.id !== s0 && this.ready) {
        if (s1) {
          this.planFocus();
          this.toast(L(`Krok ${this.meta.plan!.at! + 1}: ${s1.title}`, `Step ${this.meta.plan!.at! + 1}: ${s1.title}`));
        } else this.toast(L('Warsztat zakończony.', 'The workshop has ended.'));
      }
      const v = this.meta.vote;
      if (v?.id !== v0) this.look = null;
      if (v?.id !== v0 || v?.on !== on0) {
        this.loadVotes();
        if (v?.on && this.can('comment')) this.setTool('vote');
        else if (this.tool === 'vote') this.setTool('select');
      }
      this.emit('meta');
    });
    threadsMap(this.doc).observe(() => {
      const old = new Map(this.talks.map((t) => [t.id, t.msgs.length]));
      this.talks = [...threadsMap(this.doc).keys()].flatMap((k) => readThread(this.doc, k) ?? []);
      if (this.ready) this.newMessages(old);
      this.emit('meta');
    });
    changesMap(this.doc).observe((e, tr) => {
      const old = new Set(this.changes.map((c) => c.id));
      this.changes = readChanges(this.doc).sort((a, b) => b.at - a.at);
      this.emit('meta');
      if (this.ready && !tr.local)
        for (const c of this.changes)
          if (!old.has(c.id) && c.status === 'applied' && this.decides())
            this.toast(`${c.by}: ${c.note || L('zmiana na tablicy', 'changed the board')}`, {
              label: L('Cofnij', 'Undo'),
              run: () => this.revert(c),
            });
      void e;
    });
    this.undo = new Y.UndoManager(em, { trackedOrigins: new Set([LOCAL]), captureTimeout: 1e9 });
    this.net = new Net(id, this.doc, {
      status: () => {
        this.stale = true;
        this.emit('ui');
      },
      live: () => {
        this.stale = true;
        this.emit('cur');
      },
      role: (r) => {
        const led = this.role === 'owner';
        if (r === 'owner' && this.ready && !led)
          this.toast(
            L(
              'Współprowadzisz teraz tę tablicę. Masz wszystkie jej funkcje.',
              'You are now a co-host of this board. You have all its features.',
            ),
          );
        this.role = r;
        if (led && r !== 'owner') this.follower();
        this.resort();
        if (roleRank[r] < 2 && !['select', 'hand', 'vote'].includes(this.tool)) this.tool = 'select';
        this.emit('ui');
      },
      synced: () => {
        this.ready = true;
        this.loadSeen();
        const cam = camOf(id);
        if (cam) this.setCam(cam[0], cam[1], cam[2], false);
        else {
          this.fitAll(false);
          this.readable();
          this.planFocus();
        }
        const v = this.meta.vote;
        if (v?.on && this.can('comment')) this.tool = 'vote';
        if (v) this.loadVotes();
        this.loadAsk();
        const s = this.meta.show;
        if (s && this.now() - s.at > 600e3) this.shut = s.at;
        this.emit('ui');
      },
    });
    this.net.aware.setLocalState({ name: me.name, uid: me.id, color: tint(me.id) });
    this.net.aware.on('change', () => {
      this.stale = true;
      this.onPeers();
      this.emit('aware');
    });
    for (const k of ['keydown', 'pointerdown', 'wheel'])
      window.addEventListener(k, this.alive, { capture: true, passive: k === 'wheel' });
    document.addEventListener('visibilitychange', this.idle);
    this.beat = window.setInterval(() => {
      this.idle();
      if (this.busyMap.size) {
        this.holds();
        this.emit('aware', 'ui');
      }
    }, 5000);
  }
  destroy() {
    clearInterval(this.beat);
    for (const k of ['keydown', 'pointerdown', 'wheel']) window.removeEventListener(k, this.alive, { capture: true });
    document.removeEventListener('visibilitychange', this.idle);
    clearTimeout(this.tickT);
    clearTimeout(this.shareT);
    this.later.forEach((t) => clearTimeout(t));
    this.later.clear();
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.anim);
    cancelAnimationFrame(this.easing);
    forgetPictures();
    this.net.destroy();
    this.undo.destroy();
    this.doc.destroy();
  }

  // ---- change notifications, at most once per frame
  on(ch: Chan[], f: () => void) {
    for (const c of ch) {
      if (!this.subs.has(c)) this.subs.set(c, new Set());
      this.subs.get(c)!.add(f);
    }
    return () => ch.forEach((c) => this.subs.get(c)?.delete(f));
  }
  emit(...c: Chan[]) {
    c.forEach((x) => this.queued.add(x));
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }
  /** Tells the screen about the changes now, without waiting for the next frame. */
  flush() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.stale) this.pull();
    const q = [...this.queued];
    this.queued.clear();
    for (const x of q) this.ver[x]++;
    const fs = new Set(q.flatMap((x) => [...(this.subs.get(x) ?? [])]));
    fs.forEach((f) => f());
  }

  /** The only way an element gets on the screen: what the document says, then what a gesture has changed and not written down yet (mine first, then other people's), then the last bit of the way in a crowd. */
  private load(k: string) {
    const m = elsMap(this.doc).get(k);
    let e = m && readEl(m, k);
    const o = this.laid.get(k),
      q = o ? undefined : this.pulls.get(k),
      gl = this.glides.get(k);
    if (e && o) e = { ...e, ...o };
    else if (e && q) e = cleanEl({ ...e, ...(q.d ? shifted(q.from!, q.d[0], q.d[1]) : q.p) }, k) ?? e;
    if (e && gl) {
      const t = Math.min(1, (performance.now() - gl.t) / GLIDE),
        s = t * (2 - t);
      e = { ...e, x: gl.x + (e.x - gl.x) * s, y: gl.y + (e.y - gl.y) * s };
    }
    const was = this.els.get(k);
    if (e?.t === 'ask' || was?.t === 'ask') this.asked2(k, was, e ?? undefined);
    if (e) this.els.set(k, e);
    else this.els.delete(k);
    if (e?.t === 'custom' && !customOf(e.ct) && !this.asked.has(e.ct!)) this.learn(e.ct!);
  }
  /** A question was started, started again, shown or taken away: my answer to the round before is gone, the notice may come back, and the change is read out. */
  private asked2(k: string, was: El | undefined, e: El | undefined) {
    const on = e?.st === 'on',
      fresh = on && (was?.st !== 'on' || (!!was.n && !e!.n));
    if (!on || fresh) {
      if (this.myAsk[k] !== undefined) {
        const { [k]: _, ...rest } = this.myAsk;
        this.myAsk = rest;
      }
      this.askShut.delete(k);
      if (this.askAt === k) this.askAt = null;
    }
    if (!this.ready || !e) return;
    if (on && !was && e.n) this.loadAsk();
    const t = (e.text ?? '').trim();
    if (fresh) this.askNews = L('Pytanie jest otwarte', 'A question is open') + (t ? `: ${t}` : '.');
    else if (e.st === 'done' && was?.st === 'on')
      this.askNews =
        L('Wynik pytania jest na tablicy', 'The result of the question is on the board') + (t ? `: ${t}` : '.');
    else return;
    this.emit('ui');
  }
  /** Somebody put an element of a plugin that was installed after this tab opened. The list of plugins is read once more. */
  private learn(ct: string) {
    this.asked.add(ct);
    api(`/boards/${this.id}`)
      .then((r) => {
        setCustom(r.custom ?? []);
        this.emit('ui', 'els');
      })
      .catch(() => {});
  }
  private resort() {
    this.all = [...this.els.values()].sort(
      (a, b) => (a.t === 'frame' ? 0 : 1) - (b.t === 'frame' ? 0 : 1) || a.z - b.z || (a.id < b.id ? -1 : 1),
    );
    this.hidden = hiddenIds(this.all, this.get);
    this.under = this.hidden.size ? underCover(this.all, this.get) : this.hidden;
    this.order =
      this.hidden.size && !(this.showHidden && this.can('edit'))
        ? this.all.filter((e) => !this.hidden.has(e.id))
        : this.all;
    for (const i of this.sel)
      if (!this.vis(i)) {
        this.sel.delete(i);
        this.emit('ui');
      }
    // not in the middle of a change to the document
    if (this.ed && this.kept(this.els.get(this.ed.id))) setTimeout(() => this.shutOut());
  }
  /** The leader covered what this person is writing in: the editor closes, because nothing more would be kept. */
  private shutOut() {
    const my = this.ed;
    if (!my || !this.kept(this.els.get(my.id))) return;
    if (this.cardOpen === my.id) this.cardOpen = null;
    this.editing = null;
    this.free();
    this.undo.stopCapturing();
    this.toast(
      L(
        'Prowadzący właśnie to zakrył. Dokończysz po odsłonięciu.',
        'The person who leads has just covered this. You can finish once it is revealed.',
      ),
    );
    this.emit('ui', 'els');
  }
  vis(id: string) {
    return !this.hidden.has(id) || (this.showHidden && this.can('edit'));
  }
  /** Covered, and this person does not look under covers right now. */
  covered(e: El) {
    return !!e.hid && !(this.showHidden && this.leads());
  }
  hiddenCount() {
    return this.hidden.size + this.all.filter((e) => e.hid && !this.hidden.has(e.id)).length;
  }
  toggleHidden() {
    this.showHidden = !this.showHidden;
    this.resort();
    this.emit('ui', 'els');
  }
  /** A plain lock on a frame holds its place and size. Its name, its cover and its part in the presentation can still be changed; the owner's lock holds everything. */
  frame(ids: string[], p: Partial<El>) {
    this.patch(ids, (e) =>
      e.t === 'frame' && (e.lock === true || (e.lock === 'owner' && this.role === 'owner'))
        ? { ...p, lock: e.lock }
        : p,
    );
  }
  hide(ids: string[]) {
    if (!this.leads()) return;
    this.frame(ids, { hid: true });
    this.toast(
      L(
        'Zakryte. Wszyscy widzą zasłonę z okiem zamiast treści.',
        'Covered. Everyone sees a plate with an eye instead of the content.',
      ),
      { label: L('Cofnij', 'Undo'), run: () => this.reveal(ids) },
    );
  }
  reveal(ids: string[]) {
    if (this.leads()) this.frame(ids, { hid: undefined });
  }

  // ---- one person edits an element at a time: types in it, moves it, changes its size
  now() {
    return Date.now() + this.net.offset;
  }
  /** Who else is editing this element, if anybody. */
  busy(id: string) {
    return this.busyMap.get(id);
  }
  private hold(id: string) {
    const n = this.now();
    this.ed = this.ed?.id === id ? { ...this.ed, at: n } : { id, since: n, at: n };
    this.set({ ed: this.ed });
  }
  typing() {
    if (this.ed && this.now() - this.ed.at > 4000) this.hold(this.ed.id);
  }
  /** Just before others may take an element nobody has touched for a while, its editor here is saved and closed, so that two people never have it open. The element stays selected. A card with a value that cannot be saved stays open until somebody else takes it. */
  private idle = (): boolean => {
    const my = this.ed;
    if (!my || this.now() - my.at < HOLD - 6000) return false;
    const open = this.editing?.id === my.id,
      card = this.cardOpen === my.id;
    if (!open && !card) return false;
    if (card) {
      if (this.saveCard?.() === false) return false;
      this.closeCard();
    } else this.stopEdit();
    this.toast(
      L(
        'Minuta bez zmian, więc edycja się zakończyła. Wszystko jest zapisane.',
        'A minute without changes, so editing has ended. Everything is saved.',
      ),
    );
    return true;
  };
  /** Any key, press or scroll while editing counts as being here. After a long sleep the first key only closes the old editor: somebody may have changed the element meanwhile. */
  private alive = (e: Event) => {
    if (!this.ed) return;
    if (this.idle()) {
      if (e.type === 'keydown') {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    } else this.typing();
  };
  private free() {
    if (this.ed) {
      this.ed = null;
      this.set({ ed: undefined });
    }
  }
  private holds() {
    const m = new Map<string, Peer>(),
      n = this.now(),
      my = this.ed;
    for (const p of this.peers()) {
      const t = p.ed;
      if (!t || n - t.at > HOLD) continue;
      if (my?.id === t.id) {
        const stale = t.since - my.at > HOLD;
        if (!stale && (my.since < t.since || (my.since === t.since && this.doc.clientID < p.id))) continue;
      }
      m.set(t.id, p);
    }
    for (const p of this.peers())
      for (const i of p.mv ?? []) if (!m.has(i) && !this.laid.has(i) && my?.id !== i) m.set(i, p);
    this.busyMap = m;
    if (my && m.has(my.id)) {
      const who = m.get(my.id)!.name;
      if (this.cardOpen === my.id) {
        this.saveCard?.();
        this.cardOpen = null;
      }
      this.editing = null;
      this.free();
      this.undo.stopCapturing();
      this.toast(
        L(`Teraz edytuje to ${who}. Twój tekst jest zapisany.`, `${who} is editing this now. Your text is saved.`),
      );
      this.emit('ui', 'els');
    }
  }
  /** Somebody who does not lead leaves this one as it is: a covered frame or table with what lies on it, or what the owner has locked. The server keeps it too. */
  kept(e?: El): boolean {
    return !this.leads() && !!e && (held(e) || this.under.has(e.id));
  }
  /** Nothing that is done with the hand moves, changes or deletes this. */
  fixed(e?: El): boolean {
    return !!e?.lock || this.kept(e);
  }
  /** The same through undoing, accepting or going back. */
  private owned(ids: Iterable<string>): boolean {
    for (const i of ids) {
      const e = this.els.get(i);
      if (!this.kept(e)) continue;
      this.toast(
        e!.lock === 'owner'
          ? L(
              'Ta zmiana dotyczy elementu, który zablokował właściciel tablicy.',
              'This change touches an element that the owner of the board has locked.',
            )
          : L(
              'Zakrytą ramkę lub tabelę i to, co na niej leży, zmienia tylko prowadzący.',
              'Only who leads changes a covered frame or table and what lies on it.',
            ),
      );
      return true;
    }
    return false;
  }
  /** Says why a key did nothing. */
  idleKey() {
    this.toast(
      !this.can('edit')
        ? this.can('comment')
          ? L(
              'Na tej tablicy możesz komentować i głosować, ale nie zmieniać elementów.',
              'On this board you can comment and vote, but not change elements.',
            )
          : L('Tę tablicę możesz tylko oglądać.', 'You can only look at this board.')
        : this.selected().some((e) => this.kept(e) && !e.lock)
          ? L(
              'Zakrytą ramkę lub tabelę i to, co na niej leży, zmienia tylko prowadzący.',
              'Only who leads changes a covered frame or table and what lies on it.',
            )
          : L('Ten element jest zablokowany.', 'This element is locked.'),
    );
  }
  private blocked(ids: Iterable<string>): boolean {
    for (const i of ids) {
      const b = this.busy(i);
      if (b) {
        this.toast(
          L(`${b.name} właśnie to edytuje. Spróbuj za chwilę.`, `${b.name} is editing this. Try again in a moment.`),
        );
        return true;
      }
    }
    return false;
  }
  /** Undo or redo, unless it would change something another person is editing. */
  step(redo: boolean) {
    const held = [...this.busyMap.keys(), ...this.all.filter((e) => this.kept(e)).map((e) => e.id)].map((i) => [
      i,
      JSON.stringify(this.els.get(i)),
    ]);
    const go = (r: boolean) => (r ? this.undo.redo() : this.undo.undo());
    go(redo);
    const hit = held.find(([i, j]) => JSON.stringify(this.els.get(i!)) !== j);
    if (hit) {
      go(!redo);
      if (!this.blocked([hit[0]!])) this.owned([hit[0]!]);
    }
  }
  get: Get = (i) => this.els.get(i);
  can(r: Role) {
    return roleRank[this.role] >= roleRank[r];
  }
  /** This person stopped leading: what they showed to everybody ends, what only a leader sees closes. Their own slides stay on their own screen. */
  private follower() {
    this.set({ pres: undefined, lead: undefined, call: undefined, laser: undefined });
    this.showHidden = false;
    if (this.tool === 'ask') this.tool = 'select';
    if (this.cardOpen && this.els.get(this.cardOpen)?.t === 'ask') this.cardOpen = null;
    if (this.ready)
      this.toast(
        L(
          'Nie współprowadzisz już tej tablicy. Dalej możesz ją edytować.',
          'You are no longer a co-host of this board. You can still edit it.',
        ),
      );
    this.emit('meta', 'els');
  }
  masked = (e: El) => !!this.meta.priv && e.pv === this.meta.priv.id && e.uid !== this.me.id;
  selected(): El[] {
    return [...this.sel].map((i) => this.els.get(i)).filter((e): e is El => !!e);
  }

  // ---- editing the document
  act(f: () => void) {
    if (!this.can('edit')) return;
    this.undo.stopCapturing();
    this.doc.transact(f, LOCAL);
    this.undo.stopCapturing();
  }
  cont(f: () => void) {
    if (this.can('edit')) this.doc.transact(f, LOCAL);
  }

  // ---- a gesture in progress: on the screen at once, in the document once
  /** What the gesture has changed so far. Dragging writes here many times a second and to the document only when it ends, so a board does not grow from being moved around. Until then other people see it through presence. */
  private laid = new Map<string, Partial<El>>();
  private dxy: [number, number] | null = null;
  private mine: Pt | null = null;
  private tickT = 0;
  private lastTick = 0;
  private said = '';
  private lay(id: string, p: Partial<El>) {
    if (this.els.has(id)) {
      this.laid.set(id, { ...this.laid.get(id), ...p });
      this.load(id);
    }
  }
  private live(f: () => void) {
    if (!this.can('edit')) return;
    f();
    if (!this.dxy && !this.net.crowd && this.laid.size && !this.net.aware.getLocalState()?.mv)
      this.set({ mv: [...this.laid.keys()].slice(0, 300) });
    this.resort();
    this.emit('els');
    this.tick();
  }
  /** Somebody who does not lead puts nothing under a cover: it would be out of sight and locked at once, also for them. */
  private ontoCover(list: El[]): boolean {
    if (this.leads()) return false;
    const walls = this.all.filter((e) => e.hid && WALL.has(e.t));
    if (!walls.length) return false;
    const m = new Map([...walls, ...list].map((e) => [e.id, e]));
    if (!underCover(m.values(), (i) => m.get(i) ?? this.els.get(i)).size) return false;
    this.toast(
      L(
        'Tu leży zasłona. Połóż to obok, bo pod nią zniknie do odsłonięcia.',
        'There is a cover here. Put it beside: under the cover it would be out of sight until it is revealed.',
      ),
    );
    return true;
  }
  /** The gesture is over: its result goes to the document as one change, or nowhere when it was called off. */
  private settle(keep = true) {
    const o = [...this.laid];
    this.laid.clear();
    this.dxy = null;
    if (o.length) {
      const to = o.flatMap(([id, p]) => {
        const e = this.els.get(id);
        return e && !this.fixed(e) ? [{ ...e, ...p }] : [];
      });
      if (keep && !this.ontoCover(to))
        this.cont(() =>
          o.forEach(([id, p]) => {
            if (!this.fixed(this.els.get(id))) patchEl(this.doc, id, p);
          }),
        );
      o.forEach(([id]) => this.load(id));
      this.resort();
      this.emit('els');
      this.net.flush();
    } // the result leaves first, the news that the drag is over after it
    if (this.net.aware.getLocalState()?.mv) this.set({ mv: undefined });
    if (o.length) this.tick(true);
  }
  /** Where my cursor is and what I am dragging, for the others: ten times a second, twenty-five while dragging. Above twenty people the others are only told what is being moved, and in a crowd only the person who presents or leads says anything. */
  private tick(now = false) {
    clearTimeout(this.tickT);
    const n = performance.now(),
      gap = this.laid.size && !this.net.still ? 40 : 100;
    if (!now && n - this.lastTick < gap) {
      this.tickT = window.setTimeout(() => this.tick(), gap - (n - this.lastTick));
      return;
    }
    this.lastTick = n;
    const s = this.net.aware.getLocalState() ?? {},
      l: Live = {};
    if (this.net.crowd && !s.pres && !s.lead) return;
    if (this.mine) {
      l.x = this.mine.x;
      l.y = this.mine.y;
    }
    if (!this.net.still && this.laid.size) {
      if (this.dxy) l.d = this.dxy;
      else if (this.laid.size <= 60) l.p = Object.fromEntries(this.laid);
    }
    const j = JSON.stringify(l);
    if (j !== this.said && j.length < 12000) {
      this.said = j;
      this.net.say(l);
    }
  }
  /** What other people are dragging right now, by element. Read from presence once per frame. */
  private pulls = new Map<string, { d?: [number, number]; p?: Partial<El>; from?: El; mv?: string[] }>();
  private stale = false;
  private pull() {
    this.stale = false;
    const was = this.pulls,
      now: Engine['pulls'] = new Map();
    let any = false;
    const start = (i: string, mv: string[]) => {
      const o = was.get(i);
      if (o?.mv === mv) return o.from;
      const m = elsMap(this.doc).get(i);
      return (m && readEl(m, i)) ?? undefined;
    }; // a move is counted from where the element was when the drag began, so its result arriving a moment before the end of the drag does not move it twice
    if (!this.net.still)
      for (const p of this.peers()) {
        const l = this.net.live.get(p.id);
        if (l?.d && p.mv)
          for (const i of p.mv) {
            const from = start(i, p.mv);
            if (from) now.set(i, { d: l.d, from, mv: p.mv });
          }
        if (l?.p) for (const i in l.p) now.set(i, { p: l.p[i] });
      }
    this.pulls = now;
    for (const i of new Set([...was.keys(), ...now.keys()])) {
      const a = was.get(i),
        b = now.get(i);
      if (a?.d !== b?.d || a?.p !== b?.p) {
        this.load(i);
        any = true;
      }
    }
    if (any) {
      this.resort();
      this.queued.add('els');
    }
  }
  /** Where another person's cursor is: from the light channel, or from what an agent or an older tab says about itself. */
  pointer(p: Peer): Pt | undefined {
    const l = this.net.live.get(p.id);
    return l?.x !== undefined ? { x: l.x, y: l.y! } : p.cursor;
  }
  /** With more than twenty people nobody sees an element on its way, it arrives in one step. It travels the last bit, so the eye can follow. Not when the screen is slow, and not for many elements at once. */
  private glides = new Map<string, { x: number; y: number; t: number }>();
  private easing = 0;
  private arrive(was: Map<string, El>, ids: string[]) {
    const v = this.view();
    for (const k of new Set(ids)) {
      const a = was.get(k),
        b = this.els.get(k);
      if (
        a &&
        b &&
        (a.x !== b.x || a.y !== b.y) &&
        a.w === b.w &&
        a.h === b.h &&
        this.glides.size < 12 &&
        (overlaps(bounds(a, this.get), v) || overlaps(bounds(b, this.get), v))
      ) {
        this.glides.set(k, { x: a.x, y: a.y, t: performance.now() });
        this.load(k);
      }
    }
    if (!this.glides.size || this.easing) return;
    let last = performance.now();
    const step = () => {
      const n = performance.now(),
        slow = n - last > 50;
      last = n;
      for (const [k, g] of [...this.glides]) {
        if (slow || n - g.t >= GLIDE) this.glides.delete(k);
        this.load(k);
      }
      this.resort();
      this.emit('els');
      this.easing = this.glides.size ? requestAnimationFrame(step) : 0;
    };
    this.easing = requestAnimationFrame(step);
  }
  patch(ids: Iterable<string>, p: Partial<El> | ((e: El) => Partial<El>), whole = true) {
    const all = new Set(ids);
    const run = () => {
      for (const id of all) {
        const e = this.els.get(id);
        if (!e || this.busy(id)) continue;
        const q = typeof p === 'function' ? p(e) : p;
        if (this.kept(e) || (e.lock && !('lock' in q))) continue;
        const n = normalize({ ...e, ...q });
        const r: Partial<El> = { ...q };
        if (n.h !== (q.h ?? e.h)) r.h = n.h;
        if (n.w !== (q.w ?? e.w)) r.w = n.w;
        patchEl(this.doc, id, r);
        if (e.t === 'table')
          reseat(
            e,
            n,
            this.onTable(e).filter((k) => !all.has(k.id)),
            this.get,
          ).forEach((k) => patchEl(this.doc, k.id, k.patch));
      }
    };
    whole ? this.act(run) : this.cont(run);
  }
  make(t: ElType, o: Partial<El> = {}): El {
    return normalize({
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      ...DEFAULTS[t],
      ...o,
      id: newId(),
      t,
      z: t === 'frame' ? 0 : maxZ(this.all) + 1,
      by: this.me.name,
      uid: this.me.id,
      ...(this.meta.priv && (t === 'sticky' || t === 'card' || t === 'text' || t === 'custom')
        ? { pv: this.meta.priv.id }
        : {}),
    } as El);
  }
  add(list: El[], select = true) {
    if (!this.leads() && list.some((e) => e.t === 'ask')) {
      list = list.filter((e) => e.t !== 'ask');
      this.toast(
        L(
          'Pytania dodaje osoba, która prowadzi tablicę. Reszta jest na tablicy.',
          'Questions are added by somebody who leads the board. The rest is on the board.',
        ),
      );
      if (!list.length) return;
    }
    // only who leads covers a frame or a table: from anybody else the server would take the cover off, so it does not go on here either
    if (!this.leads()) list = list.map((e) => (e.hid && WALL.has(e.t) ? { ...e, hid: undefined } : e));
    if (this.ontoCover(list)) return;
    this.act(() => list.forEach((e) => putEl(this.doc, e)));
    if (select) {
      this.sel = new Set(list.map((e) => e.id));
      this.emit('ui');
    }
  }
  /** Pastes a ready set of elements at the middle of the screen, or beside existing content when there is no room. */
  insert(list: El[], zoom = true) {
    const m = new Map(list.map((e) => [e.id, e]));
    const b = union(list.map((e) => bounds(e, (i) => m.get(i))));
    if (!b) return;
    const c = this.view();
    let x = c.x + c.w / 2 - b.w / 2,
      y = c.y + c.h / 2 - b.h / 2;
    if (this.all.some((e) => e.t !== 'line' && overlaps(bounds(e, this.get), { x, y, w: b.w, h: b.h }, 20))) {
      const s = freeSpot(b.w, b.h, this.all, this.get);
      x = s.x;
      y = s.y;
    }
    this.add(this.moved(list, x - b.x, y - b.y));
    if (zoom) this.zoomTo({ x, y, w: b.w, h: b.h });
  }
  private moved(list: El[], dx: number, dy: number): El[] {
    const mv = (p?: El['from']) => (p && !p.id ? { ...p, x: (p.x ?? 0) + dx, y: (p.y ?? 0) + dy } : p);
    let z = maxZ(this.all) + 1;
    return [...list]
      .sort((a, b) => a.z - b.z)
      .map((e) => ({
        ...e,
        x: snap(e.x + dx),
        y: snap(e.y + dy),
        z: e.t === 'frame' ? 0 : z++,
        uid: this.me.id,
        by: e.by ?? this.me.name,
        ...(e.t === 'line' ? { from: mv(e.from), to: mv(e.to), ...shiftWay(e, dx, dy) } : {}),
      }));
  }
  /** Copies get new ids. A copy of a question starts as not opened; its right answers, which only the server knows, are copied there. `from`: the board the elements come from, when it is another one. */
  clone(list: El[], from?: string): El[] {
    const ids = new Map(list.map((e) => [e.id, newId()]));
    const gs = new Map<string, string>();
    const end = (p?: El['from']) => {
      if (!p?.id) return p;
      if (ids.has(p.id)) return { ...p, id: ids.get(p.id) };
      const e = this.els.get(p.id);
      if (!e) return { x: 0, y: 0 };
      return sidePoint(e, p.side ?? 'right');
    };
    const quiz = list.filter((e) => e.t === 'ask' && kindOf(e) === 'choice').map((e) => [e.id, ids.get(e.id)!]);
    if (quiz.length && this.leads())
      api(`/boards/${this.id}/ask/marks`, {
        body: { from: from && from !== this.id ? from : undefined, pairs: quiz },
      }).catch(() => {});
    return list.map((e) => ({
      ...structuredClone(bare(e)),
      id: ids.get(e.id)!,
      lock: undefined,
      ext: undefined,
      act: undefined,
      rx: undefined,
      g: e.g ? (gs.get(e.g) ?? (gs.set(e.g, newId()), gs.get(e.g)!)) : undefined,
      ...(e.t === 'line' ? { from: end(e.from), to: end(e.to) } : {}),
    }));
  }
  /** What a table carries. Locked things stay where they are. */
  onTable(t: El): El[] {
    return laidOn(t, this.all, this.get).filter((e) => !this.fixed(e));
  }
  /** The border of a row or column under the pointer, when one table is selected. Pulling it changes only that row or column. */
  edgeAt(s: Pt, touch = false): { row: boolean; i: number; t: El } | null {
    const t = this.sel.size === 1 ? this.selected()[0] : undefined;
    if (
      !t ||
      t.t !== 'table' ||
      t.lock ||
      t.hid ||
      !this.can('edit') ||
      this.tool !== 'select' ||
      this.editing ||
      this.busy(t.id)
    )
      return null;
    const p = this.toWorld(s);
    const far = (touch ? 12 : 5) / this.cam.z;
    if (!inside(p, t, far)) return null;
    const top = this.at(p);
    if (top && top.id !== t.id) return null;
    const l = tableLayout(t);
    let best: { row: boolean; i: number; t: El } | null = null,
      bd = far;
    for (const row of [true, false]) {
      let at = row ? t.y : t.x;
      (row ? l.rows : l.cols).forEach((v, i) => {
        at += v;
        const d = Math.abs((row ? p.y : p.x) - at);
        if (d < bd && d < v / 4) {
          bd = d;
          best = { row, i, t };
        }
      });
    }
    return best;
  }
  edge: { row: boolean; i: number; t: El } | null = null;
  /** Cells that will take what is being dragged. */
  cells: Box[] = [];
  private cellsFor(ids: Iterable<string>, moving: Map<string, El>, dx: number, dy: number): { e: El; t: El }[] {
    const out: { e: El; t: El }[] = [];
    const tabs = this.order.filter((t) => t.t === 'table' && !t.hid && !moving.has(t.id)).reverse();
    if (!tabs.length) return out;
    for (const id of ids) {
      const e = moving.get(id);
      if (!e || e.t === 'frame' || e.t === 'line') continue;
      const b = bounds(e, this.get);
      const c = center({ ...b, x: e.x + dx, y: e.y + dy, w: e.w, h: e.h });
      const t = tabs.find((q) => inside(c, q) && e.w * e.h <= q.w * q.h);
      if (t) out.push({ e, t });
    }
    return out;
  }
  /** Adds, removes and fits rows and columns. With a cell open for typing it works at that cell, otherwise at the end. */
  tableEdit(id: string, m: 'row+' | 'row-' | 'col+' | 'col-' | 'fit') {
    const at = this.editing?.id === id ? this.editing.cell : undefined;
    if (at) this.stopEdit();
    const t = this.els.get(id);
    if (!t || t.t !== 'table' || this.fixed(t) || this.busy(id)) return;
    const l = tableLayout(t);
    const nr = l.rows.length,
      nc = l.cols.length;
    const r = Math.min(at?.[0] ?? nr - 1, nr - 1),
      c = Math.min(at?.[1] ?? nc - 1, nc - 1);
    const cells = (t.cells ?? [['']]).map((x) => [...x, ...Array(nc - x.length).fill('')]);
    const rh = Array.from({ length: nr }, (_, i) => t.rh?.[i] ?? 0),
      cw = l.cols.map((v) => Math.round(v));
    const kids = this.onTable(t);
    let row = (k: number) => k,
      col = (k: number) => k;
    if (m === 'row+') {
      cells.splice(r + 1, 0, Array(nc).fill(''));
      rh.splice(r + 1, 0, r === 0 && nr > 1 ? rh[1] : rh[r]);
      row = (k) => (k > r ? k + 1 : k);
    } else if (m === 'row-') {
      if (nr < 2) return;
      cells.splice(r, 1);
      rh.splice(r, 1);
      row = (k) => (k === r ? -1 : k > r ? k - 1 : k);
    } else if (m === 'col+') {
      cells.forEach((x) => x.splice(c + 1, 0, ''));
      cw.splice(c + 1, 0, cw[c]);
      col = (k) => (k > c ? k + 1 : k);
    } else if (m === 'col-') {
      if (nc < 2) return;
      cells.forEach((x) => x.splice(c, 1));
      cw.splice(c, 1);
      col = (k) => (k === c ? -1 : k > c ? k - 1 : k);
    } else {
      const need = room(t, kids, this.get);
      need.rows.forEach((v, i) => (rh[i] = v));
      need.cols.forEach((v, i) => (cw[i] = Math.max(cw[i], v)));
    }
    const n = normalize({ ...t, cells, rh: rh.some(Boolean) ? rh : undefined, cw, w: cw.reduce((a, b) => a + b, 0) });
    this.act(() => {
      patchEl(this.doc, id, { cells: n.cells, rh: n.rh, cw: n.cw, w: n.w, h: n.h });
      reseat(t, n, kids, this.get, row, col).forEach((k) => patchEl(this.doc, k.id, k.patch));
    });
    if (at && m === 'row+') this.edit(id, [r + 1, c]);
    if (at && m === 'col+') this.edit(id, [r, c + 1]);
  }
  private pullCell(g: Extract<Gest, { k: 'cell' }>, p: Pt) {
    const { t, i } = g;
    const l = tableLayout(t);
    const need = room(t, g.kids, this.get);
    let n: El;
    if (g.row) {
      const rh = l.rows.map((_, k) => t.rh?.[k] ?? 0);
      rh[i] = Math.round(Math.max(34, Math.min(l.rows[i], need.rows[i]), l.rows[i] + p.y - g.p.y));
      n = normalize({ ...t, rh });
    } else {
      const cw = l.cols.map((v) => Math.round(v));
      cw[i] = Math.round(Math.max(40, Math.min(l.cols[i], need.cols[i]), l.cols[i] + p.x - g.p.x));
      n = normalize({ ...t, cw, w: cw.reduce((a, b) => a + b, 0) });
    }
    this.setTable(t, n, g.kids);
  }
  private setTable(t: El, n: El, kids: El[]) {
    const was = new Map(kids.map((k) => [k.id, k]));
    const get: Get = (id) => was.get(id) ?? this.els.get(id);
    const go = new Map(reseat(t, n, kids, get).map((k) => [k.id, k.patch]));
    this.live(() => {
      this.lay(t.id, { x: n.x, y: n.y, w: n.w, h: n.h, cw: n.cw, rh: n.rh });
      kids.forEach((k) =>
        this.lay(k.id, go.get(k.id) ?? (k.t === 'line' ? { from: k.from, to: k.to, way: k.way } : { x: k.x, y: k.y })),
      );
    });
    this.emit('cam');
  }
  /** Selection plus what belongs to it: contents of frames and tables, and lines running between chosen elements. */
  withKids(ids: Iterable<string>): El[] {
    const s = new Set<string>();
    for (const i of ids) {
      const e = this.els.get(i);
      if (!e) continue;
      s.add(i);
      if (e.t === 'frame') inFrame(e, this.all, this.get).forEach((k) => s.add(k.id));
    }
    for (const i of [...s]) {
      const t = this.els.get(i);
      if (t?.t === 'table') laidOn(t, this.all, this.get).forEach((k) => s.add(k.id));
    }
    for (const e of this.all)
      if (e.t === 'line' && e.from?.id && e.to?.id && s.has(e.from.id) && s.has(e.to.id)) s.add(e.id);
    return this.all.filter((e) => s.has(e.id));
  }
  remove(ids = [...this.sel]) {
    if (this.blocked(ids)) return;
    // the server puts such a note back, so it is not taken away here either
    const hers = (i: string) => !this.leads() && !!this.els.get(i) && this.masked(this.els.get(i)!);
    if (ids.some(hers))
      this.toast(
        L(
          'Cudzą prywatną karteczkę może usunąć tylko jej autor albo prowadzący.',
          'Only its author or the host can delete somebody else’s private note.',
        ),
      );
    const s = new Set(ids.filter((i) => !this.fixed(this.els.get(i)) && !hers(i)));
    for (const e of this.all)
      if (e.t === 'line' && !this.kept(e) && ((e.from?.id && s.has(e.from.id)) || (e.to?.id && s.has(e.to.id))))
        s.add(e.id);
    this.withTalks(s, () => {
      this.act(() => s.forEach((i) => elsMap(this.doc).delete(i)));
      this.sel.clear();
      this.emit('ui');
    });
  }
  /** Comments go away with their element, so people are asked first. */
  private withTalks(ids: Set<string>, go: () => void) {
    const n = this.threads.filter((t) => t.el && ids.has(t.el)).length;
    if (!n || !this.can('edit')) return go();
    const k = plural(n, 'komentarz', 'komentarze', 'komentarzy', 'comment', 'comments');
    sure(
      L(
        `Zniknie też ${k} z odpowiedziami. „Cofnij” przywraca wszystko.`,
        `${k} with replies will go too. Undo brings everything back.`,
      ),
      {
        title: L('Usunąć razem z komentarzami?', 'Delete together with the comments?'),
        ok: L('Usuń', 'Delete'),
        danger: true,
      },
    ).then((ok) => {
      if (ok && !this.blocked(ids)) go();
    });
  }
  /** Leaves out what this person cannot read: private notes of others, and covered things for people who may not look under covers. A copy would show them.
   *  Somebody who edits and does not lead copies a covered note as a covered note, but not a covered frame or table with what lies on it: only who leads covers those, so the copy would lie open. */
  private open(l: El[]): El[] {
    const r = l.filter(
      (e) =>
        !this.masked(e) &&
        (this.leads() ||
          (this.can('edit') ? !(e.hid && WALL.has(e.t)) && !this.hidden.has(e.id) : !e.hid && this.vis(e.id))),
    );
    if (r.length < l.length)
      this.toast(
        L(
          'Zakrytych elementów i cudzych prywatnych karteczek nie da się skopiować.',
          'Covered elements and private notes of other people cannot be copied.',
        ),
      );
    return r;
  }
  duplicate() {
    const l = this.clone(this.open(this.withKids(this.sel)));
    if (!l.length) return;
    const b = union(l.filter((e) => e.t !== 'line').map((e) => e));
    this.add(this.moved(l, b ? Math.min(b.w + 20, 240) : 24, b && b.w > 220 ? 24 : 0));
  }
  setZ(front: boolean) {
    const up = new Set(this.sel);
    for (const e of this.selected()) if (e.t === 'table') this.onTable(e).forEach((k) => up.add(k.id));
    const l = this.all.filter((e) => up.has(e.id) && !this.fixed(e)).sort((a, b) => a.z - b.z);
    const zs = this.all.filter((e) => e.t !== 'frame').map((e) => e.z);
    if (!l.length || !this.can('edit')) {
      if (this.sel.size) this.idleKey();
      return;
    }
    let z = front ? Math.max(0, ...zs) + 1 : Math.min(0, ...zs) - l.length;
    this.act(() => l.forEach((e) => patchEl(this.doc, e.id, { z: z++ })));
  }
  group() {
    const g = newId();
    this.patch(this.sel, { g });
  }
  ungroup() {
    this.patch(this.sel, { g: undefined });
  }
  alignTo(m: 'l' | 'c' | 'r' | 't' | 'm' | 'b' | 'dh' | 'dv' | 'grid' | 'row' | 'col' | 'az') {
    const l = this.selected().filter((e) => e.t !== 'line' && !this.fixed(e) && !this.busy(e.id));
    if (l.length < 2) return;
    const put = (ops: Op[]) => {
      const to = new Map(ops.flatMap((o) => (o.op === 'update' ? [[o.id, o.patch] as const] : [])));
      this.patch(to.keys(), (e) => to.get(e.id)!);
    };
    if (m === 'az') {
      // 1, 2, 3… then a, b, c; a row stays a row and a column stays a column
      const u = union(l)!;
      const name = (e: El) => (e.text || e.cells?.flat().find((x) => x) || '').trim();
      const o = [...l].sort((a, b) => (name(a) ? 0 : 1) - (name(b) ? 0 : 1) || byName.compare(name(a), name(b)));
      const ops = arrange(
        o,
        u.h < Math.max(...l.map((e) => e.h)) * 1.6
          ? 'row'
          : u.w < Math.max(...l.map((e) => e.w)) * 1.6
            ? 'column'
            : 'grid',
        undefined,
        undefined,
        undefined,
        true,
      );
      put(ops);
      return;
    }
    if (m === 'grid' || m === 'row' || m === 'col') {
      const ops = arrange(l, m === 'col' ? 'column' : m);
      put(ops);
      return;
    }
    const u = union(l)!;
    if (m === 'dh' || m === 'dv') {
      const [p, s] = m === 'dh' ? (['x', 'w'] as const) : (['y', 'h'] as const);
      const o = [...l].sort((a, b) => a[p] - b[p]);
      const gap = (u[s] - o.reduce((a, e) => a + e[s], 0)) / (o.length - 1);
      let at = u[p];
      put(
        o.map((e) => {
          const op: Op = { op: 'update', id: e.id, patch: { [p]: snap(at) } };
          at += e[s] + gap;
          return op;
        }),
      );
      return;
    }
    this.patch(
      l.map((e) => e.id),
      (e) =>
        m === 'l'
          ? { x: u.x }
          : m === 'r'
            ? { x: u.x + u.w - e.w }
            : m === 'c'
              ? { x: snap(u.x + (u.w - e.w) / 2) }
              : m === 't'
                ? { y: u.y }
                : m === 'b'
                  ? { y: u.y + u.h - e.h }
                  : { y: snap(u.y + (u.h - e.h) / 2) },
    );
  }

  // ---- drafts from agents
  drafts() {
    return this.changes.filter((c) => c.status === 'pending');
  }
  /** A change of an agent that covers, reveals, locks for the owner or touches a question is accepted and taken back by somebody who leads. The server asks the same (`decided` in rooms.ts). */
  private forLeader(ops: Op[]): boolean {
    if (this.leads() || !leadOnly(ops, (i) => this.els.get(i)?.t === 'ask' || this.kept(this.els.get(i)))) return false;
    this.toast(
      L(
        'Ta zmiana dotyczy zasłony, blokady właściciela albo pytania. Decyduje o niej osoba, która prowadzi tablicę.',
        'This change is about a cover, the lock of the owner or a question. Somebody who leads the board decides about it.',
      ),
    );
    return true;
  }
  /** A change that reaches into a private note of somebody else waits for its author or the host. The server refuses it as a whole, so nothing of it is done here. */
  private forAuthor(ops: Op[]): boolean {
    const hers = (i: string) => !!this.els.get(i) && this.masked(this.els.get(i)!);
    if (this.leads() || !ops.some((o) => o.op !== 'add' && hers(o.id))) return false;
    this.toast(
      L(
        'Ta zmiana dotyczy cudzej prywatnej karteczki. Decyduje jej autor albo prowadzący.',
        'This change is about somebody else’s private note. Its author or the host decides.',
      ),
    );
    return true;
  }
  decide(c: Change, ok: boolean) {
    if (!this.decides()) return;
    const at = c.ops.flatMap((o) => (o.op === 'add' ? [] : [o.id]));
    if (ok && (this.blocked(at) || this.owned(at))) return;
    if (ok && !this.leads() && c.ops.some((o) => (o.op === 'add' ? o.el.t === 'ask' : this.els.get(o.id)?.t === 'ask')))
      return void this.toast(
        L(
          'Ta propozycja dotyczy pytania. Przyjmuje ją osoba, która prowadzi tablicę.',
          'This proposal is about a question. Somebody who leads the board accepts it.',
        ),
      );
    if (ok && (this.forLeader(c.ops) || this.forAuthor(c.ops))) return;
    this.act(() => {
      if (ok) recordChange(this.doc, { ...c, inv: applyOps(this.doc, c.ops), status: 'accepted' });
      else recordChange(this.doc, { ...c, status: 'rejected' });
    });
  }
  revert(c: Change) {
    if (!this.decides()) return;
    const cur = readChange(this.doc, c.id);
    if (!cur?.inv || !['applied', 'accepted'].includes(cur.status)) return;
    const at = cur.inv.flatMap((o) => (o.op === 'add' ? [] : [o.id]));
    const all = [...cur.ops, ...cur.inv];
    if (this.blocked(at) || this.owned(at) || this.forLeader(all) || this.forAuthor(all)) return;
    const back = undoOps(cur, this.els);
    this.act(() => {
      applyOps(this.doc, back.ops);
      recordChange(this.doc, { ...cur, status: 'undone' });
    });
    if (back.kept.length)
      this.toast(
        L(
          'Cofnięte. Zostało to, co ktoś zmienił już po agencie.',
          'Undone. What somebody changed after the agent has stayed.',
        ),
      );
  }
  changeBox(c: Change): Box | null {
    const m = new Map(this.els);
    for (const o of c.ops)
      if (o.op === 'add') m.set(o.el.id, o.el);
      else if (o.op === 'update' && m.has(o.id)) m.set(o.id, { ...m.get(o.id)!, ...o.patch } as El);
    return union(
      c.ops
        .map((o) => m.get(o.op === 'add' ? o.el.id : o.id))
        .filter((e): e is El => !!e)
        .map((e) => bounds(e, (i) => m.get(i))),
    );
  }

  // ---- camera
  toWorld(p: Pt): Pt {
    return { x: this.cam.x + p.x / this.cam.z, y: this.cam.y + p.y / this.cam.z };
  }
  toScreen(p: Pt): Pt {
    return { x: (p.x - this.cam.x) * this.cam.z, y: (p.y - this.cam.y) * this.cam.z };
  }
  view(): Box {
    return { x: this.cam.x, y: this.cam.y, w: this.size.w / this.cam.z, h: this.size.h / this.cam.z };
  }
  setCam(x: number, y: number, z: number, own = true) {
    if (own && this.follow) {
      this.follow = null;
      this.emit('ui');
    }
    this.cam = { x, y, z: Math.max(0.03, Math.min(8, z)) };
    this.emit('cam');
    this.share();
  }
  zoomAt(p: Pt, k: number) {
    cancelAnimationFrame(this.anim);
    const w = this.toWorld(p);
    const z = Math.max(0.03, Math.min(8, this.cam.z * k));
    this.setCam(w.x - p.x / z, w.y - p.y / z, z);
  }
  zoomTo(b: Box, o: { pad?: number; max?: number; anim?: boolean; own?: boolean; full?: boolean } = {}) {
    const phone = this.size.w < 700;
    const pad = o.pad ?? (phone ? 24 : 80);
    const z = Math.min(
      o.max ?? 1.4,
      (this.size.w - pad * 2) / Math.max(1, b.w),
      (this.size.h - pad * 2 - (phone && !o.full ? 90 : 0)) / Math.max(1, b.h),
    );
    const Z = Math.max(0.03, z);
    const to = { x: b.x + b.w / 2 - this.size.w / 2 / Z, y: b.y + b.h / 2 - this.size.h / 2 / Z, z: Z };
    cancelAnimationFrame(this.anim);
    if (o.anim === false || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return this.setCam(to.x, to.y, to.z, o.own);
    const from = { ...this.cam },
      c0 = { x: from.x + this.size.w / 2 / from.z, y: from.y + this.size.h / 2 / from.z },
      c1 = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const t0 = performance.now();
    if (o.own !== false) this.follow = null;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 260),
        e = 1 - (1 - k) ** 3;
      const zz = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
      this.setCam(
        c0.x + (c1.x - c0.x) * e - this.size.w / 2 / zz,
        c0.y + (c1.y - c0.y) * e - this.size.h / 2 / zz,
        zz,
        false,
      );
      if (k < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }
  /** The board as everybody has it: what lies under a cover is left out, also while the host looks under the covers. For files that leave the board. */
  outside(): El[] {
    return this.hidden.size ? this.all.filter((e) => !this.hidden.has(e.id)) : this.all;
  }
  content(of = this.order) {
    return union(
      of.map((e) => {
        const b = bounds(e, this.get);
        return e.t === 'frame' ? { ...b, y: b.y - 30, h: b.h + 30 } : b;
      }),
    );
  }
  fitAll(anim = true) {
    const b = this.content();
    if (b) this.zoomTo(b, { anim, max: 1 });
    else this.setCam(-this.size.w / 2, -this.size.h / 2, 1);
  }
  fitSel() {
    const b = union(this.selected().map((e) => bounds(e, this.get)));
    if (b) this.zoomTo(b);
    else this.fitAll();
  }
  frames(): El[] {
    return slideOrder(this.order.filter((e) => e.t === 'frame'));
  }
  /** Frames that take part in a presentation. Hidden and skipped ones do not. */
  slides(): El[] {
    return this.frames().filter((f) => !f.skip && !f.hid);
  }
  /** The slide on stage: mine when I present, the presenter's when I watch. */
  stage(): El | undefined {
    if (this.present !== null) return this.slides()[this.present];
    if (this.watching !== null) {
      const p = this.peers().find((x) => x.id === this.watching);
      return p?.pres ? this.els.get(p.pres) : undefined;
    }
    return undefined;
  }
  slide(i: number | null) {
    const f = this.slides();
    if (i === null || !f.length) {
      this.present = null;
      this.laser = false;
      this.trails.clear();
      this.set({ pres: undefined, lead: undefined, laser: undefined });
      this.emit('ui', 'cam');
      return;
    }
    if (this.present === null) this.hush();
    this.watching = null;
    this.present = Math.max(0, Math.min(f.length - 1, i));
    this.sel.clear();
    this.stopEdit();
    if (this.leads()) this.set({ pres: f[this.present].id });
    this.refit();
    this.emit('ui');
  }
  refit(anim = true) {
    const e = this.stage();
    if (e) this.zoomTo({ x: e.x, y: e.y, w: e.w, h: e.h }, { pad: 0, max: 8, own: false, anim, full: true });
  }
  watch(id: number | null) {
    this.watching = id;
    this.present = null;
    this.sel.clear();
    this.stopEdit();
    this.follow = null;
    if (id !== null) {
      this.hush();
      this.refit();
    }
    this.emit('ui', 'cam');
  }
  lead() {
    if (!this.leads()) return;
    this.set({ lead: this.now() });
    this.toast(L('Wszyscy na tablicy widzą teraz Twoje slajdy.', 'Everyone on the board now sees your slides.'));
  }
  /** Moves a frame to another place in the presentation. */
  reorder(id: string, to: number) {
    const f = this.frames();
    const from = f.findIndex((x) => x.id === id);
    if (from < 0) return;
    const [x] = f.splice(from, 1);
    f.splice(Math.max(0, Math.min(f.length, to)), 0, x);
    this.act(() => f.forEach((e, i) => patchEl(this.doc, e.id, { ord: i })));
  }
  private trail(id: number, p: Pt) {
    const t = performance.now();
    const l = (this.trails.get(id) ?? []).filter((q) => t - q.t < 700);
    l.push({ ...p, t });
    this.trails.set(id, l);
    this.emit('cam');
  }

  // ---- other people
  private known = new WeakMap<object, Peer | 0>();
  /** Everybody else on the board. What they say about themselves is checked once per message. */
  peers(): Peer[] {
    const r: Peer[] = [];
    this.net.aware.getStates().forEach((s, id) => {
      if (id === this.doc.clientID || !s || typeof s !== 'object') return;
      let p = this.known.get(s);
      if (p === undefined) {
        const c = cleanPeer(s);
        p = c ? { id, ...c } : 0;
        this.known.set(s, p);
      }
      if (p) r.push(p);
    });
    return r;
  }
  private set(p: any) {
    if (this.net.crowd) {
      const s = this.net.aware.getLocalState() ?? {};
      if (p.sel) p = { ...p, sel: undefined };
      if (p.mv) p = { ...p, mv: undefined };
      if (p.cursor && !(p.pres ?? s.pres) && !(p.lead ?? s.lead)) {
        if (s.cursor === undefined && Object.keys(p).length === 1) return;
        p = { ...p, cursor: undefined };
      }
    }
    this.net.aware.setLocalState({ ...this.net.aware.getLocalState(), ...p });
  }
  cursor(p: Pt | null) {
    this.mine = p && { x: snap(p.x), y: snap(p.y) };
    this.tick();
  }
  private shareT = 0;
  private share() {
    if (!this.shareT)
      this.shareT = window.setTimeout(() => {
        this.shareT = 0;
        const v = this.view();
        this.set({ view: { x: snap(v.x), y: snap(v.y), w: snap(v.w), h: snap(v.h) } });
      }, 120);
  }
  /** other people's cursors, shown or not on this screen only */
  cursors = (() => {
    try {
      return memo.get('kb-cursors') !== '0';
    } catch {
      return true;
    }
  })();
  showCursors(on: boolean) {
    this.cursors = on;
    try {
      memo.set('kb-cursors', on ? '1' : '0');
    } catch {
      /* private mode */
    }
    this.emit('ui', 'aware');
  }
  /** Two people with one colour cannot be told apart. The one who came with the higher number takes a free colour. */
  private ownColour() {
    const me = this.net.aware.getLocalState()?.color;
    const l = this.peers().filter((p) => p.uid !== this.me.id);
    if (!l.some((p) => p.color === me && !p.agent && p.id < this.doc.clientID)) return;
    const free = COLORS.find((c) => !l.some((p) => p.color === c));
    if (free) this.set({ color: free });
  }
  gather() {
    if (!this.leads()) return;
    this.set({ call: Date.now() + this.net.offset });
    this.toast(L('Wszyscy widzą teraz to miejsce co Ty.', 'Everyone now sees what you see.'));
  }
  private seen = new Map<number, number>();
  private led = new Map<number, number>();
  private shown: string | null = null;
  /** On a small screen a wide board fitted whole is unreadable, so it opens on its first frame instead. */
  /** The first view: a phone starts at the first frame, and a very long board starts at its beginning, because the whole of it would be a thin stripe. */
  private readable() {
    const all = this.content(),
      long = all ? all.h * (this.size.w / this.size.h) : 0;
    if (all && this.size.w >= 700 && this.cam.z < 0.1 && all.w > 4 * long) {
      this.zoomTo({ x: all.x, y: all.y, w: long, h: all.h }, { own: false, anim: false });
      return;
    }
    if (this.size.w >= 700 || this.cam.z >= 0.3) return;
    const f = this.frames().find((x) => !x.hid);
    if (f) this.zoomTo({ x: f.x, y: f.y - 40, w: f.w, h: f.h + 40 }, { own: false, anim: false });
  }
  /** Notes are square or wide (twice as wide as tall). Changing keeps the height and the middle of the note. */
  isWide(e: El) {
    return e.w > e.h * 1.3;
  }
  noteShape(ids: Iterable<string>, wide: boolean) {
    this.patch(ids, (e) => {
      if (e.t !== 'sticky') return {};
      const w = Math.round(wide ? e.h * WIDE : e.h);
      return { w, x: Math.round(e.x + (e.w - w) / 2) };
    });
  }
  /** Gives notes one size. The gaps grow or shrink with them, so a set of notes keeps its layout. */
  noteSize(ids: Iterable<string>, size: NoteSize) {
    const l = [...ids].map((i) => this.els.get(i)).filter((e): e is El => e?.t === 'sticky' && !e.lock);
    const u = union(l);
    if (!u) return;
    const H = NOTE[size];
    const hs = l.map((e) => e.h).sort((a, b) => a - b);
    const k = l.length > 1 ? H / hs[hs.length >> 1] : 1;
    const o = l.length > 1 ? { x: u.x, y: u.y } : center(l[0]);
    this.patch(
      l.map((e) => e.id),
      (e) => {
        const w = Math.round(this.isWide(e) ? H * WIDE : H);
        const c = center(e);
        return { w, h: H, x: snap(o.x + (c.x - o.x) * k - w / 2), y: snap(o.y + (c.y - o.y) * k - H / 2) };
      },
    );
  }
  sizeOf(e: El): NoteSize | undefined {
    return (Object.keys(NOTE) as NoteSize[]).find((s) => Math.abs(NOTE[s] - e.h) < 2);
  }
  // ---- workshop plan: the facilitator moves everybody from step to step
  planStep(): Step | undefined {
    const p = this.meta.plan;
    return p?.on && p.at !== undefined ? p.steps[p.at] : undefined;
  }
  /** Leading the meeting is more than editing the board: the owner of the board, whoever manages it and co-hosts start and end what everybody sees (timer, vote, question, wheel, plan, slides for all, covers). The server holds the same rule, see rooms.ts. */
  leads() {
    return this.role === 'owner';
  }
  /** Their own AI on this board: only for whoever manages it, until the owner allows it to others with an account (access.ts). */
  mayAi() {
    return this.net.ai && !this.me.guest && !this.me.host;
  }
  /** Accepts, rejects and takes back what an agent did. Somebody who came with a link takes part in the meeting and does not decide about it, unless they co-host. */
  decides() {
    return this.can('edit') && (!this.me.guest || this.leads());
  }
  planSet(p: Plan) {
    if (!this.leads()) return;
    this.cont(() => metaMap(this.doc).set('plan', p));
  }
  /** Shows the frame of the running step, fitted to this screen. Everybody does it on their own, so a phone gets a readable view. */
  planFocus() {
    const s = this.planStep();
    const f = s?.frame ? this.els.get(s.frame) : undefined;
    if (!f || this.present !== null || this.watching !== null) return;
    this.follow = null;
    this.zoomTo({ x: f.x, y: f.y - 110, w: f.w, h: f.h + 110 }, { own: false });
  }
  /** Ends what the running step started, then starts step `i`: its timer, private writing or vote. `null` ends the workshop. */
  async planGo(i: number | null) {
    const p = this.meta.plan;
    if (!p || !this.leads()) return;
    const cur = this.planStep();
    const s = i === null ? undefined : p.steps[i];
    if (i !== null && !s) return;
    if (cur?.act === 'vote' && this.meta.vote?.on) await this.stopVote().catch(() => {});
    if (s?.frame && this.els.get(s.frame)?.hid) this.reveal([s.frame]);
    this.cont(() => {
      const m = metaMap(this.doc);
      if (cur?.act === 'write' && s?.act !== 'write') m.delete('priv');
      if (s?.act === 'write' && !this.meta.priv) m.set('priv', { id: newId(), by: this.me.name, host: this.me.id });
      if (s && s.min > 0) m.set('timer', { end: this.now() + s.min * 60e3, dur: s.min * 60e3, by: this.me.name });
      else m.delete('timer');
      m.set('plan', { ...p, on: !!s, at: s ? i : undefined, host: s ? (p.on && p.host) || this.me.id : undefined });
    });
    if (s?.act === 'vote')
      await this.startVote({
        per: s.per ?? 3,
        title: s.title.slice(0, 120),
        notes: true,
        frame: s.frame && this.els.has(s.frame) ? s.frame : undefined,
      }).catch((e) => this.toast((e as Error).message));
  }
  // ---- reactions: a small picture that everybody sees for a moment and that leaves nothing on the board
  bursts: { k: number; e: string; name: string; color: string; x: number }[] = [];
  private rxSeen = new Map<number, number>();
  private lastRx = -1e9;
  private rxN = 0;
  react(e: string) {
    const n = performance.now();
    if (n - this.lastRx < 250) return;
    this.lastRx = n;
    this.set({ rx: { e, at: this.now() } });
    this.burst(e, L('Ty', 'You'), '#17463A');
  }
  /** Short timers that would otherwise hold a board that was left. */
  private later = new Set<number>();
  private burst(e: string, name: string, color: string) {
    const k = ++this.rxN;
    this.bursts.push({ k, e, name, color, x: 6 + Math.random() * 82 });
    if (this.bursts.length > 40) this.bursts.shift();
    this.emit('ui');
    const t = window.setTimeout(() => {
      this.later.delete(t);
      this.bursts = this.bursts.filter((b) => b.k !== k);
      this.emit('ui');
    }, 3200);
    this.later.add(t);
  }
  private onPeers() {
    this.holds();
    const ps = this.peers();
    for (const p of ps)
      if (p.rx && p.rx.at !== this.rxSeen.get(p.id)) {
        this.rxSeen.set(p.id, p.rx.at);
        if (Math.abs(this.now() - p.rx.at) < 6000) this.burst(p.rx.e, p.name, p.color);
      }
    for (const p of ps) {
      if (p.laser) {
        const l = this.trails.get(p.id);
        const z = l?.[l.length - 1];
        if (!z || z.x !== p.laser.x || z.y !== p.laser.y) this.trail(p.id, p.laser);
      }
      if (p.lead && p.pres && p.lead !== this.led.get(p.id)) {
        this.led.set(p.id, p.lead);
        if (Math.abs(this.now() - p.lead) < 6000 && this.present === null) {
          this.watch(p.id);
          this.toast(L(`${p.name} prowadzi prezentację.`, `${p.name} is presenting.`));
        }
      }
    }
    this.ownColour();
    if (this.watching !== null) {
      const p = ps.find((x) => x.id === this.watching);
      if (!p?.pres) {
        this.watch(null);
        this.fitAll();
        this.toast(L('Prezentacja zakończona.', 'The presentation has ended.'));
      } else if (p.pres !== this.shown) {
        this.shown = p.pres;
        this.refit();
        this.emit('ui');
      }
    } else this.shown = null;
    for (const p of ps) {
      if (p.call && p.call !== this.seen.get(p.id)) {
        this.seen.set(p.id, p.call);
        if (Math.abs(Date.now() + this.net.offset - p.call) < 6000 && p.view) {
          this.follow = p.id;
          this.toast(
            L(
              `${p.name} prowadzi. Przesuń tablicę, żeby się odłączyć.`,
              `${p.name} is leading. Move the board to stop following.`,
            ),
          );
          this.emit('ui');
        }
      }
      if (this.follow === p.id && p.view && !p.agent) this.zoomTo(p.view, { pad: 0, max: 8, own: false });
      if (this.follow === p.id && p.agent && p.cursor)
        this.zoomTo({ x: p.cursor.x - 500, y: p.cursor.y - 350, w: 1000, h: 700 }, { own: false });
    }
  }

  // ---- comments: what is new for me
  private seenKey() {
    return 'kb-seen-' + this.id;
  }
  private loadSeen() {
    try {
      this.seenAt = JSON.parse(memo.get(this.seenKey()) ?? 'null');
    } catch {
      /* private mode */
    }
    if (!this.seenAt) {
      this.seenAt = {};
      this.threads.forEach((t) => this.read(t));
    }
  }
  read(t: Thread) {
    const at = t.msgs[t.msgs.length - 1]?.at ?? 0;
    if (this.seenAt && (this.seenAt[t.id] ?? 0) < at) {
      this.seenAt[t.id] = at;
      try {
        memo.set(this.seenKey(), JSON.stringify(this.seenAt));
      } catch {
        /* private mode */
      }
    }
  }
  unread(t: Thread) {
    const m = t.msgs[t.msgs.length - 1];
    return !!m && !t.done && (m.uid !== this.me.id || !!m.agent) && m.at > (this.seenAt?.[t.id] ?? 0);
  }
  openThread(id: string | null, go = false) {
    this.thread = id;
    this.pending = null;
    const t = this.threads.find((x) => x.id === id);
    if (t) {
      this.read(t);
      if (go) {
        const b = pinAt(t, this.get);
        const z = Math.max(0.5, this.cam.z);
        this.setCam(b.x - this.size.w / 2 / z, b.y - this.size.h / 3 / z, z);
      }
    }
    this.emit('ui', 'meta');
  }
  /** Whoever wrote a comment may move it, and so may anyone who can edit. */
  canMove(t: Thread) {
    return this.can('edit') || (this.can('comment') && t.msgs[0]?.uid === this.me.id && !t.msgs[0]?.agent);
  }
  /** Dragging a comment over the board: what lies under its tip is what it will belong to. */
  dragPin(id: string, p: Pt) {
    const e = this.at(p);
    this.pin = { id, x: p.x, y: p.y, el: e && this.vis(e.id) ? e.id : undefined };
    this.emit('cam');
  }
  dropPin() {
    const p = this.pin;
    this.pin = null;
    const t = p && this.talks.find((x) => x.id === p.id);
    if (p && t) {
      const e = p.el ? this.els.get(p.el) : undefined;
      this.talks = this.talks.map((x) => (x === t ? { ...t, ...pinTo(p, e, this.get) } : x));
      api(`/boards/${this.id}/comments/${t.id}`, { method: 'PATCH', body: { x: p.x, y: p.y, el: e?.id } }).catch(
        (err) => {
          this.talks = this.talks.map((x) => (x.id === t.id ? (readThread(this.doc, t.id) ?? t) : x));
          this.toast(err.message);
          this.emit('meta');
        },
      );
    }
    this.emit('cam', 'meta');
  }
  /** A new comment from the bar above an element: its top right corner, or the next free place to the left. */
  commentOn(e: El) {
    const b = bounds(e, this.get),
      p = { x: b.x + b.w, y: b.y },
      z = this.cam.z;
    const pins = this.threads.filter((t) => !t.done).map((t) => pinAt(t, this.get));
    while (pins.some((q) => Math.abs(q.x - p.x) * z < 26 && Math.abs(q.y - p.y) * z < 26)) p.x -= 34 / z;
    this.pending = { ...p, el: e.id };
    this.emit('ui');
  }
  private newMessages(old: Map<string, number>) {
    const me = this.me.name.split(' ')[0].toLowerCase();
    for (const t of this.threads) {
      const n = old.get(t.id) ?? 0;
      if (t.msgs.length <= n) continue;
      if (this.thread === t.id) {
        this.read(t);
        continue;
      }
      const m = t.msgs[t.msgs.length - 1];
      if (m.uid === this.me.id && !m.agent) continue;
      if (t.msgs.slice(0, -1).some((x) => x.uid === this.me.id && !x.agent) || m.text.toLowerCase().includes('@' + me))
        this.toast(`${m.by}: ${m.text.replace(/\s+/g, ' ').slice(0, 90)}`, {
          label: L('Pokaż', 'Show'),
          run: () => this.openThread(t.id, true),
        });
    }
  }

  // ---- votes
  loadAsk() {
    api(`/boards/${this.id}/ask`)
      .then((r) => {
        this.myAsk = r.mine ?? {};
        this.emit('ui');
      })
      .catch(() => {});
  }
  /** Start, show the result, start again: the server writes the state, so everybody sees the same. */
  async askRun(id: string, what: 'start' | 'show' | 'again', open = true): Promise<boolean> {
    try {
      await api(`/boards/${this.id}/ask/${id}/${what}`, { body: what === 'again' ? { open } : {} });
      return true;
    } catch (e) {
      this.toast((e as Error).message);
      return false;
    }
  }
  async answer(id: string, value: number | string[]): Promise<boolean> {
    try {
      const r = await api(`/boards/${this.id}/ask/${id}/answer`, { body: { value } });
      this.myAsk = { ...this.myAsk, [id]: r.mine };
      this.askShut.add(id);
      this.emit('ui');
      return true;
    } catch (e) {
      this.toast((e as Error).message);
      return false;
    }
  }
  /** The open questions this person can answer: not covered, not hidden by a frame. */
  asks(): El[] {
    return this.can('comment')
      ? this.order.filter((e) => e.t === 'ask' && e.st === 'on' && !e.hid && !this.hidden.has(e.id))
      : [];
  }
  loadVotes() {
    api(`/boards/${this.id}/vote`)
      .then((v) => {
        this.myVotes = v;
        this.emit('meta');
      })
      .catch(() => {});
  }
  votesLeft() {
    return (this.meta.vote?.per ?? 0) - votesUsed(Object.entries(this.myVotes), (i) => this.els.has(i));
  }
  /** The rules are in shared/vote.ts, where the server asks them too. */
  canVoteFor(e: El) {
    return takesVotes(e, this.hidden);
  }
  votable(e: El) {
    return votable(this.meta.vote, e, this.hidden, this.get);
  }
  /** The past vote whose numbers this person is looking at. */
  round: string | null = null;
  /** Results this person looks at on their own, and the shared window they have already closed. */
  look: { id: string; how: Shown['how'] } | null = null;
  shut = 0;
  private ended: string | null = null;
  private showed = 0;
  /** Results to draw as numbers on the elements. */
  onBoard(): Vote | undefined {
    const id = this.look?.how === 'board' ? this.look.id : this.meta.show?.how === 'board' ? this.meta.show.id : null;
    return id ? this.rounds().find((v) => v.id === id) : undefined;
  }
  /** Results to show in a window. */
  inWindow(): Vote | undefined {
    const s = this.meta.show;
    const id = this.look?.how === 'window' ? this.look.id : s?.how === 'window' && s.at !== this.shut ? s.id : null;
    return id ? this.rounds().find((v) => v.id === id) : undefined;
  }
  showVote(id: string, how: Shown['how'], all: boolean) {
    if (all && !this.leads()) return;
    if (!all) this.look = { id, how };
    else {
      this.look = null;
      this.showed = this.now();
      this.cont(() => metaMap(this.doc).set('show', { id, how, at: this.showed, by: this.me.name }));
    }
    this.emit('meta');
  }
  /** Closes the window or takes the numbers off: for this person, or for everyone. */
  unshow(all: boolean) {
    this.look = null;
    if (all && !this.leads()) return;
    if (all) this.cont(() => metaMap(this.doc).delete('show'));
    else if (this.meta.show?.how === 'window') this.shut = this.meta.show.at;
    this.emit('meta');
  }
  isMine(what: 'vote' | 'show') {
    return what === 'vote' ? !!this.meta.vote && this.ended === this.meta.vote.id : this.meta.show?.at === this.showed;
  }
  stopVote() {
    this.ended = this.meta.vote?.id ?? null;
    return api(`/boards/${this.id}/vote/stop`, { method: 'POST' });
  }
  /** Moves the view to the elements that got votes, unless they are all in sight. */
  toVoted(v: Vote) {
    const u = union(
      Object.keys(v.results ?? {}).flatMap((k) => {
        const e = this.els.get(k);
        return e && this.vis(k) ? [bounds(e, this.get)] : [];
      }),
    );
    const c = this.view();
    if (u && !(u.x >= c.x && u.y >= c.y && u.x + u.w <= c.x + c.w && u.y + u.h <= c.y + c.h))
      this.zoomTo(u, { max: 1 });
  }
  /** Finished votes, newest first. */
  rounds(): Vote[] {
    const v = this.meta.vote,
      l = [...(this.meta.votes ?? [])];
    if (v && !v.on && !l.some((x) => x.id === v.id)) l.push(v);
    return l.reverse();
  }
  startVote(o: { per: number; max?: number; title?: string; notes?: boolean; only?: string[]; frame?: string }) {
    return api(`/boards/${this.id}/vote/start`, { body: o });
  }
  /** Selects an element and brings it into view. */
  focus(id: string) {
    if (!this.els.has(id)) return;
    if (this.tool !== 'select' && this.tool !== 'vote') this.setTool('select');
    if (this.tool === 'select') this.select([id]);
    const b = bounds(this.els.get(id)!, this.get);
    this.zoomTo(b, { max: 1 });
  }
  /** Puts this person's reaction on a note, or takes it back. The server writes it, so people who may only comment can do it too. */
  async like(id: string, r: string) {
    const on = !this.els.get(id)?.rx?.some((x) => x.e === r && x.u === this.me.id);
    try {
      await api(`/boards/${this.id}/react`, { body: { el: id, r, on } });
    } catch (e) {
      this.toast((e as Error).message);
    }
  }
  /** The note under the pointer. */
  over: string | null = null;
  pointAt(p: Pt | null) {
    const e = p && this.at(this.toWorld(p));
    const id = e?.t === 'sticky' ? e.id : null;
    if (id === this.over) return;
    this.over = id;
    this.emit('over');
  }
  async cast(id: string, d: number) {
    const n = Math.max(0, (this.myVotes[id] ?? 0) + d);
    if (d > 0 && this.votesLeft() <= 0) {
      this.toast(L('Nie masz już głosów. Zdejmij któryś minusem.', 'No votes left. Take one back with the minus.'));
      return;
    }
    const max = this.meta.vote?.max;
    if (d > 0 && max && n > max) {
      this.toast(
        max === 1
          ? L('Na jeden element możesz oddać jeden głos.', 'You can give one element one vote.')
          : L(`Na jeden element możesz oddać najwyżej ${max} głosy.`, `You can give one element at most ${max} votes.`),
      );
      return;
    }
    const old = this.myVotes;
    this.myVotes = { ...old, [id]: n };
    if (!n) delete this.myVotes[id];
    this.emit('meta');
    try {
      await api(`/boards/${this.id}/vote`, { body: { el: id, n } });
    } catch (e) {
      this.myVotes = old;
      this.emit('meta');
      this.toast((e as Error).message);
    }
  }

  // ---- tools and pointer
  setTool(t: Tool) {
    if ((!this.can('edit') && !['select', 'hand', 'vote'].includes(t)) || (t === 'ask' && !this.leads()))
      return this.idleKey();
    this.tool = t;
    this.ghost = null;
    this.stopEdit();
    if (t !== 'select') this.sel.clear();
    this.emit('ui');
  }
  select(ids: Iterable<string>) {
    const s = new Set<string>();
    for (const i of ids) {
      const e = this.els.get(i);
      if (!e) continue;
      s.add(i);
      if (e.g) for (const k of this.order) if (k.g === e.g) s.add(k.id);
    }
    this.sel = s;
    this.emit('ui');
  }
  at(p: Pt, skip?: Set<string>): El | undefined {
    const tol = 5 / this.cam.z;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const e = this.order[i];
      if (skip?.has(e.id)) continue;
      if (e.t === 'frame') {
        if (e.hid && !this.showHidden && inside(p, e)) return e;
        const h = 30 / this.cam.z;
        if (p.x >= e.x - tol && p.x <= e.x + e.w && p.y >= e.y - h && p.y <= e.y) return e;
      }
      if (hit(e, p, tol, this.get)) return e;
    }
    return undefined;
  }
  /** Asks a phone for its keyboard at once, set by Board.tsx. An iPhone shows it only while a tap is being handled, and on a busy board the editor appears a moment later. */
  keys: (() => void) | null = null;
  edit(id: string, cell?: [number, number], fresh = false) {
    const e = this.els.get(id);
    if (e?.t === 'pdf') {
      this.pdfOpen = { id, page: e.page ?? 1 };
      this.emit('ui');
      return;
    }
    if (e?.t === 'link') {
      this.openLink(id);
      return;
    }
    if (!e || !this.can('edit') || this.fixed(e) || this.masked(e) || this.covered(e) || this.blocked([id])) return;
    if (e.t === 'ask' && !this.leads()) return;
    if (e.t === 'card' || e.t === 'custom' || e.t === 'ask') {
      this.hold(id);
      this.cardOpen = id;
      this.cardFresh = fresh;
      this.sel = new Set([id]);
      this.emit('ui');
      return;
    }
    if (['draw', 'image', 'stamp'].includes(e.t)) return;
    this.undo.stopCapturing();
    this.hold(id);
    this.typed = '';
    this.editing = { id, cell: e.t === 'table' ? (cell ?? [0, 0]) : undefined, fresh };
    this.sel = new Set([id]);
    this.near(e, this.editing.cell);
    this.emit('ui', 'els');
    this.keys?.();
  }
  /** Keeps the place being edited above the on-screen keyboard, and goes back afterwards. */
  private lift: { from: Engine['cam']; to: Engine['cam'] } | null = null;
  private shift(x: number, y: number, z: number) {
    const from = this.lift?.from ?? this.cam;
    this.setCam(x, y, z, false);
    this.lift = { from, to: this.cam };
  }
  /** On a phone a small note is brought close enough to read what you type. */
  private near(e: El, cell?: [number, number]) {
    if (this.size.w >= 700) return;
    const fs = e.t === 'line' ? e.fs || 14 : e.t === 'frame' ? 18 : cell ? tableLayout(e).fs : textBox(e).fs;
    const b = e.t === 'frame' ? { ...bounds(e, this.get), h: 30 } : bounds(e, this.get);
    const z = Math.max(this.cam.z, Math.min(17 / fs, Math.max(0.4, (this.size.w - 32) / Math.max(1, b.w)), 3));
    if (fs * this.cam.z >= 13 || z <= this.cam.z) return;
    this.shift(
      b.w * z > this.size.w ? b.x - 16 / z : b.x + b.w / 2 - this.size.w / 2 / z,
      b.y + Math.min(b.h / 2, this.size.h / 4 / z) - this.size.h / 3 / z,
      z,
    );
  }
  keepClear(b: Box) {
    if (this.size.w > 1100 && !this.lift) return;
    const low = this.size.w < 700 ? 72 : 16;
    const room = this.size.h - low - 12;
    let dy = 0;
    if (b.y + b.h > this.size.h - low)
      dy = Math.min(b.y + b.h - (this.size.h - low), b.h > room ? b.y + b.h - (this.size.h - low) : b.y - 12);
    else if (b.y < 12 && b.h <= room) dy = b.y - 12;
    if (Math.abs(dy) < 1) return;
    this.shift(this.cam.x, this.cam.y + dy / this.cam.z, this.cam.z);
  }
  /** Puts the chosen kind of element in the middle of the screen, for people who work with a keyboard. */
  here(): boolean {
    if (
      !['sticky', 'text', 'shape', 'frame', 'card', 'table', 'doc', 'custom', 'ask'].includes(this.tool) ||
      !this.can('edit')
    )
      return false;
    let p = { x: this.size.w / 2, y: this.size.h / 2 };
    const w = this.toWorld(p);
    if (
      this.tool !== 'frame' &&
      this.order.some(
        (e) =>
          e.t !== 'frame' &&
          e.t !== 'line' &&
          overlaps(bounds(e, this.get), { x: w.x - 90, y: w.y - 90, w: 180, h: 180 }),
      )
    ) {
      const s = freeSpot(200, 200, this.all, this.get);
      this.setCam(s.x + 100 - p.x / this.cam.z, s.y + 100 - p.y / this.cam.z, this.cam.z);
    }
    const o = { id: -1, ...p, touch: false, shift: false };
    this.down({ ...o, button: 0, pen: false, alt: false, meta: false });
    this.up(o);
    return true;
  }
  /** Keys pressed before the text field appeared are kept in `typed`. If editing ends first, they are written here instead of being lost. */
  private keepTyped(ed: { id: string; cell?: [number, number]; fresh?: boolean }) {
    const t = this.typed;
    this.typed = '';
    const e = this.els.get(ed.id);
    if (!t || !e) return;
    if (ed.cell) {
      const [r, c] = ed.cell;
      const cells = (e.cells ?? []).map((x) => [...x]);
      while (cells.length <= r) cells.push([]);
      while (cells[r].length <= c) cells[r].push('');
      cells[r][c] += t;
      this.patch([ed.id], { cells }, false);
    } else this.patch([ed.id], { text: ed.fresh && e.t === 'frame' ? t : (e.text ?? '') + t }, false);
  }
  stopEdit() {
    const ed = this.editing;
    if (!ed) return;
    this.keepTyped(ed);
    const l = this.lift;
    this.lift = null;
    if (l && l.to === this.cam) this.setCam(l.from.x, l.from.y, l.from.z, false);
    this.editing = null;
    this.docBig = false;
    this.free();
    const e = this.els.get(ed.id);
    if (e && e.t === 'text' && !e.text?.trim()) {
      this.cont(() => elsMap(this.doc).delete(e.id));
      this.sel.delete(e.id);
    }
    this.undo.stopCapturing();
    this.emit('ui', 'els');
  }

  /** A new task card closed with nothing in it is taken away again, like an empty text. */
  closeCard() {
    const e = this.cardOpen ? this.els.get(this.cardOpen) : undefined,
      fresh = this.cardFresh;
    this.cardOpen = null;
    this.cardFresh = false;
    this.free();
    if (
      (fresh &&
        e &&
        e.t === 'card' &&
        !e.text?.trim() &&
        !e.desc &&
        !e.who &&
        !e.due &&
        !e.tags?.length &&
        !e.href &&
        !e.ext &&
        this.can('edit')) ||
      (fresh && e && e.t === 'ask' && !e.st && !e.text?.trim() && !e.opts?.some((o) => o.trim()) && this.can('edit'))
    ) {
      this.cont(() => elsMap(this.doc).delete(e.id));
      this.sel.delete(e.id);
      this.undo.stopCapturing();
    }
    this.emit('ui', 'els');
  }
  /** Handles of the current selection in screen space. */
  handles(): { h: Handle; p: Pt }[] {
    if (!this.can('edit') || this.tool !== 'select' || this.editing) return [];
    const l = this.selected();
    if (!l.length || l.some((e) => this.fixed(e) || this.busy(e.id))) return [];
    const r: { h: Handle; p: Pt }[] = [];
    if (l.length === 1 && l[0].t === 'line') {
      const rt = route(l[0], this.get),
        way = l[0].way ?? [];
      const a = this.toScreen(rt.pts[0]),
        b = this.toScreen(rt.pts[rt.pts.length - 1]);
      r.push({ h: 'from', p: a }, { h: 'to', p: b });
      for (let i = 0; i + 1 < way.length; i += 2)
        r.push({ h: `p-${i / 2}`, p: this.toScreen({ x: way[i], y: way[i + 1] }) });
      const used = r.map((x) => x.p);
      rt.mids.forEach((m, i) => {
        const q = this.toScreen(m);
        if (used.every((u) => Math.hypot(u.x - q.x, u.y - q.y) > 26)) r.push({ h: `m-${i}`, p: q });
      });
      return r;
    }
    const box = this.selBox();
    if (!box) return [];
    const one = l.length === 1 ? l[0] : null;
    const pad = 5 / this.cam.z;
    const b = one
      ? { x: one.x - pad, y: one.y - pad, w: one.w + 2 * pad, h: one.h + 2 * pad }
      : { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    const c = center(b),
      a = one?.r;
    const put = (h: Handle, x: number, y: number) => r.push({ h, p: this.toScreen(rot({ x, y }, c, a)) });
    put('nw', b.x, b.y);
    put('ne', b.x + b.w, b.y);
    put('se', b.x + b.w, b.y + b.h);
    put('sw', b.x, b.y + b.h);
    if (one && !['draw', 'image', 'stamp', 'line'].includes(one.t)) {
      if (one.t === 'sticky' ? false : one.w * this.cam.z > 50) {
        if (!['text', 'card', 'pdf', 'link'].includes(one.t) && !(one.t === 'ask' && kindOf(one) !== 'words')) {
          put('n', c.x, b.y);
          put('s', c.x, b.y + b.h);
        }
      }
      put('e', b.x + b.w, c.y);
      put('w', b.x, c.y);
    }
    if (one && ['sticky', 'shape', 'image', 'stamp', 'text', 'draw'].includes(one.t))
      put('rot', b.x - 16 / this.cam.z, b.y + b.h + 16 / this.cam.z);
    if (one && one.t !== 'line') {
      const o = (one.t === 'frame' ? 26 : 20) / this.cam.z;
      put('c-top', c.x, b.y - o);
      put('c-right', b.x + b.w + o, c.y);
      put('c-bottom', c.x, b.y + b.h + o);
      put('c-left', b.x - o, c.y);
    }
    return r;
  }
  linePts(e: El): [Pt, Pt] {
    const b = (x: El['from']): Pt =>
      x?.id && this.els.get(x.id) ? center(bounds(this.els.get(x.id)!, this.get)) : { x: x?.x ?? 0, y: x?.y ?? 0 };
    const r = this.routeOf?.(e);
    return r ?? [b(e.from), b(e.to)];
  }
  routeOf?: (e: El) => [Pt, Pt];
  selBox(): Box | null {
    return union(this.selected().map((e) => bounds(e, this.get)));
  }
  /** The handle under the pointer. A finger gets a wide reach, but inside a small element only a part of it: otherwise the handles cover all of it and it can be resized, not moved. */
  private grab(s: Pt, touch: boolean): Handle | null {
    const b = touch && this.selected().some((e) => e.t !== 'line') ? this.selBox() : null;
    const R = !touch ? 9 : b && inside(this.toWorld(s), b) ? Math.min(22, (Math.min(b.w, b.h) * this.cam.z) / 4) : 22;
    let best: Handle | null = null,
      bd = R;
    for (const { h, p } of this.handles()) {
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }
  private endAt(p: Pt, not?: string, loose = false): El['from'] {
    if (loose) {
      this.hover = null;
      this.hoverSide = null;
      return { x: snap(p.x), y: snap(p.y) };
    }
    const tol = 12 / this.cam.z;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const e = this.order[i];
      if (e.t === 'line' || e.t === 'frame' || e.id === not) continue;
      if (!inside(e.r ? rot(p, center(e), -e.r) : p, e, tol)) continue;
      let side: Side | undefined;
      let bd = Math.min(24 / this.cam.z, Math.min(e.w, e.h) * 0.3);
      for (const s of SIDES) {
        const q = sidePoint(e, s);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bd) {
          bd = d;
          side = s;
        }
      }
      this.hover = e.id;
      this.hoverSide = side ?? null;
      return { id: e.id, side };
    }
    // a frame takes an arrow on its border or title, so its inside stays free for what lies in it
    for (let i = this.order.length - 1; i >= 0; i--) {
      const e = this.order[i];
      if (e.t !== 'frame' || e.id === not) continue;
      const m = Math.min(28 / this.cam.z, Math.min(e.w, e.h) * 0.12);
      const head = { x: e.x, y: e.y - 30 / this.cam.z, w: e.w, h: 30 / this.cam.z };
      if (!(
        inside(p, head) ||
        (inside(p, e, tol) && !inside(p, { x: e.x + m, y: e.y + m, w: e.w - 2 * m, h: e.h - 2 * m }))
      ))
        continue;
      let side: Side = 'top',
        bd = Infinity;
      for (const sd of SIDES) {
        const q = sidePoint(e, sd);
        const d = sd === 'top' || sd === 'bottom' ? Math.abs(q.y - p.y) : Math.abs(q.x - p.x);
        if (d < bd) {
          bd = d;
          side = sd;
        }
      }
      this.hover = e.id;
      this.hoverSide = side;
      return { id: e.id, side };
    }
    this.hover = null;
    this.hoverSide = null;
    return { x: snap(p.x), y: snap(p.y) };
  }

  down(ev: {
    id: number;
    x: number;
    y: number;
    button: number;
    touch: boolean;
    pen: boolean;
    shift: boolean;
    alt: boolean;
    meta: boolean;
  }) {
    const s = { x: ev.x, y: ev.y };
    this.ptr.set(ev.id, s);
    cancelAnimationFrame(this.anim);
    if (ev.touch && this.ptr.size === 2) {
      this.cancel();
      const [a, b] = [...this.ptr.values()];
      const w = this.toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      this.g = { k: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: this.cam.z, wx: w.x, wy: w.y };
      return;
    }
    if (this.ptr.size > 1) return;
    const p = this.toWorld(s);
    if (ev.touch && this.watching === null && this.present === null) {
      this.lastCursor = 0;
      this.cursor(p);
    }
    if (this.editing) this.stopEdit();
    this.thread = null;
    if (this.watching !== null) return;
    if (this.present !== null) {
      if (this.laser) {
        this.g = { k: 'laser' };
        this.point(p);
      } else this.g = { k: 'swipe', sx: s.x, sy: s.y };
      return;
    }
    if (ev.button === 1 || this.space || this.tool === 'hand') {
      this.g = { k: 'pan', sx: s.x, sy: s.y, cx: this.cam.x, cy: this.cam.y, moved: false };
      this.emit('ui');
      return;
    }
    if (ev.button === 2) {
      const e = this.at(p);
      if (e && !this.sel.has(e.id)) this.select([e.id]);
      return;
    }
    switch (this.tool) {
      case 'select':
      case 'vote': {
        const h = this.tool === 'select' ? this.grab(s, ev.touch) : null;
        if (h) {
          this.undo.stopCapturing();
          if (h === 'from' || h === 'to') this.g = { k: 'end', id: [...this.sel][0], which: h };
          else if (h.startsWith('p-') || h.startsWith('m-')) {
            const id = [...this.sel][0];
            this.g = { k: 'bend', id, i: +h.slice(2), way: this.els.get(id)!.way ?? [], add: h[0] === 'm', at: p };
          } else if (h === 'rot') {
            const e = this.selected()[0];
            this.g = { k: 'rot', id: e.id, c: center(e) };
          } else if (h.startsWith('c-')) this.g = { k: 'link', from: [...this.sel][0], side: h.slice(2) as Side, p };
          else
            this.g = {
              k: 'resize',
              h,
              start: new Map(this.selected().map((e) => [e.id, e])),
              box: this.selected().length === 1 ? { ...this.selected()[0] } : this.selBox()!,
              p,
              kids:
                this.selected().length === 1 && this.selected()[0].t === 'table'
                  ? this.onTable(this.selected()[0])
                  : undefined,
            };
          this.emit('ui');
          return;
        }
        const edge = this.tool === 'select' && !ev.shift && !ev.alt ? this.edgeAt(s, ev.touch) : null;
        if (edge) {
          if (this.blocked([edge.t.id])) return;
          this.undo.stopCapturing();
          this.g = { k: 'cell', row: edge.row, i: edge.i, t: edge.t, kids: this.onTable(edge.t), p };
          this.edge = edge;
          this.emit('ui', 'cam');
          return;
        }
        const e = this.at(p);
        const inSel = !e && this.sel.size > 1 && this.selBox() && inside(p, this.selBox()!);
        if (e || inSel) {
          const was = e ? this.sel.has(e.id) : true;
          if (e && !was && !ev.touch) {
            if (ev.shift) {
              this.select([...this.sel, e.id]);
            } else this.select([e.id]);
          }
          this.g = { k: 'press', p, ids: [], hit: e?.id, was, shift: ev.shift, dup: ev.alt };
        } else if (ev.touch)
          this.g = { k: 'pan', sx: s.x, sy: s.y, cx: this.cam.x, cy: this.cam.y, moved: false, tap: true };
        else {
          if (!ev.shift && this.sel.size) this.select([]);
          this.g = { k: 'marquee', p, add: new Set(ev.shift ? this.sel : []) };
        }
        break;
      }
      case 'pen':
      case 'marker': {
        this.undo.stopCapturing();
        this.g = { k: 'draw', pts: [p.x, p.y], id: '', hl: this.tool === 'marker' };
        this.ghost = this.stroke(this.g.pts, this.g.hl);
        break;
      }
      case 'eraser':
        this.g = { k: 'erase', ids: new Set() };
        this.erase(p);
        break;
      case 'line': {
        const loose = this.opt.loose;
        const from = this.endAt(p, undefined, loose);
        this.ghost = this.make('line', {
          from,
          to: { x: p.x, y: p.y },
          ...(loose ? { loose, a1: 'none' as const, sw: this.opt.sw } : {}),
          ls: loose && this.opt.ls === 'elbow' ? 'curve' : this.opt.ls,
          stroke: this.opt.stroke === 'none' ? 'ink' : this.opt.stroke,
        });
        this.g = { k: 'create', p };
        break;
      }
      default:
        this.g = { k: 'create', p };
    }
    this.emit('ui', 'cam');
  }
  private lastLaser = 0;
  private point(p: Pt) {
    this.trail(this.doc.clientID, p);
    const n = performance.now();
    if (n - this.lastLaser > 45) {
      this.lastLaser = n;
      this.set({ laser: { x: snap(p.x), y: snap(p.y) } });
    }
  }
  private stroke(pts: number[], hl: boolean): El {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i]);
      x1 = Math.max(x1, pts[i]);
      y0 = Math.min(y0, pts[i + 1]);
      y1 = Math.max(y1, pts[i + 1]);
    }
    return this.make('draw', {
      x: x0,
      y: y0,
      w: Math.max(1, x1 - x0),
      h: Math.max(1, y1 - y0),
      pts: pts.map((v, i) => Math.round((v - (i % 2 ? y0 : x0)) * 10) / 10),
      stroke: hl ? this.opt.hl : this.opt.stroke,
      sw: this.opt.sw,
      hl: hl || undefined,
    });
  }
  private erase(p: Pt) {
    const g = this.g;
    if (g?.k !== 'erase') return;
    const tol = 8 / this.cam.z;
    for (const e of this.order) if (e.t === 'draw' && !e.lock && hit(e, p, tol, this.get)) g.ids.add(e.id);
    this.emit('cam');
  }

  move(ev: {
    id: number;
    x: number;
    y: number;
    shift: boolean;
    alt: boolean;
    meta: boolean;
    touch: boolean;
    more?: Pt[];
  }): void {
    const s = { x: ev.x, y: ev.y };
    if (this.ptr.has(ev.id)) this.ptr.set(ev.id, s);
    const p = this.toWorld(s);
    if (this.present !== null) {
      if (this.laser && (!ev.touch || this.g?.k === 'laser')) this.point(p);
      return;
    }
    if (this.watching !== null) return;
    if (!ev.touch || this.ptr.size < 2) this.cursor(p);
    const g = this.g;
    if (!g) {
      const ed = ev.touch ? null : this.edgeAt(s);
      if (ed?.i !== this.edge?.i || ed?.row !== this.edge?.row) {
        this.edge = ed;
        this.emit('cam');
      }
      if (this.tool === 'line') {
        this.endAt(p, undefined, this.opt.loose);
        this.emit('cam');
      } else if (!ev.touch && this.tool !== 'select' && this.tool !== 'hand') this.emit('cam');
      return;
    }
    switch (g.k) {
      case 'pinch': {
        const v = [...this.ptr.values()];
        if (v.length < 2) return;
        const [a, b] = v;
        const z = Math.max(0.03, Math.min(8, (g.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.d));
        this.setCam(g.wx - (a.x + b.x) / 2 / z, g.wy - (a.y + b.y) / 2 / z, z);
        return;
      }
      case 'pan':
        if (!g.moved && Math.hypot(s.x - g.sx, s.y - g.sy) < 4) return;
        g.moved = true;
        this.setCam(g.cx - (s.x - g.sx) / this.cam.z, g.cy - (s.y - g.sy) / this.cam.z, this.cam.z);
        return;
      case 'press': {
        if (Math.hypot(p.x - g.p.x, p.y - g.p.y) * this.cam.z < (ev.touch ? 9 : 4)) return;
        if (ev.touch && !g.was) {
          this.g = { k: 'pan', sx: s.x, sy: s.y, cx: this.cam.x, cy: this.cam.y, moved: true };
          return;
        } // on touch, first tap selects, then drag moves
        if (!this.can('edit') || this.tool === 'vote') {
          this.g = { k: 'pan', sx: s.x, sy: s.y, cx: this.cam.x, cy: this.cam.y, moved: true };
          return;
        }
        if (g.hit && this.fixed(this.els.get(g.hit)) && this.sel.size < 2) {
          this.sel.clear();
          this.g = ev.touch
            ? { k: 'pan', sx: s.x, sy: s.y, cx: this.cam.x, cy: this.cam.y, moved: true }
            : { k: 'marquee', p: g.p, add: new Set() };
          this.emit('ui');
          return;
        } // a locked background behaves like the board itself
        if (!g.dup && this.blocked(this.sel)) {
          this.cancel();
          return;
        }
        {
          const e = g.hit && this.sel.size === 1 ? this.els.get(g.hit) : undefined;
          if (e?.t === 'line' && !g.dup && !e.lock && (e.from?.id || e.to?.id)) {
            this.undo.stopCapturing();
            const w = e.way ?? [];
            const rt = route(e, this.get);
            const K = [rt.pts[0]];
            for (let i = 0; i + 1 < w.length; i += 2) K.push({ x: w[i], y: w[i + 1] });
            K.push(rt.pts[rt.pts.length - 1]);
            let at = 0,
              bd = Infinity;
            for (let i = 1; i < K.length; i++) {
              const d = segDist(g.p, K[i - 1], K[i]);
              if (d < bd) {
                bd = d;
                at = i - 1;
              }
            }
            this.g = { k: 'bend', id: e.id, i: at, way: w, add: true, at: g.p };
            return this.move(ev);
          }
        } // a line glued to something cannot be moved, so pulling it bends it
        this.undo.stopCapturing();
        if (g.dup) {
          const c = this.clone(this.open(this.withKids(this.sel))).filter((e) => e.t !== 'ask' || this.leads());
          this.cont(() => c.forEach((e) => putEl(this.doc, e)));
          this.sel = new Set(c.map((e) => e.id));
        }
        const items = this.withKids(this.sel).filter((e) => !this.fixed(e));
        const ids = new Set(items.map((e) => e.id));
        if (!items.length) {
          this.g = null;
          return;
        }
        const v = this.view();
        const box = union(items.filter((e) => e.t !== 'line' || !e.from?.id).map((e) => bounds(e, this.get))) ?? {
          ...p,
          w: 0,
          h: 0,
        };
        const others = this.order
          .filter((e) => !ids.has(e.id) && e.t !== 'line' && e.t !== 'draw')
          .map((e) => bounds(e, this.get))
          .filter((b) => overlaps(b, v))
          .slice(-150);
        this.g = { k: 'move', p: g.p, start: new Map(items.map((e) => [e.id, e])), box, others, dup: g.dup };
        this.dxy = [0, 0];
        this.set({ mv: items.length <= 300 ? items.map((e) => e.id) : undefined });
        this.emit('ui');
        return this.move(ev);
      }
      case 'move': {
        let dx = p.x - g.p.x,
          dy = p.y - g.p.y;
        if (ev.shift) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        this.guides = [];
        if (!ev.meta) {
          const T = 6 / this.cam.z;
          const b = { x: g.box.x + dx, y: g.box.y + dy, w: g.box.w, h: g.box.h };
          let bx = T,
            by = T,
            ax = 0,
            ay = 0,
            gx: any,
            gy: any;
          for (const o of g.others) {
            for (const u of [b.x, b.x + b.w / 2, b.x + b.w])
              for (const w of [o.x, o.x + o.w / 2, o.x + o.w])
                if (Math.abs(w - u) < bx) {
                  bx = Math.abs(w - u);
                  ax = w - u;
                  gx = { x: w, a: Math.min(b.y, o.y), b: Math.max(b.y + b.h, o.y + o.h) };
                }
            for (const u of [b.y, b.y + b.h / 2, b.y + b.h])
              for (const w of [o.y, o.y + o.h / 2, o.y + o.h])
                if (Math.abs(w - u) < by) {
                  by = Math.abs(w - u);
                  ay = w - u;
                  gy = { y: w, a: Math.min(b.x, o.x), b: Math.max(b.x + b.w, o.x + o.w) };
                }
          }
          if (gx && !(ev.shift && dx === 0)) {
            dx += ax;
            this.guides.push(gx);
          }
          if (gy && !(ev.shift && dy === 0)) {
            dy += ay;
            this.guides.push(gy);
          }
        }
        this.dxy = [snap(dx), snap(dy)];
        this.live(() => g.start.forEach((e) => this.lay(e.id, shifted(e, dx, dy))));
        const over = this.cellsFor([...this.sel].slice(0, 40), g.start, dx, dy);
        const low = over
          .filter(({ e, t }) => (this.els.get(e.id)?.z ?? 0) < t.z)
          .map(({ e }) => e)
          .sort((q, r) => q.z - r.z);
        if (low.length) {
          let z = maxZ(this.all) + 1;
          this.live(() => low.forEach((e) => this.lay(e.id, { z: z++ })));
        }
        /* what is held over a table shows above it */ this.cells = over.map(({ e, t }) => {
          const [r, c] = this.cellAt(t, { x: e.x + dx + e.w / 2, y: e.y + dy + e.h / 2 });
          return cellBox(t, r + 1, c + 1)!;
        });
        this.emit('cam');
        return;
      }
      case 'marquee': {
        const b = {
          x: Math.min(p.x, g.p.x),
          y: Math.min(p.y, g.p.y),
          w: Math.abs(p.x - g.p.x),
          h: Math.abs(p.y - g.p.y),
        };
        this.marquee = b;
        const s2 = new Set(g.add);
        for (const e of this.order) {
          if (this.fixed(e)) continue;
          const q = bounds(e, this.get);
          if (e.t === 'frame' ? contains(b, q) : overlaps(b, q) && (e.t !== 'line' || contains(b, q))) s2.add(e.id);
        }
        this.sel = s2;
        this.emit('ui', 'cam');
        return;
      }
      case 'resize':
        return this.resize(g, p, ev);
      case 'cell':
        return this.pullCell(g, p);
      case 'rot': {
        const a = (Math.atan2(p.y - g.c.y, p.x - g.c.x) * 180) / Math.PI;
        const e = this.els.get(g.id)!;
        const base = (Math.atan2(e.h / 2 + 16, -e.w / 2 - 16) * 180) / Math.PI;
        let r = Math.round(a - base);
        if (!ev.meta) {
          const q = Math.round(r / 15) * 15;
          if (ev.shift || Math.abs(q - r) < 4) r = q;
        }
        r = ((r % 360) + 360) % 360;
        this.live(() => this.lay(g.id, { r: r || undefined }));
        return;
      }
      case 'end': {
        const e = this.els.get(g.id);
        if (!e) return;
        const o = g.which === 'from' ? e.to : e.from;
        this.live(() => this.lay(g.id, { [g.which]: this.endAt(p, o?.id, e.loose) } as Partial<El>));
        this.emit('cam');
        return;
      }
      case 'bend': {
        if (g.add && Math.hypot(p.x - g.at.x, p.y - g.at.y) * this.cam.z < 3) return;
        const way = [...g.way];
        way.splice(g.i * 2, g.add ? 0 : 2, snap(p.x), snap(p.y));
        this.live(() => this.lay(g.id, { way }));
        this.emit('cam');
        return;
      }
      case 'link': {
        if (!this.ghost && Math.hypot(p.x - g.p.x, p.y - g.p.y) * this.cam.z < 6) return;
        this.ghost = {
          ...(this.ghost ?? this.make('line', { from: { id: g.from, side: g.side }, ls: this.opt.ls })),
          to: this.endAt(p, g.from),
        };
        this.emit('cam');
        return;
      }
      case 'create': {
        if (this.tool === 'line') {
          this.ghost = { ...this.ghost!, to: this.endAt(p, this.ghost!.from?.id, this.ghost!.loose) };
          this.emit('cam');
          return;
        }
        if (this.tool === 'stamp') return;
        let w = Math.abs(p.x - g.p.x),
          h = Math.abs(p.y - g.p.y);
        if (Math.max(w, h) * this.cam.z < 8) {
          this.ghost = null;
          return;
        }
        if (ev.shift || this.tool === 'sticky') w = h = Math.max(w, h);
        const x = p.x < g.p.x ? g.p.x - w : g.p.x,
          y = p.y < g.p.y ? g.p.y - h : g.p.y;
        if (this.tool === 'frame' && FRAME_SIZES[this.opt.fr])
          h = (w * FRAME_SIZES[this.opt.fr][1]) / FRAME_SIZES[this.opt.fr][0];
        this.ghost = { ...this.fresh(g.p), x, y, w: Math.max(20, w), h: Math.max(20, h) };
        if (this.tool === 'table') this.ghost.rh = rowsFor(this.ghost, h);
        this.emit('cam');
        return;
      }
      case 'draw': {
        for (const q of ev.more?.length ? ev.more : [s]) {
          const w = this.toWorld(q);
          const n = g.pts.length;
          if (Math.hypot(w.x - g.pts[n - 2], w.y - g.pts[n - 1]) * this.cam.z > 2.2) g.pts.push(w.x, w.y);
        }
        this.ghost = this.stroke(g.pts, g.hl);
        this.emit('cam');
        return;
      }
      case 'erase':
        this.erase(p);
        return;
    }
  }
  private resize(g: Extract<Gest, { k: 'resize' }>, p: Pt, ev: { shift: boolean; alt: boolean }) {
    const { h, start, box } = g;
    const one = start.size === 1 ? [...start.values()][0] : null;
    const a = one?.r ?? 0;
    const c = center(box);
    const q = rot(p, c, -a);
    const hx = h.includes('w') ? -1 : h.includes('e') ? 1 : 0,
      hy = h.startsWith('n') ? -1 : h.startsWith('s') ? 1 : 0;
    let x0 = box.x,
      y0 = box.y,
      x1 = box.x + box.w,
      y1 = box.y + box.h;
    if (hx < 0) x0 = Math.min(q.x, x1 - 16);
    if (hx > 0) x1 = Math.max(q.x, x0 + 16);
    if (hy < 0) y0 = Math.min(q.y, y1 - 16);
    if (hy > 0) y1 = Math.max(q.y, y0 + 16);
    const keep = !one || (hx && hy && ev.shift !== ['image', 'draw', 'sticky', 'stamp', 'text'].includes(one.t));
    if (keep && hx && hy) {
      const k = Math.max((x1 - x0) / box.w, (y1 - y0) / box.h);
      const w = box.w * k,
        H = box.h * k;
      if (hx < 0) x0 = x1 - w;
      else x1 = x0 + w;
      if (hy < 0) y0 = y1 - H;
      else y1 = y0 + H;
    }
    if (one?.t === 'sticky' && !hy) {
      const w = box.h * (x1 - x0 > box.h * 1.39 ? WIDE : 1);
      if (hx < 0) x0 = x1 - w;
      else x1 = x0 + w;
    } // the side of a note has two stops: square and wide
    const nb = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const kx = nb.w / Math.max(1, box.w),
      ky = nb.h / Math.max(1, box.h);
    if (one?.t === 'table') {
      // rows and columns share the change; none gets smaller than what lies in it
      const l = tableLayout(one),
        need = room(one, g.kids ?? [], this.get);
      const P: Partial<El> = {};
      if (hx) {
        const cw = l.cols.map((v, i) => Math.round(Math.max(40, Math.min(v, need.cols[i]), v * kx)));
        P.cw = cw;
        P.w = cw.reduce((q, v) => q + v, 0);
      }
      if (hy) P.rh = rowsFor(one, nb.h).map((v, i) => Math.round(Math.max(v, Math.min(l.rows[i], need.rows[i]))));
      const n = normalize({ ...one, ...P });
      if (hx < 0) n.x = snap(box.x + box.w - n.w);
      if (hy < 0) n.y = snap(box.y + box.h - n.h);
      return this.setTable(one, n, g.kids ?? []);
    }
    if (one) {
      // keep the opposite corner still, also when the element is turned
      const nc = rot(center(nb), c, a);
      const e = one;
      const P: Partial<El> = { x: snap(nc.x - nb.w / 2), y: snap(nc.y - nb.h / 2), w: snap(nb.w), h: snap(nb.h) };
      if (e.t === 'draw') {
        P.pts = e.pts!.map((v, i) => Math.round(v * (i % 2 ? ky : kx) * 10) / 10);
        P.sw = e.sw;
      }
      if (e.t === 'text') {
        if (hx && hy) {
          P.fs = Math.max(6, Math.round((e.fs || 24) * kx));
          if (e.aw) {
            delete P.w;
            delete P.h;
          }
        } else P.aw = false;
        delete P.h;
        if (hy >= 0) delete P.y;
      }
      if (e.t === 'card' || e.t === 'pdf' || e.t === 'link') {
        delete P.h;
        delete P.y;
      }
      if (e.t === 'doc' && hy) P.mh = P.h;
      this.live(() => {
        const n = normalize({ ...e, ...P } as El);
        if (e.t === 'doc' && hy < 0) P.y = snap(box.y + box.h - n.h);
        this.lay(e.id, { ...P, w: n.w, h: n.h });
      });
      return;
    }
    this.live(() =>
      start.forEach((e) => {
        if (e.t === 'line') {
          const mv = (z?: El['from']) =>
            z && !z.id ? { x: nb.x + ((z.x ?? 0) - box.x) * kx, y: nb.y + ((z.y ?? 0) - box.y) * ky } : z;
          this.lay(e.id, {
            from: mv(e.from),
            to: mv(e.to),
            ...(e.way
              ? { way: e.way.map((v, i) => snap(i % 2 ? nb.y + (v - box.y) * ky : nb.x + (v - box.x) * kx)) }
              : {}),
          });
          return;
        }
        const P: Partial<El> = {
          x: snap(nb.x + (e.x - box.x) * kx),
          y: snap(nb.y + (e.y - box.y) * ky),
          w: snap(e.w * kx),
          h: snap(e.h * ky),
        };
        if (e.t === 'draw') P.pts = e.pts!.map((v) => Math.round(v * kx * 10) / 10);
        if (e.fs) P.fs = Math.max(6, Math.round(e.fs * kx * 2) / 2);
        if (e.rh) P.rh = e.rh.map((v) => Math.round(v * ky));
        const n = normalize({ ...e, ...P } as El);
        this.lay(e.id, { ...P, h: n.h, w: n.w });
      }),
    );
  }
  /** A new element of the current tool, centred on a point. */
  private fresh(p: Pt): El {
    const o = this.opt;
    const t = this.tool as ElType;
    const k = Math.max(0.6, Math.min(6, 1 / this.cam.z));
    const big = (v: number) => Math.round((v * (k > 1.6 ? k / 1.3 : 1)) / 10) * 10; // when zoomed far out, start bigger so the new note is readable
    const e = this.make(
      t,
      t === 'sticky'
        ? {
            color: o.color,
            w: big(NOTE[o.size] * (o.wide ? WIDE : 1)),
            h: big(NOTE[o.size]),
            font: o.font === 'sans' ? undefined : o.font,
          }
        : t === 'shape'
          ? { kind: o.kind, ...(o.kind === 'diamond' || o.kind === 'star' ? { h: 140 } : {}) }
          : t === 'text'
            ? { text: '', fs: big(24) }
            : t === 'table'
              ? {
                  cells: [
                    [L('Kolumna 1', 'Column 1'), L('Kolumna 2', 'Column 2'), L('Kolumna 3', 'Column 3')],
                    ['', '', ''],
                    ['', '', ''],
                  ],
                  w: 660,
                  rh: [0, 200, 200],
                }
              : t === 'frame'
                ? {
                    text: L('Ramka', 'Frame') + ' ' + (this.all.filter((x) => x.t === 'frame').length + 1),
                    ...(FRAME_SIZES[o.fr] ? { w: FRAME_SIZES[o.fr][0], h: FRAME_SIZES[o.fr][1] } : {}),
                  }
                : t === 'stamp'
                  ? { text: o.stamp }
                  : t === 'custom'
                    ? { ...starting(customOf(o.custom)!), text: '' }
                    : t === 'card' || t === 'doc'
                      ? { text: '' }
                      : t === 'ask'
                        ? { ask: o.ask, text: '', ...(o.ask === 'choice' ? { opts: ['', ''] } : {}) }
                        : {},
    );
    return { ...e, x: snap(p.x - (t === 'text' ? 0 : e.w / 2)), y: snap(p.y - (t === 'text' ? e.h / 2 : e.h / 2)) };
  }

  up(ev: { id: number; x: number; y: number; touch: boolean; shift: boolean }) {
    this.ptr.delete(ev.id);
    const g = this.g;
    const p = this.toWorld({ x: ev.x, y: ev.y });
    if (!g) return;
    if (g.k === 'pinch') {
      if (this.ptr.size === 0) this.g = null;
      return;
    }
    this.g = null;
    this.settle();
    this.guides = [];
    const now = performance.now();
    const dbl = now - this.lastTap.t < 350 && Math.hypot(ev.x - this.lastTap.x, ev.y - this.lastTap.y) < 24;
    const tap = () => {
      this.lastTap = { t: dbl ? 0 : now, x: ev.x, y: ev.y };
    };
    switch (g.k) {
      case 'pan':
        if (!g.moved && g.tap) {
          tap();
          if (dbl && this.can('edit') && this.tool === 'select') this.quick(p);
          else if (this.sel.size) this.select([]);
        }
        break;
      case 'swipe': {
        const dx = ev.x - g.sx;
        if (this.present !== null)
          this.slide(this.present + (Math.abs(dx) > 45 ? (dx > 0 ? -1 : 1) : ev.x < this.size.w / 3 ? -1 : 1));
        break;
      }
      case 'laser':
        this.set({ laser: undefined });
        break;
      case 'press': {
        tap();
        const e = g.hit ? this.els.get(g.hit) : undefined;
        if (this.tool === 'vote') {
          if (e && this.votable(e)) this.cast(e.id, 1);
          break;
        }
        if (!e) {
          this.select([]);
          break;
        }
        if (dbl) {
          this.edit(e.id, e.t === 'table' ? this.cellAt(e, p) : undefined);
          break;
        }
        if (g.shift) {
          if (g.was) {
            const s = new Set(this.sel);
            s.delete(e.id);
            this.sel = s;
          } else if (ev.touch) this.select([...this.sel, e.id]);
        } else this.select([e.id]);
        break;
      }
      case 'marquee': {
        this.marquee = null;
        if (Math.hypot(p.x - g.p.x, p.y - g.p.y) * this.cam.z < 4) {
          tap();
          if (dbl && this.can('edit') && this.tool === 'select') this.quick(p);
        } else if (this.sel.size) this.select([...this.sel]);
        break;
      }
      case 'draw': {
        const pts = simplify(g.pts, 0.7 / this.cam.z);
        const e = this.stroke(pts, g.hl);
        this.ghost = null;
        this.add([e], false);
        break;
      }
      case 'erase':
        if (g.ids.size) this.withTalks(g.ids, () => this.act(() => g.ids.forEach((i) => elsMap(this.doc).delete(i))));
        break;
      case 'create': {
        const drawn = this.ghost;
        this.ghost = null;
        if (this.tool === 'line') {
          if (drawn) {
            const [a, b] = this.linePts(drawn);
            if (Math.hypot(a.x - b.x, a.y - b.y) * this.cam.z > 8 || (drawn.from?.id && drawn.to?.id))
              this.add([drawn]);
          }
          this.hover = null;
          this.tool = 'select';
          break;
        }
        const e = normalize(drawn ?? this.fresh(g.p));
        this.add([e]);
        if (this.tool === 'stamp') {
          this.sel.clear();
          break;
        }
        const t = e.t;
        this.tool = 'select';
        if (['sticky', 'text', 'shape', 'frame', 'card', 'doc', 'custom', 'ask'].includes(t))
          this.edit(e.id, undefined, true);
        if (t === 'table') this.edit(e.id, [0, 0], true);
        break;
      }
      case 'link': {
        const gl = this.ghost;
        this.ghost = null;
        this.hover = null;
        const from = this.els.get(g.from);
        if (!from) break;
        const opp: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
        if (gl?.to?.id) {
          this.add([gl]);
          break;
        } // dropped on something: connect
        const gap = 90;
        const pos = gl
          ? { x: p.x - from.w / 2, y: p.y - from.h / 2 }
          : {
              x: from.x + (g.side === 'right' ? from.w + gap : g.side === 'left' ? -from.w - gap : 0),
              y: from.y + (g.side === 'bottom' ? from.h + gap : g.side === 'top' ? -from.h - gap : 0),
            };
        const n = {
          ...this.make(from.t === 'image' ? 'shape' : from.t, {
            w: from.w,
            h: from.h,
            color: from.color,
            stroke: from.stroke,
            kind: from.kind,
            sw: from.sw,
            font: from.font,
            text: '',
            x: snap(pos.x),
            y: snap(pos.y),
          }),
        };
        const ln = {
          ...this.make('line', {
            from: { id: from.id, side: gl ? undefined : g.side },
            to: { id: n.id, side: gl ? undefined : opp[g.side] },
            ls: this.opt.ls,
          }),
          z: n.z + 1,
        };
        this.add([n, ln]);
        this.edit(n.id, undefined, true);
        break;
      }
      case 'cell':
        this.edge = null;
        break;
      case 'move':
        this.cells = [];
        break;
      case 'end':
        this.hover = null;
        break;
      case 'bend': {
        // a double click, or putting the point back on the straight way, takes it out
        if (!g.add) tap();
        const e = this.els.get(g.id);
        const w = e?.way;
        if (!e || !w || g.i * 2 >= w.length) break;
        const rt = route(e, this.get);
        const K = [rt.pts[0]];
        for (let i = 0; i + 1 < w.length; i += 2) K.push({ x: w[i], y: w[i + 1] });
        K.push(rt.pts[rt.pts.length - 1]);
        if ((dbl && !g.add) || (e.ls !== 'elbow' && segDist(K[g.i + 1], K[g.i], K[g.i + 2]) * this.cam.z < 5)) {
          const way = [...w];
          way.splice(g.i * 2, 2);
          this.cont(() => patchEl(this.doc, g.id, { way: way.length ? way : undefined }));
        }
        break;
      }
    }
    this.undo.stopCapturing();
    this.emit('ui', 'cam', 'els');
  }
  quick(p: Pt) {
    this.tool = 'sticky';
    const e = this.fresh(p);
    this.tool = 'select';
    this.add([e]);
    this.edit(e.id, undefined, true);
  }
  /** Calls a gesture off. What was being dragged goes back to where it was, and a copy made by this drag goes away. */
  cancel() {
    const g = this.g;
    this.settle(false);
    if (g?.k === 'move' && g.dup) {
      this.undo.undo();
      this.undo.clear(false, true);
    }
    this.g = null;
    this.pin = null;
    this.edge = null;
    this.cells = [];
    this.ghost = null;
    this.marquee = null;
    this.guides = [];
    this.hover = null;
    this.emit('ui', 'cam');
  }
  lost(id: number) {
    this.ptr.delete(id);
    if (this.g?.k !== 'pinch' || !this.ptr.size) this.cancel();
  }
  cellAt(e: El, p: Pt): [number, number] {
    const l = tableLayout(e);
    let y = e.y,
      r = 0;
    while (r < l.rows.length - 1 && p.y > y + l.rows[r]) y += l.rows[r++];
    let x = e.x,
      c = 0;
    while (c < l.cols.length - 1 && p.x > x + l.cols[c]) x += l.cols[c++];
    return [r, c];
  }

  // ---- clipboard
  /** Pastes what was copied in this tab when the system clipboard cannot be read. */
  pasteOwn() {
    return this.clip.length > 0 && this.paste(JSON.stringify({ handyboard: 1, els: this.clip }));
  }
  /** Copies and removes, but only when everything could be copied: nothing of others is lost on the way. */
  cut(): string {
    const s = this.copy();
    if (!this.can('edit')) this.idleKey();
    else {
      const all = this.withKids(this.sel).map((e) => e.id);
      if (this.clip.length === all.length) this.remove(all);
    }
    return s;
  }
  copy(): string {
    this.clip = structuredClone(this.open(this.withKids(this.sel)));
    this.pastes = 0;
    return JSON.stringify({ handyboard: 1, els: this.clip.map(bare), from: this.id });
  }
  /** A link card: a film plays in place, any other page opens in a new tab. */
  openLink(id: string) {
    const e = this.els.get(id);
    if (!e?.href) return;
    if (!__TRY__ && videoOf(e.href)) {
      this.playing = id;
      this.emit('ui');
    } else window.open(e.href, '_blank', 'noopener,noreferrer');
  }
  /** Puts a card for a web address in the middle of the view. The picture and the title arrive a moment later. */
  addLink(url: string): boolean {
    const u = webUrl(url);
    if (!u || !this.can('edit')) return false;
    const v = this.view();
    const e = this.make('link', { href: u });
    this.add([{ ...e, x: snap(v.x + v.w / 2 - e.w / 2), y: snap(v.y + v.h / 2 - e.h / 2) }]);
    return true;
  }
  private asked = new Set<string>();
  /** Asks the server once for the title and picture of a link card that has none yet. */
  async fillLink(id: string) {
    const e = this.els.get(id);
    if (!e || e.t !== 'link' || e.got || !e.href || this.asked.has(id) || !this.can('edit')) return;
    this.asked.add(id);
    try {
      const r = await api(`/boards/${this.id}/link`, { body: { url: e.href } });
      const cur = this.els.get(id);
      if (!cur || cur.href !== e.href) return;
      const ar =
        r.src && !cur.src
          ? await new Promise<number | undefined>((ok) => {
              const im = new Image();
              im.onload = () =>
                ok(im.naturalWidth > 0 ? Math.round((im.naturalHeight / im.naturalWidth) * 1000) / 1000 : undefined);
              im.onerror = () => ok(undefined);
              im.src = r.src;
            })
          : undefined;
      if (this.els.get(id)?.href !== e.href) return;
      this.patch(
        [id],
        {
          got: true,
          ...(ar ? { ar } : {}),
          ...(r.src && !cur.src ? { src: r.src } : {}),
          ...(r.title && !cur.text ? { text: r.title } : {}),
          ...(r.desc && !cur.desc ? { desc: r.desc } : {}),
        },
        false,
      );
    } catch {
      /* the card stays plain; another visit tries again */
    }
  }
  paste(text: string): boolean {
    if (!this.can('edit') || !text.trim()) return false;
    if (webUrl(text) && this.addLink(text)) return true;
    if (text.startsWith('{"handyboard"')) {
      try {
        const j = JSON.parse(text);
        const l: El[] = j.els.flatMap((e: any) => cleanEl(e) ?? []);
        if (!l.length) return false;
        const ids = new Set(l.map((e) => e.id));
        const fix = l.map((e) =>
          e.t === 'line'
            ? {
                ...e,
                from: e.from?.id && !ids.has(e.from.id) && !this.els.has(e.from.id) ? { x: 0, y: 0 } : e.from,
                to: e.to?.id && !ids.has(e.to.id) && !this.els.has(e.to.id) ? { x: 100, y: 0 } : e.to,
              }
            : e,
        );
        const c = this.clone(fix, typeof j.from === 'string' && /^[\w-]{1,80}$/.test(j.from) ? j.from : undefined);
        const m = new Map(c.map((e) => [e.id, e]));
        const b = union(c.map((e) => bounds(e, (i) => m.get(i) ?? this.els.get(i))))!;
        const v = this.view();
        const o = 24 * ++this.pastes;
        const near = overlaps(b, v);
        this.bring(c);
        this.add(this.moved(c, near ? o : v.x + v.w / 2 - b.x - b.w / 2, near ? o : v.y + v.h / 2 - b.y - b.h / 2));
        return true;
      } catch {
        return false;
      }
    }
    if (text.length > MAX_TEXT) {
      text = text.slice(0, MAX_TEXT);
      this.toast(L('Tekst był za długi, wkleiłem początek.', 'The text was too long, only the beginning was pasted.'));
    }
    const g = parseMermaid(text);
    if (g) {
      this.insert(layoutGraph(g).els);
      return true;
    }
    const v = this.view();
    const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const lines = text
      .split('\n')
      .map((s) => s.trim().replace(/^[-*•]\s+/, ''))
      .filter(Boolean);
    const tab = text
      .trim()
      .split('\n')
      .map((r) => r.split('\t'));
    if (tab.length > 1 && tab[0].length > 1 && tab.every((r) => r.length === tab[0].length)) {
      this.add([
        {
          ...this.make('table', {
            cells: tab.map((r) => r.map((x) => x.trim())),
            w: Math.min(1200, tab[0].length * 170),
          }),
          x: snap(c.x - 240),
          y: snap(c.y - 80),
        },
      ]);
      return true;
    } // rows from a spreadsheet
    if (lines.length > 1 && lines.length <= 200 && lines.every((s) => s.length < 220)) {
      const n = Math.ceil(Math.sqrt(lines.length * 1.4));
      const l = lines.map((s, i) => ({
        ...this.make('sticky', { text: s, color: this.opt.color, w: 160, h: 160 }),
        x: (i % n) * 176,
        y: Math.floor(i / n) * 176,
      }));
      this.insert(l);
      this.toast(L('Każda linia trafiła na osobną karteczkę.', 'Each line became its own note.'));
      return true;
    }
    const e = this.make('text', { text: text.trim(), aw: text.length < 60, w: 420 });
    this.add([{ ...e, x: snap(c.x - e.w / 2), y: snap(c.y - e.h / 2) }]);
    return true;
  }
  /** Elements pasted from another board need their files here too. */
  private bring(list: El[]) {
    for (const e of list)
      if (e.src?.startsWith('/f/') && !e.src.startsWith(`/f/${this.id}/`))
        api(`/boards/${this.id}/files/copy`, { body: { src: e.src } })
          .then((r) => this.cont(() => patchEl(this.doc, e.id, { src: r.src })))
          .catch(() =>
            this.toast(
              L('Nie udało się przenieść pliku z drugiej tablicy.', 'A file from the other board could not be copied.'),
            ),
          );
  }
  /** Images, GIFs and PDFs from a file picker, drag and drop, or the clipboard. */
  async files(list: Iterable<File>, at?: Pt) {
    let i = 0;
    for (const f of list) {
      const p = at && { x: at.x + i * 40, y: at.y + i * 40 };
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) await this.pdf(f, p);
      else if (f.type.startsWith('image/')) await this.image(f, p);
      else
        this.toast(
          L(
            `„${f.name}”: ten rodzaj pliku nie jest obsługiwany. Dodasz PDF, PNG, JPG, GIF i WebP.`,
            `"${f.name}": this kind of file is not supported. You can add PDF, PNG, JPG, GIF and WebP.`,
          ),
        );
      i++;
    }
  }
  async pdf(file: File, at?: Pt) {
    if (!this.can('edit')) return;
    this.toast(L(`Dodaję „${file.name}”…`, `Adding "${file.name}"…`));
    try {
      const r = await (await import('./pdfdoc')).addPdf(this.id, file);
      const v = this.view();
      const w = Math.round(Math.max(300, Math.min(900, v.w * 0.7, (v.h * 0.75) / r.ar)));
      const e = this.make('pdf', { ...r, page: 1, w, text: file.name.replace(/\.pdf$/i, '') });
      this.hush();
      const c = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
      this.add([{ ...e, x: snap(c.x - e.w / 2), y: snap(c.y - e.h / 2) }]);
    } catch (e) {
      this.toast((e as Error).message);
    }
  }
  /** Turns the page for everyone on the board. */
  async flip(id: string, d: number, exact = false) {
    const e = this.els.get(id);
    if (!e?.src || !this.can('edit')) return;
    const n = Math.max(1, Math.min(e.pages ?? 1, exact ? d : (this.flips.get(id) ?? e.page ?? 1) + d));
    if (n === (this.flips.get(id) ?? e.page)) return;
    this.flips.set(id, n);
    this.emit('els');
    try {
      const ar = await this.ratio(e.src, n);
      if (this.flips.get(id) !== n) return;
      const c = this.els.get(id);
      if (c) this.act(() => patchEl(this.doc, id, { page: n, ar, h: normalize({ ...c, page: n, ar }).h }));
    } catch {
      this.toast(L('Nie udało się wczytać tej strony.', 'This page could not be loaded.'));
    }
    if (this.flips.get(id) === n) this.flips.delete(id);
    this.emit('els');
  }
  pageOf(e: El) {
    return this.flips.get(e.id) ?? e.page ?? 1;
  }
  ratio: (src: string, page: number) => Promise<number> = async () => 1.414;
  /** Lays pages out side by side, each as its own element to write around and connect. */
  async unfold(id: string, from: number, to: number) {
    const e = this.els.get(id);
    if (!e?.src || !this.can('edit')) return;
    const m = await import('./pdfdoc');
    const w = 420,
      gap = 40,
      list: El[] = [];
    const cols = Math.min(5, Math.ceil(Math.sqrt((to - from + 1) * 1.5)));
    let x = 0,
      y = 0,
      row = 0;
    this.toast(L('Rozkładam strony…', 'Laying out the pages…'));
    for (let n = from; n <= to; n++) {
      const p = this.make('pdf', {
        src: e.src,
        pages: e.pages,
        page: n,
        solo: true,
        ar: await m.pageRatio(e.src, n),
        w,
        text: e.text,
      });
      if ((n - from) % cols === 0 && n > from) {
        x = 0;
        y += row + gap;
        row = 0;
      }
      list.push({ ...p, x, y });
      x += w + gap;
      row = Math.max(row, p.h);
    }
    const u = union(list)!;
    this.insert([{ ...this.make('frame', { text: e.text }), x: -40, y: -40, w: u.w + 80, h: u.h + 80 }, ...list]);
    for (let n = from; n <= to; n++) await m.missingPage(e.src, n, this.leads() || m.added(e.src)).catch(() => {});
  }
  async image(file: Blob, at?: Pt) {
    if (!this.can('edit')) return;
    try {
      const bmp = await createImageBitmap(file);
      let blob: Blob = file;
      const M = 2400;
      const k = Math.min(1, M / Math.max(bmp.width, bmp.height));
      if (file.type !== 'image/gif' && (k < 1 || !['image/png', 'image/jpeg'].includes(file.type))) {
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k);
        c.height = Math.round(bmp.height * k);
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
        blob = await new Promise((r) =>
          c.toBlob((b) => r(b!), file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.88),
        );
      }
      const { src } = await api(`/boards/${this.id}/files`, { raw: blob });
      await leaveSmall(src, bmp).catch(() => {});
      const v = this.view();
      const s = Math.min(1, (v.w * 0.6) / bmp.width, (v.h * 0.6) / bmp.height, 900 / bmp.width);
      const w = Math.round(bmp.width * s),
        h = Math.round(bmp.height * s);
      const c = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
      this.add([this.make('image', { src, w, h, x: snap(c.x - w / 2), y: snap(c.y - h / 2) })]);
    } catch (e) {
      this.toast(
        (e as Error).name === 'InvalidStateError'
          ? L('Tego obrazu nie da się otworzyć.', 'This image cannot be opened.')
          : (e as Error).message,
      );
    }
  }
  /** Mind-map growth: a child to the right, or a sibling below. */
  branch(sibling: boolean) {
    const e = this.selected()[0];
    if (this.sel.size !== 1 || !['shape', 'sticky', 'text', 'card'].includes(e.t)) return;
    const up = this.order.find((l) => l.t === 'line' && l.to?.id === e.id && l.from?.id);
    const par = sibling && up ? this.els.get(up.from!.id!) : e;
    if (!par) return;
    const kids = this.order
      .filter((l) => l.t === 'line' && l.from?.id === par.id && l.to?.id)
      .map((l) => this.els.get(l.to!.id!))
      .filter((x): x is El => !!x && x.x > par.x);
    const like = kids[0] ?? par;
    const w = like.w,
      h = like.h;
    const x = kids.length ? kids[0].x : par.x + par.w + 80;
    let y = kids.length ? Math.max(...kids.map((k) => k.y + k.h)) + 18 : par.y + (par.h - h) / 2;
    while (this.all.some((o) => o.t !== 'line' && o.t !== 'frame' && overlaps(bounds(o, this.get), { x, y, w, h }, 8)))
      y += 20;
    const sample = up ?? this.order.find((l) => l.t === 'line' && l.from?.id === par.id);
    const n = this.make(par.t === 'text' ? 'shape' : par.t, {
      kind: like.kind === 'pill' && !kids.length ? 'round' : like.kind,
      color: par.color,
      stroke: par.stroke,
      sw: par.sw,
      w,
      h: par.t === 'shape' && !kids.length ? Math.min(h, 60) : h,
      x: snap(x),
      y: snap(y),
      text: '',
    });
    this.add([
      n,
      {
        ...this.make('line', {
          from: { id: par.id, side: 'right' },
          to: { id: n.id, side: 'left' },
          ls: sample?.ls ?? 'curve',
          a1: sample?.a1 ?? 'none',
          stroke: sample?.stroke ?? 'gray',
        }),
        z: n.z + 1,
      },
    ]);
    this.edit(n.id, undefined, true);
    const b = bounds(n, this.get);
    if (!contains(this.view(), b))
      this.setCam(
        b.x + b.w / 2 - this.size.w / 2 / this.cam.z,
        b.y + b.h / 2 - this.size.h / 2 / this.cam.z,
        this.cam.z,
      );
  }
  search(q: string): El[] {
    const s = q.trim().toLowerCase();
    if (!s) {
      this.found = [];
      this.emit('cam');
      return [];
    }
    const r = this.order.filter(
      (e) =>
        !this.masked(e) &&
        !this.covered(e) &&
        [
          e.text,
          e.desc,
          e.ext?.k,
          ...(e.t === 'custom' ? [inWords(e)] : []),
          ...(e.tags ?? []),
          ...(e.cells?.flat() ?? []),
        ].some((t) => t?.toLowerCase().includes(s)),
    );
    this.found = r.map((e) => e.id);
    this.emit('cam');
    return r;
  }
}

/** Ramer–Douglas–Peucker on a flat [x, y, x, y…] list. */
export function simplify(p: number[], eps: number): number[] {
  const n = p.length / 2;
  if (n < 3) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const st: [number, number][] = [[0, n - 1]];
  while (st.length) {
    const [a, b] = st.pop()!;
    let md = 0,
      mi = 0;
    const ax = p[a * 2],
      ay = p[a * 2 + 1],
      dx = p[b * 2] - ax,
      dy = p[b * 2 + 1] - ay,
      l = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const X = p[i * 2] - ax,
        Y2 = p[i * 2 + 1] - ay;
      const t = Math.max(0, Math.min(1, (X * dx + Y2 * dy) / (l * l)));
      const d = Math.hypot(X - dx * t, Y2 - dy * t);
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (md > eps) {
      keep[mi] = 1;
      st.push([a, mi], [mi, b]);
    }
  }
  const o: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]);
  return o;
}
