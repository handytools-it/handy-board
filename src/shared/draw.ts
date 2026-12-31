// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** One description of how every element looks. The browser paints it on canvas, the server turns it into SVG/PNG. */
import { type El, type FontKey, type Cap, fillHex, inkHex, contrastInk, INKS } from './types';
import { type Get, type Pt, route } from './geometry';
import { BASE, LH, fit, wrap, textW, measure } from './text';
import { docLayout } from './doc';
import { type Block, colorOf, customOf, fill, holds, inWords, parsePath, size as len, shown, valueOf } from './custom';
import { hostOf, linkLayout, videoOf } from './link';
import { ASK_MIN_W, askCloud, askLayout, askSay, kindOf } from './ask';

export type Prim =
  | {
      k: 'p';
      d: string;
      f?: string;
      s?: string;
      sw?: number;
      da?: number[];
      o?: number;
      round?: boolean;
      shadow?: boolean;
      /** keeps its colours by night, see night.ts */ keep?: true;
    }
  | {
      k: 't';
      x: number;
      y: number;
      s: string;
      fs: number;
      fo: FontKey;
      b?: boolean;
      i?: boolean;
      c: string;
      a: 'start' | 'middle' | 'end';
      o?: number;
      strike?: boolean;
    }
  | { k: 'i'; src: string; x: number; y: number; w: number; h: number };

const n = (v: number) => Math.round(v * 100) / 100;
export const rr = (x: number, y: number, w: number, h: number, r: number) => {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  return `M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`;
};
const poly = (ps: number[][]) => 'M' + ps.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z';

function shapePath(kind: string, w: number, h: number): string {
  switch (kind) {
    case 'ellipse':
      return `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 0 ${n(h / 2)}Z`;
    case 'diamond':
      return poly([
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ]);
    case 'triangle':
      return poly([
        [w / 2, 0],
        [w, h],
        [0, h],
      ]);
    case 'parallelogram': {
      const s = Math.min(w * 0.2, h * 0.5);
      return poly([
        [s, 0],
        [w, 0],
        [w - s, h],
        [0, h],
      ]);
    }
    case 'hexagon': {
      const s = Math.min(w * 0.22, h * 0.5);
      return poly([
        [s, 0],
        [w - s, 0],
        [w, h / 2],
        [w - s, h],
        [s, h],
        [0, h / 2],
      ]);
    }
    case 'pill':
      return rr(0, 0, w, h, h / 2);
    case 'rect':
      return rr(0, 0, w, h, 0);
    case 'cylinder': {
      const e = Math.min(h * 0.16, 22);
      return `M0 ${n(e)}A${n(w / 2)} ${n(e)} 0 0 1 ${n(w)} ${n(e)}V${n(h - e)}A${n(w / 2)} ${n(e)} 0 0 1 0 ${n(h - e)}Z`;
    }
    case 'star': {
      const p: number[][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          k = i % 2 ? 0.45 : 1;
        p.push([w / 2 + (Math.cos(a) * w * k) / 2, h / 2 + (Math.sin(a) * h * k) / 2]);
      }
      return poly(p);
    }
    case 'arrow':
      return poly([
        [0, h * 0.25],
        [w * 0.62, h * 0.25],
        [w * 0.62, 0],
        [w, h / 2],
        [w * 0.62, h],
        [w * 0.62, h * 0.75],
        [0, h * 0.75],
      ]);
    case 'bubble': {
      const b = h * 0.82;
      const r = Math.min(14, w / 4, b / 4);
      return `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(b - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(b)}H${n(w * 0.38)}L${n(w * 0.2)} ${n(h)}V${n(b)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(b - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`;
    }
    case 'cloud': {
      const P = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return `M${P(0.24, 0.92)}C${P(0.06, 0.95)} ${P(-0.03, 0.74)} ${P(0.05, 0.58)}C${P(-0.02, 0.38)} ${P(0.12, 0.24)} ${P(0.25, 0.3)}C${P(0.3, 0.04)} ${P(0.56, -0.02)} ${P(0.66, 0.18)}C${P(0.84, 0.08)} ${P(0.99, 0.26)} ${P(0.93, 0.46)}C${P(1.05, 0.62)} ${P(0.97, 0.9)} ${P(0.78, 0.9)}C${P(0.66, 1.02)} ${P(0.36, 1.02)} ${P(0.24, 0.92)}Z`;
    }
    default:
      return rr(0, 0, w, h, Math.min(14, w / 5, h / 5));
  }
}
/** Usable text area inside each shape, as [left, top, right, bottom] shares. */
const PAD: Record<string, number[]> = {
  diamond: [0.24, 0.24, 0.24, 0.24],
  ellipse: [0.15, 0.15, 0.15, 0.15],
  triangle: [0.26, 0.42, 0.26, 0.05],
  hexagon: [0.16, 0.06, 0.16, 0.06],
  parallelogram: [0.17, 0.06, 0.17, 0.06],
  cylinder: [0.06, 0.26, 0.06, 0.08],
  star: [0.29, 0.34, 0.29, 0.27],
  cloud: [0.16, 0.26, 0.14, 0.18],
  arrow: [0.05, 0.28, 0.2, 0.28],
  bubble: [0.06, 0.06, 0.06, 0.22],
  pill: [0.1, 0.08, 0.1, 0.08],
};

