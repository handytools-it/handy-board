// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { type Live, cleanLive } from './valid';

/**
 * The light channel: where a person points and what they are dragging right now.
 * A few bytes, many times a second, passed on by the server and never stored. The document gets only the result, once.
 * A message is the kind, a count, and for each person: their number, what follows (1 cursor, 2 move by, 4 changes), then the values.
 */
export const LIVE = 2;
export function writeLive(e: enc.Encoder, id: number, l: Live) {
  const p = l.p && JSON.stringify(l.p, (_k, v) => (v === undefined ? null : v));
  enc.writeVarUint(e, id);
  enc.writeUint8(e, (l.x !== undefined ? 1 : 0) | (l.d ? 2 : 0) | (p ? 4 : 0));
  if (l.x !== undefined) {
    enc.writeVarInt(e, Math.round(l.x));
    enc.writeVarInt(e, Math.round(l.y ?? 0));
  }
  if (l.d) {
    enc.writeVarInt(e, Math.round(l.d[0]));
    enc.writeVarInt(e, Math.round(l.d[1]));
  }
  if (p) enc.writeVarString(e, p);
}
/** Whatever arrives is checked before anybody uses it. */
export function readLive(d: dec.Decoder): [number, Live] {
  const id = dec.readVarUint(d),
    f = dec.readUint8(d),
    o: any = {};
  if (f & 1) {
    o.x = dec.readVarInt(d);
    o.y = dec.readVarInt(d);
  }
  if (f & 2) o.d = [dec.readVarInt(d), dec.readVarInt(d)];
  if (f & 4) o.p = JSON.parse(dec.readVarString(d));
  return [id, cleanLive(o)];
}
export function liveMessage(l: Iterable<[number, Live]>): Uint8Array {
  const a = [...l],
    e = enc.createEncoder();
  enc.writeVarUint(e, LIVE);
  enc.writeVarUint(e, a.length);
  for (const [id, v] of a) writeLive(e, id, v);
  return enc.toUint8Array(e);
}
export const idle = (l: Live) => l.x === undefined && !l.d && !l.p;
