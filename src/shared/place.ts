// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { El } from './types';
import { bounds, center, inside, overlaps, union, type Box, type Get, gridSpot, finder } from './geometry';
import { tableLayout } from './draw';

/** Where people put a thing says what they mean by it. This file reads that: what lies on what, in which table cell, and which notes were put close together. */
export interface Place {
  on: El;
  left: number;
  top: number;
  row?: number;
  col?: number;
}

const area = (b: Box) => b.w * b.h;
/** Things people use as a background for notes: a picture, a PDF page, a table, a shape. */
export const isSurface = (e: El) => e.t === 'image' || e.t === 'pdf' || e.t === 'table' || e.t === 'shape';
/** Whether something is big enough to be a background for this. A note may fill a whole table cell, so a table carries anything smaller than itself. */
const carries = (s: El, sb: Box, b: Box) => area(sb) >= area(b) * (s.t === 'table' ? 1 : 1.8);
/** The box of one table cell on the board. Rows and columns count from 1; row 1 is the header. */
export function cellBox(t: El, row: number, col: number): Box | null {
  const L = tableLayout(t);
  if (row < 1 || col < 1 || row > L.rows.length || col > L.cols.length) return null;
  return {
    x: t.x + L.cols.slice(0, col - 1).reduce((a, b) => a + b, 0),
    y: t.y + L.rows.slice(0, row - 1).reduce((a, b) => a + b, 0),
    w: L.cols[col - 1],
    h: L.rows[row - 1],
  };
}
function cellAt(t: El, p: { x: number; y: number }, L = tableLayout(t)): { row: number; col: number } {
  let col = L.cols.length,
    row = L.rows.length,
    x = t.x,
    y = t.y;
  for (let i = 0; i < L.cols.length; i++) {
    x += L.cols[i];
    if (p.x <= x) {
      col = i + 1;
      break;
    }
  }
  for (let i = 0; i < L.rows.length; i++) {
    y += L.rows[i];
    if (p.y <= y) {
      row = i + 1;
      break;
    }
  }
  return { row, col };
}
const starts = (l: number[], from: number) => {
  let at = from;
  return l.map((v) => {
    const r = at;
    at += v;
    return r;
  });
};
/** Where things on a table go when the table changes, so that each stays in its own cell at the same distance from the corner of the cell. `row` and `col` say where an old row or column (from 0) went; -1 means it is gone, and its things are put beside the table. */
export function reseat(
  t: El,
  n: El,
  kids: El[],
  get: Get,
  row = (r: number) => r,
  col = (c: number) => c,
): { id: string; patch: Partial<El> }[] {
  const A = tableLayout(t),
    B = tableLayout(n);
  const ax = starts(A.cols, t.x),
    ay = starts(A.rows, t.y),
    bx = starts(B.cols, n.x),
    by = starts(B.rows, n.y);
  const out: { id: string; patch: Partial<El> }[] = [];
  for (const e of kids) {
    const at = cellAt(t, center(bounds(e, get)), A);
    const r = at.row - 1,
      c = at.col - 1,
      r2 = row(r),
      c2 = col(c);
    const X = c2 < 0 ? n.x + n.w + 20 : bx[Math.min(c2, bx.length - 1)],
      Y = r2 < 0 ? n.y + n.h + 20 : by[Math.min(r2, by.length - 1)];
    const dx = Math.round(X - ax[c]),
      dy = Math.round(Y - ay[r]);
    if (!dx && !dy) continue;
    const mv = (q?: El['from']) => (q && !q.id ? { ...q, x: (q.x ?? 0) + dx, y: (q.y ?? 0) + dy } : q);
    out.push({
      id: e.id,
      patch:
        e.t === 'line'
          ? { from: mv(e.from), to: mv(e.to), ...(e.way ? { way: e.way.map((v, i) => v + (i % 2 ? dy : dx)) } : {}) }
          : { x: e.x + dx, y: e.y + dy },
    });
  }
  return out;
}
/** How much room the things on a table take in each row and column, counted from the corner of the cell. 0 = nothing lies there. */
export function room(t: El, kids: El[], get: Get): { rows: number[]; cols: number[] } {
  const A = tableLayout(t);
  const ax = starts(A.cols, t.x),
    ay = starts(A.rows, t.y);
  const rows = A.rows.map(() => 0),
    cols = A.cols.map(() => 0);
  for (const e of kids) {
    if (e.t === 'line') continue;
    const b = bounds(e, get),
      at = cellAt(t, center(b), A);
    rows[at.row - 1] = Math.max(rows[at.row - 1], Math.round(b.y + b.h - ay[at.row - 1] + 8));
    cols[at.col - 1] = Math.max(cols[at.col - 1], Math.round(b.x + b.w - ax[at.col - 1] + 8));
  }
  return { rows, cols };
}
/** Row heights for a table that is to be this tall. The header keeps its height, the other rows share the change. */
export function rowsFor(t: El, height: number): number[] {
  const { rows } = tableLayout(t);
  const head = t.head !== false && rows.length > 1 ? rows[0] : 0;
  const body = rows.reduce((a, b) => a + b, 0) - head;
  const k = Math.max(0, height - head) / Math.max(1, body);
  return rows.map((v, i) => (head && i === 0 ? (t.rh?.[0] ?? 0) : Math.round(v * k)));
}
/** For every element that lies on a background: which one, and where on it (percent from its left and top edge). A sticker lies on whatever is under it. The smallest background wins. `only` asks about some elements instead of all. */
export function places(all: El[], get: Get, only: El[] = all): Map<string, Place> {
  const out = new Map<string, Place>();
  const ask = only.filter((e) => e.t !== 'frame' && e.t !== 'line');
  if (!ask.length) return out;
  // a sticker can lie on anything, everything else only on a background, and there are few of those
  const under = (l: El[]) => {
    const box = l.map((e) => bounds(e, get));
    return { l, box, find: finder(box) };
  };
  const ground = under(all.filter(isSurface)),
    any = ask.some((e) => e.t === 'stamp')
      ? under(all.filter((s) => s.t !== 'frame' && s.t !== 'line' && s.t !== 'draw' && s.t !== 'stamp'))
      : ground;
  const tables = new Map<El, ReturnType<typeof tableLayout>>();
  for (const e of ask) {
    const b = bounds(e, get),
      c = center(b),
      { l, box, find } = e.t === 'stamp' ? any : ground;
    let best = -1;
    for (const i of find.at(c)) {
      const s = l[i],
        sb = box[i];
      if (s.id === e.id || !inside(c, sb) || s.z > e.z) continue;
      if (e.t !== 'stamp' && !carries(s, sb, b)) continue;
      const d = best < 0 ? -1 : area(sb) - area(box[best]);
      if (d < 0 || (d === 0 && i < best)) best = i;
    }
    if (best < 0) continue;
    const on = l[best],
      sb = box[best];
    if (on.t === 'table' && !tables.has(on)) tables.set(on, tableLayout(on));
    out.set(e.id, {
      on,
      left: Math.round(((c.x - sb.x) / Math.max(1, sb.w)) * 100),
      top: Math.round(((c.y - sb.y) / Math.max(1, sb.h)) * 100),
      ...(on.t === 'table' ? cellAt(on, c, tables.get(on)) : {}),
    });
  }
  return out;
}
/** Notes people put close to each other, as groups. Only groups of two or more come back, each in the order given. */
export function together(items: El[], get: Get, gap = 34): El[][] {
  const l = items.filter((e) => e.t === 'sticky' || e.t === 'card' || e.t === 'custom' || e.t === 'shape');
  const b = l.map((e) => bounds(e, get));
  const p = l.map((_, i) => i);
  const find = (i: number): number => (p[i] === i ? i : (p[i] = find(p[i])));
  finder(b).pairs(gap, (i, j) => {
    if (overlaps(b[i], b[j], gap)) p[find(i)] = find(j);
  });
  const g = new Map<number, El[]>();
  l.forEach((e, i) => {
    const r = find(i);
    if (!g.has(r)) g.set(r, []);
    g.get(r)!.push(e);
  });
  return [...g.values()].filter((x) => x.length > 1);
}
/** Elements that would be covered by a new box, leaving out backgrounds the box lies on. */
export function covered(b: Box, all: El[], get: Get, skip: Set<string>): El[] {
  return all
    .filter((e) => e.t !== 'frame' && e.t !== 'line' && !skip.has(e.id))
    .filter((e) => {
      const eb = bounds(e, get);
      return overlaps(eb, b, -14) && !(isSurface(e) && carries(e, eb, b) && inside(center(b), eb));
    });
}
/** A free place for a w×h box inside an area: at the wanted centre if nothing is there, otherwise the nearest free spot around it; without a wanted centre, the first free spot reading from the top left. */
export function spotIn(
  w: number,
  h: number,
  a: Box,
  all: El[],
  get: Get,
  want?: { x: number; y: number },
): { x: number; y: number } {
  const taken = all
    .filter((e) => e.t !== 'frame' && e.t !== 'line')
    .map((e) => bounds(e, get))
    .filter((b) => !(area(b) >= w * h * 1.8 && inside(center(a), b)) && overlaps(b, a));
  const free = (x: number, y: number) => !taken.some((b) => overlaps(b, { x, y, w, h }, 8));
  const clampX = (x: number) => Math.round(Math.max(a.x + 4, Math.min(a.x + a.w - w - 4, x))),
    clampY = (y: number) => Math.round(Math.max(a.y + 4, Math.min(a.y + a.h - h - 4, y)));
  if (want) {
    const x0 = clampX(want.x - w / 2),
      y0 = clampY(want.y - h / 2);
    if (free(x0, y0)) return { x: x0, y: y0 };
    for (let r = 1; r <= 8; r++)
      for (const [dx, dy] of [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const x = clampX(x0 + dx * r * (w + 12)),
          y = clampY(y0 + dy * r * (h + 12));
        if (free(x, y)) return { x, y };
      }
    return { x: x0, y: y0 };
  }
  const step = Math.max(10, Math.round(Math.min(w, h) / 4));
  const s = gridSpot(w, h, taken, { x: a.x + 8, y: a.y + 8, w: a.w - 12, h: a.h - 12 }, step, 8);
  if (s) return { x: Math.round(s.x), y: Math.round(s.y) };
  return { x: clampX(a.x + a.w / 2 - w / 2), y: clampY(a.y + a.h / 2 - h / 2) };
}
/** A free place right next to an element: to the right, below, to the left, above, then further out. */
export function spotNear(w: number, h: number, t: El, all: El[], get: Get, within?: Box): { x: number; y: number } {
  const tb = bounds(t, get);
  const taken = all
    .filter((e) => e.t !== 'frame' && e.t !== 'line' && e.id !== t.id)
    .map((e) => bounds(e, get))
    .filter((b) => !(area(b) >= area(tb) * 1.8 && inside(center(tb), b)));
  // only what is within reach of the places tried below
  const reach = { x: 6 * (w + 20) + w, y: 6 * (h + 20) + h };
  const close = taken.filter((b) =>
    overlaps(b, { x: tb.x - reach.x, y: tb.y - reach.y, w: tb.w + 2 * reach.x, h: tb.h + 2 * reach.y }, 8),
  );
  const free = (x: number, y: number) =>
    !close.some((b) => overlaps(b, { x, y, w, h }, 8)) && !overlaps(tb, { x, y, w, h }, 8);
  // first try to stay on the same background or in the same frame as the neighbour
  for (const keep of within ? [true, false] : [false])
    for (let r = 1; r <= 6; r++)
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const x = Math.round(dx > 0 ? tb.x + tb.w + 20 + (r - 1) * (w + 20) : dx < 0 ? tb.x - r * (w + 20) : tb.x),
          y = Math.round(dy > 0 ? tb.y + tb.h + 20 + (r - 1) * (h + 20) : dy < 0 ? tb.y - r * (h + 20) : tb.y);
        if (
          free(x, y) &&
          (!keep ||
            (x >= within!.x && y >= within!.y && x + w <= within!.x + within!.w && y + h <= within!.y + within!.h))
        )
          return { x, y };
      }
  const u = union(taken.concat(tb))!;
  return { x: Math.round(tb.x), y: Math.round(u.y + u.h + 20) };
}
