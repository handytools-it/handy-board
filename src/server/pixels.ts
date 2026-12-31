// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Width and height of a picture, read from its first bytes without unpacking it. A small file can unpack into gigabytes, so this is asked before anything opens it. Null: not readable. */
export function pixels(b: Buffer): { w: number; h: number } | null {
  try {
    if (b.subarray(0, 4).toString('hex') === '89504e47') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.subarray(0, 4).toString('latin1') === 'GIF8') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
    if (b.subarray(0, 4).toString('latin1') === 'RIFF') {
      const k = b.subarray(12, 16).toString('latin1');
      if (k === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
      if (k === 'VP8L') {
        const n = b.readUInt32LE(21);
        return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 };
      }
      if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8)
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const m = b[i + 1];
        if (m === 0xff) {
          i++;
          continue;
        }
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) {
          i += 2;
          continue;
        }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
          return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
        i += 2 + b.readUInt16BE(i + 2);
      }
  } catch {
    /* cut off */
  }
  return null;
}
/** More than 100 million pixels is more than any camera or screen needs here. A picture that does not say its size is refused as well, and so is one that says "zero": some formats may give the real size later in the file, and such a picture would cost nothing of the pixel budget. */
export const tooManyPixels = (b: Buffer) => {
  const p = pixels(b);
  return !p || p.w < 1 || p.h < 1 || p.w * p.h > 100e6 || p.w > 30000 || p.h > 30000;
};
