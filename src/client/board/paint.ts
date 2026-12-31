// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import '../asksay';
import type { El, Change } from '../../shared/types';
import { FILLS, INKS } from '../../shared/types';
import {
  type Box,
  type Get,
  type Pt,
  bounds,
  center,
  overlaps,
  rad,
  route,
  sidePoint,
  SIDES,
  union,
} from '../../shared/geometry';
import { type Prim, prims, tableLayout } from '../../shared/draw';
import { Gif } from './gif';
import { DEBUG, fetchWishes, picture, startWishes } from './pics';
import { L } from '../i18n';
import { FAMILY, rtl } from '../../shared/text';
import { preview } from '../../shared/ops';
import type { Engine } from './engine';
import { keeps, nightPrim, shade, vivid } from '../../shared/night';
import { night } from '../look';

const EMOJI = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
const font = (p: Extract<Prim, { k: 't' }>) =>
  `${p.i ? 'italic ' : ''}${p.b ? '700' : '400'} ${p.fs}px "${FAMILY[p.fo]}",${EMOJI}`;
type Ready = { p: Prim; path?: Path2D }[];
const cache = new WeakMap<El, { a?: El; b?: El; r: Ready; box?: Box }>();
/** The pieces of an element by night, counted once: for which colour of the board, and the piece. */
const dark = new WeakMap<Prim, { n: string; p: Prim }>();
function byNight(p: Prim, n: string, line: boolean) {
  const d = dark.get(p);
  if (d?.n === n) return d.p;
  const q = nightPrim(p, n, line);
  dark.set(p, { n, p: q });
  return q;
}
/** When the next frame of a GIF or of the loading sign is due; Infinity when nothing moves. */
let nextFrame = Infinity;
export const frameDue = () => nextFrame;
/** Real pixels for one unit of the board, also for an element that is turned. */
const scaleOf = (c: CanvasRenderingContext2D) => {
  const m = c.getTransform();
  return Math.hypot(m.a, m.b);
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function ready(e: El, get: Get): Ready {
  const a = e.from?.id ? get(e.from.id) : undefined,
    b = e.to?.id ? get(e.to.id) : undefined;
  const c = cache.get(e);
  if (c && c.a === a && c.b === b) return c.r;
  const r = prims(e, get).map((p) => ({ p, path: p.k === 'p' ? new Path2D(p.d) : undefined }));
  cache.set(e, { a, b, r });
  return r;
}
/** The place a line takes when it is drawn, with room for its thickness, its heads and its label: so a line far from the screen is not drawn at all.
 *  A curve stays between its ends and the points that bend it, so those are enough. Counted once for a line and the two things it joins. */
function lineBox(e: El, get: Get): Box {
  const r = ready(e, get),
    c = cache.get(e)!;
  if (c.box) return c.box;
  const b = bounds(e, get),
    sw = e.sw ?? 2,
    pad = (7 + sw * 2.4) * 1.3 + sw;
  const l: Box[] = [{ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }];
  // the label: every row is centred on its place, and no letter is wider than it is tall
  for (const { p } of r)
    if (p.k === 't') {
      const half = (p.s.length * p.fs) / 2 + 12;
      l.push({ x: p.x - half, y: p.y - p.fs * 1.4, w: 2 * half, h: p.fs * 2.2 });
    }
  return (c.box = union(l)!);
}
/** The picture for an address, or null while it is on its way. `px`: how large it is on the screen. */
function image(src: string, still: boolean | undefined, px: number) {
  const p = picture(src, px);
  if (!(p.img instanceof Gif)) return { ...p, img: p.img };
  if (!still && !calm.matches) nextFrame = Math.min(nextFrame, p.img.tick(performance.now()));
  return { ...p, img: p.img.canvas };
}
/** The place of a picture that is not here yet: a turning ring, or a word when it cannot be fetched. */
function blank(
  c: CanvasRenderingContext2D,
  p: { x: number; y: number; w: number; h: number },
  z: number,
  bad: boolean,
  since: number,
  dark: boolean,
) {
  c.fillStyle = dark ? shade('#DCE2DF') : '#DCE2DF';
  c.fillRect(p.x, p.y, p.w, p.h);
  const side = Math.min(p.w, p.h) * z,
    now = performance.now();
  if (side < 26) return;
  const mx = p.x + p.w / 2,
    my = p.y + p.h / 2,
    r = Math.min(16, side * 0.16) / z;
  c.save();
  c.setLineDash([]);
  c.lineCap = 'round';
  c.lineWidth = Math.min(3.5, side * 0.035) / z;
  const ink = dark ? '#A9BAB3' : '#7C8D86';
  if (bad) {
    c.strokeStyle = ink;
    c.fillStyle = ink;
    c.beginPath();
    c.arc(mx, my, r, 0, 7);
    c.moveTo(mx, my - r * 0.5);
    c.lineTo(mx, my + r * 0.12);
    c.moveTo(mx, my + r * 0.5);
    c.lineTo(mx, my + r * 0.51);
    c.stroke();
    if (p.w * z > 190 && p.h * z > 110) {
      c.font = `${13 / z}px "${FAMILY.sans ?? 'Atkinson Hyperlegible Next'}",sans-serif`;
      c.textAlign = 'center';
      c.fillText(L('Nie udało się pobrać', 'Could not be loaded'), mx, my + r + 20 / z);
    }
  } else if (now - since < 250)
    nextFrame = Math.min(nextFrame, since + 260); // what comes at once does not flash
  else {
    c.strokeStyle = dark ? 'rgba(255,255,255,.14)' : 'rgba(22,35,31,.12)';
    c.beginPath();
    c.arc(mx, my, r, 0, 7);
    c.stroke();
    const a = calm.matches ? -1.57 : (Math.floor(now / 80) % 12) * (Math.PI / 6);
    c.strokeStyle = dark ? '#74D8D0' : '#0A7A72';
    c.beginPath();
    c.arc(mx, my, r, a, a + 1.6);
    c.stroke();
    if (!calm.matches) nextFrame = Math.min(nextFrame, now + 80);
  }
  c.restore();
}
/** Addresses of the pictures an element shows. */
export const picturesOf = (e: El, get: Get) => ready(e, get).flatMap(({ p }) => (p.k === 'i' ? [p.src] : []));
/** The same, with the number of pixels each gets on its longer side when one unit of the board is `scale` pixels. */
export const picturesAt = (e: El, get: Get, scale: number) =>
  ready(e, get).flatMap(({ p }) => (p.k === 'i' ? [{ src: p.src, px: Math.max(p.w, p.h) * scale }] : []));

/** The see-through version of a hidden frame, for editors who switched on "show hidden". */
const opened = new WeakMap<El, El>();
const openUp = (e: El) => {
  let o = opened.get(e);
  if (!o) opened.set(e, (o = { ...e, hid: undefined }));
  return o;
};
export function paintEl(
  c: CanvasRenderingContext2D,
  e: El,
  get: Get,
  z: number,
  o: { noText?: boolean; mask?: boolean; night?: string | false | null } = {},
) {
  if (o.mask && e.t === 'custom')
    e = Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('d.'))) as unknown as El; // colours and bars would give the hidden values away
  c.save();
  if (e.t !== 'line') {
    if (e.r) {
      const m = center(e);
      c.translate(m.x, m.y);
      c.rotate(rad(e.r));
      c.translate(-m.x, -m.y);
    }
    c.translate(e.x, e.y);
  }
  const tiny = Math.max(e.w, e.h) * z < 60;
  for (const { p: day, path } of ready(e, get)) {
    const p = o.night ? byNight(day, o.night, e.t === 'line') : day;
    if (p.k === 'p') {
      if (p.shadow && !tiny) {
        c.save();
        c.translate(0, 3);
        c.fillStyle = 'rgba(22,35,31,.13)';
        c.fill(path!);
        c.restore();
      }
      if (p.o) c.globalAlpha *= p.o;
      if (p.f) {
        c.fillStyle = p.f;
        c.fill(path!);
      }
      if (p.s) {
        c.strokeStyle = p.s;
        c.lineWidth = p.sw ?? 1;
        c.setLineDash(p.da ?? []);
        c.lineCap = p.round ? 'round' : 'butt';
        c.lineJoin = 'round';
        c.stroke(path!);
      }
      if (p.o) c.globalAlpha /= p.o;
    } else if (p.k === 't') {
      if (o.noText) continue;
      const px = p.fs * z;
      if (px < 1.2) continue;
      if (o.mask || px < 3.2) {
        const w = Math.min(e.w * 0.8 || 80, p.s.length * p.fs * 0.5);
        c.fillStyle = p.c;
        c.globalAlpha *= 0.28;
        c.fillRect(p.a === 'middle' ? p.x - w / 2 : p.a === 'end' ? p.x - w : p.x, p.y - p.fs * 0.62, w, p.fs * 0.55);
        c.globalAlpha /= 0.28;
        continue;
      }
      c.font = font(p);
      c.fillStyle = p.c;
      c.textAlign = p.a === 'middle' ? 'center' : p.a === 'end' ? 'right' : 'left';
      // a line of Hebrew or Arabic is laid out from the right, as in a picture made by the server
      c.direction = rtl(p.s) ? 'rtl' : 'ltr';
      c.fillText(p.s, p.x, p.y);
      if (p.strike) {
        const w = c.measureText(p.s).width;
        c.fillRect(p.x, p.y - p.fs * 0.32, w, 1.4);
      }
    } else {
      const i = image(p.src, e.still, Math.max(p.w, p.h) * scaleOf(c));
      if (i.img) c.drawImage(i.img, p.x, p.y, p.w, p.h);
      else blank(c, p, z, i.state === 'bad', i.since, !!o.night);
    }
  }
  c.restore();
}

