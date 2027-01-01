// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Thread, El, End, Side } from './types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}
export type Get = (id: string) => El | undefined;

export const rad = (d = 0) => (d * Math.PI) / 180;
export const rot = (p: Pt, c: Pt, deg = 0): Pt => {
  if (!deg) return p;
  const a = rad(deg),
    s = Math.sin(a),
    k = Math.cos(a),
    dx = p.x - c.x,
    dy = p.y - c.y;
  return { x: c.x + dx * k - dy * s, y: c.y + dx * s + dy * k };
};
export const center = (b: Box): Pt => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const overlaps = (a: Box, b: Box, pad = 0) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
/** How many comparisons one search for a place may take: a huge, crowded frame must not keep the server busy. */
const LOOKS = 200e3;
/** The first place for a w×h box on a grid inside `a`, row by row, at least `pad` away from what is there; nothing when it is full or the search got too long. A place that is taken is passed in one step, and so is a full row. */
export function gridSpot(w: number, h: number, taken: Box[], a: Box, step: number, pad: number): Pt | null {
  const close = taken.filter((b) => overlaps(b, a, pad));
  let left = LOOKS;
  for (let y = a.y; y + h <= a.y + a.h && left > 0;) {
    let below = Infinity;
    for (let x = a.x; x + w <= a.x + a.w && left > 0;) {
      const hit = close.find((b) => (left--, overlaps(b, { x, y, w, h }, pad)));
      if (!hit) return { x, y };
      below = Math.min(below, hit.y + hit.h + pad);
      x = Math.max(x + step, a.x + Math.ceil((hit.x + hit.w + pad - a.x) / step) * step);
    }
    if (below === Infinity) return null;
    y = Math.max(y + step, a.y + Math.ceil((below - a.y) / step) * step);
  }
  return null;
}
export const inside = (p: Pt, b: Box, pad = 0) =>
  p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
export const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;
export function union(bs: Box[]): Box | null {
  if (!bs.length) return null;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const b of bs) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const DIR: Record<Side, Pt> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
export function sidePoint(e: El, s: Side): Pt {
  const c = center(e);
  const p =
    s === 'top'
      ? { x: c.x, y: e.y }
      : s === 'bottom'
        ? { x: c.x, y: e.y + e.h }
        : s === 'left'
          ? { x: e.x, y: c.y }
          : { x: e.x + e.w, y: c.y };
  return rot(p, c, e.r);
}
function sideDir(e: El, s: Side): Pt {
  const d = rot(DIR[s], { x: 0, y: 0 }, e.r);
  return Math.abs(d.x) >= Math.abs(d.y) ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) };
}

interface Anchor {
  p: Pt;
  d: Pt;
  box?: Box;
}
/** Picks the pair of sides that gives the shortest sensible connection. */
function anchors(from: End, to: End, get: Get): [Anchor, Anchor] {
  const A = from.id ? get(from.id) : undefined,
    B = to.id ? get(to.id) : undefined;
  const cand = (e: El | undefined, end: End): Anchor[] => {
    if (!e || e.t === 'line') return [{ p: { x: end.x ?? 0, y: end.y ?? 0 }, d: { x: 0, y: 0 } }];
    return (end.side ? [end.side] : SIDES).map((s) => ({ p: sidePoint(e, s), d: sideDir(e, s), box: e }));
  };
  let best: [Anchor, Anchor] | null = null,
    bc = Infinity;
  for (const a of cand(A, from))
    for (const b of cand(B, to)) {
      const dx = b.p.x - a.p.x,
        dy = b.p.y - a.p.y;
      const dist = Math.abs(dx) + Math.abs(dy);
      let c = dist;
      const da = a.d.x * dx + a.d.y * dy,
        db = -(b.d.x * dx + b.d.y * dy);
      if ((a.d.x || a.d.y) && da <= 0) c += 260 + dist * 0.6;
      if ((b.d.x || b.d.y) && db <= 0) c += 260 + dist * 0.6;
      if ((a.d.x || a.d.y) && (b.d.x || b.d.y) && a.d.x === -b.d.x && a.d.y === -b.d.y) c -= Math.min(40, dist * 0.2);
      if (c < bc) {
        bc = c;
        best = [a, b];
      }
    }
  const [a, b] = best!;
  const free = (q: Anchor, o: Anchor) => {
    if (q.d.x || q.d.y) return;
    const dx = o.p.x - q.p.x,
      dy = o.p.y - q.p.y;
    q.d = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
  };
  free(a, b);
  free(b, a);
  return [a, b];
}