export interface TextBox {
  x: number;
  y: number;
  w: number;
  h: number;
  fs: number;
  lines: string[];
  color: string;
}
/** Where the editable text of an element sits, in local coordinates. Used for painting and for the live editor. */
export function textBox(e: El): TextBox {
  const text = e.text ?? '';
  const font = e.font ?? 'sans';
  if (e.t === 'text') {
    const fs = e.fs || 24;
    return {
      x: 0,
      y: 0,
      w: e.w,
      h: e.h,
      fs,
      lines: e.aw ? text.split('\n') : wrap(text, e.w, fs, font, e.bold),
      color: inkHex(e.tc),
    };
  }
  let x = 10,
    y = 8,
    w = e.w - 20,
    h = e.h - 16;
  if (e.t === 'sticky') {
    const p = Math.min(e.w, e.h) * 0.09;
    x = p;
    y = p;
    w = e.w - 2 * p;
    h = e.h - 2 * p;
  }
  if (e.t === 'shape') {
    const p = PAD[e.kind ?? 'round'];
    if (p) {
      x = e.w * p[0];
      y = e.h * p[1];
      w = e.w * (1 - p[0] - p[2]);
      h = e.h * (1 - p[1] - p[3]);
    } else {
      const b = e.stroke === 'none' ? 0 : (e.sw ?? 2) / 2;
      const m = b > 3 ? b + 6 + (e.fs ? Math.min(12, e.fs * 0.5) : 0) : b > 1.2 ? b + 3 : 0;
      x += m;
      y += m;
      w -= 2 * m;
      h -= 2 * m;
    }
  }
  w = Math.max(8, w);
  h = Math.max(8, h);
  const color = e.tc ? inkHex(e.tc) : contrastInk(fillHex(e.color, e.t === 'sticky' ? 'yellow' : 'white'));
  if (e.fs) return { x, y, w, h, fs: e.fs, lines: wrap(text, w, e.fs, font, e.bold), color };
  const max = e.t === 'sticky' ? Math.max(16, Math.min(e.w, e.h) * 0.2) : Math.max(14, Math.min(22, e.h * 0.4));
  const f = fit(text || 'x', w, h, max, 7, font, e.bold);
  return { x, y, w, h, fs: f.fs, lines: text ? f.lines : [''], color };
}

function textPrims(out: Prim[], e: El, b: TextBox, valign = e.valign ?? 'middle', align = e.align ?? 'center') {
  if (!e.text) return;
  const font = e.font ?? 'sans';
  const th = b.lines.length * b.fs * LH;
  const top = valign === 'top' ? b.y : valign === 'bottom' ? b.y + b.h - th : b.y + (b.h - th) / 2;
  const x = align === 'left' ? b.x : align === 'right' ? b.x + b.w : b.x + b.w / 2;
  const a = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  b.lines.forEach((s, i) => {
    if (s)
      out.push({
        k: 't',
        x: n(x),
        y: n(top + (i * LH + BASE[font]) * b.fs),
        s,
        fs: b.fs,
        fo: font,
        b: e.bold,
        i: e.italic,
        c: b.color,
        a,
      });
  });
}

const dashOf = (e: El, sw: number) =>
  e.dash === 'dashed' ? [sw * 3 + 4, sw * 2 + 3] : e.dash === 'dotted' ? [0.1, sw * 2 + 2] : undefined;

function cap(out: Prim[], p: Pt, ang: number, c: Cap | undefined, col: string, sw: number) {
  if (!c || c === 'none') return;
  const L = 7 + sw * 2.4,
    at = (l: number, o: number) => {
      const x = p.x - Math.cos(ang) * l - Math.sin(ang) * o,
        y = p.y - Math.sin(ang) * l + Math.cos(ang) * o;
      return `${n(x)} ${n(y)}`;
    };
  if (c === 'triangle')
    out.push({ k: 'p', d: `M${at(0, 0)}L${at(L, L * 0.45)}L${at(L, -L * 0.45)}Z`, f: col, s: col, sw: 1 });
  else if (c === 'arrow')
    out.push({ k: 'p', d: `M${at(L, L * 0.55)}L${at(0, 0)}L${at(L, -L * 0.55)}`, s: col, sw, round: true });
  else if (c === 'bar') out.push({ k: 'p', d: `M${at(0, L * 0.6)}L${at(0, -L * 0.6)}`, s: col, sw, round: true });
  else if (c === 'diamond')
    out.push({
      k: 'p',
      d: `M${at(0, 0)}L${at(L * 0.6, L * 0.4)}L${at(L * 1.2, 0)}L${at(L * 0.6, -L * 0.4)}Z`,
      f: col,
      s: col,
      sw: 1,
    });
  else if (c === 'dot') {
    const r = 2.5 + sw;
    out.push({ k: 'p', d: `M${n(p.x - r)} ${n(p.y)}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`, f: col });
  }
}

