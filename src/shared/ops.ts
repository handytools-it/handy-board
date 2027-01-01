// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import * as Y from 'yjs';
import type { El, Op, Change, Meta, Thread } from './types';
import { cleanChange, cleanEl, cleanMeta, cleanThread } from './valid';

export const elsMap = (d: Y.Doc) => d.getMap<Y.Map<any>>('els');
export const metaMap = (d: Y.Doc) => d.getMap<any>('meta');
export const threadsMap = (d: Y.Doc) => d.getMap<Thread>('threads');
export const changesMap = (d: Y.Doc) => d.getMap<Change>('changes');

/** Reading always goes through the checks in valid.ts: the document may hold anything a browser or an agent has written. */
export const readEl = (m: Y.Map<any>, id: string): El | null => (m instanceof Y.Map ? cleanEl(m.toJSON(), id) : null);
export function readAll(d: Y.Doc): Map<string, El> {
  const r = new Map<string, El>();
  elsMap(d).forEach((m, id) => {
    const e = readEl(m, id);
    if (e) r.set(id, e);
  });
  return r;
}
export const readMeta = (d: Y.Doc): Meta => cleanMeta(metaMap(d).toJSON());
export const readThread = (d: Y.Doc, id: string) => cleanThread(threadsMap(d).get(id), id) ?? undefined;
/** A comment goes away with its element, and comes back when the element does. */
export const kept = (t: Thread, has: (id: string) => boolean) => !t.el || t.dx === undefined || has(t.el);
export const readThreads = (d: Y.Doc) =>
  [...threadsMap(d).keys()].flatMap((k) => {
    const t = readThread(d, k);
    return t && kept(t, (i) => elsMap(d).has(i)) ? t : [];
  });
/** Run when a board is opened: gives old comments a place on their element and clears comments whose element was deleted for good. */
export function tidyThreads(d: Y.Doc, clear = true) {
  const m = threadsMap(d);
  for (const k of [...m.keys()]) {
    const t = readThread(d, k);
    if (!t?.el) continue;
    const there = elsMap(d).has(t.el);
    if (t.dx === undefined) m.set(k, there ? { ...t, dx: 1, dy: 0 } : { ...t, el: undefined });
    else if (!there && clear) m.delete(k);
  }
}
export const readChange = (d: Y.Doc, id: string) => cleanChange(changesMap(d).get(id), id) ?? undefined;
export const readChanges = (d: Y.Doc) => [...changesMap(d).keys()].flatMap((k) => readChange(d, k) ?? []);

const clean = (o: any) => {
  const r: any = {};
  for (const k in o) if (o[k] !== undefined && k !== 'id') r[k] = o[k];
  return r;
};
export function putEl(d: Y.Doc, e: El) {
  const m = new Y.Map<any>();
  for (const [k, v] of Object.entries(clean(e))) m.set(k, v);
  elsMap(d).set(e.id, m);
}
/**
 * Writing that people type is kept as a text that changes in place, so a keystroke costs a few bytes however long the text is, and what two people wrote at different places both stays.
 * A new element and a board made before this have a plain string there; the first edit turns it into such a text. Reading gives a string either way.
 */