function outlineEl(c: CanvasRenderingContext2D, e: El, get: Get, pad: number) {
  if (e.t === 'line') {
    const r = ready(e, get)[0];
    if (r?.path) c.stroke(r.path);
    return;
  }
  c.save();
  if (e.r) {
    const m = center(e);
    c.translate(m.x, m.y);
    c.rotate(rad(e.r));
    c.translate(-m.x, -m.y);
  }
  c.strokeRect(e.x - pad, e.y - pad, e.w + 2 * pad, e.h + 2 * pad);
  c.restore();
}
const PENCIL = '#DD5F0C';
/** The teal of selections and handles, brighter on a dark board. */
const teal = () => (night() ? '#74D8D0' : '#0A7A72');
/** `night` for one element: the colour of the dark board, or nothing for what keeps its colours. */
const dim = (e: El, order: El[], get: Get) => {
  const n = night();
  return n && !keeps(e, order, get) ? n : null;
};

/** What the last painting of the screen drew: all elements, and lines among them. */
const drawn = { all: 0, lines: 0 };
if (DEBUG) (window as any).handyDrawn = drawn;
export function paint(c: CanvasRenderingContext2D, E: Engine, dpr: number) {
  startWishes();
  drawn.all = drawn.lines = 0;
  nextFrame = Infinity;
  scene(c, E, dpr);
  fetchWishes();
}
function scene(c: CanvasRenderingContext2D, E: Engine, dpr: number) {
  const { cam, size } = E;
  const z = cam.z;
  const v = E.view();
  const px = 1 / z;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalAlpha = 1;
  c.setLineDash([]);
  const N = night();
  c.fillStyle = N ?? '#F4F7F5';
  c.fillRect(0, 0, size.w, size.h);
  // cutting-mat grid: fine marks close up, coarse ones from afar
  if (E.meta.bg !== 'none' && E.present === null) {
    let s = 20;
    while (s * z < 16) s *= 5;
    const g = s * z;
    const ox = -(((cam.x * z) % g) + g) % g,
      oy = -(((cam.y * z) % g) + g) % g;
    const X0 = Math.floor(cam.x / s),
      Y0 = Math.floor(cam.y / s);
    for (const major of [false, true]) {
      c.beginPath();
      for (let i = 0; ox + i * g <= size.w + g; i++) {
        const n = X0 + i;
        if ((((n % 5) + 5) % 5 === 0) !== major) continue;
        const x = Math.round((n * s - cam.x) * z) + 0.5;
        c.moveTo(x, 0);
        c.lineTo(x, size.h);
      }
      for (let i = 0; oy + i * g <= size.h + g; i++) {
        const n = Y0 + i;
        if ((((n % 5) + 5) % 5 === 0) !== major) continue;
        const y = Math.round((n * s - cam.y) * z) + 0.5;
        c.moveTo(0, y);
        c.lineTo(size.w, y);
      }
      c.strokeStyle = N ? (major ? 'rgba(255,255,255,.085)' : 'rgba(255,255,255,.04)') : major ? '#DDE6E1' : '#E9EFEC';
      c.lineWidth = 1;
      c.stroke();
    }
  }
  c.setTransform(dpr * z, 0, 0, dpr * z, -cam.x * z * dpr, -cam.y * z * dpr);
  const erasing = E.g?.k === 'erase' ? E.g.ids : null;
  const drafts = E.draftHidden ? [] : E.drafts();
  const gone = new Set<string>(),
    moved = new Set<string>();
  for (const d of drafts)
    for (const o of d.ops) {
      if (o.op === 'delete') gone.add(o.id);
      else if (o.op === 'update' && (o.patch.x !== undefined || o.patch.y !== undefined)) moved.add(o.id);
    }
  const ghosts = E.showHidden && E.leads();
  for (let e of E.order) {
    const veiled = ghosts && (e.hid || E.hidden.has(e.id));
    if (veiled && e.hid) e = openUp(e);
    const line = e.t === 'line';
    const b = line ? lineBox(e, E.get) : bounds(e, E.get);
    if (!overlaps(b, v, line ? 0 : e.t === 'frame' ? 40 : 10)) continue;
    if (!line && Math.max(e.w, e.h) * z < 1.2) continue;
    // notes that a draft moves step back at their old place, so the draft can be read
    if (erasing?.has(e.id) || gone.has(e.id)) c.globalAlpha = 0.25;
    else if (moved.has(e.id) && !E.sel.has(e.id)) c.globalAlpha = 0.12;
    else if (veiled) c.globalAlpha = 0.4;
    drawn.all++;
    if (line) drawn.lines++;
    paintEl(c, e, E.get, z, {
      noText: E.editing?.id === e.id && e.t !== 'table' && e.t !== 'line' && e.t !== 'frame',
      mask: E.masked(e),
      night: dim(e, E.order, E.get),
    });
    c.globalAlpha = 1;
    if (veiled) {
      c.strokeStyle = N ? '#A3B4AD' : '#5B6A64';
      c.lineWidth = 1.2 * px;
      c.setLineDash([2 * px, 4 * px]);
      outlineEl(c, e, E.get, 1.5 * px);
      c.setLineDash([]);
    }
  }
  if (E.ghost) paintEl(c, E.ghost, (i) => E.els.get(i), z, { night: dim(E.ghost, E.order, E.get) });
  drafts.forEach((d) => draft(c, E, d, z, v));
  if (E.present !== null || E.watching !== null) {
    // only the slide is on stage
    const s = E.stage();
    if (s) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const a = E.toScreen(s),
        w = s.w * z,
        h = s.h * z;
      c.fillStyle = N ? '#070A09' : '#10312A';
      c.fillRect(0, 0, size.w, Math.max(0, a.y));
      c.fillRect(0, a.y + h, size.w, Math.max(0, size.h - a.y - h));
      c.fillRect(0, a.y, Math.max(0, a.x), h);
      c.fillRect(a.x + w, a.y, Math.max(0, size.w - a.x - w), h);
    }
    lasers(c, E, dpr);
    return;
  }
  lasers(c, E, dpr);
  c.setTransform(dpr * z, 0, 0, dpr * z, -cam.x * z * dpr, -cam.y * z * dpr);

  // overlay
  c.lineWidth = 2 * px;
  c.strokeStyle = '#E0A800';
  for (const i of E.found) {
    const e = E.els.get(i);
    if (e) outlineEl(c, e, E.get, 6 * px);
  }
  if (!E.net.crowd)
    for (const p of E.peers()) {
      if (!p.sel?.length) continue;
      c.strokeStyle = p.color;
      c.lineWidth = 1.5 * px;
      for (const i of p.sel.slice(0, 60)) {
        const e = E.els.get(i);
        if (e) outlineEl(c, e, E.get, 3 * px);
      }
    }
  if (E.hover && (E.g || E.tool === 'line')) {
    const e = E.els.get(E.hover);
    if (e) {
      c.strokeStyle = teal();
      c.lineWidth = 2 * px;
      outlineEl(c, e, E.get, 3 * px);
      for (const s of SIDES) {
        const q = sidePoint(e, s);
        c.beginPath();
        c.arc(q.x, q.y, (E.hoverSide === s ? 6 : 3.5) * px, 0, 7);
        c.fillStyle = E.hoverSide === s ? teal() : '#fff';
        c.fill();
        c.stroke();
      }
    }
  }
  c.strokeStyle = teal();
  const sel = E.selected();
  c.lineWidth = 1.5 * px;
  if (sel.length > 1) {
    c.globalAlpha = 0.55;
    for (const e of sel.slice(0, 400)) outlineEl(c, e, E.get, 2 * px);
    c.globalAlpha = 1;
    const b = E.selBox();
    if (b) c.strokeRect(b.x - 5 * px, b.y - 5 * px, b.w + 10 * px, b.h + 10 * px);
  } else if (sel[0] && E.editing?.id !== sel[0].id) {
    if (sel[0].t === 'line') {
      c.globalAlpha = 0.25;
      c.lineWidth = 8 * px;
      c.lineCap = 'round';
      c.setLineDash([]);
      outlineEl(c, sel[0], E.get, 0);
      c.globalAlpha = 1;
    } else outlineEl(c, sel[0], E.get, 5 * px);
  }
  if (E.marquee) {
    const b = E.marquee;
    c.fillStyle = 'rgba(10,122,114,.08)';
    c.fillRect(b.x, b.y, b.w, b.h);
    c.lineWidth = px;
    c.strokeRect(b.x, b.y, b.w, b.h);
  }
  c.strokeStyle = teal();
  c.fillStyle = 'rgba(10,122,114,.10)';
  c.lineWidth = 2 * px;
  for (const b of E.cells) {
    c.fillRect(b.x, b.y, b.w, b.h);
    c.strokeRect(b.x, b.y, b.w, b.h);
  }
  if (E.edge) {
    const t = E.els.get(E.edge.t.id);
    if (t) {
      const l = tableLayout(t);
      const at = (E.edge.row ? l.rows : l.cols).slice(0, E.edge.i + 1).reduce((a, b) => a + b, 0);
      c.lineWidth = 3 * px;
      c.beginPath();
      if (E.edge.row) {
        c.moveTo(t.x, t.y + at);
        c.lineTo(t.x + t.w, t.y + at);
      } else {
        c.moveTo(t.x + at, t.y);
        c.lineTo(t.x + at, t.y + t.h);
      }
      c.stroke();
    }
  }
  c.strokeStyle = '#D2342A';
  c.lineWidth = px;
  for (const g of E.guides) {
    c.beginPath();
    if (g.x !== undefined) {
      c.moveTo(g.x, g.a - 12 * px);
      c.lineTo(g.x, g.b + 12 * px);
    } else {
      c.moveTo(g.a - 12 * px, g.y!);
      c.lineTo(g.b + 12 * px, g.y!);
    }
    c.stroke();
  }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!E.g || E.g.k === 'resize' || E.g.k === 'end' || E.g.k === 'bend')
    for (const { h, p } of E.handles()) {
      c.beginPath();
      c.lineWidth = 1.5;
      if (h === 'rot') {
        c.arc(p.x, p.y, 6, 0, 7);
        c.fillStyle = '#fff';
        c.strokeStyle = teal();
        c.fill();
        c.stroke();
        c.beginPath();
        c.arc(p.x, p.y, 2, 0, 7);
        c.fillStyle = teal();
        c.fill();
        continue;
      }
      if (h.startsWith('c-')) {
        c.arc(p.x, p.y, 4.5, 0, 7);
        c.fillStyle = teal();
        c.globalAlpha = 0.5;
        c.fill();
        c.globalAlpha = 1;
        continue;
      }
      if (h.startsWith('m-')) {
        c.arc(p.x, p.y, 4.5, 0, 7);
        c.fillStyle = '#fff';
        c.strokeStyle = teal();
        c.globalAlpha = 0.7;
        c.fill();
        c.stroke();
        c.globalAlpha = 1;
        continue;
      } // pull it to bend the line here
      if (h.startsWith('p-')) {
        c.arc(p.x, p.y, 5.5, 0, 7);
        c.fillStyle = teal();
        c.strokeStyle = '#fff';
        c.fill();
        c.stroke();
        continue;
      }
      if (h === 'from' || h === 'to') c.arc(p.x, p.y, 6, 0, 7);
      else c.rect(p.x - 4.5, p.y - 4.5, 9, 9);
      c.fillStyle = '#fff';
      c.strokeStyle = teal();
      c.fill();
      c.stroke();
    }
}

