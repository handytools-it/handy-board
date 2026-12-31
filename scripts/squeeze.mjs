// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Writes a smaller copy (.br and .gz) next to every text file of the app. On a server Caddy could do it, but the program on one's own computer has nothing in front of it, and there every guest downloads the app through that computer's upload.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
const root = process.argv[2];
let was = 0,
  now = 0;
for (const dir of ['assets', 'pdfjs']) {
  const at = path.join(root, dir);
  if (!existsSync(at)) continue;
  for (const f of readdirSync(at, { recursive: true })) {
    if (!/\.(m?js|css|svg|json|wasm)$/.test(f)) continue;
    const p = path.join(at, f),
      b = readFileSync(p);
    if (b.length < 1400) continue;
    const br = brotliCompressSync(b, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length },
    });
    if (br.length > b.length * 0.95) continue;
    writeFileSync(p + '.br', br);
    writeFileSync(p + '.gz', gzipSync(b, { level: 9 }));
    was += b.length;
    now += br.length;
  }
}
console.log(`smaller copies: ${Math.round(was / 1024)} KB -> ${Math.round(now / 1024)} KB`);
