// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { MAX_NAMES } from './wheel';
import {
  type Step,
  type Vote,
  type Wheel,
  type Change,
  type El,
  type End,
  type Meta,
  type Msg,
  type Op,
  type Rx,
  type Thread,
  DEFAULTS,
  NOTE_REACTIONS,
  SHAPES,
} from './types';
import { FIELD } from './custom';

/**
 * The live document is written by browsers and agents, so everything read from it is checked here first.
 * A wrong field is dropped, a wrong element is skipped. Nothing further on has to expect surprises.
 */
type Check = (v: any) => any;
export const MAX_TEXT = 50000;
const num =
  (lo: number, hi: number): Check =>
  (v) => {
    const n = typeof v === 'number' ? v : NaN;
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : undefined;
  };
const str =
  (max: number): Check =>
  (v) =>
    typeof v === 'string'
      ? v.length > max
        ? v.slice(0, max)
        : v
      : typeof v === 'number' && Number.isFinite(v)
        ? String(v)
        : undefined;
const any =
  (...l: string[]): Check =>
  (v) =>
    l.includes(v) ? v : undefined;
const yes: Check = (v) => (typeof v === 'boolean' ? v : undefined);
const list =
  (max: number, f: Check): Check =>
  (v) =>
    Array.isArray(v)
      ? v
          .slice(0, max)
          .map(f)
          .filter((x) => x !== undefined)
      : undefined;
export const obj = (v: any): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const FAR = 1e7,
  ID = /^(?!__)[\w:.-]{1,80}$/;
export const okId = (v: any): v is string => typeof v === 'string' && ID.test(v);
const id: Check = (v) => (okId(v) ? v : undefined);
const pos = num(-FAR, FAR),
  size = num(0, 1e6),
  short = str(200),
  color = str(40);
const count: Check = (v) => {
  const x = num(0, 1e6)(v);
  return x === undefined ? undefined : Math.floor(x);
};
const cap = any('none', 'arrow', 'triangle', 'dot', 'diamond', 'bar');
const end: Check = (v): End | undefined => {
  if (!obj(v)) return undefined;
  const r: End = {};
  if (okId(v.id)) r.id = v.id;
  const s = any('top', 'right', 'bottom', 'left')(v.side);
  if (s) r.side = s;
  const x = pos(v.x),
    y = pos(v.y);
  if (x !== undefined) r.x = x;
  if (y !== undefined) r.y = y;
  return r;
};
const link: Check = (v) =>
  typeof v === 'string' && v.length <= 2000 && /^(https?:\/\/|mailto:)/i.test(v) ? v : undefined;
const cell = str(5000);
/** Name of another system, and the name of a plugin's element. */
export const SOURCE = /^[a-z0-9][a-z0-9_.-]{0,39}$/,
  CUSTOM = /^[a-z0-9][a-z0-9-]{0,39}\.[a-z0-9][a-z0-9-]{0,39}$/;

