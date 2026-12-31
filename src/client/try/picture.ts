// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Pictures of a board without a server: the same painter that draws the board on the screen, on a canvas nobody sees. Used for the list of boards and for the PNG file. */
import '../asksay';
import { paintEl, picturesOf } from '../board/paint';
import { allPictures, keep } from '../board/pics';
import { type Box, type Get, bounds, overlaps } from '../../shared/geometry';
import { paintOrder, visualBounds } from '../../shared/svg';
import { keeps, shade } from '../../shared/night';
import type { El } from '../../shared/types';
import { night } from '../look';

const FONTS = [
  '16px "Atkinson Hyperlegible Next"',
  'bold 16px "Atkinson Hyperlegible Next"',
  'italic 16px "Atkinson Hyperlegible Next"',
  '16px "Patrick Hand"',
  '16px "JetBrains Mono"',
];
/** `box` is exactly what the picture shows; without it the whole board with a margin. `dark` paints as on a dark screen, when the interface is dark. */
export async function pngOf(
  els: El[],
  get: Get,
  o: { box?: Box; max?: number; scale?: number; dark?: boolean } = {},
): Promise<Blob | null> {
  const all = o.box ?? visualBounds(els, get);
  if (!all) return null;
  const pad = o.box ? 0 : 40,
    b = { x: all.x - pad, y: all.y - pad, w: all.w + 2 * pad, h: all.h + 2 * pad },
    max = o.max ?? 1600,
    k = Math.min(o.scale ?? 1, max / b.w, max / b.h);
  const order = paintOrder(els).filter((e) => overlaps(bounds(e, get), b, 40));
  const pics = order.flatMap((e) => picturesOf(e, get)),
    // held until they are drawn, also when there are more of them than usually stay in memory
    free = keep(pics);
  await Promise.all([
    allPictures(pics, k < 0.3 ? 'small' : 'full'),
    ...FONTS.map((f) => document.fonts.load(f).catch(() => [])),
  ]);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(b.w * k));
  cv.height = Math.max(1, Math.round(b.h * k));
  const c = cv.getContext('2d');
  if (!c) {
    free();
    return null;
  }
  const n = o.dark ? night() : null;
  c.fillStyle = n ? shade('#FFFFFF') : '#fff';
  c.fillRect(0, 0, cv.width, cv.height);
  c.setTransform(k, 0, 0, k, -b.x * k, -b.y * k);
  for (const e of order) paintEl(c, e, get, k, { night: n && !keeps(e, order, get) ? n : null });
  free();
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}
