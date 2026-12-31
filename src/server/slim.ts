// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// A small copy of a big font, with only the shapes that one picture needs.
// Why: the picture maker (resvg 2.6.2) reads the whole font file again for every single character it draws. With our own fonts (0.1 MB) nobody notices. A font for Chinese has 10 to 50 MB, so one sign took about 2 ms and a board full of them took minutes. A copy with a few hundred signs has under 1 MB.
// Only for writing where one character is one shape (Chinese, Japanese, Korean, single signs): the copy has no rules for joining letters.
import { closeSync, openSync, readSync } from 'node:fs';

const pad4 = (n: number) => (n + 3) & ~3;
const tag = (b: Buffer, at: number) => b.toString('latin1', at, at + 4);

/** Finds the shape number of a character in a `cmap` table (formats 12 and 4). Zero: the font has no such character. */
export function glyphFinder(b: Buffer): (c: number) => number {
  let wide = -1,
    narrow = -1;
  for (let i = 0, n = b.length >= 4 ? b.readUInt16BE(2) : 0; i < n && 12 + i * 8 <= b.length; i++) {
    const r = 4 + i * 8,
      platform = b.readUInt16BE(r),
      kind = b.readUInt16BE(r + 2),
      at = b.readUInt32BE(r + 4);
    if (!(platform === 0 || (platform === 3 && (kind === 1 || kind === 10))) || at + 16 > b.length) continue;
    const format = b.readUInt16BE(at);
    if (format === 12) wide = at;
    else if (format === 4) narrow = at;
  }
  const big = (c: number) => {
    let lo = 0,
      hi = b.readUInt32BE(wide + 12) - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1,
        r = wide + 16 + mid * 12;
      if (c < b.readUInt32BE(r)) hi = mid - 1;
      else if (c > b.readUInt32BE(r + 4)) lo = mid + 1;
      else return (b.readUInt32BE(r + 8) + c - b.readUInt32BE(r)) & 0xffff;
    }
    return 0;
  };
  const small = (c: number) => {
    if (c > 0xfffe) return 0;
    const segs = b.readUInt16BE(narrow + 6) / 2,
      ends = narrow + 14,
      starts = ends + segs * 2 + 2,
      deltas = starts + segs * 2,
      offsets = deltas + segs * 2;
    let lo = 0,
      hi = segs - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (b.readUInt16BE(ends + mid * 2) < c) lo = mid + 1;
      else hi = mid;
    }
    const from = b.readUInt16BE(starts + lo * 2);
    if (lo >= segs || c < from || c > b.readUInt16BE(ends + lo * 2)) return 0;
    const off = b.readUInt16BE(offsets + lo * 2);
    if (!off) return (c + b.readUInt16BE(deltas + lo * 2)) & 0xffff;
    const g = b.readUInt16BE(offsets + lo * 2 + off + (c - from) * 2);
    return g ? (g + b.readUInt16BE(deltas + lo * 2)) & 0xffff : 0;
  };
  return (c) => {
    try {
      return (wide >= 0 ? big(c) : 0) || (narrow >= 0 ? small(c) : 0);
    } catch {
      return 0;
    }
  };
}

/** A `cmap` table with these characters only. */
function cmapOf(glyphs: Map<number, number>): Buffer {
  const groups: [number, number, number][] = [];
  for (const [c, g] of [...glyphs].sort((a, b) => a[0] - b[0])) {
    const last = groups[groups.length - 1];
    if (last && last[1] === c - 1 && last[2] + (c - last[0]) === g) last[1] = c;
    else groups.push([c, c, g]);
  }
  const b = Buffer.alloc(12 + 16 + groups.length * 12);
  b.writeUInt16BE(1, 2);
  b.writeUInt16BE(3, 4);
  b.writeUInt16BE(10, 6);
  b.writeUInt32BE(12, 8);
  b.writeUInt16BE(12, 12);
  b.writeUInt32BE(16 + groups.length * 12, 16);
  b.writeUInt32BE(groups.length, 24);
  groups.forEach(([from, to, g], i) => {
    b.writeUInt32BE(from, 28 + i * 12);
    b.writeUInt32BE(to, 32 + i * 12);
    b.writeUInt32BE(g, 36 + i * 12);
  });
  return b;
}

/** A `name` table that says only the new family name. */
function nameOf(family: string): Buffer {
  const texts: [number, string][] = [
    [1, family],
    [2, 'Regular'],
    [4, family],
    [6, family.replace(/[^A-Za-z0-9]/g, '') || 'Font'],
  ];
  const wide = texts.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const b = Buffer.alloc(6 + texts.length * 12);
  b.writeUInt16BE(texts.length, 2);
  b.writeUInt16BE(b.length, 4);
  let at = 0;
  texts.forEach(([id], i) => {
    const r = 6 + i * 12;
    b.writeUInt16BE(3, r);
    b.writeUInt16BE(1, r + 2);
    b.writeUInt16BE(0x409, r + 4);
    b.writeUInt16BE(id, r + 6);
    b.writeUInt16BE(wide[i].length, r + 8);
    b.writeUInt16BE(at, r + 10);
    at += wide[i].length;
  });
  return Buffer.concat([b, ...wide]);
}

