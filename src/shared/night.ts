// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The board in the dark. Only the picture on somebody's screen changes, never what is stored: everybody else, exports and agents still get the real colours.
 *  Light and dark swap places and the hue stays, so whatever could be read before can still be read. Colourful notes, pictures and pages keep their colours. */
import type { El } from './types';
import { fillHex } from './types';
import { bounds, center, rot, type Get, type Pt } from './geometry';
import type { Prim } from './draw';
import { linkLayout } from './link';

/** Colour of the bare board: by day, and by night when nobody has picked another one. */
export const DAY = '#F4F7F5',
  NIGHT = '#131917';

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Lightness 0–1, strength of the colour, hue: the OKLCH colour space, where equal steps look equal. */
export function toLch(h: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
export function fromLch(L: number, C: number, H: number): string {
  for (let c = C; ; c = c < 0.004 ? 0 : c * 0.92) {
    const a = c * Math.cos(H),
      b = c * Math.sin(H);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c && v.some((x) => x < -0.002 || x > 1.002)) continue;
    return (
      '#' +
      v
        .map((x) =>
          Math.round(255 * Math.max(0, Math.min(1, gam(Math.max(0, x)))))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  }
}
const full = (c: string) => (/^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c);
const known = new Map<string, string>();
/** The same colour by night: white paper gets dark, black ink gets light. `sheet` is the colour of the bare board. `ink`: a line or a letter, so a real colour stays bright (yellow would turn brown). */
export function shade(c: string, sheet = NIGHT, ink = false): string {
  if (c.toUpperCase() === DAY) return sheet;
  const key = ink ? c + '!' : c;
  let r = known.get(key);
  if (r) return r;
  const f = full(c);
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(f)) return c;
  const [L, C, H] = toLch(f);
  const to = 0.93 - (L - 0.24) * 0.868;
  r =
    (C < 0.012
      ? fromLch(to, 0.008, 2.9)
      : fromLch(ink && C > 0.06 ? Math.max(to, Math.min(L, 0.8), 0.7) : to, L > 0.75 ? C * 0.85 : C, H)) + f.slice(7);
  if (known.size > 2000) known.clear();
  known.set(key, r);
  return r;
}
/** A note with a real colour, not white, gray or black. */
export const vivid = (color?: string) => {
  const f = full(fillHex(color, 'yellow'));
  return /^#[0-9a-f]{6}/i.test(f) && toLch(f)[1] >= 0.03;
};

const within = (p: Pt, e: El, h = e.h) => {
  const q = e.r ? rot(p, center(e), -e.r) : p;
  return q.x >= e.x && q.x <= e.x + e.w && q.y >= e.y && q.y <= e.y + h;
};
const bare = (e: El) =>
  e.t === 'draw' ||
  e.t === 'line' ||
  ((e.t === 'text' || e.t === 'shape') && (e.t === 'shape' ? e.color === 'none' : !e.color || e.color === 'none'));
const seen = new WeakMap<El, { order: El[]; r: boolean }>();
/** What ink can lie on, for one order of the board: where each element is in it, and for every square of the board the things that reach into it, from the bottom up.
 *  Without it every line would look through the whole board, which is too slow with thousands of them. */
interface Ground {
  at: Map<El, number>;
  cells: Map<number, number[]>;
  /** things too large to be written into every square they cover */
  wide: number[];
}
const CELL = 512;
const grounds = new WeakMap<El[], Ground>();
const cell = (x: number, y: number) => Math.floor(x / CELL) * 2097151 + Math.floor(y / CELL);
function ground(order: El[]): Ground {
  let g = grounds.get(order);
  if (g) return g;
  g = { at: new Map(), cells: new Map(), wide: [] };
  for (let i = 0; i < order.length; i++) {
    const u = order[i];
    g.at.set(u, i);
    if (bare(u) || u.t === 'stamp') continue;
    const b = bounds(u, () => undefined),
      x0 = Math.floor(b.x / CELL),
      x1 = Math.floor((b.x + b.w) / CELL),
      y0 = Math.floor(b.y / CELL),
      y1 = Math.floor((b.y + b.h) / CELL);
    if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= 64)) {
      g.wide.push(i);
      continue;
    }
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        const k = x * 2097151 + y,
          l = g.cells.get(k);
        if (l) l.push(i);
        else g.cells.set(k, [i]);
      }
  }
  grounds.set(order, g);
  return g;
}
/** True for what keeps its colours by night: colourful notes, and ink put straight on such a note, on a picture or on a page. `order`: everything on the board, from the bottom to the top. */
export function keeps(e: El, order: El[], get: Get): boolean {
  if (e.hid) return false;
  if (e.t === 'sticky') return vivid(e.color);
  if (!bare(e)) return false;
  const was = seen.get(e);
  if (was?.order === order) return was.r;
  const b = bounds(e, get),
    m = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    g = ground(order),
    top = g.at.get(e) ?? order.length,
    near = g.cells.get(cell(m.x, m.y)) ?? [],
    wide = g.wide;
  // the topmost thing under the ink that its middle lies on: both lists go from the bottom up, so they are read from their ends
  let r = false,
    a = near.length - 1,
    w = wide.length - 1;
  for (;;) {
    while (a >= 0 && near[a] >= top) a--;
    while (w >= 0 && wide[w] >= top) w--;
    if (a < 0 && w < 0) break;
    const i = a >= 0 && (w < 0 || near[a] > wide[w]) ? near[a--] : wide[w--];
    const u = order[i];
    if (!within(m, u)) continue;
    if (e.t === 'line' && !(within(b, u) && within({ x: b.x + b.w, y: b.y + b.h }, u))) continue;
    r =
      !u.hid &&
      (u.t === 'sticky'
        ? vivid(u.color)
        : u.t === 'image' || u.t === 'pdf' || (u.t === 'link' && within(m, u, linkLayout(u).pic)));
    break;
  }
  seen.set(e, { order, r });
  return r;
}
/** One piece of an element by night. `line`: the element is a line, so its filled arrowheads are ink as well. */
export const nightPrim = (p: Prim, sheet?: string, line = false): Prim =>
  p.k === 'i' || (p.k === 'p' && p.keep)
    ? p
    : p.k === 't'
      ? { ...p, c: shade(p.c, sheet, true) }
      : { ...p, f: p.f && shade(p.f, sheet, line), s: p.s && shade(p.s, sheet, true) };