const TYPED = new Set(['text', 'desc']);
/** Changes a text into another by replacing only the part that differs. A character made of two code units is never cut in half. */
export function retype(t: Y.Text, v: string) {
  const old = t.toString();
  if (old === v) return;
  const n = Math.min(old.length, v.length);
  let a = 0,
    b = 0;
  while (a < n && old.charCodeAt(a) === v.charCodeAt(a)) a++;
  while (b < n - a && old.charCodeAt(old.length - 1 - b) === v.charCodeAt(v.length - 1 - b)) b++;
  const hi = (c: number) => c >= 0xd800 && c <= 0xdbff,
    lo = (c: number) => c >= 0xdc00 && c <= 0xdfff;
  if (a > 0 && hi(old.charCodeAt(a - 1))) a--;
  if (b > 0 && lo(old.charCodeAt(old.length - b))) b--;
  if (old.length - a - b > 0) t.delete(a, old.length - a - b);
  if (v.length - a - b > 0) t.insert(a, v.slice(a, v.length - b));
}
/** The same for a text too long to compare every word with every other: words that appear once on both sides, in the same order, hold the text together, and only what lies between two of them is compared. */
function bigHunks(a: string[], b: string[], s: number, z: number): [number, number, string[]][] {
  const A = a.slice(s, a.length - z),
    B = b.slice(s, b.length - z);
  const once = (l: string[]) => {
    const m = new Map<string, number>();
    l.forEach((w, i) => m.set(w, m.has(w) ? -1 : i));
    return m;
  };
  const inA = once(A),
    inB = once(B);
  // the longest run of such words that keeps its order on both sides
  const pair: [number, number][] = [];
  for (const [w, i] of inA) {
    const j = inB.get(w) ?? -1;
    if (i >= 0 && j >= 0) pair.push([i, j]);
  }
  pair.sort((p, q) => p[0] - q[0]);
  const ends: number[] = [],
    prev: number[] = [];
  pair.forEach(([, j], n) => {
    let lo = 0,
      hi = ends.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (pair[ends[m]][1] < j) lo = m + 1;
      else hi = m;
    }
    prev[n] = lo ? ends[lo - 1] : -1;
    ends[lo] = n;
  });
  const keep: [number, number][] = [];
  for (let n = ends.length ? ends[ends.length - 1] : -1; n >= 0; n = prev[n]) keep.push(pair[n]);
  keep.reverse();
  if (!keep.length) return [[s, a.length - z, B]];
  const out: [number, number, string[]][] = [];
  let i = 0,
    j = 0;
  for (const [x, y] of [...keep, [A.length, B.length] as [number, number]]) {
    for (const [f, e, w] of hunks(A.slice(i, x), B.slice(j, y))) out.push([s + i + f, s + i + e, w]);
    i = x + 1;
    j = y + 1;
  }
  return out;
}
/** What was changed in a text, word by word: from, to (in words of `a`), and the new words. */
function hunks(a: string[], b: string[]): [number, number, string[]][] {
  let s = 0,
    z = 0;
  const n = Math.min(a.length, b.length);
  while (s < n && a[s] === b[s]) s++;
  while (z < n - s && a[a.length - 1 - z] === b[b.length - 1 - z]) z++;
  const h = a.length - s - z,
    w = b.length - s - z;
  if (!h && !w) return [];
  if (h * w > 4e6) return bigHunks(a, b, s, z);
  const W = w + 1,
    t = new Uint16Array((h + 1) * W);
  for (let i = h - 1; i >= 0; i--)
    for (let j = w - 1; j >= 0; j--)
      t[i * W + j] =
        a[s + i] === b[s + j] ? t[(i + 1) * W + j + 1] + 1 : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
  const out: [number, number, string[]][] = [];
  let i = 0,
    j = 0;
  while (i < h || j < w) {
    if (i < h && j < w && a[s + i] === b[s + j]) {
      i++;
      j++;
      continue;
    }
    const i0 = i,
      j0 = j;
    while ((i < h || j < w) && !(i < h && j < w && a[s + i] === b[s + j]))
      if (j >= w || (i < h && t[(i + 1) * W + j] >= t[i * W + j + 1])) i++;
      else j++;
    out.push([s + i0, s + i, b.slice(s + j0, s + j)]);
  }
  return out;
}
/** Two people changed one text from the same start, without seeing each other. When they touched different places, or both only added at one point, both changes stay; when they rewrote the same place, `mine` stays. */
export function merge3(base: string, mine: string, theirs: string): string {
  if (theirs === base || theirs === mine) return mine;
  if (mine === base) return theirs;
  const cut = (x: string) => {
    const n = Math.min(base.length, x.length);
    let a = 0,
      z = 0;
    while (a < n && base[a] === x[a]) a++;
    while (z < n - a && base[base.length - 1 - z] === x[x.length - 1 - z]) z++;
    return [a, z];
  };
  const [a, z] = cut(mine),
    [c, y] = cut(theirs);
  if (a >= base.length - y) return theirs.slice(0, theirs.length - (base.length - a)) + mine.slice(a);
  if (c >= base.length - z) return mine.slice(0, mine.length - (base.length - c)) + theirs.slice(c);
  // changes in several places: each word is taken from the person who changed it, and from `mine` when both did
  const words = (x: string) => x.match(/[\p{L}\p{N}]+|\s|[^\p{L}\p{N}\s]/gu) ?? [];
  const b = words(base),
    m = hunks(b, words(mine)),
    t = hunks(b, words(theirs)).filter(([f, e]) => !m.some(([g, h]) => f <= h && g <= e));
  let at = 0,
    out = '';
  for (const [f, e, w] of [...m, ...t].sort((p, q) => p[0] - q[0])) {
    out += b.slice(at, f).join('') + w.join('');
    at = e;
  }
  return out + b.slice(at).join('');
}
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** The same for a table, cell by cell. When one side added or removed rows or columns, the cells the other side changed go in only where the cell still holds what it held before. */
export function mixCells(was: string[][], now: string[][], cur: string[][]): string[][] {
  const shape = (c: string[][]) => c.map((r) => r.length).join();
  if (shape(now) !== shape(was) && shape(cur) !== shape(was)) return now;
  const mineFixed = shape(now) === shape(was),
    same = mineFixed && shape(cur) === shape(was);
  const out = (mineFixed ? cur : now).map((r) => [...r]);
  was.forEach((r, i) =>
    r.forEach((w, j) => {
      const change = str((mineFixed ? now : cur)[i]?.[j]);
      if (change === w || out[i]?.[j] === undefined) return;
      if (same) out[i][j] = merge3(w, change, out[i][j]);
      else if (out[i][j] === w) out[i][j] = change;
    }),
  );
  return out;
}
/** Fields that hold something several people write in: two versions of them are put together instead of one of them winning. */
export const MIXED: ReadonlySet<string> = new Set(['text', 'desc', 'cells']);
/** How far two versions of such a field are from each other: how much writing lies between their common beginning and end. */
export function apart(a: unknown, b: unknown): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    let n = 0;
    for (let i = 0; i < Math.max(a.length, b.length); i++) n += apart(a[i], b[i]);
    return n;
  }
  const x = str(a),
    y = str(b),
    n = Math.min(x.length, y.length);
  let p = 0,
    q = 0;
  while (p < n && x[p] === y[p]) p++;
  while (q < n - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
  return x.length + y.length - 2 * (p + q);
}
/** One such field, changed from `was` to `now` by somebody who did not see `cur`. */
export const mix = (k: string, was: unknown, now: unknown, cur: unknown): unknown =>
  k === 'cells'
    ? [was, now, cur].every((c) => Array.isArray(c) && c.every((r) => Array.isArray(r)))
      ? mixCells(was as string[][], now as string[][], cur as string[][])
      : now
    : typeof now === 'string'
      ? merge3(str(was), now, str(cur))
      : now;