/** Laser pointer of whoever is presenting: a dot with a short fading tail. */
function lasers(c: CanvasRenderingContext2D, E: Engine, dpr: number) {
  const now = performance.now();
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.lineCap = 'round';
  c.strokeStyle = c.fillStyle = '#E5261A';
  for (const [k, l] of E.trails) {
    const on = l.filter((q) => now - q.t < 700);
    if (!on.length) {
      E.trails.delete(k);
      continue;
    }
    nextFrame = Math.min(nextFrame, now + 16);
    for (let i = 1; i < on.length; i++) {
      const f = 1 - (now - on[i].t) / 700;
      const a = E.toScreen(on[i - 1]),
        b = E.toScreen(on[i]);
      c.globalAlpha = f * 0.75;
      c.lineWidth = 1 + 6 * f;
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    const p = E.toScreen(on[on.length - 1]);
    c.globalAlpha = Math.min(1, (1 - (now - on[on.length - 1].t) / 700) * 1.6);
    c.beginPath();
    c.arc(p.x, p.y, 6, 0, 7);
    c.fill();
  }
  c.globalAlpha = 1;
}

/** Agents write in pencil: their drafts are hatched and outlined until somebody accepts them. */
function draft(c: CanvasRenderingContext2D, E: Engine, d: Change, z: number, v: Box) {
  const px = 1 / z;
  const after = preview(E.els, d.ops);
  const G: Get = (i) => after.get(i);
  c.save();
  const ids = [...new Set(d.ops.map((o) => (o.op === 'add' ? o.el.id : o.id)))];
  const list = ids
    .map((i) => after.get(i))
    .filter((e): e is El => !!e)
    .sort((a, b) => (a.t === 'frame' ? 0 : 1) - (b.t === 'frame' ? 0 : 1) || a.z - b.z);
  const under = night() ? [...E.order, ...list] : list;
  for (const e of list) {
    const old = E.els.get(e.id);
    const b = bounds(e, G);
    if (!overlaps(b, v, 40) && !(old && overlaps(bounds(old, E.get), v))) continue;
    if (old && old.t !== 'line' && (old.x !== e.x || old.y !== e.y)) {
      const p = center(old),
        q = center(e);
      c.strokeStyle = PENCIL;
      c.globalAlpha = 0.45;
      c.lineWidth = 1.2 * px;
      c.setLineDash([3 * px, 4 * px]);
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(q.x, q.y);
      c.stroke();
    }
    c.globalAlpha = 0.72;
    c.setLineDash([]);
    paintEl(c, e, G, z, { night: dim(e, under, G) });
    c.globalAlpha = 1;
    if (e.t !== 'line') {
      c.save();
      if (e.r) {
        const m = center(e);
        c.translate(m.x, m.y);
        c.rotate(rad(e.r));
        c.translate(-m.x, -m.y);
      }
      if (e.t !== 'frame') {
        c.beginPath();
        c.rect(e.x, e.y, e.w, e.h);
        c.clip();
        c.beginPath();
        const s = Math.max(9, 9 * px);
        for (let i = -e.h; i < e.w; i += s) {
          c.moveTo(e.x + i, e.y + e.h);
          c.lineTo(e.x + i + e.h, e.y);
        }
        c.strokeStyle = PENCIL;
        c.globalAlpha = 0.16;
        c.lineWidth = px;
        c.stroke();
      }
      c.restore();
      c.globalAlpha = 1;
      c.strokeStyle = PENCIL;
      c.lineWidth = 1.6 * px;
      c.setLineDash([7 * px, 4 * px]);
      outlineEl(c, e, G, 2 * px);
    }
  }
  c.strokeStyle = '#D2342A';
  c.lineWidth = 2 * px;
  c.setLineDash([]);
  for (const o of d.ops)
    if (o.op === 'delete') {
      const e = E.els.get(o.id);
      if (!e || e.t === 'line') continue;
      const b = bounds(e, E.get);
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x + b.w, b.y + b.h);
      c.moveTo(b.x + b.w, b.y);
      c.lineTo(b.x, b.y + b.h);
      c.stroke();
    }
  c.restore();
}