const FIELDS: Record<string, Check> = {
  x: pos,
  y: pos,
  w: size,
  h: size,
  mh: size,
  z: num(-1e9, 1e9),
  r: num(-3600, 3600),
  sw: num(0, 200),
  fs: num(0, 1000),
  page: num(1, 5000),
  pages: num(1, 5000),
  ar: num(0.02, 50),
  ord: num(-1e9, 1e9),
  text: str(MAX_TEXT),
  desc: str(MAX_TEXT),
  who: short,
  due: str(40),
  by: short,
  uid: str(80),
  pv: str(80),
  g: str(80),
  color,
  stroke: color,
  tc: color,
  dash: any('solid', 'dashed', 'dotted'),
  font: any('sans', 'hand', 'mono'),
  align: any('left', 'center', 'right'),
  valign: any('top', 'middle', 'bottom'),
  kind: any(...SHAPES),
  ls: any('straight', 'elbow', 'curve'),
  a0: cap,
  a1: cap,
  status: any('todo', 'doing', 'done'),
  bold: yes,
  italic: yes,
  aw: yes,
  hl: yes,
  still: yes,
  solo: yes,
  got: yes,
  loose: yes,
  head: yes,
  hid: yes,
  skip: yes,
  agent: yes,
  lock: (v) => (v === true || v === 'owner' ? v : undefined),
  from: end,
  to: end,
  href: link,
  src: (v) => (typeof v === 'string' && /^\/f\/[\w-]{6,40}\/[\w.-]{8,90}$/.test(v) ? v : undefined),
  pts: (v) => {
    if (!Array.isArray(v)) return undefined;
    const r = v.slice(0, 40000).map((n) => pos(n) ?? 0);
    if (r.length % 2) r.pop();
    return r.length ? r : undefined;
  },
  way: (v) => {
    if (!Array.isArray(v)) return undefined;
    const r = v.slice(0, 80).map((n) => pos(n));
    return r.length > 1 && r.length % 2 === 0 && r.every((n) => n !== undefined) ? r : undefined;
  },
  tags: list(50, short),
  cells: (v) => {
    if (!Array.isArray(v)) return undefined;
    const rows = v
      .filter(Array.isArray)
      .slice(0, 500)
      .map((r: any[]) => r.slice(0, 60).map((c) => cell(c) ?? ''));
    const n = Math.max(1, ...rows.map((r) => r.length));
    return rows.length ? rows.map((r) => [...r, ...Array(n - r.length).fill('')]) : undefined;
  },
  cw: list(60, num(0, 1e5)),
  rh: list(500, num(0, 1e5)),
  ext: (v) =>
    obj(v) && typeof v.s === 'string' && SOURCE.test(v.s) && typeof v.k === 'string' && v.k.trim() && v.k.length <= 200
      ? { s: v.s, k: v.k }
      : undefined,
  ct: (v) => (typeof v === 'string' && CUSTOM.test(v) ? v : undefined),
  rx: (v) => {
    if (!Array.isArray(v)) return undefined;
    const seen = new Set<string>();
    const r = v.slice(0, 3000).flatMap((x: any): Rx[] => {
      if (
        !obj(x) ||
        !NOTE_REACTIONS.includes(x.e) ||
        typeof x.u !== 'string' ||
        !x.u ||
        x.u.length > 80 ||
        seen.has(x.e + x.u)
      )
        return [];
      seen.add(x.e + x.u);
      return [{ e: x.e, u: x.u, n: short(x.n) ?? '' }];
    });
    return r.length ? r : undefined;
  },
  act: (v) => {
    const at = obj(v) ? when(v.at) : undefined;
    return at !== undefined && okId(v.id) ? { id: v.id, at, by: short(v.by) ?? '' } : undefined;
  },
  ask: any('choice', 'words', 'scale'),
  st: any('on', 'done'),
  n: count,
  host: str(80),
  opts: (v) => (Array.isArray(v) ? v.slice(0, 8).map((x) => str(120)(x) ?? '') : undefined),
  ends: (v) => (Array.isArray(v) ? [str(40)(v[0]) ?? '', str(40)(v[1]) ?? ''] : undefined),
  right: (v) => {
    if (!Array.isArray(v)) return undefined;
    const r = [...new Set(v.slice(0, 8).filter((x) => Number.isInteger(x) && x >= 0 && x < 8))].sort((p, q) => p - q);
    return r.length ? r : undefined;
  },
  res: (v) => {
    if (!Array.isArray(v)) return undefined;
    if (v.every((x) => typeof x === 'number')) return v.slice(0, 8).map((x) => count(x) ?? 0);
    return v.slice(0, 60).flatMap((x): [string, number][] => {
      const w = Array.isArray(x) ? str(40)(x[0])?.trim() : undefined,
        c = Array.isArray(x) ? count(x[1]) : undefined;
      return w && c ? [[w, c]] : [];
    });
  },
};
/** A plugin's own field: a short value of a plain kind. What the field really allows is known only to the plugin; drawing copes with anything that gets through here. */
const own: Check = (v) =>
  typeof v === 'boolean'
    ? v
    : typeof v === 'number'
      ? num(-1e15, 1e15)(v)
      : typeof v === 'string'
        ? cell(v)
        : list(50, short)(v);
