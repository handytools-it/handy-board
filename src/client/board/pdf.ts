// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Engine } from './engine';
import { bounds, overlaps } from '../../shared/geometry';
import { picturesAt, renderBox } from './paint';
import { SMALL, allPictures, keep } from './pics';
export interface PdfWish {
  /** every frame on its own page, or all there is on one page */ what: 'frames' | 'all';
  /** A4 for printing, or pages as large as the board, sharp when brought closer */ how: 'a4' | 'full';
  /** how far it is, from 0 to 1 */ tell?: (part: number) => void;
  /** true when nobody wants it any more */ stop?: () => boolean;
}
/** A large page is made of tiles of this many pixels: browsers do not draw one picture that big. MOST is for the whole file, so that a phone can carry it. */
const TILE = 2048,
  MOST = 900e6;
type Tile = { x: number; y: number; w: number; h: number };
/** Small PDF writer. `scale` in the answer is how many pixels one unit of the board got in full quality. */
export async function pdf(E: Engine, o: PdfWish): Promise<{ file: Blob; scale: number } | null> {
  const all = E.outside();
  const c = E.content(all),
    full = o.how === 'full';
  const boxes =
    o.what === 'frames'
      ? E.frames().map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h }))
      : c
        ? [{ x: c.x - 30, y: c.y - 30, w: c.w + 60, h: c.h + 60 }]
        : [];
  if (!boxes.length) return null;
  const inside = all.map((e) => ({ e, b: bounds(e, E.get) })).filter((x) => boxes.some((b) => overlaps(x.b, b)));
  /** The pictures of one piece of a page are fetched and held only while that piece is drawn, so a board with hundreds of photos does not need them all in memory at once.
   *  Each comes whole, unless it is so small on the page that its small copy has twice the pixels it gets. */
  const withPictures = async (q: Tile, s: number): Promise<(() => void) | null> => {
    const l = inside.filter((i) => overlaps(i.b, q, 40)).flatMap((i) => picturesAt(i.e, E.get, s));
    const whole = new Set(l.filter((x) => x.px * 2 > SMALL).map((x) => x.src)),
      small = l.map((x) => x.src).filter((x) => !whole.has(x));
    const free = keep(l.map((x) => x.src));
    await Promise.all([allPictures([...whole], 'full', 0), allPictures(small, 'small', 0)]);
    if (!o.stop?.()) return free;
    free();
    return null;
  };
  // empty places get no tile, so a board with things far apart stays small
  const cut = (b: Tile, s: number): Tile[] => {
    const t = TILE / s,
      l: Tile[] = [];
    for (let y = b.y; y < b.y + b.h; y += t)
      for (let x = b.x; x < b.x + b.w; x += t) {
        const q = { x, y, w: Math.min(t, b.x + b.w - x), h: Math.min(t, b.y + b.h - y) };
        if (inside.some((i) => overlaps(i.b, q, 40))) l.push(q);
      }
    return l;
  };
  const small = Math.min(14, ...inside.map((x) => x.e.fs || 14));
  let scale = Math.max(2, Math.min(4, 28 / small));
  if (full)
    while (
      scale > 0.25 &&
      boxes.reduce((n, b) => n + cut(b, scale).reduce((m, q) => m + q.w * q.h, 0), 0) * scale * scale > MOST
    )
      scale *= 0.85;
  const pages = boxes.map((b) =>
    full ? { b, s: scale, tiles: cut(b, scale) } : { b, s: Math.min(3, 2600 / Math.max(b.w, b.h)), tiles: [b] },
  );
  const total = pages.reduce((n, p) => n + p.tiles.length, 0);
  let done = 0;
  const parts: BlobPart[] = [];
  let len = 0;
  const off: number[] = [];
  const te = new TextEncoder();
  const put = (s: string | Uint8Array) => {
    const b = typeof s === 'string' ? te.encode(s) : s;
    parts.push(b as Uint8Array<ArrayBuffer>);
    len += b.length;
  };
  const obj = (n: number, f: () => void) => {
    off[n] = len;
    put(`${n} 0 obj\n`);
    f();
    put('\nendobj\n');
  };
  let next = 3;
  const kids: number[] = [];
  put('%PDF-1.4\n');
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'));
  for (const { b, s, tiles } of pages) {
    const [W, H] = full
      ? [b.w, b.h].map((v) => v * Math.min(0.75, 14400 / Math.max(b.w, b.h)))
      : b.w >= b.h
        ? [842, 595]
        : [595, 842];
    const edge = full ? 0 : 40;
    const k = Math.min((W - edge) / b.w, (H - edge) / b.h),
      left = (W - b.w * k) / 2,
      top = (H - b.h * k) / 2;
    const page = next++,
      body = next++;
    kids.push(page);
    let draw = '';
    const names: string[] = [];
    for (const t of tiles) {
      // two pixels more on the right and below, under the next tile, so that no thin line shows between them
      const q = {
        x: t.x,
        y: t.y,
        w: Math.min(t.w + 2 / s, b.x + b.w - t.x),
        h: Math.min(t.h + 2 / s, b.y + b.h - t.y),
      };
      const free = await withPictures(q, s);
      if (!free) return null;
      const cv = renderBox(E, q, s),
        cw = cv.width,
        ch = cv.height;
      free();
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/jpeg', full ? 0.95 : 0.92));
      cv.width = cv.height = 0;
      if (!blob) throw new Error('no picture');
      const jpg = new Uint8Array(await blob.arrayBuffer());
      if (o.stop?.()) return null;
      const n = next++;
      names.push(`/I${n} ${n} 0 R`);
      draw += `q ${(q.w * k).toFixed(3)} 0 0 ${(q.h * k).toFixed(3)} ${(left + (q.x - b.x) * k).toFixed(3)} ${(H - top - (q.y - b.y + q.h) * k).toFixed(3)} cm /I${n} Do Q\n`;
      obj(n, () => {
        put(
          `<</Type/XObject/Subtype/Image/Width ${cw}/Height ${ch}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`,
        );
        put(jpg);
        put('\nendstream');
      });
      o.tell?.(++done / total);
      await new Promise((r) => setTimeout(r));
    }
    obj(page, () =>
      put(
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W.toFixed(2)} ${H.toFixed(2)}]/Resources<</XObject<<${names.join('')}>>>>/Contents ${body} 0 R>>`,
      ),
    );
    obj(body, () => put(`<</Length ${draw.length}>>stream\n${draw}\nendstream`));
  }
  obj(2, () => put(`<</Type/Pages/Count ${kids.length}/Kids[${kids.map((n) => `${n} 0 R`).join(' ')}]>>`));
  const at = len;
  put(
    `xref\n0 ${off.length}\n0000000000 65535 f \n${off
      .slice(1)
      .map((x) => String(x).padStart(10, '0') + ' 00000 n \n')
      .join('')}trailer<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`,
  );
  return { file: new Blob(parts, { type: 'application/pdf' }), scale };
}
