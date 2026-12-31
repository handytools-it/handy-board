// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { one } from './db';
import { DATA } from './env';
import type { Box, Get } from '../shared/geometry';
import { faceOf, sheet } from '../shared/face';
import { visualBounds } from '../shared/svg';
import type { El, Meta } from '../shared/types';
import { pngOf } from './render';
import { onQuiet, glance } from './rooms';

/** Pictures of boards for the list. Each is drawn once after a change, when the last person leaves or when somebody asks first, and kept on the disk. A new version of the program may draw differently, so it starts its own folder. */
const me = statSync(import.meta.filename),
  ALL = path.join(DATA, 'thumbs'),
  DIR = path.join(ALL, Math.round(me.mtimeMs).toString(36) + '-' + me.size.toString(36));
mkdirSync(DIR, { recursive: true });
for (const d of readdirSync(ALL))
  if (path.join(ALL, d) !== DIR) rmSync(path.join(ALL, d), { recursive: true, force: true });
const drawing = new Map<string, Promise<Buffer | null>>();
const mine = (id: string) => readdirSync(DIR).filter((f) => f.startsWith(id + '.'));
export const dropThumbs = (id: string) => {
  for (const f of mine(id)) rmSync(path.join(DIR, f), { force: true });
};
// boardSvg adds a margin of 40 around a box, so it is taken away first and the picture is exactly what was chosen
const draw = (id: string, l: El[], get: Get, box: Box | null, night: boolean) =>
  pngOf(id, l, get, {
    box: box ? { x: box.x + 40, y: box.y + 40, w: box.w - 80, h: box.h - 80 } : undefined,
    max: 640,
    scale: box ? 4 : undefined,
    night,
    wait: 40 /* people and agents who wait for a picture come first */,
  });
/** What the picture would be with this choice, before anybody saves it, and the part of the board it shows. */
export async function tryFace(
  id: string,
  face: Meta['face'] | 'now',
  night: boolean,
): Promise<{ png: Buffer; box: Box; face: Meta['face'] } | null> {
  const { els, get, meta } = glance(id, (r) => r.view(false));
  const l = meta.priv ? [] : [...els.values()];
  if (!l.length) return null;
  const f = face === 'now' ? meta.face : face,
    box = f && f !== 'all' ? f : faceOf(f, l, get);
  return { png: await draw(id, l, get, box, night), box: box ?? sheet(visualBounds(l, get)!), face: f };
}
/** Is this picture ready, or being drawn for somebody already? Then asking for it costs nothing more. */
export const drawn = (id: string, at: number, night: boolean) => {
  const name = `${id}.${at}${night ? 'n' : ''}.png`;
  return drawing.has(name) || existsSync(path.join(DIR, name));
};
/** The picture of a board as it was saved at `at`; null when there is nothing to show. */
export function thumb(id: string, at: number, night: boolean): Promise<Buffer | null> {
  const name = `${id}.${at}${night ? 'n' : ''}.png`,
    file = path.join(DIR, name);
  let p = drawing.get(name);
  if (p) return p;
  p = (async () => {
    if (existsSync(file)) return readFile(file);
    const { els, get, meta } = glance(id, (r) => r.view(false));
    const l = meta.priv ? [] : [...els.values()];
    if (!l.length) return null;
    const png = await draw(id, l, get, faceOf(meta.face, l, get), night);
    const now = one('SELECT updated FROM boards WHERE id=?', id)?.updated;
    if (now === at) {
      for (const f of mine(id)) if (f.endsWith('n.png') === night) rmSync(path.join(DIR, f), { force: true });
      await writeFile(file, png).catch(() => {});
    }
    return png;
  })().finally(() => drawing.delete(name));
  drawing.set(name, p);
  return p;
}
// Whoever leaves a board usually looks at the list next: by then the picture is ready. The dark one only where somebody has used it
onQuiet((id) => {
  const at = one('SELECT updated FROM boards WHERE id=? AND deleted IS NULL', id)?.updated;
  if (!at) return;
  const dark = mine(id).some((f) => f.endsWith('n.png'));
  void thumb(id, at, false)
    .then(() => (dark ? thumb(id, at, true) : null))
    .catch((e) => console.error('thumb', id, (e as Error).message));
});
