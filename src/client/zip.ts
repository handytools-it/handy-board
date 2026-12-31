// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Reads a .zip with boards: the copy of all boards from the program on a computer (src/server/zip.ts), or files somebody packed by hand. Plain archives only: entries stored or deflated, no password, no 64-bit sizes. Written from the public description of the format (PKWARE APPNOTE.TXT). */
export async function unzip(buf: ArrayBuffer): Promise<{ name: string; data: Uint8Array }[]> {
  const v = new DataView(buf),
    u = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = v.getUint16(e + 10, true),
    out: { name: string; data: Uint8Array }[] = [];
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('not a zip');
    const p0 = p,
      how = v.getUint16(p + 10, true),
      size = v.getUint32(p + 20, true),
      nl = v.getUint16(p + 28, true),
      at = v.getUint32(p + 42, true),
      name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true),
      raw = u.slice(from, from + size);
    if (how === 0) out.push({ name, data: raw });
    else if (how === 8)
      out.push({ name, data: await unpack(raw, v.getUint32(p0 + 24, true), v.getUint32(p0 + 16, true)) });
  }
  return out;
}
/** One packed entry. The browser unpacks it; a browser that cannot (Safari and Firefox from before 2023 have no 'deflate-raw') gets it unpacked here, and checked against the sum kept in the file. */
async function unpack(raw: Uint8Array<ArrayBuffer>, size: number, sum: number): Promise<Uint8Array> {
  let s: DecompressionStream;
  try {
    s = new DecompressionStream('deflate-raw');
  } catch {
    const data = inflate(raw, size);
    if (crc(data) !== sum) throw new Error('damaged');
    return data;
  }
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(s)).arrayBuffer());
}
/** The check sum of a .zip entry (CRC-32). */
function crc(d: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < d.length; i++) {
    c ^= d[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

/** How long codes are turned into a way to read them: for every length, the first code of that length and where its symbols start in `sym` (RFC 1951, 3.2.2). */
interface Codes {
  count: Uint16Array;
  first: Uint16Array;
  from: Uint16Array;
  sym: Uint16Array;
}
function codes(lens: ArrayLike<number>): Codes {
  const count = new Uint16Array(16),
    first = new Uint16Array(16),
    from = new Uint16Array(16),
    sym = new Uint16Array(lens.length);
  for (let i = 0; i < lens.length; i++) count[lens[i]]++;
  count[0] = 0;
  for (let l = 1, code = 0, at = 0; l < 16; l++) {
    code = (code + count[l - 1]) << 1;
    first[l] = code;
    from[l] = at;
    at += count[l];
  }
  const next = from.slice();
  for (let i = 0; i < lens.length; i++) if (lens[i]) sym[next[lens[i]]++] = i;
  return { count, first, from, sym };
}
// lengths 3 to 258 and distances 1 to 32768: where each code starts and how many more bits follow it (RFC 1951, 3.2.5)
const LEN = Array.from({ length: 29 }, (_, i) => (i < 8 || i === 28 ? 0 : (i - 4) >> 2)),
  LEN0 = LEN.map((_, i) => (i === 28 ? 258 : 3 + LEN.slice(0, i).reduce((a, b) => a + (1 << b), 0))),
  DIST = Array.from({ length: 30 }, (_, i) => (i < 4 ? 0 : (i - 2) >> 1)),
  DIST0 = DIST.map((_, i) => 1 + DIST.slice(0, i).reduce((a, b) => a + (1 << b), 0)),
  ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
let fixed: [Codes, Codes] | null = null;
/** Unpacks "deflate" data without the browser's help. Written for this project from the public description of the format (RFC 1951). `size` is how long the result has to be. */
export function inflate(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0,
    held = 0,
    n = 0,
    o = 0;
  const bits = (c: number) => {
    while (n < c) {
      if (at >= src.length) throw new Error('damaged');
      held |= src[at++] << n;
      n += 8;
    }
    const v = held & ((1 << c) - 1);
    held >>>= c;
    n -= c;
    return v;
  };
  const read = (t: Codes) => {
    for (let l = 1, code = 0; l < 16; l++) {
      code = (code << 1) | bits(1);
      const i = code - t.first[l];
      if (i >= 0 && i < t.count[l]) return t.sym[t.from[l] + i];
    }
    throw new Error('damaged');
  };
  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);
    if (kind === 0) {
      held = n = 0;
      const len = src[at] | (src[at + 1] << 8);
      if (at + 4 + len > src.length || (len ^ 0xffff) !== (src[at + 2] | (src[at + 3] << 8)) || o + len > size)
        throw new Error('damaged');
      out.set(src.subarray(at + 4, at + 4 + len), o);
      at += 4 + len;
      o += len;
      continue;
    }
    if (kind === 3) throw new Error('damaged');
    let lit: Codes, dist: Codes;
    if (kind === 1)
      [lit, dist] = fixed ??= [
        codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))),
        codes(new Array(30).fill(5)),
      ];
    else {
      const nl = bits(5) + 257,
        nd = bits(5) + 1,
        nc = bits(4) + 4,
        first = new Array(19).fill(0);
      for (let i = 0; i < nc; i++) first[ORDER[i]] = bits(3);
      const t = codes(first),
        lens: number[] = [];
      while (lens.length < nl + nd) {
        const s = read(t);
        if (s < 16) lens.push(s);
        else {
          const prev = s === 16 ? lens[lens.length - 1] : 0,
            times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
          if (prev === undefined) throw new Error('damaged');
          for (let i = 0; i < times; i++) lens.push(prev);
        }
      }
      if (lens.length > nl + nd) throw new Error('damaged');
      lit = codes(lens.slice(0, nl));
      dist = codes(lens.slice(nl));
    }
    for (;;) {
      const s = read(lit);
      if (s === 256) break;
      if (s < 256) {
        if (o >= size) throw new Error('damaged');
        out[o++] = s;
        continue;
      }
      if (s > 285) throw new Error('damaged');
      const len = LEN0[s - 257] + bits(LEN[s - 257]),
        d = read(dist);
      if (d > 29) throw new Error('damaged');
      const back = DIST0[d] + bits(DIST[d]);
      if (back > o || o + len > size) throw new Error('damaged');
      for (let i = 0; i < len; i++, o++) out[o] = out[o - back];
    }
  }
  if (o !== size) throw new Error('damaged');
  return out;
}
/** The boards in a file somebody picked: one board file, or a .zip with several. What is not a board is left out. */
export async function boardsIn(
  f: File,
): Promise<{ title?: string; els: unknown[]; files?: Record<string, string>; askRight?: Record<string, string[]> }[]> {
  const read = (t: string) => {
    try {
      const j = JSON.parse(t);
      return Array.isArray(j?.els) ? [j] : [];
    } catch {
      return [];
    }
  };
  if (!/\.zip$/i.test(f.name) && !/zip/.test(f.type)) return read(await f.text());
  try {
    return (await unzip(await f.arrayBuffer()))
      .filter((x) => /\.json$/i.test(x.name) && !x.name.startsWith('__MACOSX/'))
      .flatMap((x) => read(new TextDecoder().decode(x.data)));
  } catch {
    return [];
  }
}
