// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { decompressFrame, parseGIF } from 'gifuct-js';

/** Plays a GIF on one canvas. Frames are unpacked one at a time, so a long GIF does not fill the phone's memory. */
export class Gif {
  readonly canvas = document.createElement('canvas');
  readonly animated: boolean;
  /** The size of the file, which stays in memory as long as the GIF plays. */
  readonly bytes: number;
  private x: CanvasRenderingContext2D;
  private frames: any[];
  private tmp = document.createElement('canvas');
  private i = -1;
  private due = 0;
  private last: {
    d: { left: number; top: number; width: number; height: number };
    how: number;
    back?: ImageData;
  } | null = null;
  private gct: any;
  constructor(buf: ArrayBuffer) {
    const g = parseGIF(buf);
    this.bytes = buf.byteLength;
    if (g.lsd.width * g.lsd.height > 16e6) throw new Error('GIF too big to play');
    this.gct = g.gct;
    this.frames = g.frames.filter((f: any) => f.image);
    this.canvas.width = g.lsd.width;
    this.canvas.height = g.lsd.height;
    this.x = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.animated = this.frames.length > 1;
    this.step();
  }
  private step() {
    const X = this.x;
    this.i = (this.i + 1) % this.frames.length;
    if (this.i === 0) {
      X.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.last = null;
    }
    const p = this.last;
    if (p?.how === 2) X.clearRect(p.d.left, p.d.top, p.d.width, p.d.height);
    else if (p?.how === 3 && p.back) X.putImageData(p.back, 0, 0);
    const f = decompressFrame(this.frames[this.i], this.gct, true);
    const d = f.dims;
    const back = f.disposalType === 3 ? X.getImageData(0, 0, this.canvas.width, this.canvas.height) : undefined;
    this.tmp.width = d.width;
    this.tmp.height = d.height;
    this.tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(f.patch), d.width, d.height), 0, 0);
    X.drawImage(this.tmp, d.left, d.top);
    this.last = { d, how: f.disposalType, back };
    return f.delay < 20 ? 100 : f.delay; // the same rule browsers use for "as fast as possible"
  }
  /** Gives the memory back at once. The GIF cannot be played after that. */
  free() {
    this.frames = [];
    this.last = null;
    this.canvas.width = this.canvas.height = this.tmp.width = this.tmp.height = 0;
  }
  /** Brings the canvas up to date and says when it wants to be drawn again. */
  tick(now: number): number {
    if (!this.animated || !this.frames.length) return Infinity;
    if (!this.due || now - this.due > 1000) {
      this.due = now + this.step();
      return this.due;
    }
    for (let k = 0; k < 5 && this.due <= now; k++) this.due += this.step();
    return this.due;
  }
}