export function patchEl(d: Y.Doc, id: string, patch: Partial<El>) {
  const m = elsMap(d).get(id);
  if (!(m instanceof Y.Map)) return;
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'id') continue;
    const cur = m.get(k);
    if (v === undefined || v === null) {
      if (m.has(k)) m.delete(k);
    } else if (TYPED.has(k) && typeof v === 'string') {
      if (cur instanceof Y.Text) retype(cur, v);
      else if (cur !== v) m.set(k, new Y.Text(v));
    } // a shared type in a plain field can look the same as text and is still not the plain value: it is always replaced
    else if (cur instanceof Y.AbstractType || JSON.stringify(cur) !== JSON.stringify(v)) m.set(k, v);
  }
}

/** Runs a batch and returns the batch that takes it back. Call inside a transaction. */
export function applyOps(d: Y.Doc, ops: Op[]): Op[] {
  const inv: Op[] = [];
  for (const o of ops) {
    if (o.op === 'add') {
      putEl(d, o.el);
      inv.unshift({ op: 'delete', id: o.el.id });
      continue;
    }
    const m = elsMap(d).get(o.id);
    if (!m) continue;
    const cur = readEl(m, o.id);
    if (!cur) {
      if (o.op === 'delete') elsMap(d).delete(o.id);
      continue;
    }
    if (o.op === 'update') {
      const back: any = {};
      for (const k of Object.keys(o.patch)) back[k] = (cur as any)[k] ?? null;
      patchEl(d, o.id, o.patch);
      inv.unshift({ op: 'update', id: o.id, patch: back });
    } else {
      elsMap(d).delete(o.id);
      inv.unshift({ op: 'add', el: cur });
    }
  }
  return inv;
}
/** What only somebody who leads does through a change of an agent: a question, a cover, the lock of the owner, another kind of element, and any change to what they hold (`theirs`: questions, and `held` in layout.ts). Such a change is accepted and taken back by somebody who leads; the server and the browser ask the same here. */
export const leadOnly = (ops: Op[], theirs: (id: string) => boolean) =>
  ops.some((o) =>
    o.op === 'add'
      ? o.el.t === 'ask' || !!o.el.hid || o.el.lock === 'owner'
      : theirs(o.id) || (o.op === 'update' && ('hid' in o.patch || 'lock' in o.patch || 't' in o.patch)),
  );