type Operand = { v: number; at: number; long: boolean };
/** The entries of a CFF dictionary: for every operator, its numbers and where they are written. */
function dictOf(b: Buffer, from: number, to: number): Map<number, Operand[]> {
  const out = new Map<number, Operand[]>();
  let nums: Operand[] = [];
  for (let i = from; i < to;) {
    const x = b[i];
    if (x <= 21) {
      out.set(x === 12 ? 1200 + b[i + 1] : x, nums);
      nums = [];
      i += x === 12 ? 2 : 1;
    } else if (x === 28) {
      nums.push({ v: b.readInt16BE(i + 1), at: i, long: false });
      i += 3;
    } else if (x === 29) {
      nums.push({ v: b.readInt32BE(i + 1), at: i, long: true });
      i += 5;
    } else if (x === 30) {
      const at = i++;
      while (i < to) {
        const y = b[i++];
        if ((y & 15) === 15 || y >> 4 === 15) break;
      }
      nums.push({ v: NaN, at, long: false });
    } else if (x >= 32 && x <= 246) {
      nums.push({ v: x - 139, at: i, long: false });
      i += 1;
    } else if (x >= 247 && x <= 250) {
      nums.push({ v: (x - 247) * 256 + b[i + 1] + 108, at: i, long: false });
      i += 2;
    } else if (x >= 251 && x <= 254) {
      nums.push({ v: -(x - 251) * 256 - b[i + 1] - 108, at: i, long: false });
      i += 2;
    } else i++;
  }
  return out;
}
/** A CFF list of things: where each one starts and where the list ends. */
function indexOf(b: Buffer, at: number): { count: number; start: (i: number) => number; end: number } {
  const count = b.readUInt16BE(at);
  if (!count) return { count, start: () => at + 2, end: at + 2 };
  const size = b[at + 2],
    base = at + 2 + (count + 1) * size;
  if (size < 1 || size > 4) throw new Error('index');
  const start = (i: number) => base + b.readUIntBE(at + 3 + i * size, size);
  return { count, start, end: start(count) };
}
/** The CFF table with the shapes of `keep` only. The other shapes become empty; everything else stays where it was, moved up by the room that got free. */
function slimCff(b: Buffer, keep: Set<number>): Buffer | null {
  if (b[0] !== 1) return null;
  const names = indexOf(b, b[2]),
    tops = indexOf(b, names.end);
  if (tops.count !== 1) return null;
  const top = dictOf(b, tops.start(0), tops.start(1));
  const at = top.get(17)?.[0]?.v;
  if (!at || (top.get(1206)?.[0]?.v ?? 2) !== 2) return null;
  const shapes = indexOf(b, at);
  // the new list of shapes
  let bytes = 0;
  for (let g = 0; g < shapes.count; g++) bytes += keep.has(g) ? shapes.start(g + 1) - shapes.start(g) : 1;
  const size = bytes + 1 < 0x100 ? 1 : bytes + 1 < 0x10000 ? 2 : bytes + 1 < 0x1000000 ? 3 : 4;
  const list = Buffer.alloc(3 + (shapes.count + 1) * size + bytes);
  list.writeUInt16BE(shapes.count, 0);
  list[2] = size;
  let to = 3 + (shapes.count + 1) * size;
  const base = to - 1;
  for (let g = 0; g < shapes.count; g++) {
    list.writeUIntBE(to - base, 3 + g * size, size);
    // 14 is "end of shape": an empty one
    if (keep.has(g)) to += b.copy(list, to, shapes.start(g), shapes.start(g + 1));
    else list[to++] = 14;
  }
  list.writeUIntBE(to - base, 3 + shapes.count * size, size);
  const less = shapes.end - at - list.length;
  if (less <= 0) return null;
  // what stood behind the shapes moves up: correct the places that point there
  let ok = true;
  const move = (n?: Operand) => {
    if (!n || !(n.v > at)) return;
    if (!n.long) ok = false;
    else b.writeInt32BE(n.v - less, n.at + 1);
  };
  /** A private dictionary points to its own subroutines from where it stands itself: both have to be on the same side of the shapes. */
  const own = (p?: Operand[]) => {
    if (!p || p.length < 2 || !p[0].v) return;
    const subrs = dictOf(b, p[1].v, p[1].v + p[0].v).get(19)?.[0]?.v;
    if (subrs && p[1].v > at !== p[1].v + subrs > at) ok = false;
  };
  for (const op of [15, 16, 1236, 1237]) move(top.get(op)?.[0]);
  own(top.get(18));
  move(top.get(18)?.[1]);
  const fds = top.get(1236)?.[0]?.v;
  if (fds) {
    const list = indexOf(b, fds);
    for (let i = 0; i < list.count; i++) {
      const p = dictOf(b, list.start(i), list.start(i + 1)).get(18);
      own(p);
      move(p?.[1]);
    }
  }
  return ok ? Buffer.concat([b.subarray(0, at), list, b.subarray(shapes.end)]) : null;
}