function segHits(p: Pt, q: Pt, b?: Box): boolean {
  if (!b) return false;
  const x0 = Math.min(p.x, q.x),
    x1 = Math.max(p.x, q.x),
    y0 = Math.min(p.y, q.y),
    y1 = Math.max(p.y, q.y);
  return x0 < b.x + b.w - 1 && x1 > b.x + 1 && y0 < b.y + b.h - 1 && y1 > b.y + 1;
}

/** `c`: for curves, the two control points of every stretch between `pts`. `mids`: the middle of every stretch between the ends and the points people have set. */
export interface Route {
  pts: Pt[];
  c?: [Pt, Pt][];
  mid: Pt;
  mids: Pt[];
  a0: number;
  a1: number;
}
const gapOf = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const between = (a: Pt, b: Pt, t = 0.5): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** The point halfway along a broken line. */
function halfway(pts: Pt[]): Pt {
  let half = 0;
  for (let i = 1; i < pts.length; i++) half += gapOf(pts[i - 1], pts[i]) / 2;
  for (let i = 1; i < pts.length; i++) {
    const l = gapOf(pts[i - 1], pts[i]);
    if (half <= l) return between(pts[i - 1], pts[i], l ? half / l : 0);
    half -= l;
  }
  return pts[0];
}
/** Without repeated points and without points in the middle of a straight stretch. */
function tidy(list: Pt[]): Pt[] {
  const pts: Pt[] = [];
  for (const p of list) {
    const l = pts[pts.length - 1],
      k = pts[pts.length - 2];
    if (l && Math.abs(l.x - p.x) < 0.5 && Math.abs(l.y - p.y) < 0.5) continue;
    if (
      k &&
      l &&
      ((Math.abs(k.x - l.x) < 0.5 && Math.abs(l.x - p.x) < 0.5 && (l.y - k.y) * (p.y - l.y) >= 0) ||
        (Math.abs(k.y - l.y) < 0.5 && Math.abs(l.y - p.y) < 0.5 && (l.x - k.x) * (p.x - l.x) >= 0))
    )
      pts.pop();
    pts.push(p);
  }
  if (pts.length < 2) pts.push(list[list.length - 1]);
  return pts;
}
const bez = (a: Pt, c: Pt, d: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  const f = (k: 'x' | 'y') => u * u * u * a[k] + 3 * u * u * t * c[k] + 3 * u * t * t * d[k] + t * t * t * b[k];
  return { x: f('x'), y: f('y') };
};
/** The route as a chain of short straight pieces, for finding what was clicked. */
export function trace(r: Route): Pt[] {
  if (!r.c) return r.pts;
  const out = [r.pts[0]];
  r.c.forEach(([c, d], i) => {
    for (let k = 1; k <= 20; k++) out.push(bez(r.pts[i], c, d, r.pts[i + 1], k / 20));
  });
  return out;
}
/** A line that has to pass through points people have set. */
function through(e: El, get: Get): Route {
  const w = e.way!;
  const W: Pt[] = [];
  for (let i = 0; i + 1 < w.length; i += 2) W.push({ x: w[i], y: w[i + 1] });
  const a = anchors(e.from ?? {}, W[0], get)[0],
    b = anchors(W[W.length - 1], e.to ?? {}, get)[1];
  const K = [a.p, ...W, b.p];
  const n = K.length - 1;
  const ang = (p: Pt, q: Pt) => Math.atan2(q.y - p.y, q.x - p.x);
  const label = (mids: Pt[]) => (n % 2 ? mids[(n - 1) / 2] : K[n / 2]);
  if (e.ls === 'straight') {
    const mids = K.slice(1).map((q, i) => between(K[i], q));
    return { pts: K, mids, mid: label(mids), a0: ang(K[1], K[0]), a1: ang(K[n - 1], K[n]) };
  }
  if (e.ls === 'curve') {
    // at every point the curve runs parallel to the line between its neighbours, so it stays smooth
    const dir = (p: Pt, q: Pt): Pt => {
      const l = gapOf(p, q);
      return l ? { x: (q.x - p.x) / l, y: (q.y - p.y) / l } : { x: 0, y: 0 };
    };
    const T = K.map((p, i) =>
      i === 0
        ? a.box
          ? a.d
          : dir(p, K[1])
        : i === n
          ? b.box
            ? { x: -b.d.x, y: -b.d.y }
            : dir(K[n - 1], p)
          : dir(K[i - 1], K[i + 1]),
    );
    const c = K.slice(1).map((q, i): [Pt, Pt] => {
      const p = K[i],
        k = gapOf(p, q) * 0.36;
      return [
        { x: p.x + T[i].x * k, y: p.y + T[i].y * k },
        { x: q.x - T[i + 1].x * k, y: q.y - T[i + 1].y * k },
      ];
    });
    const mids = c.map(([p, q], i) => bez(K[i], p, q, K[i + 1], 0.5));
    return { pts: K, c, mids, mid: label(mids), a0: ang(c[0][0], K[0]), a1: ang(c[n - 1][1], K[n]) };
  }
  let flat = a.d.x !== 0;
  const all = [K[0]];
  const mids: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const p = K[i - 1],
      q = K[i];
    const m = flat ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
    mids.push(halfway([p, m, q]));
    all.push(m, q);
    if (gapOf(m, q) > 0.5) flat = !flat;
  }
  const pts = tidy(all);
  return { pts, mids, mid: label(mids), a0: ang(pts[1], pts[0]), a1: ang(pts[pts.length - 2], pts[pts.length - 1]) };
}
export function route(e: El, get: Get): Route {
  if (e.way && e.way.length > 1) return through(e, get);
  const [a, b] = anchors(e.from ?? {}, e.to ?? {}, get);
  const ang = (p: Pt, q: Pt) => Math.atan2(q.y - p.y, q.x - p.x);
  if (e.ls === 'straight') {
    const mid = between(a.p, b.p);
    return { pts: [a.p, b.p], mid, mids: [mid], a0: ang(b.p, a.p), a1: ang(a.p, b.p) };
  }
  const dist = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y);
  if (e.ls === 'curve') {
    const k = Math.max(30, Math.min(220, dist * 0.45));
    const c1 = { x: a.p.x + a.d.x * k, y: a.p.y + a.d.y * k },
      c2 = { x: b.p.x + b.d.x * k, y: b.p.y + b.d.y * k };
    const m = (f: 'x' | 'y') => (a.p[f] + 3 * c1[f] + 3 * c2[f] + b.p[f]) / 8;
    const mid = { x: m('x'), y: m('y') };
    return { pts: [a.p, b.p], c: [[c1, c2]], mid, mids: [mid], a0: ang(c1, a.p), a1: ang(c2, b.p) };
  }
  // orthogonal route: short stubs out of both sides, then the cheapest of a few bends
  const gap = Math.max(10, Math.min(24, dist / 3));
  const A = { x: a.p.x + a.d.x * gap, y: a.p.y + a.d.y * gap },
    B = { x: b.p.x + b.d.x * gap, y: b.p.y + b.d.y * gap };
  const mx = (A.x + B.x) / 2,
    my = (A.y + B.y) / 2;
  const cands: Pt[][] = [
    [{ x: B.x, y: A.y }],
    [{ x: A.x, y: B.y }],
    [
      { x: mx, y: A.y },
      { x: mx, y: B.y },
    ],
    [
      { x: A.x, y: my },
      { x: B.x, y: my },
    ],
  ];
  const bx = [a.box, b.box].filter(Boolean) as Box[];
  if (bx.length) {
    const u = union(bx)!;
    for (const y of [u.y - gap, u.y + u.h + gap])
      cands.push([
        { x: A.x, y },
        { x: B.x, y },
      ]);
    for (const x of [u.x - gap, u.x + u.w + gap])
      cands.push([
        { x, y: A.y },
        { x, y: B.y },
      ]);
  }
  let best: Pt[] = [],
    bc = Infinity;
  for (const c of cands) {
    const pts = [a.p, A, ...c, B, b.p];
    let cost = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1],
        q = pts[i];
      cost += Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
      if (i > 1 && i < pts.length - 1) {
        if (segHits(p, q, a.box)) cost += 900;
        if (segHits(p, q, b.box)) cost += 900;
      }
      if (i > 1) {
        const o = pts[i - 2];
        const v1 = { x: Math.sign(p.x - o.x), y: Math.sign(p.y - o.y) },
          v2 = { x: Math.sign(q.x - p.x), y: Math.sign(q.y - p.y) };
        if (v1.x * v2.x + v1.y * v2.y < 0) cost += 600;
        else if ((v1.x !== v2.x || v1.y !== v2.y) && (v2.x || v2.y) && (v1.x || v1.y)) cost += 14;
      }
    }
    if (cost < bc) {
      bc = cost;
      best = pts;
    }
  }
  const pts = tidy(best);
  const mid = halfway(pts);
  return { pts, mid, mids: [mid], a0: ang(pts[1], pts[0]), a1: ang(pts[pts.length - 2], pts[pts.length - 1]) };
}

