// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Reads a .zip with boards: the copy of all boards from the program on a computer (src/server/zip.ts), or files somebody packed by hand. Plain archives only: entries stored or deflated, no password, no 64-bit sizes. Written from the public description of the format (PKWARE APPNOTE.TXT). */
/** The local copy can carry 150 MB of pictures as base64 in one board (the local import accepts 230 MB); ordinary board files fit within 70 MB. Count, size of the file and sum match what the writer can make: one entry is read at a time, so a large copy does not have to fit in memory. */
export const ZIP_LIMITS = { entries: 65000, entry: 230e6, total: 16e9, input: 4.2e9 };
/** `wanted`: what is not asked for is left out before its packed data is looked at. */
async function* entries(
  file: Blob,
  wanted: (name: string) => boolean = () => true,
): AsyncGenerator<{ name: string; data: Uint8Array }> {
  if (file.size > ZIP_LIMITS.input) throw new Error('damaged');
  const part = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const tailAt = Math.max(0, file.size - 22 - 65535),
    tail = await part(tailAt, file.size);
  let z = tail.byteLength - 22;
  while (
    z >= 0 &&
    (tail.getUint32(z, true) !== 0x06054b50 || z + 22 + tail.getUint16(z + 20, true) !== tail.byteLength)
  )
    z--;
  if (z < 0) throw new Error('not a zip');
  const n = tail.getUint16(z + 10, true),
    directory = tail.getUint32(z + 16, true),
    length = tail.getUint32(z + 12, true),
    end = tailAt + z;
  if (
    n > ZIP_LIMITS.entries ||
    tail.getUint16(z + 4, true) ||
    tail.getUint16(z + 6, true) ||
    tail.getUint16(z + 8, true) !== n ||
    directory + length !== end ||
    length > 64e6
  )
    throw new Error('damaged');
  // the list of what is inside; the entries themselves are read one by one
  const v = await part(directory, end),
    e = length,
    u = new Uint8Array(v.buffer);
  let p = 0,
    total = 0;
  for (let i = 0; i < n; i++) {
    if (p + 46 > e || v.getUint32(p, true) !== 0x02014b50) throw new Error('not a zip');
    const how = v.getUint16(p + 10, true),
      flags = v.getUint16(p + 8, true),
      size = v.getUint32(p + 20, true),
      plain = v.getUint32(p + 24, true),
      sum = v.getUint32(p + 16, true),
      nl = v.getUint16(p + 28, true),
      at = v.getUint32(p + 42, true),
      next = p + 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (next > e) throw new Error('damaged');
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    p = next;
    if (!wanted(name)) continue;
    if (
      flags & 1 ||
      (how !== 0 && how !== 8) ||
      plain > ZIP_LIMITS.entry ||
      plain > ZIP_LIMITS.total - total ||
      at + 30 > directory
    )
      throw new Error('damaged');
    const h = await part(at, at + 30);
    if (h.getUint32(0, true) !== 0x04034b50) throw new Error('damaged');
    const from = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    if (from + size > directory) throw new Error('damaged');
    const raw = new Uint8Array((await part(from, from + size)).buffer as ArrayBuffer);
    const data = how === 0 ? raw : await unpack(raw, plain, ZIP_LIMITS.total - total);
    if (data.length !== plain || crc(data) !== sum) throw new Error('damaged');
    total += data.length;
    yield { name, data };
  }
  if (p !== e) throw new Error('damaged');
}
export async function unzip(buf: ArrayBuffer): Promise<{ name: string; data: Uint8Array }[]> {
  const out: { name: string; data: Uint8Array }[] = [];
  for await (const entry of entries(new Blob([buf]))) out.push(entry);
  return out;
}
/** Read actual output a chunk at a time: the size in an archive is only a claim. Stop the producer as soon as it exceeds either budget, including a false declared size. */
async function unpack(raw: Uint8Array<ArrayBuffer>, size: number, left: number): Promise<Uint8Array> {
  const limit = Math.min(size, ZIP_LIMITS.entry, left);
  let s: DecompressionStream;
  try {
    s = new DecompressionStream('deflate-raw');
  } catch {
    return inflate(raw, size);
  }
  const reader = new Blob([raw]).stream().pipeThrough(s).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw new Error('damaged');
      chunks.push(value);
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    reader.releaseLock();
  }
  if (length !== size) throw new Error('damaged');
  const data = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    data.set(chunk, at);
    at += chunk.length;
  }
  return data;
}
/** The check sum of a .zip entry (CRC-32). */
const sums = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  return c >>> 0;
});
function crc(d: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < d.length; i++) c = (c >>> 8) ^ sums[(c ^ d[i]) & 255];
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
  if (!Number.isSafeInteger(size) || size < 0 || size > ZIP_LIMITS.entry) throw new Error('damaged');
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
export type FromFile = {
  title?: string;
  els: unknown[];
  files?: Record<string, string>;
  askRight?: Record<string, string[]>;
};
/** The boards in a file somebody picked: one board file, or a .zip with several, given one at a time. What is not a board is left out. Throws when the archive is damaged or too big, after the boards that could still be read. */
export async function* eachBoard(f: File): AsyncGenerator<FromFile> {
  const read = (t: string): FromFile | undefined => {
    try {
      const j = JSON.parse(t);
      return Array.isArray(j?.els) ? j : undefined;
    } catch {
      return undefined;
    }
  };
  if (!/\.zip$/i.test(f.name) && !/zip/.test(f.type)) {
    const j = f.size > ZIP_LIMITS.entry ? undefined : read(await f.text());
    if (j) yield j;
    return;
  }
  const board = (name: string) => /\.json$/i.test(name) && !name.startsWith('__MACOSX/');
  for await (const x of entries(f, board)) {
    const j = read(new TextDecoder().decode(x.data));
    if (j) yield j;
  }
}