/** Makes a small font from one font of a file (`at`: where its list of tables starts): the shapes of these characters and nothing else, under the family name `as`. `null`: this file cannot be made smaller, use it whole. */
export function slimFont(file: string, at: number, chars: Iterable<number>, as: string): Buffer | null {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return null;
  }
  const read = (from: number, n: number) => {
    const b = Buffer.alloc(n);
    if (readSync(fd, b, 0, n, from) !== n) throw new Error('short');
    return b;
  };
  try {
    const kind = read(at, 6),
      n = kind.readUInt16BE(4),
      dir = read(at + 12, n * 16);
    const where = new Map<string, [number, number]>();
    for (let i = 0; i < n; i++)
      where.set(tag(dir, i * 16), [dir.readUInt32BE(i * 16 + 8), dir.readUInt32BE(i * 16 + 12)]);
    const table = (t: string, most = 80e6) => {
      const w = where.get(t);
      return w && w[1] <= most ? read(w[0], w[1]) : null;
    };
    const head = table('head', 64),
      maxp = table('maxp', 64),
      cmap = table('cmap', 8e6),
      hhea = table('hhea', 64),
      hmtx = table('hmtx', 1e6),
      os2 = table('OS/2', 256);
    if (!head || head.length < 54 || !maxp || !cmap || !hhea || !hmtx) return null;
    const count = maxp.readUInt16BE(4),
      find = glyphFinder(cmap);
    const glyphs = new Map<number, number>();
    for (const c of chars) {
      const g = find(c);
      if (g && g < count) glyphs.set(c, g);
    }
    const keep = new Set<number>([0, ...glyphs.values()]);
    const out = new Map<string, Buffer>([
      ['hhea', hhea],
      ['hmtx', hmtx],
      ['maxp', maxp],
      ['cmap', cmapOf(glyphs)],
      ['name', nameOf(as)],
    ]);
    if (os2) out.set('OS/2', os2);
    const post = Buffer.alloc(32),
      was = table('post', 1e6);
    was?.copy(post, 4, 4, 32);
    post.writeUInt32BE(0x30000, 0);
    out.set('post', post);
    const shapes = where.get('glyf');
    if (shapes && where.has('loca')) {
      const loca = table('loca', 1e6);
      if (!loca) return null;
      const long = head.readInt16BE(50) === 1;
      const start = (g: number) => (long ? loca.readUInt32BE(g * 4) : loca.readUInt16BE(g * 2) * 2);
      const got = new Map<number, Buffer>();
      const take = (g: number, deep: number) => {
        if (got.has(g) || g >= count || deep > 6) return;
        const len = start(g + 1) - start(g);
        if (len < 0 || len > 1e6 || start(g + 1) > shapes[1]) throw new Error('loca');
        const b = len ? read(shapes[0] + start(g), len) : Buffer.alloc(0);
        got.set(g, b);
        // a shape put together from other shapes: take those too
        if (len >= 10 && b.readInt16BE(0) < 0)
          for (let i = 10; i + 4 <= len;) {
            const flags = b.readUInt16BE(i);
            take(b.readUInt16BE(i + 2), deep + 1);
            i += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
            if (!(flags & 0x20)) break;
          }
      };
      for (const g of keep) take(g, 0);
      const order = [...got.keys()].sort((a, b) => a - b);
      const all = Buffer.alloc(order.reduce((sum, g) => sum + pad4(got.get(g)!.length), 0)),
        places = Buffer.alloc((count + 1) * 4);
      let to = 0,
        k = 0;
      for (let g = 0; g <= count; g++) {
        places.writeUInt32BE(to, g * 4);
        if (order[k] === g) {
          got.get(g)!.copy(all, to);
          to += pad4(got.get(g)!.length);
          k++;
        }
      }
      head.writeInt16BE(1, 50);
      out.set('glyf', all);
      out.set('loca', places);
    } else {
      const cff = table('CFF '),
        less = cff && slimCff(cff, keep);
      if (!less) return null;
      out.set('CFF ', less);
    }
    out.set('head', head);
    // the file: a list of tables, then the tables
    const tags = [...out.keys()].sort((a, b) => (a < b ? -1 : 1));
    const list = Buffer.alloc(12 + tags.length * 16);
    kind.copy(list, 0, 0, 4);
    list.writeUInt16BE(tags.length, 4);
    const pow = 2 ** Math.floor(Math.log2(tags.length));
    list.writeUInt16BE(pow * 16, 6);
    list.writeUInt16BE(Math.log2(pow), 8);
    list.writeUInt16BE(tags.length * 16 - pow * 16, 10);
    const parts: Buffer[] = [list];
    let pos = list.length;
    tags.forEach((t, i) => {
      const b = out.get(t)!;
      list.write(t, 12 + i * 16, 'latin1');
      list.writeUInt32BE(pos, 12 + i * 16 + 8);
      list.writeUInt32BE(b.length, 12 + i * 16 + 12);
      parts.push(b, Buffer.alloc(pad4(b.length) - b.length));
      pos += pad4(b.length);
    });
    return Buffer.concat(parts);
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}