export function linePath(e: El, get: Get): string {
  const r = route(e, get);
  if (r.c)
    return (
      `M${n(r.pts[0].x)} ${n(r.pts[0].y)}` +
      r.c
        .map(([a, b], i) => `C${n(a.x)} ${n(a.y)} ${n(b.x)} ${n(b.y)} ${n(r.pts[i + 1].x)} ${n(r.pts[i + 1].y)}`)
        .join('')
    );
  const P = r.pts;
  let d = `M${n(P[0].x)} ${n(P[0].y)}`;
  for (let i = 1; i < P.length - 1; i++) {
    const p = P[i - 1],
      q = P[i],
      s = P[i + 1];
    const l1 = Math.hypot(q.x - p.x, q.y - p.y),
      l2 = Math.hypot(s.x - q.x, s.y - q.y);
    const k = Math.min(10, l1 / 2, l2 / 2);
    if (k < 1) {
      d += `L${n(q.x)} ${n(q.y)}`;
      continue;
    }
    d += `L${n(q.x - ((q.x - p.x) / l1) * k)} ${n(q.y - ((q.y - p.y) / l1) * k)}Q${n(q.x)} ${n(q.y)} ${n(q.x + ((s.x - q.x) / l2) * k)} ${n(q.y + ((s.y - q.y) / l2) * k)}`;
  }
  const z = P[P.length - 1];
  return d + `L${n(z.x)} ${n(z.y)}`;
}

export function smooth(pts: number[]): string {
  if (pts.length < 4) return `M${n(pts[0] ?? 0)} ${n(pts[1] ?? 0)}l.01 0`;
  let d = `M${n(pts[0])} ${n(pts[1])}`;
  for (let i = 2; i < pts.length - 2; i += 2)
    d += `Q${n(pts[i])} ${n(pts[i + 1])} ${n((pts[i] + pts[i + 2]) / 2)} ${n((pts[i + 1] + pts[i + 3]) / 2)}`;
  return d + `L${n(pts[pts.length - 2])} ${n(pts[pts.length - 1])}`;
}

export function tableLayout(e: El): { cols: number[]; rows: number[]; fs: number } {
  const cells = e.cells ?? [['']];
  const nc = Math.max(1, ...cells.map((r) => r.length));
  const fs = e.fs || 15;
  const raw = Array.from({ length: nc }, (_, i) => e.cw?.[i] ?? 1);
  const sum = raw.reduce((a, b) => a + b, 0);
  const cols = raw.map((v) => (v / sum) * e.w);
  const rows = cells.map((r, ri) =>
    Math.max(
      34,
      e.rh?.[ri] ?? 0,
      ...r.map((c, i) => wrap(c || ' ', cols[i] - 20, fs, 'sans', ri === 0 && e.head !== false).length * fs * LH + 16),
    ),
  );
  return { cols, rows, fs };
}
const STATUS: Record<string, string> = { todo: INKS.gray, doing: INKS.blue, done: INKS.green };
export function cardLayout(e: El) {
  const w = e.w - 28;
  const title = wrap(e.text || '', w, 16, 'sans', true);
  const desc = e.desc ? wrap(e.desc, w, 13).slice(0, 8) : [];
  const meta = [e.ext?.k, e.who && '@' + e.who, e.due].filter(Boolean).join('  ');
  const tags = e.tags ?? [];
  let y = 18;
  const ty = y;
  y += title.length * 16 * LH;
  const dy = y + 4;
  if (desc.length) y = dy + desc.length * 13 * LH;
  const gy = y + 8;
  if (tags.length) y = gy + 20;
  const my = y + 8;
  if (meta) y = my + 13 * LH;
  return { title, desc, tags, meta, ty, dy, gy, my, h: Math.ceil(y + 14) };
}

/** Height of the strip with the name and page number under a PDF page. */
export const PDF_BAR = 40;
/** Every PDF page has a picture next to the document, so boards, exports and agents can show it without a PDF reader. */
export const pageSrc = (src: string, page = 1) => src.replace(/\.pdf$/, `.p${page}.jpg`);
const clip = (s: string, max: number, fs: number, b = false) => {
  if (textW(s, fs, 'sans', b) <= max) return s;
  while (s.length > 1 && textW(s + '…', fs, 'sans', b) > max) s = s.slice(0, -1);
  return s.trimEnd() + '…';
};

