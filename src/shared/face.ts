// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Which part of a board its picture in the list shows. */
import { type Box, type Get, bounds, overlaps, union } from './geometry';
import { type El, type Meta } from './types';

/** A picture shows at most this much, so notes look alike on every board: eight medium notes across and five down. A small board is not blown up beyond half of it. */
const NOTE = 180;
export const FACE = { w: 8 * NOTE, h: 5 * NOTE };
const LEAST = FACE.w / 2,
  PAD = 40,
  SHAPE = FACE.w / FACE.h;
const round = (b: Box): Box => ({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });
/** A box in the shape of the picture, with the given one in its middle. */
export const sheet = (b: Box, least = 0): Box => {
  const w = Math.max(b.w, b.h * SHAPE, least),
    h = w / SHAPE;
  return round({ x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h });
};
const wide = (b: Box): Box => ({ x: b.x - PAD, y: b.y - PAD, w: b.w + 2 * PAD, h: b.h + 2 * PAD });

/** The beginning of a board: from the element closest to its top left corner. */
export function start(els: El[], get: Get): Box | null {
  const some = els.filter((e) => e.t !== 'line');
  const l = (some.length ? some : els).map((e) => {
    const b = bounds(e, get);
    return e.t === 'frame' ? { ...b, y: b.y - 30, h: b.h + 30 } : b;
  });
  const u = union(l);
  if (!u) return null;
  const all = wide(u);
  if (all.w <= FACE.w && all.h <= FACE.h) return sheet(all, LEAST);
  const far = (b: Box) => b.x - u.x + b.y - u.y;
  const first = wide(l.reduce((a, b) => (far(b) < far(a) ? b : a)));
  // what begins a little higher or further left is not cut in half
  const near = { x: first.x - FACE.w / 4, y: first.y - FACE.h / 4 };
  const seen = l
    .map(wide)
    .filter((b) => b.x >= near.x && b.y >= near.y && b.x < first.x + FACE.w && b.y < first.y + FACE.h);
  const x = Math.min(...seen.map((b) => b.x)),
    y = Math.min(...seen.map((b) => b.y));
  return round({
    x: all.w <= FACE.w ? all.x + (all.w - FACE.w) / 2 : x,
    y: all.h <= FACE.h ? all.y + (all.h - FACE.h) / 2 : y,
    ...FACE,
  });
}
/** The chosen part; the beginning when nothing was chosen or nothing is left there; null for the whole board. */
export function faceOf(face: Meta['face'], els: El[], get: Get): Box | null {
  if (face === 'all') return null;
  return face && els.some((e) => overlaps(bounds(e, get), face)) ? face : start(els, get);
}
