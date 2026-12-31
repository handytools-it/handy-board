// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Which Rust libraries are inside a compiled picture maker (@resvg/resvg-js-*). The compiler leaves the paths of their sources in the file.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const TRACE = /registry[/\\]src[/\\][^/\\]+[/\\]([A-Za-z0-9_-]+?)-(\d+\.\d+\.\d+[A-Za-z0-9.+-]*)[/\\]/g;
/** Names with versions, for example "png 0.17.5". */
export const cratesIn = (file) =>
  new Set([...readFileSync(file, 'latin1').matchAll(TRACE)].map((m) => `${m[1]} ${m[2]}`));
/** What is in the picture makers under `dir`/node_modules and not on the list in assets/notices/resvg. */
export function missing(dir, list) {
  const known = new Set(list.map((x) => `${x.name} ${x.version}`)),
    base = path.join(dir, 'node_modules/@resvg'),
    lost = new Set();
  for (const d of existsSync(base) ? readdirSync(base) : [])
    for (const f of readdirSync(path.join(base, d)))
      if (f.endsWith('.node'))
        for (const c of cratesIn(path.join(base, d, f))) if (!known.has(c)) lost.add(`${c} (${d})`);
  return [...lost].sort();
}