const checkOf = (k: string) => (Object.hasOwn(FIELDS, k) ? FIELDS[k] : FIELD.test(k) ? own : undefined);
/** Only known fields with sensible values. `null` survives, because in a patch it means "remove this field". */
export function cleanPatch(p: any): Partial<El> {
  const r: any = {};
  let own1 = 0;
  if (obj(p))
    for (const k of Object.keys(p)) {
      const f = checkOf(k);
      if (!f) continue;
      if (k.startsWith('d.') && ++own1 > 60) continue;
      if (p[k] === null || p[k] === undefined) r[k] = p[k];
      else {
        const v = f(p[k]);
        if (v !== undefined) r[k] = v;
      }
    }
  return r;
}
export function cleanEl(e: any, key?: string): El | null {
  const i = key ?? e?.id;
  if (!obj(e) || !okId(i) || typeof e.t !== 'string' || !Object.hasOwn(DEFAULTS, e.t)) return null;
  const r = cleanPatch(e) as any;
  for (const k in r) if (r[k] === null || r[k] === undefined) delete r[k];
  r.id = i;
  r.t = e.t;
  for (const k of ['x', 'y', 'w', 'h', 'z']) r[k] ??= 0;
  if (r.t === 'line') {
    if (!r.from && !r.to) return null;
    r.from ??= { x: r.x, y: r.y };
    r.to ??= { x: r.x, y: r.y };
  }
  if (r.t === 'custom' && !r.ct) return null;
  if (r.t === 'draw' && !r.pts) return null;
  if (r.t === 'table' && !r.cells) r.cells = [['']];
  if (r.t === 'pdf') {
    r.pages ??= 1;
    r.page = Math.min(r.page ?? 1, r.pages);
    r.ar ??= 1.414;
  }
  if (r.t === 'ask') {
    // a question never shows a result that does not belong to its state and its kind
    r.ask ??= 'choice';
    if (typeof r.text === 'string' && r.text.length > 300) r.text = r.text.slice(0, 300);
    if (r.ask === 'choice') r.opts ??= [];
    else delete r.opts;
    if (r.ask !== 'scale') delete r.ends;
    const many = (n: number) =>
      Array.from({ length: n }, (_, k) => (Array.isArray(r.res) && typeof r.res[k] === 'number' ? r.res[k] : 0));
    if (!r.st) {
      delete r.n;
      delete r.host;
    }
    if (r.st) r.n ??= 0;
    if (r.st !== 'done') {
      delete r.res;
      delete r.right;
    } else if (r.ask === 'words') {
      r.res = Array.isArray(r.res) ? r.res.filter((x: unknown) => Array.isArray(x)) : [];
      delete r.right;
    } else {
      r.res = many(r.ask === 'scale' ? 5 : r.opts.length);
      r.right = r.ask === 'choice' ? r.right?.filter((k: number) => k < r.opts.length) : undefined;
      if (!r.right?.length) delete r.right;
    }
  } else for (const k of ['ask', 'opts', 'ends', 'st', 'n', 'res', 'right', 'host']) delete r[k]; // only a question has these
  return r as El;
}
export function cleanOps(l: any): Op[] {
  return !Array.isArray(l)
    ? []
    : l.slice(0, 20000).flatMap((o: any): Op[] => {
        if (!obj(o)) return [];
        if (o.op === 'add') {
          const el = cleanEl(o.el);
          return el ? [{ op: 'add', el }] : [];
        }
        if (!okId(o.id)) return [];
        return o.op === 'delete'
          ? [{ op: 'delete', id: o.id }]
          : o.op === 'update'
            ? [{ op: 'update', id: o.id, patch: cleanPatch(o.patch) }]
            : [];
      });
}

