// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { closeSync, openSync, writeSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Writes a .zip file, one entry at a time, so that a copy of all boards never has to sit in memory as a whole.
 * Written for this project from the public description of the format (PKWARE APPNOTE.TXT): entries are deflated, names are UTF-8.
 * No 64-bit extension: one entry and the whole file stay under 4 GB, and `add` says no beyond that.
 */
export class ZipFile {
  private fd: number;
  private at = 0;
  private list: { name: Buffer; crc: number; size: number; packed: number; at: number; when: [number, number] }[] = [];
  constructor(file: string) {
    this.fd = openSync(file, 'w');
  }
  private put(b: Buffer) {
    writeSync(this.fd, b);
    this.at += b.length;
  }
  /** Adds one file. Gives back false when it does not fit any more. */
  add(name: string, data: Buffer, at = new Date()): boolean {
    const packed = deflateRawSync(data, { level: 6 }),
      n = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    if (this.at + packed.length + n.length + 30 > 0xf0000000 || data.length > 0xf0000000 || this.list.length >= 65000)
      return false;
    const when: [number, number] = [
        (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
        ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
      ],
      crc = crc32(data),
      h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(8, 8);
    h.writeUInt16LE(when[0], 10);
    h.writeUInt16LE(when[1], 12);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(packed.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    this.list.push({ name: n, crc, size: data.length, packed: packed.length, at: this.at, when });
    this.put(h);
    this.put(n);
    this.put(packed);
    return true;
  }
  /** Closes a file that will not be finished. */
  drop() {
    try {
      closeSync(this.fd);
    } catch {
      /* closed already */
    }
  }
  /** Writes the list of entries and closes the file. */
  end() {
    const start = this.at;
    for (const e of this.list) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x800, 8);
      h.writeUInt16LE(8, 10);
      h.writeUInt16LE(e.when[0], 12);
      h.writeUInt16LE(e.when[1], 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.packed, 20);
      h.writeUInt32LE(e.size, 24);
      h.writeUInt16LE(e.name.length, 28);
      h.writeUInt32LE(e.at, 42);
      this.put(h);
      this.put(e.name);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.list.length, 8);
    end.writeUInt16LE(this.list.length, 10);
    end.writeUInt32LE(this.at - start, 12);
    end.writeUInt32LE(start, 16);
    this.put(end);
    closeSync(this.fd);
  }
}