/** The plate over a covered element or frame: people see that something is coming, not what it is. */
function plate(out: Prim[], w: number, h: number) {
  const m = Math.min(w, h) * 0.11,
    cx = w / 2,
    cy = h / 2,
    sw = Math.max(Math.min(3, m * 0.18), m * 0.09);
  out.push({ k: 'p', d: rr(0, 0, w, h, 3), f: '#DDE7E2', s: '#9DB3A9', sw: 1.5, da: [10, 7] });
  out.push({
    k: 'p',
    d: `M${n(cx - m)} ${n(cy)}Q${n(cx)} ${n(cy + m * 0.95)} ${n(cx + m)} ${n(cy)}M${n(cx - m * 0.62)} ${n(cy + m * 0.36)}L${n(cx - m * 0.82)} ${n(cy + m * 0.72)}M${n(cx)} ${n(cy + m * 0.5)}V${n(cy + m * 0.92)}M${n(cx + m * 0.62)} ${n(cy + m * 0.36)}L${n(cx + m * 0.82)} ${n(cy + m * 0.72)}`,
    s: '#6E877C',
    sw,
    round: true,
  });
}
/** Draws an element of a plugin from its description. Blocks without "y" follow the one before. */
function custom(out: Prim[], e: El) {
  const d = customOf(e.ct),
    W = e.w,
    H = e.h;
  if (!d) {
    // the plugin is not installed here: the content still shows
    out.push({ k: 'p', d: rr(0, 0, W, H, 6), f: '#FFFFFF', s: '#9DB3A9', sw: 1.5, da: [8, 6] });
    let y = 12;
    const put = (s: string, fs: number, b: boolean, c: string) => {
      for (const l of wrap(s, W - 24, fs, 'sans', b)) {
        if (y + fs * LH > H - 8) return;
        out.push({ k: 't', x: 12, y: n(y + BASE.sans * fs), s: l, fs, fo: 'sans', b, c, a: 'start' });
        y += fs * LH;
      }
    };
    if (e.text) put(e.text, 16, true, INKS.ink);
    const w = inWords(e);
    if (w) put(w, 13, false, '#46554F');
    put(e.ct ?? '', 12, false, '#6E877C');
    return;
  }
  let below = 12;
  for (const b of d.look) {
    if (!holds(b.when, e)) continue;
    const x = len(b.x, W, b.draw === 'text' || b.draw === 'tags' ? 12 : 0),
      y = len(b.y, H, b.draw === 'rect' || b.draw === 'ellipse' || b.draw === 'path' ? 0 : below);
    const text = b.draw === 'text' || b.draw === 'tags' || b.draw === 'bar';
    const w = Math.max(1, len(b.w, W, W - x - (text ? 12 : 0))),
      h = Math.max(1, len(b.h, H, b.draw === 'bar' ? 8 : H - y));
    const c = (v: Block['fill']) => {
        const q = colorOf(v, e);
        return q === undefined || q === 'none' ? undefined : fillHex(q, inkHex(q, 'gray'));
      },
      ink = (v: Block['stroke'], o?: string) => {
        const q = colorOf(v, e) ?? o;
        return q === undefined || q === 'none' ? undefined : inkHex(q, fillHex(q, 'gray'));
      };
    const sw = b.width ?? 1.5;
    if (b.draw === 'rect' || b.draw === 'ellipse') {
      out.push({
        k: 'p',
        d:
          b.draw === 'rect'
            ? rr(x, y, w, h, b.radius ?? 0)
            : `M${n(x)} ${n(y + h / 2)}a${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(w)} 0a${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(-w)} 0Z`,
        f: c(b.fill),
        s: ink(b.stroke),
        sw,
        da: b.dash ? [8, 6] : undefined,
      });
    } else if (b.draw === 'line') {
      const x2 = len(b.x2, W, W),
        y2 = len(b.y2, H, y);
      out.push({
        k: 'p',
        d: `M${n(x)} ${n(y)}L${n(x2)} ${n(y2)}`,
        s: ink(b.stroke, 'gray'),
        sw,
        da: b.dash ? [8, 6] : undefined,
      });
      below = Math.max(y, y2) + 8;
    } else if (b.draw === 'path') {
      const p = parsePath(b.d ?? '');
      if (p)
        out.push({
          k: 'p',
          d: p
            .map(
              ([k, v]) =>
                k +
                v.map((q, i) => n(k === 'V' || (k !== 'H' && i % 2) ? y + (q * h) / 100 : x + (q * w) / 100)).join(' '),
            )
            .join(''),
          f: c(b.fill),
          s: ink(b.stroke),
          sw,
          round: true,
        });
    } else if (b.draw === 'bar') {
      const f = d.fields.find((q) => q.id === b.field);
      const v = valueOf(e, b.field ?? '');
      const lo = f?.min ?? 0,
        hi = b.max ?? f?.max ?? 100;
      const k = typeof v === 'number' && hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0;
      const r = b.radius ?? h / 2;
      out.push({ k: 'p', d: rr(x, y, w, h, r), f: c(b.back) ?? '#E3EAE6' });
      if (k > 0) out.push({ k: 'p', d: rr(x, y, Math.max(h, w * k), h, r), f: ink(b.fill, 'green') });
      below = y + h + 8;
    } else if (b.draw === 'tags') {
      const v = valueOf(e, b.field ?? '');
      let at = x;
      for (const t of Array.isArray(v)
        ? v
        : typeof v === 'string' && v
          ? [
              shown(
                d.fields.find((q) => q.id === b.field),
                v,
              ),
            ]
          : []) {
        const tw = textW(t, 12) + 14;
        if (at + tw > x + w) break;
        out.push(
          { k: 'p', d: rr(at, y, tw, 19, 4), f: c(b.fill) ?? '#E3EAE6' },
          {
            k: 't',
            x: n(at + 7),
            y: n(y + 2 + BASE.sans * 12),
            s: t,
            fs: 12,
            fo: 'sans',
            c: ink(b.color) ?? '#34433D',
            a: 'start',
          },
        );
        at += tw + 5;
      }
      if (at > x) below = y + 27;
    } else {
      const s = fill(b.text ?? '', e).trim();
      if (!s) continue;
      const fs = b.size ?? 14,
        fo = b.font ?? 'sans';
      let l = wrap(s, w, fs, fo, b.bold);
      const max = b.lines ?? 1;
      if (l.length > max) {
        l = l.slice(0, max);
        let q = l[max - 1];
        while (q.length > 1 && textW(q + '…', fs, fo, b.bold) > w) q = q.slice(0, -1);
        l[max - 1] = q.trimEnd() + '…';
      }
      const a = b.align ?? 'left';
      const col = ink(b.color) ?? contrastInk(c('$color') ?? 'none');
      const strike = b.strike !== undefined && holds(b.strike, e);
      l.forEach((q, i) => {
        if (q)
          out.push({
            k: 't',
            x: n(a === 'left' ? x : a === 'right' ? x + w : x + w / 2),
            y: n(y + (i * LH + BASE[fo]) * fs),
            s: q,
            fs,
            fo,
            b: b.bold,
            i: b.italic,
            c: col,
            a: a === 'left' ? 'start' : a === 'right' ? 'end' : 'middle',
            strike,
          });
      });
      below = y + l.length * fs * LH + 4;
    }
  }
}
/** Lines come back in board coordinates; everything else relative to the element's top-left corner. */
export function prims(e: El, get: Get): Prim[] {
  const out: Prim[] = [];
  if (e.hid && e.t !== 'line' && e.t !== 'frame') {
    plate(out, e.w, e.h);
    return out;
  }
  switch (e.t) {
    case 'sticky': {
      const f = fillHex(e.color, 'yellow');
      const w = e.w,
        h = e.h,
        c = Math.min(18, w * 0.1, h * 0.1);
      // paper note with one turned corner
      out.push({ k: 'p', d: `M0 0H${n(w)}V${n(h - c)}L${n(w - c)} ${n(h)}H0Z`, f, shadow: true });
      out.push({ k: 'p', d: `M${n(w)} ${n(h - c)}H${n(w - c)}V${n(h)}Z`, f: '#16231F', o: 0.16 });
      // a thin edge in the ink that shows on this paper, so a white note does not melt into a white frame and a black one into a black shape
      out.push({
        k: 'p',
        d: `M0.5 0.5H${n(w - 0.5)}V${n(h - c)}L${n(w - c)} ${n(h - 0.5)}H0.5Z`,
        s: contrastInk(f),
        sw: 1,
        o: 0.22,
      });
      textPrims(out, e, textBox(e));
      break;
    }
    case 'shape': {
      const f = fillHex(e.color, 'white'),
        s = inkHex(e.stroke),
        sw = e.sw ?? 2;
      out.push({
        k: 'p',
        d: shapePath(e.kind ?? 'round', e.w, e.h),
        f: f === 'none' ? undefined : f,
        s: s === 'none' || !sw ? undefined : s,
        sw,
        da: dashOf(e, sw),
      });
      if (e.kind === 'cylinder') {
        const q = Math.min(e.h * 0.16, 22);
        out.push({
          k: 'p',
          d: `M0 ${n(q)}A${n(e.w / 2)} ${n(q)} 0 0 0 ${n(e.w)} ${n(q)}`,
          s: s === 'none' ? undefined : s,
          sw,
        });
      }
      textPrims(out, e, textBox(e));
      break;
    }
    case 'text': {
      if (e.color && e.color !== 'none') out.push({ k: 'p', d: rr(-6, -4, e.w + 12, e.h + 8, 4), f: fillHex(e.color) });
      textPrims(out, { ...e, text: e.text || '' }, textBox(e), 'top', e.align ?? 'left');
      break;
    }
    case 'stamp':
      out.push({
        k: 't',
        x: n(e.w / 2),
        y: n(e.h * 0.83),
        s: e.text || '👍',
        fs: n(e.h * 0.84),
        fo: 'sans',
        c: INKS.ink,
        a: 'middle',
      });
      break;
    case 'frame': {
      if (e.hid) {
        plate(out, e.w, e.h);
        if (e.text)
          out.push({
            k: 't',
            x: 1,
            y: -10,
            s: clip(e.text, e.w, 18, true),
            fs: 18,
            fo: 'sans',
            b: true,
            c: '#6E877C',
            a: 'start',
          });
        break;
      }
      out.push({ k: 'p', d: rr(0, 0, e.w, e.h, 3), f: fillHex(e.color, 'white'), s: '#C3CEC9', sw: 1.5 });
      if (e.text) {
        const fs = 18;
        let s = e.text;
        while (s.length > 2 && textW(s, fs, 'sans', true) > e.w) s = s.slice(0, -2) + '…';
        out.push({ k: 't', x: 1, y: -10, s, fs, fo: 'sans', b: true, c: '#3C4C46', a: 'start' });
      }
      break;
    }
    case 'image':
      if (e.src) out.push({ k: 'i', src: e.src, x: 0, y: 0, w: e.w, h: e.h });
      else out.push({ k: 'p', d: rr(0, 0, e.w, e.h, 4), f: '#DCE2DF' });
      break;
    case 'link': {
      const l = linkLayout(e),
        H = l.pic,
        film = !!videoOf(e.href),
        host = hostOf(e.href);
      out.push({ k: 'p', d: rr(0, 0, e.w, e.h, 6), f: '#FFFFFF', s: '#B4C2BC', sw: 1.5, shadow: true });
      if (H) {
        out.push({
          k: 'p',
          d: `M6 0H${n(e.w - 6)}A6 6 0 0 1 ${n(e.w)} 6V${n(H)}H0V6A6 6 0 0 1 6 0Z`,
          f: film ? '#16231F' : '#E3EAE6',
          keep: film || undefined,
        });
        if (e.src) out.push({ k: 'i', src: e.src, x: 1, y: 1, w: e.w - 2, h: H - 1 });
      }
      if (film) {
        const r = Math.max(10, Math.min(e.w, H) * 0.14),
          cx = e.w / 2,
          cy = H / 2;
        out.push(
          {
            k: 'p',
            d: `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx - r)} ${n(cy)}Z`,
            f: '#FFFFFF',
            o: 0.94,
            s: '#16231F',
            sw: 1.5,
            keep: true,
          },
          {
            k: 'p',
            d: poly([
              [cx - r * 0.3, cy - r * 0.45],
              [cx + r * 0.5, cy],
              [cx - r * 0.3, cy + r * 0.45],
            ]),
            f: '#C4391D',
            keep: true,
          },
        );
      }
      out.push({
        k: 't',
        x: 14,
        y: n(H + 27),
        s: clip(e.text || host || 'Link', e.w - (H ? 28 : 64), 15, true),
        fs: 15,
        fo: 'sans',
        b: true,
        c: '#16231F',
        a: 'start',
      });
      l.lines.forEach((s2, i2) =>
        out.push({ k: 't', x: 14, y: n(H + 38 + 13 + i2 * 17), s: s2, fs: 13, fo: 'sans', c: '#34433D', a: 'start' }),
      );
      out.push({
        k: 't',
        x: 14,
        y: n(e.h - 12),
        s: clip(host, e.w - 28, 13),
        fs: 13,
        fo: 'sans',
        c: '#5B6A64',
        a: 'start',
      });
      break;
    }
    case 'pdf': {
      const H = e.h - PDF_BAR;
      out.push({ k: 'p', d: rr(0, 0, e.w, e.h, 3), f: '#FFFFFF', s: '#B4C2BC', sw: 1.5, shadow: true });
      if (e.src) out.push({ k: 'i', src: pageSrc(e.src, e.page), x: 1, y: 1, w: e.w - 2, h: H - 1 });
      const n2 = e.solo ? `${e.page}` : `${e.page} / ${e.pages}`;
      const nw = textW(n2, 15);
      out.push({
        k: 'p',
        d: `M0 ${n(H)}H${n(e.w)}V${n(e.h - 3)}A3 3 0 0 1 ${n(e.w - 3)} ${n(e.h)}H3A3 3 0 0 1 0 ${n(e.h - 3)}Z`,
        f: '#E3EAE6',
      });
      out.push(
        {
          k: 't',
          x: 12,
          y: n(H + 25),
          s: clip(e.text || 'PDF', e.w - nw - 40, 15),
          fs: 15,
          fo: 'sans',
          c: '#34433D',
          a: 'start',
        },
        { k: 't', x: n(e.w - 12), y: n(H + 25), s: n2, fs: 15, fo: 'sans', c: '#5B6A64', a: 'end' },
      );
      break;
    }
    case 'draw': {
      const sw = e.sw ?? 4;
      out.push({
        k: 'p',
        d: smooth(e.pts ?? []),
        s: inkHex(e.stroke),
        sw: e.hl ? sw * 4 : sw,
        o: e.hl ? 0.35 : undefined,
        round: true,
        da: dashOf(e, sw),
      });
      break;
    }
    case 'line': {
      const sw = e.sw ?? 2,
        col = inkHex(e.stroke);
      const r = route(e, get);
      out.push({ k: 'p', d: linePath(e, get), s: col, sw, da: dashOf(e, sw), round: true });
      cap(out, r.pts[0], r.a0, e.a0, col, sw);
      cap(out, r.pts[r.pts.length - 1], r.a1, e.a1, col, sw);
      if (e.text) {
        const fs = e.fs || 14;
        const m = measure(e.text, fs, 'sans', e.bold, 200);
        out.push({ k: 'p', d: rr(r.mid.x - m.w / 2 - 5, r.mid.y - m.h / 2 - 2, m.w + 10, m.h + 4, 4), f: '#F4F7F5' });
        m.lines.forEach((s, i) =>
          out.push({
            k: 't',
            x: n(r.mid.x),
            y: n(r.mid.y - m.h / 2 + (i * LH + BASE.sans) * fs),
            s,
            fs,
            fo: 'sans',
            b: e.bold,
            c: e.tc ? inkHex(e.tc) : INKS.ink,
            a: 'middle',
          }),
        );
      }
      break;
    }
    case 'doc': {
      out.push({
        k: 'p',
        d: rr(0, 0, e.w, e.h, 8),
        f: fillHex(e.color, 'white'),
        s: '#C9D3CE',
        sw: 1.25,
        shadow: true,
      });
      for (const r of docLayout(e).runs)
        out.push({
          k: 't',
          x: n(r.x),
          y: n(r.y + BASE.sans * r.fs),
          s: r.s,
          fs: r.fs,
          fo: 'sans',
          b: r.b,
          i: r.i,
          c: INKS.ink,
          a: 'start',
        });
      break;
    }
    case 'custom':
      custom(out, e);
      break;
    case 'card': {
      const L = cardLayout(e);
      const f = fillHex(e.color, 'white');
      const T = (y: number, s: string, fs: number, c: string, b = false, x = 14, strike = false) =>
        out.push({ k: 't', x, y: n(y + BASE.sans * fs), s, fs, fo: 'sans', b, c, a: 'start', strike });
      out.push({ k: 'p', d: rr(0, 0, e.w, e.h, 6), f, s: '#BCC8C3', sw: 1.25, shadow: true });
      out.push({ k: 'p', d: `M0 6A6 6 0 0 1 6 0H${n(e.w - 6)}A6 6 0 0 1 ${n(e.w)} 6Z`, f: STATUS[e.status ?? 'todo'] });
      L.title.forEach((s, i) => T(L.ty + i * 16 * LH, s, 16, INKS.ink, true, 14, e.status === 'done'));
      L.desc.forEach((s, i) => T(L.dy + i * 13 * LH, s, 13, '#46554F'));
      let x = 14;
      for (const t of L.tags) {
        const w = textW(t, 12) + 14;
        if (x + w > e.w - 10) break;
        out.push({ k: 'p', d: rr(x, L.gy, w, 19, 4), f: '#E3EAE6' });
        T(L.gy + 2, t, 12, '#34433D', false, x + 7);
        x += w + 5;
      }
      if (L.meta) T(L.my, L.meta, 13, '#5B6A64');
      break;
    }
    case 'table': {
      const L = tableLayout(e);
      const H = L.rows.reduce((a, b) => a + b, 0);
      const cells = e.cells ?? [['']];
      out.push({ k: 'p', d: rr(0, 0, e.w, H, 4), f: fillHex(e.color, 'white') });
      if (e.head !== false) out.push({ k: 'p', d: rr(0, 0, e.w, L.rows[0], 4), f: '#E0E8E4' });
      let y = 0;
      cells.forEach((row, ri) => {
        let x = 0;
        L.cols.forEach((cw, ci) => {
          const b = ri === 0 && e.head !== false;
          wrap(row[ci] || '', cw - 20, L.fs, 'sans', b).forEach(
            (s, i) =>
              s &&
              out.push({
                k: 't',
                x: n(x + 10),
                y: n(y + 8 + (i * LH + BASE.sans) * L.fs),
                s,
                fs: L.fs,
                fo: 'sans',
                b,
                c: INKS.ink,
                a: 'start',
              }),
          );
          x += cw;
        });
        y += L.rows[ri];
        if (ri < cells.length - 1) out.push({ k: 'p', d: `M0 ${n(y)}H${n(e.w)}`, s: '#C3CEC9', sw: 1 });
      });
      let x = 0;
      L.cols.slice(0, -1).forEach((cw) => {
        x += cw;
        out.push({ k: 'p', d: `M${n(x)} 0V${n(H)}`, s: '#C3CEC9', sw: 1 });
      });
      out.push({ k: 'p', d: rr(0, 0, e.w, H, 4), s: '#9FAFA8', sw: 1.5 });
      break;
    }
    case 'ask': {
      // the same picture in every state, so what is laid over it in the browser always fits; see ask.ts
      const L = askLayout(e),
        say = askSay(),
        on = e.st === 'on',
        done = e.st === 'done',
        H = Math.max(e.h, L.h),
        W = Math.max(ASK_MIN_W, e.w),
        ring = (cx: number, cy: number, r: number) =>
          `M${n(cx - r)} ${n(cy)}A${r} ${r} 0 1 0 ${n(cx + r)} ${n(cy)}A${r} ${r} 0 1 0 ${n(cx - r)} ${n(cy)}Z`;
      out.push(
        { k: 'p', d: rr(0, 0, W, H, 8), f: '#FFFFFF', s: '#B4C2BC', sw: 1.5, shadow: true },
        {
          k: 'p',
          d: `M0 5V8A8 8 0 0 1 8 0H${n(W - 8)}A8 8 0 0 1 ${n(W)} 8V5Z`,
          f: done ? '#16231F' : on ? '#0F6F68' : '#C9D5CF',
        },
      );
      L.q.forEach(
        (s, i) =>
          s &&
          out.push({
            k: 't',
            x: L.pad,
            y: n(L.qy + (i * LH + BASE.sans) * L.qfs),
            s,
            fs: L.qfs,
            fo: 'sans',
            b: true,
            c: (e.text ?? '').trim() ? '#16231F' : '#5B6A64',
            a: 'start',
          }),
      );
      if (L.kind === 'choice')
        for (const o of L.rows) {
          out.push({ k: 'p', d: rr(o.x, o.y, o.w, o.h, 8), f: '#F1F5F3' });
          if (done && o.count)
            out.push({
              k: 'p',
              d: rr(o.x, o.y, Math.max(16, o.w * o.share), o.h, 8),
              f: o.right ? '#C6E9D2' : '#CBE7E3',
            });
          out.push({ k: 'p', d: rr(o.x, o.y, o.w, o.h, 8), s: o.right ? '#1A7340' : '#C3CEC9', sw: o.right ? 2.5 : 1 });
          const cx = o.x + 18,
            cy = o.y + o.h / 2;
          if (o.right)
            out.push(
              { k: 'p', d: ring(cx, cy, 9), f: '#1A7340' },
              {
                k: 'p',
                d: `M${n(cx - 4.2)} ${n(cy + 0.4)}L${n(cx - 1.2)} ${n(cy + 3.4)}L${n(cx + 4.4)} ${n(cy - 3.2)}`,
                s: '#FFFFFF',
                sw: 2.2,
                round: true,
              },
            );
          else out.push({ k: 'p', d: ring(cx, cy, 7), f: '#FFFFFF', s: done ? '#C3CEC9' : '#8FA39A', sw: 1.5 });
          const top = o.y + (o.h - o.lines.length * 14 * LH) / 2;
          o.lines.forEach(
            (s, i) =>
              s.trim() &&
              out.push({
                k: 't',
                x: n(o.x + 36),
                y: n(top + (i * LH + BASE.sans) * 14),
                s,
                fs: 14,
                fo: 'sans',
                b: o.right,
                c: '#16231F',
                a: 'start',
              }),
          );
          if (done)
            out.push({
              k: 't',
              x: n(o.x + o.w - 12),
              y: n(o.y + (o.h - 14 * LH) / 2 + BASE.sans * 14),
              s: String(o.count),
              fs: 14,
              fo: 'sans',
              b: true,
              c: '#16231F',
              a: 'end',
            });
        }
      if (L.kind === 'scale') {
        const peak = Math.max(1, ...L.rows.map((o) => o.count)); // the tallest column fills its box, so the shape of the answers is easy to see
        for (const o of L.rows) {
          out.push({ k: 'p', d: rr(o.x, o.y, o.w, o.h, 8), f: '#F1F5F3' });
          if (done && o.count) {
            const h = Math.max(8, (o.h * o.count) / peak);
            out.push({ k: 'p', d: rr(o.x, o.y + o.h - h, o.w, h, 8), f: '#CBE7E3' });
          }
          out.push({ k: 'p', d: rr(o.x, o.y, o.w, o.h, 8), s: '#C3CEC9', sw: 1 });
          if (done)
            out.push(
              {
                k: 't',
                x: n(o.x + o.w / 2),
                y: n(o.y + 7 + BASE.sans * 14),
                s: String(o.count),
                fs: 14,
                fo: 'sans',
                b: true,
                c: '#16231F',
                a: 'middle',
              },
              {
                k: 't',
                x: n(o.x + o.w / 2),
                y: n(o.y + o.h - 8 - 13 * LH + BASE.sans * 13),
                s: o.lines[0],
                fs: 13,
                fo: 'sans',
                c: '#34433D',
                a: 'middle',
              },
            );
          else
            out.push({
              k: 't',
              x: n(o.x + o.w / 2),
              y: n(o.y + (o.h - 20 * LH) / 2 + BASE.sans * 20),
              s: o.lines[0],
              fs: 20,
              fo: 'sans',
              b: true,
              c: '#16231F',
              a: 'middle',
            });
        }
        L.ends[0].forEach((s, i) =>
          out.push({
            k: 't',
            x: L.pad,
            y: n(L.ey + (i * LH + BASE.sans) * 12.5),
            s,
            fs: 12.5,
            fo: 'sans',
            c: '#5B6A64',
            a: 'start',
          }),
        );
        L.ends[1].forEach((s, i) =>
          out.push({
            k: 't',
            x: n(W - L.pad),
            y: n(L.ey + (i * LH + BASE.sans) * 12.5),
            s,
            fs: 12.5,
            fo: 'sans',
            c: '#5B6A64',
            a: 'end',
          }),
        );
      }
      if (L.box) {
        const b = L.box,
          words = done ? askCloud(e) : [],
          INK = ['#16231F', '#0B655F', '#1A7340', '#34433D'];
        out.push({
          k: 'p',
          d: rr(b.x, b.y, b.w, b.h, 8),
          f: '#F7FAF8',
          s: '#C3CEC9',
          sw: 1,
          da: done ? undefined : [5, 5],
        });
        for (const w of words)
          out.push({
            k: 't',
            x: n(w.x + w.w / 2),
            y: n(w.y + BASE.sans * w.fs),
            s: w.text,
            fs: w.fs,
            fo: 'sans',
            b: w.bold,
            c: INK[w.ink] ?? INK[0],
            a: 'middle',
          });
        if (!words.length && !on) {
          const l = wrap(done ? say.none : say.hint, b.w - 24, 13.5, 'sans').slice(0, 3),
            top = b.y + (b.h - l.length * 13.5 * LH) / 2;
          l.forEach((s, i) =>
            out.push({
              k: 't',
              x: n(b.x + b.w / 2),
              y: n(top + (i * LH + BASE.sans) * 13.5),
              s,
              fs: 13.5,
              fo: 'sans',
              c: '#5B6A64',
              a: 'middle',
            }),
          );
        }
      }
      const fy = n(L.fy + BASE.sans * 13.5),
        line = (s: string, x: number, b?: boolean) =>
          out.push({
            k: 't',
            x,
            y: fy,
            s: clip(s, W - L.pad - x, 13.5, b),
            fs: 13.5,
            fo: 'sans',
            b,
            c: b ? '#16231F' : '#5B6A64',
            a: 'start',
          });
      if (on) {
        out.push({ k: 'p', d: ring(L.pad + 5, L.fy + (13.5 * LH) / 2, 4.5), f: '#0F6F68' });
        line(say.answers(e.n ?? 0), L.pad + 16, true);
      } else if (!done) line(say.closed, L.pad);
      else if (L.kind === 'scale') line(L.avg ? say.average(L.avg) : say.none, L.pad, !!L.avg);
      break;
    }
  }
  return out;
}

/** Keeps derived sizes honest after any text or width change. */
export function normalize(e: El): El {
  if (e.t === 'text') {
    const m = measure(e.text || ' ', e.fs || 24, e.font, e.bold, e.aw ? Infinity : e.w);
    return { ...e, w: e.aw ? m.w : e.w, h: m.h };
  }
  if (e.t === 'pdf') return { ...e, h: Math.round(e.w * (e.ar || 1.414)) + PDF_BAR };
  if (e.t === 'card') return { ...e, h: cardLayout(e).h };
  if (e.t === 'doc') return { ...e, h: Math.max(120, Math.round(e.mh ?? 0), docLayout(e).h) };
  if (e.t === 'link') {
    const l = linkLayout(e);
    return { ...e, w: l.w, h: l.h };
  }
  if (e.t === 'table') return { ...e, h: Math.round(tableLayout(e).rows.reduce((a, b) => a + b, 0)) };
  if (e.t === 'ask') {
    const q = { ...e, w: Math.max(ASK_MIN_W, Math.round(e.w)) };
    const h = askLayout(q).h;
    return q.w === e.w && h === e.h ? e : { ...q, h };
  }
  return e;
}
