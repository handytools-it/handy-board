// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { El } from './types';
import { bounds, union, type Box, type Get, center } from './geometry';
import { prims, type Prim } from './draw';
import { FAMILY, sided, textW } from './text';
import { DAY, keeps, NIGHT, nightPrim, shade } from './night';

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
type Seen = Map<string, { id: string; x: number; y: number; w: number; h: number }>;
/** See-through paint, as on the screen. Never the plain `opacity`: the picture maker puts such a thing on a layer of its own, and stops the whole program when that layer lies far outside the picture. */
const see = (o: number) => ` fill-opacity="${o}" stroke-opacity="${o}"`;
/** A piece of a line of text that is drawn on its own: in a font of the machine (`family`), from right to left (`rtl`), `w` wide as the board counts it. */
export type Run = {
  s: string;
  w: number;
  family?: string;
  rtl?: boolean;
  /** a coloured picture in place of the letters: a square 1.5 times the size of the letters (SHAPE in server/emoji.ts) */ pic?: string;
  /** words: among other pieces they are fitted to `w`. Without it (single signs) the piece keeps its size and stands in the middle of its room */ fit?: boolean;
};
/** Asked about every line of text. Answers `null` to draw the line as it is, or the pieces of the line from left to right. Only the server uses it, for pictures: it knows the fonts of its machine. */
export type Runs = (s: string, width: (part: string) => number) => Run[] | null;
const turned = (s: string) => '\u202b' + s + '\u202c';
const r2 = (v: number) => Math.round(v * 100) / 100;
function prim(
  p: Prim,
  img: (src: string) => string | null,
  dark = false,
  line = false,
  seen?: Seen,
  runs?: Runs,
): string {
  if (dark) p = nightPrim(p, undefined, line);
  if (p.k === 'p')
    return `<path d="${p.d}" fill="${esc(p.f ?? 'none')}"${p.s ? ` stroke="${esc(p.s)}" stroke-width="${p.sw ?? 1}"` : ''}${p.da ? ` stroke-dasharray="${p.da.join(' ')}"` : ''}${p.o ? see(p.o) : ''}${p.round ? ' stroke-linecap="round" stroke-linejoin="round"' : ''}/>`;
  if (p.k === 't') {
    const look = `font-size="${p.fs}"${p.b ? ' font-weight="700"' : ''}${p.i ? ' font-style="italic"' : ''} fill="${esc(p.c)}"${p.strike ? ' text-decoration="line-through"' : ''}${p.o ? see(p.o) : ''}`,
      ours = `${FAMILY[p.fo]}, Noto Color Emoji, sans-serif`;
    const one = (x: number, a: string, s: string, family?: string, more = '') =>
      `<text x="${x}" y="${p.y}" font-family="${family ? `'${family.split('|').join("', '")}', ` : ''}${ours}" ${look} text-anchor="${a}"${more}>${esc(s)}</text>`;
    // a piece keeps the spaces at its ends: they are what parts it from its neighbour
    const keep = ' xml:space="preserve"';
    const parts = runs?.(p.s, (part) => textW(part, p.fs, p.fo, p.b));
    if (!parts) return one(p.x, p.a, sided(p.s));
    if (parts.length === 1 && !parts[0].pic)
      return one(p.x, p.a, parts[0].rtl ? turned(parts[0].s) : parts[0].s, parts[0].family);
    // Several pieces: each stands where the board counts it to be, and a piece in a font of the machine is fitted to the width the board gave it, so that the pieces neither part nor run into each other
    const all = parts.reduce((n, r) => n + r.w, 0);
    let x = p.a === 'middle' ? p.x - all / 2 : p.a === 'end' ? p.x - all : p.x;
    return parts
      .map((r) => {
        const s = r.rtl ? turned(r.s) : r.s;
        const t = r.pic
          ? image(r.pic, r2(x + r.w / 2 - p.fs * 0.75), r2(p.y - p.fs * 1.1), r2(p.fs * 1.5), r2(p.fs * 1.5), seen)
          : !r.family
            ? one(r2(x), 'start', s, undefined, keep)
            : r.fit && r.w > 0
              ? one(r2(x), 'start', s, r.family, `${keep} textLength="${r2(r.w)}" lengthAdjust="spacingAndGlyphs"`)
              : one(r2(x + r.w / 2), 'middle', s, r.family);
        x += r.w;
        return t;
      })
      .join('');
  }
  const h = img(p.src);
  if (!h)
    return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${dark ? shade('#DCE2DF') : '#DCE2DF'}"/>`;
  return image(h, p.x, p.y, p.w, p.h, seen);
}
/** The same picture may lie on a board many times. It is written once, and the other places point at it (known by what is inside: some places may get the small copy) */
function image(href: string, x: number, y: number, w: number, h: number, seen?: Seen): string {
  const was = seen?.get(href);
  if (was) {
    const r = (v: number) => Math.round(v * 1e6) / 1e6,
      sx = w / was.w,
      sy = h / was.h;
    return `<use href="#${was.id}" transform="matrix(${r(sx)} 0 0 ${r(sy)} ${r(x - was.x * sx)} ${r(y - was.y * sy)})"/>`;
  }
  let id = '';
  if (seen && w > 0 && h > 0) {
    id = 'pic' + seen.size;
    seen.set(href, { id, x, y, w, h });
  }
  return `<image${id ? ` id="${id}"` : ''} x="${x}" y="${y}" width="${w}" height="${h}" href="${esc(href)}" preserveAspectRatio="none"/>`;
}
export function elSvg(
  e: El,
  get: Get,
  img: (s: string) => string | null = () => null,
  dark = false,
  seen?: Seen,
  runs?: Runs,
): string {
  const inner = prims(e, get)
    .map((p) => prim(p, img, dark, e.t === 'line', seen, runs))
    .join('');
  if (e.t === 'line') return `<g>${inner}</g>`;
  const c = center(e);
  return `<g transform="${e.r ? `rotate(${e.r} ${c.x} ${c.y}) ` : ''}translate(${e.x} ${e.y})">${inner}</g>`;
}
export const paintOrder = (els: El[]) =>
  [...els].sort((a, b) => (a.t === 'frame' ? 0 : 1) - (b.t === 'frame' ? 0 : 1) || a.z - b.z);