export function minimap(
  c: CanvasRenderingContext2D,
  E: Engine,
  w: number,
  h: number,
  dpr: number,
): { k: number; ox: number; oy: number } {
  const v = E.view();
  const b = union([E.content() ?? v, v])!;
  const k = Math.min((w - 12) / b.w, (h - 12) / b.h);
  const ox = (w - b.w * k) / 2 - b.x * k,
    oy = (h - b.h * k) / 2 - b.y * k;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  for (const e of E.order) {
    if (e.t === 'line') continue;
    const flat = e.hid
      ? '#DDE7E2'
      : e.t === 'frame'
        ? '#fff'
        : e.t === 'text' || e.t === 'draw'
          ? '#9FAFA8'
          : (FILLS[e.color ?? ''] ??
            (e.color?.startsWith('#') ? e.color : e.t === 'sticky' ? FILLS.yellow : '#C6D2CC'));
    c.fillStyle = night() && !(e.t === 'sticky' && !e.hid && vivid(e.color)) ? shade(flat) : flat;
    const x = e.x * k + ox,
      y = e.y * k + oy,
      W = Math.max(1.5, e.w * k),
      H = Math.max(1.5, e.h * k);
    if (e.t === 'draw') {
      c.globalAlpha = 0.3;
      c.fillRect(x, y, W, H);
      c.globalAlpha = 1;
    } else c.fillRect(x, y, W, H);
    if (e.t === 'frame') {
      c.strokeStyle = night() ? '#4A5B54' : '#C3CEC9';
      c.lineWidth = 0.75;
      c.strokeRect(x, y, W, H);
    }
  }
  c.strokeStyle = teal();
  c.lineWidth = 1.5;
  c.strokeRect(v.x * k + ox, v.y * k + oy, v.w * k, v.h * k);
  return { k, ox, oy };
}
/** Page shape, from the page picture if there is one, otherwise from the document. */
export const pageRatio = (src: string, n: number) =>
  new Promise<number>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i.naturalHeight / i.naturalWidth);
    i.onerror = () =>
      import('./pdfdoc').then((m) => m.missingPage(src, n, false).then((c) => c.height / c.width)).then(ok, no);
    i.src = src.replace(/\.pdf$/, `.p${n}.jpg`);
  });
export const linkEnds =
  (E: Engine) =>
  (e: El): [Pt, Pt] => {
    const r = route(e, E.get).pts;
    return [r[0], r[r.length - 1]];
  };
/** A picture of a part of the board. By day unless `dark` says so: a printed page stays white. */
export function renderBox(E: Engine, b: Box, scale: number, dark = false): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.round(b.w * scale);
  cv.height = Math.round(b.h * scale);
  const c = cv.getContext('2d')!;
  c.fillStyle = dark && night() ? shade('#FFFFFF') : '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);
  for (const e of E.order)
    if (overlaps(bounds(e, E.get), b, 40))
      paintEl(c, e, E.get, scale, { mask: E.masked(e), night: dark && dim(e, E.order, E.get) });
  return cv;
}