const when: Check = num(0, 1e14);
export function cleanChange(c: any, key: string): Change | null {
  if (!obj(c)) return null;
  const status = any('pending', 'applied', 'accepted', 'rejected', 'undone')(c.status);
  const ops = cleanOps(c.ops);
  if (!status || !ops.length) return null;
  return {
    id: key,
    by: short(c.by) || '?',
    at: when(c.at) ?? 0,
    note: str(1000)(c.note),
    ops,
    inv: c.inv ? cleanOps(c.inv) : undefined,
    status,
  };
}
const cleanMsg = (m: any): Msg[] => {
  if (!obj(m) || !okId(m.id)) return [];
  const text = str(8000)(m.text);
  return text === undefined
    ? []
    : [
        {
          id: m.id,
          by: short(m.by) || '?',
          uid: str(80)(m.uid) ?? '',
          at: when(m.at) ?? 0,
          text,
          agent: m.agent === true || undefined,
          edited: m.edited === true || undefined,
        },
      ];
};
export function cleanThread(t: any, key: string): Thread | null {
  if (!obj(t) || !Array.isArray(t.msgs)) return null;
  const msgs = t.msgs.slice(0, 5000).flatMap(cleanMsg);
  const el = id(t.el),
    part = (v: any) => (el && typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(2, v)) : undefined),
    dx = part(t.dx),
    dy = part(t.dy);
  return msgs.length
    ? {
        id: key,
        x: pos(t.x) ?? 0,
        y: pos(t.y) ?? 0,
        el,
        ...(dx !== undefined && dy !== undefined ? { dx, dy } : {}),
        done: t.done === true || undefined,
        msgs,
      }
    : null;
}
function cleanVote(v: any): Vote | undefined {
  if (!obj(v) || !okId(v.id)) return undefined;
  const n = num(0, 1e6);
  const only = list(5000, id)(v.only);
  const r: Vote = {
    id: v.id,
    on: v.on === true,
    per: num(1, 50)(v.per) ?? 3,
    by: short(v.by) ?? '',
    host: str(80)(v.host) as string | undefined,
    notes: v.notes === true || undefined,
    at: when(v.at) ?? 0,
    title: short(v.title) || undefined,
    max: num(1, 50)(v.max),
    only: only?.length ? only : undefined,
    frame: id(v.frame),
    voters: n(v.voters),
    cast: n(v.cast),
  };
  if (obj(v.results))
    r.results = Object.fromEntries(
      Object.entries(v.results)
        .filter(([k, x]) => okId(k) && n(x) !== undefined)
        .slice(0, 5000),
    ) as Record<string, number>;
  return r;
}
function cleanWheel(w: any): Wheel | undefined {
  if (!obj(w) || !Array.isArray(w.names)) return undefined;
  const who = (l: any) =>
    Array.isArray(l)
      ? l.slice(0, MAX_NAMES).flatMap((x: any) => (typeof x === 'string' && x.trim() ? [x.trim().slice(0, 60)] : []))
      : [];
  const deg = num(0, 1e5);
  const names = who(w.names),
    out = who(w.out),
    s = w.spin;
  const r: Wheel = {
    on: w.on === true || undefined,
    names,
    out: out.length ? out : undefined,
    drop: w.drop === true || undefined,
    rest: deg(w.rest),
  };
  if (
    obj(s) &&
    okId(s.id) &&
    when(s.at) !== undefined &&
    deg(s.from) !== undefined &&
    deg(s.to) !== undefined &&
    Number.isInteger(s.win) &&
    s.win >= 0 &&
    s.win < names.length &&
    names[s.win] === s.name
  )
    r.spin = {
      id: s.id,
      at: when(s.at),
      from: deg(s.from),
      to: deg(s.to),
      win: s.win,
      name: s.name,
      by: short(s.by) ?? '',
    };
  return r;
}
/** How many finished votes a board remembers. */
export const MAX_ROUNDS = 40;
export function cleanMeta(m: any): Meta {
  const r: Meta = { title: str(200)(m?.title) ?? '' };
  if (!obj(m)) return r;
  const bg = any('dots', 'grid', 'none')(m.bg);
  if (bg) r.bg = bg;
  if (m.face === 'all') r.face = 'all';
  else if (obj(m.face)) {
    const { x, y, w, h } = m.face;
    if (
      [x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e7) &&
      w >= 100 &&
      h >= 100
    )
      r.face = { x, y, w, h };
  }
  const vote = cleanVote(m.vote);
  if (vote) r.vote = vote;
  if (Array.isArray(m.votes)) {
    const l = m.votes
      .slice(-MAX_ROUNDS)
      .flatMap((v: any) => cleanVote(v) ?? [])
      .filter((v: Vote) => !v.on);
    if (l.length) r.votes = l;
  }
  if (Array.isArray(m.hands)) {
    const seen = new Set<string>();
    const l = m.hands.slice(0, 500).flatMap((h: any) => {
      const at = obj(h) ? when(h.at) : undefined;
      if (at === undefined || typeof h.u !== 'string' || !h.u || h.u.length > 80 || seen.has(h.u)) return [];
      seen.add(h.u);
      return [{ u: h.u as string, n: short(h.n) || '?', at: at as number }];
    });
    if (l.length) r.hands = l;
  }
  if (obj(m.show) && okId(m.show.id) && when(m.show.at) !== undefined) {
    const how = any('board', 'window')(m.show.how);
    if (how) r.show = { id: m.show.id, how, at: when(m.show.at), by: short(m.show.by) ?? '' };
  }
  if (obj(m.timer) && when(m.timer.end) !== undefined)
    r.timer = {
      end: when(m.timer.end),
      dur: when(m.timer.dur) ?? 0,
      left: when(m.timer.left),
      by: short(m.timer.by) ?? '',
    };
  if (obj(m.priv) && okId(m.priv.id))
    r.priv = { id: m.priv.id, by: short(m.priv.by) ?? '', host: str(80)(m.priv.host) as string | undefined };
  if (obj(m.plan) && Array.isArray(m.plan.steps)) {
    const steps: Step[] = m.plan.steps.slice(0, 40).flatMap((s: any): Step[] =>
      obj(s) && okId(s.id)
        ? [
            {
              id: s.id,
              title: short(s.title) ?? '',
              min: num(0, 600)(s.min) ?? 0,
              act: any('talk', 'write', 'group', 'vote')(s.act) ?? 'talk',
              frame: id(s.frame),
              per: num(1, 50)(s.per),
            },
          ]
        : [],
    );
    const at = m.plan.at;
    const on = m.plan.on === true && typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < steps.length;
    r.plan = { steps, on: on || undefined, at: on ? at : undefined };
    const host = on ? (str(80)(m.plan.host) as string | undefined) : undefined;
    if (host) r.plan.host = host;
  }
  const wheel = cleanWheel(m.wheel);
  if (wheel) r.wheel = wheel;
  return r;
}
/** What people send about themselves: cursor, selection, what they type in. Anybody with a link can send this. */
export function cleanPeer(s: any) {
  if (!obj(s)) return null;
  const name = str(80)(s.name);
  if (!name) return null;
  const pt = (p: any) => {
    const x = pos(p?.x),
      y = pos(p?.y);
    return x === undefined || y === undefined ? undefined : { x, y };
  };
  const v = pt(s.view),
    w = size(s.view?.w),
    h = size(s.view?.h);
  return {
    name,
    color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#75837E',
    uid: str(80)(s.uid) as string | undefined,
    agent: s.agent === true || undefined,
    cursor: pt(s.cursor),
    rx:
      obj(s.rx) && typeof s.rx.e === 'string' && s.rx.e.length > 0 && s.rx.e.length <= 16 && when(s.rx.at) !== undefined
        ? { e: s.rx.e as string, at: s.rx.at as number }
        : undefined,
    laser: pt(s.laser),
    view: v && w && h ? { ...v, w, h } : undefined,
    sel: list(500, id)(s.sel) as string[] | undefined,
    doing: short(s.doing) as string | undefined,
    call: when(s.call) as number | undefined,
    lead: num(0, 1e14)(s.lead) as number | undefined,
    pres: id(s.pres) as string | undefined,
    ed:
      obj(s.ed) && okId(s.ed.id) && when(s.ed.at) !== undefined
        ? { id: s.ed.id as string, since: (when(s.ed.since) ?? 0) as number, at: s.ed.at as number }
        : undefined,
    mv: list(300, id)(s.mv) as string[] | undefined,
  };
}
/** A cursor and a drag in progress. `d`: everything named in `mv` of the same person is moved by this much. `p`: what else a gesture changes, by element. */
export interface Live {
  x?: number;
  y?: number;
  d?: [number, number];
  p?: Record<string, Partial<El>>;
}
const MOVES = new Set(['x', 'y', 'w', 'h', 'mh', 'z', 'r', 'sw', 'fs', 'aw', 'from', 'to', 'way', 'pts', 'cw', 'rh']);
/** What people show of a gesture before it is in the document: where things are and how big, for at most 60 elements. Never what they say, so nothing covered or private gets out this way. */
export function cleanLive(o: any): Live {
  const r: Live = {};
  if (!obj(o)) return r;
  const x = pos(o.x),
    y = pos(o.y);
  if (x !== undefined && y !== undefined) {
    r.x = Math.round(x);
    r.y = Math.round(y);
  }
  if (Array.isArray(o.d)) {
    const dx = pos(o.d[0]),
      dy = pos(o.d[1]);
    if (dx !== undefined && dy !== undefined) r.d = [Math.round(dx), Math.round(dy)];
  }
  if (obj(o.p)) {
    const p: Record<string, Partial<El>> = {};
    let n = 0;
    for (const k of Object.keys(o.p)) {
      if (!okId(k) || ++n > 60) continue;
      const q = cleanPatch(o.p[k]) as any;
      for (const f of Object.keys(q)) if (!MOVES.has(f)) delete q[f];
      p[k] = q;
    }
    if (n) r.p = p;
  }
  return r;
}