export function bounds(e: El, get: Get): Box {
  if (e.t === 'line') {
    const r = route(e, get);
    const pts = r.c ? [...r.pts, ...r.c.flat()] : r.pts;
    const u = union(pts.map((p) => ({ ...p, w: 0, h: 0 })))!;
    return u;
  }
  if (!e.r) return { x: e.x, y: e.y, w: e.w, h: e.h };
  const c = center(e);
  return union(
    [
      [e.x, e.y],
      [e.x + e.w, e.y],
      [e.x + e.w, e.y + e.h],
      [e.x, e.y + e.h],
    ].map(([x, y]) => ({ ...rot({ x, y }, c, e.r), w: 0, h: 0 })),
  )!;
}

export const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
/** Where a comment sits on the board. Old comments without a place of their own sit in the top right corner of their element. */
export function pinAt(t: Thread, get: Get): Pt {
  const e = t.el ? get(t.el) : undefined;
  if (!e) return { x: t.x, y: t.y };
  const b = bounds(e, get);
  return { x: b.x + b.w * (t.dx ?? 1), y: b.y + b.h * (t.dy ?? 0) };
}
/** The fields that pin a comment to an element, or leave it on its own. */
export function pinTo(p: Pt, e: El | undefined, get: Get): Pick<Thread, 'x' | 'y' | 'el' | 'dx' | 'dy'> {
  const at = { x: Math.round(p.x), y: Math.round(p.y) };
  if (!e) return { ...at, el: undefined, dx: undefined, dy: undefined };
  const b = bounds(e, get);
  const part = (v: number, w: number) => (w > 0 ? Math.max(-1, Math.min(2, Math.round((v / w) * 1e4) / 1e4)) : 0);
  return { ...at, el: e.id, dx: part(p.x - b.x, b.w), dy: part(p.y - b.y, b.h) };
}
export function hit(e: El, p: Pt, tol: number, get: Get): boolean {
  if (e.t === 'line') {
    const r = route(e, get);
    const pts = trace(r);
    for (let i = 1; i < pts.length; i++) if (segDist(p, pts[i - 1], pts[i]) <= tol + (e.sw ?? 2) / 2) return true;
    if (e.text && Math.abs(p.x - r.mid.x) < 40 && Math.abs(p.y - r.mid.y) < 12) return true;
    return false;
  }
  const q = e.r ? rot(p, center(e), -e.r) : p;
  if (!inside(q, e, tol)) return false;
  if (e.hid) return true;
  if (e.t === 'draw') {
    const P = e.pts ?? [];
    const lx = q.x - e.x,
      ly = q.y - e.y;
    const th = tol + (e.sw ?? 4) / 2;
    if (P.length === 2) return Math.hypot(lx - P[0], ly - P[1]) <= th + 2;
    for (let i = 2; i < P.length; i += 2)
      if (segDist({ x: lx, y: ly }, { x: P[i - 2], y: P[i - 1] }, { x: P[i], y: P[i + 1] }) <= th) return true;
    return false;
  }
  if (e.t === 'frame') {
    // frames react on the title strip and the border only, so their inside stays a canvas
    return (
      (q.y <= e.y + tol && q.y >= e.y - 30) || Math.min(q.x - e.x, e.x + e.w - q.x, q.y - e.y, e.y + e.h - q.y) <= tol
    );
  }
  if (e.t === 'shape' && (e.kind === 'diamond' || e.kind === 'ellipse')) {
    const nx = Math.abs(q.x - e.x - e.w / 2) / (e.w / 2 + tol),
      ny = Math.abs(q.y - e.y - e.h / 2) / (e.h / 2 + tol);
    return e.kind === 'diamond' ? nx + ny <= 1 : nx * nx + ny * ny <= 1;
  }
  return true;
}
export const frameHeader = (e: El, zoom: number): Box => ({
  x: e.x,
  y: e.y - 30 / zoom,
  w: Math.min(e.w, 400 / zoom),
  h: 30 / zoom,
});
/** Finds boxes by where they are, so that asking about one place does not mean looking at every element of the board. `at` gives the numbers of the boxes that may lie at a point, `pairs` calls back for every two boxes that may touch when each is made bigger by `gap` (a pair can come more than once). Both can name a few too many, never too few. */
export function finder(boxes: Box[]) {
  const all = union(boxes) ?? { x: 0, y: 0, w: 0, h: 0 };
  const side = Math.max(20, Math.sqrt((Math.max(1, all.w) * Math.max(1, all.h)) / Math.max(1, boxes.length)));
  const row = Math.ceil(all.w / side) + 3;
  const col = (x: number) => Math.floor((x - all.x) / side) + 1,
    key = (cx: number, cy: number) => cy * row + cx;
  const cells = new Map<number, number[]>(),
    wide: number[] = [],
    none: number[] = [];
  const span = (b: Box, gap = 0) => [
    col(b.x - gap),
    Math.floor((b.y - gap - all.y) / side) + 1,
    col(b.x + b.w + gap),
    Math.floor((b.y + b.h + gap - all.y) / side) + 1,
  ];
  const isWide = (b: Box) => {
    const [x0, y0, x1, y1] = span(b);
    return (x1 - x0 + 1) * (y1 - y0 + 1) > 64;
  };
  boxes.forEach((b, i) => {
    if (isWide(b)) return void wide.push(i);
    const [x0, y0, x1, y1] = span(b);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const l = cells.get(key(x, y));
        if (l) l.push(i);
        else cells.set(key(x, y), [i]);
      }
  });
  return {
    at: (p: Pt): number[] => {
      if (p.x < all.x || p.y < all.y || p.x > all.x + all.w || p.y > all.y + all.h) return none;
      const l = cells.get(key(col(p.x), Math.floor((p.y - all.y) / side) + 1)) ?? none;
      return wide.length ? l.concat(wide) : l;
    },
    pairs: (gap: number, f: (i: number, j: number) => void) => {
      boxes.forEach((b, i) => {
        for (const j of wide) if (j !== i) f(i, j);
        if (isWide(b)) return;
        const [x0, y0, x1, y1] = span(b, gap);
        for (let y = y0; y <= y1; y++)
          for (let x = Math.max(0, x0); x <= Math.min(row - 1, x1); x++)
            for (const j of cells.get(key(x, y)) ?? none) if (j > i) f(i, j);
      });
    },
  };
}