export function visualBounds(els: El[], get: Get): Box | null {
  return union(
    els.map((e) => {
      const b = bounds(e, get);
      const p = e.t === 'line' ? 14 : e.t === 'draw' ? (e.sw ?? 4) * (e.hl ? 2 : 1) : 2;
      return e.t === 'frame'
        ? { x: b.x - 2, y: b.y - 34, w: b.w + 4, h: b.h + 36 }
        : { x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p };
    }),
  );
}
export function boardSvg(
  els: El[],
  get: Get,
  o: {
    box?: Box;
    pad?: number;
    bg?: string;
    img?: (s: string) => string | null;
    extra?: string;
    /** as on a dark screen */ night?: boolean;
    /** for pictures made on the server: other alphabets in fonts of its machine */ runs?: Runs;
  } = {},
): { svg: string; box: Box } {
  const pad = o.pad ?? 40;
  const b = o.box ?? visualBounds(els, get) ?? { x: 0, y: 0, w: 800, h: 500 };
  const v = {
    x: Math.floor(b.x - pad),
    y: Math.floor(b.y - pad),
    w: Math.ceil(b.w + pad * 2),
    h: Math.ceil(b.h + pad * 2),
  };
  const seen: Seen = new Map();
  const order = paintOrder(els);
  const body = order.map((e) => elSvg(e, get, o.img, o.night && !keeps(e, order, get), seen, o.runs)).join('\n');
  return {
    box: v,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${v.w} ${v.h}" width="${v.w}" height="${v.h}">${o.bg === 'none' ? '' : `<rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" fill="${o.bg ?? (o.night ? NIGHT : DAY)}"/>`}\n${body}${o.extra ?? ''}</svg>`,
  };
}