/** Whether `inv` can be what applyOps gave back for `ops`: the same elements, in the opposite order, and no field the change did not touch. A browser writes `inv` when it accepts a change; without this somebody could leave there anything for the next person who clicks Undo. */
export function undoes(ops: Op[], inv: Op[]): boolean {
  let i = ops.length - 1;
  const pair = (o: Op, b: Op) =>
    o.op === 'add'
      ? b.op === 'delete' && b.id === o.el.id
      : o.op === 'delete'
        ? b.op === 'add' && b.el.id === o.id
        : b.op === 'update' && b.id === o.id && Object.keys(b.patch).every((k) => k in o.patch);
  for (const b of inv) {
    while (i >= 0 && !pair(ops[i]!, b)) i--;
    if (i-- < 0) return false;
  }
  return true;
}
/** What a person moves or what the program sets by itself. An element an agent added may still be taken back after that; after anything else it holds somebody's work. */
const LOOSE = new Set(['id', 'x', 'y', 'w', 'h', 'z', 'rx', 'n']);
/** Takes a change back without taking back what people did after it: a field somebody has changed since stays theirs, in a text and a table only the words of the change go. `kept` names elements where something was left because of that. */
export function undoOps(c: Pick<Change, 'ops' | 'inv'>, els: Map<string, El>): { ops: Op[]; kept: string[] } {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  // how the change left every element it touched
  const left = new Map<string, Record<string, unknown>>();
  for (const o of c.ops)
    if (o.op === 'add') left.set(o.el.id, { ...o.el });
    else if (o.op === 'update') left.set(o.id, { ...left.get(o.id), ...o.patch });
  // and how it was before
  const back = new Map<string, Op>();
  for (const o of c.inv ?? []) {
    const id = o.op === 'add' ? o.el.id : o.id,
      b = back.get(id);
    if (o.op !== 'update' || !b) back.set(id, structuredClone(o));
    else if (b.op === 'update') Object.assign(b.patch, o.patch);
    else if (b.op === 'add') for (const [k, v] of Object.entries(o.patch)) (b.el as any)[k] = v ?? undefined;
  }
  const ops: Op[] = [],
    kept: string[] = [];
  for (const [id, o] of back) {
    const cur = els.get(id) as Record<string, unknown> | undefined,
      was = left.get(id) ?? {};
    if (o.op === 'add') {
      if (!cur) ops.push(o);
      continue;
    }
    if (!cur) continue;
    if (o.op === 'delete') {
      if ([...new Set([...Object.keys(cur), ...Object.keys(was)])].every((k) => LOOSE.has(k) || same(cur[k], was[k])))
        ops.push(o);
      else kept.push(id);
      continue;
    }
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o.patch))
      if (same(cur[k], was[k])) patch[k] = v;
      else {
        kept.push(id);
        if (MIXED.has(k) && !same(cur[k], v)) patch[k] = mix(k, was[k] ?? '', cur[k] ?? '', v ?? '');
      }
    if (Object.keys(patch).length) ops.push({ op: 'update', id, patch: patch as Partial<El> });
  }
  return { ops, kept: [...new Set(kept)] };
}
export function recordChange(d: Y.Doc, c: Change) {
  const m = changesMap(d);
  m.set(c.id, c);
  const l = readChanges(d);
  const good = new Set(l.map((x) => x.id));
  for (const k of [...m.keys()]) if (!good.has(k)) m.delete(k);
  for (const o of l
    .filter((x) => x.status !== 'pending')
    .sort((a, b) => b.at - a.at)
    .slice(30))
    m.delete(o.id);
}
/** What the board would look like once a pending change is accepted. */
export function preview(els: Map<string, El>, ops: Op[]): Map<string, El> {
  const r = new Map(els);
  for (const o of ops) {
    if (o.op === 'add') r.set(o.el.id, o.el);
    else if (o.op === 'delete') r.delete(o.id);
    else {
      const e = r.get(o.id);
      if (e)
        r.set(o.id, {
          ...e,
          ...Object.fromEntries(Object.entries(o.patch).map(([k, v]) => [k, v ?? undefined])),
        } as El);
    }
  }
  return r;
}
export const maxZ = (els: Iterable<El>) => {
  let z = 0;
  for (const e of els) if (e.t !== 'frame') z = Math.max(z, e.z);
  return z;
};
