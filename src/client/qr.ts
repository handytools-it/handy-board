// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A QR code for a short text, drawn here so that no key ever leaves the page. Written from the standard (ISO/IEC 18004): bytes, the lowest level of error correction, sizes 1 to 9, which hold up to 230 bytes. */
const EC = [7, 10, 15, 20, 26, 18, 20, 24, 30],
  BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2],
  TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
const EXP: number[] = [],
  LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 256) x ^= 0x11d;
}
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
/** The check bytes of one block (Reed-Solomon over GF(256)). */
export function checkBytes(data: number[], n: number) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= mul(g[j], EXP[i]);
    }
    g = next;
  }
  const r = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ r.shift()!;
    r.push(0);
    for (let j = 0; j < n; j++) r[j] ^= mul(g[j + 1], f);
  }
  return r;
}
/** Remainder of a division of bit strings, for the few bits that say how the code is built (BCH). */
const rest = (v: number, poly: number, len: number) => {
  let r = v << len;
  for (let i = 31 - Math.clz32(r); i >= len; i--) if (r & (1 << i)) r ^= poly << (i - len);
  return r;
};
const MASKS: ((y: number, x: number) => boolean)[] = [
  (y, x) => (y + x) % 2 === 0,
  (y) => y % 2 === 0,
  (_, x) => x % 3 === 0,
  (y, x) => (y + x) % 3 === 0,
  (y, x) => ((y >> 1) + Math.floor(x / 3)) % 2 === 0,
  (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
  (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0,
  (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
];

/** How bad a finished code is to read: long runs, blocks, shapes that look like the corner squares, too much of one colour. */
function penalty(m: boolean[][]) {
  const n = m.length;
  let p = 0,
    dark = 0;
  const line = (get: (i: number, j: number) => boolean) => {
    for (let i = 0; i < n; i++) {
      let run = 1;
      for (let j = 1; j <= n; j++) {
        if (j < n && get(i, j) === get(i, j - 1)) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      for (let j = 0; j + 10 < n; j++) {
        const s = Array.from({ length: 11 }, (_, k) => (get(i, j + k) ? '1' : '0')).join('');
        if (s === '10111010000' || s === '00001011101') p += 40;
      }
    }
  };
  line((i, j) => m[i][j]);
  line((i, j) => m[j][i]);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (y + 1 < n && x + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1])
        p += 3;
    }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}
/** The code as rows of dark (true) and light squares. Null when the text is too long. */
export function qr(text: string, mask?: number): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  const v = TOTAL.findIndex((t, i) => bytes.length <= t - EC[i] * BLOCKS[i] - 2) + 1;
  if (!v) return null;
  const room = TOTAL[v - 1] - EC[v - 1] * BLOCKS[v - 1],
    bits: number[] = [];
  const put = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  const per = room / BLOCKS[v - 1],
    blocks = Array.from({ length: BLOCKS[v - 1] }, (_, i) => data.slice(i * per, (i + 1) * per)),
    checks = blocks.map((b) => checkBytes(b, EC[v - 1]));
  const words: number[] = [];
  for (let i = 0; i < per; i++) for (const b of blocks) words.push(b[i]);
  for (let i = 0; i < EC[v - 1]; i++) for (const c of checks) words.push(c[i]);

  const n = 17 + 4 * v,
    m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false)),
    fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (y: number, x: number, d: boolean) => {
    if (y >= 0 && y < n && x >= 0 && x < n) {
      m[y][x] = d;
      fixed[y][x] = true;
    }
  };
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cy, cx] of [
    [3, 3],
    [3, n - 4],
    [n - 4, 3],
  ])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dy), Math.abs(dx));
        set(cy + dy, cx + dx, d !== 2 && d !== 4);
      }
  const al = ALIGN[v - 1];
  for (const cy of al)
    for (const cx of al) {
      if ((cy === 6 && cx === 6) || (cy === 6 && cx === n - 7) || (cy === n - 7 && cx === 6)) continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) set(cy + dy, cx + dx, Math.max(Math.abs(dy), Math.abs(dx)) !== 1);
    }
  const format = (k: number) => {
    const d = (1 << 3) | k,
      f = ((d << 10) | rest(d, 0x537, 10)) ^ 0x5412;
    const bit = (i: number) => ((f >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
    set(7, 8, bit(6));
    set(8, 8, bit(7));
    set(8, 7, bit(8));
    for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) set(8, n - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) set(n - 15 + i, 8, bit(i));
    set(n - 8, 8, true);
  };
  format(0);
  if (v >= 7) {
    const f = (v << 12) | rest(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const d = ((f >> i) & 1) === 1,
        a = n - 11 + (i % 3),
        b = Math.floor(i / 3);
      set(b, a, d);
      set(a, b, d);
    }
  }
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let t = 0; t < n; t++)
      for (let j = 0; j < 2; j++) {
        const x = right - j,
          y = ((right + 1) & 2) === 0 ? n - 1 - t : t;
        if (!fixed[y][x] && k < words.length * 8) {
          m[y][x] = ((words[k >> 3] >> (7 - (k & 7))) & 1) === 1;
          k++;
        }
      }
  }
  const turn = (i: number) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[i](y, x)) m[y][x] = !m[y][x];
  };
  let best = mask ?? 0,
    low = Infinity;
  if (mask === undefined)
    for (let i = 0; i < 8; i++) {
      turn(i);
      format(i);
      const p = penalty(m);
      if (p < low) {
        low = p;
        best = i;
      }
      turn(i);
    }
  turn(best);
  format(best);
  return m;
}
/** The code as one SVG path, with the quiet border it needs. */
export const qrPath = (m: boolean[][]) =>
  m.map((r, y) => r.map((d, x) => (d ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
