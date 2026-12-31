// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Elements added by a plugin. A plugin describes its elements in data: the fields people fill in and how the element looks. Nothing from a plugin ever runs as a program, so installing one cannot break or spy on a board. */
import type { El } from './types';

/** A text for people: one for everybody, or one per language. */
export type Say = string | { pl: string; en: string };
export type FieldType = 'text' | 'long' | 'number' | 'date' | 'link' | 'check' | 'select' | 'tags';
export interface Field {
  id: string;
  label: Say;
  type: FieldType;
  options?: { id: string; label: Say; color?: string }[];
  unit?: string;
  min?: number;
  max?: number;
  default?: Value;
}
export type Value = string | number | boolean | string[];
/** A number of board units, a share of the element ("50%"), or a share with a shift ("100%-12"). */
export type Size = number | string;
/** A palette name or #hex, "$color" for the colour people picked, or a colour that depends on a field. */
export type Color = string | { by: string; map?: Record<string, string>; else?: string };
export type When =
  string | { field: string; is?: Value | Value[]; not?: Value | Value[]; over?: number; under?: number };
export interface Block {
  draw: 'rect' | 'ellipse' | 'line' | 'path' | 'text' | 'bar' | 'tags';
  when?: When;
  x?: Size;
  y?: Size;
  w?: Size;
  h?: Size;
  x2?: Size;
  y2?: Size;
  radius?: number;
  fill?: Color;
  stroke?: Color;
  width?: number;
  dash?: boolean;
  /** path: absolute commands M L H V C Q Z on a 100 by 100 grid, stretched over the block */ d?: string;
  text?: string;
  size?: number;
  font?: 'sans' | 'hand' | 'mono';
  bold?: boolean;
  italic?: boolean;
  color?: Color;
  align?: 'left' | 'center' | 'right';
  lines?: number;
  strike?: When;
  /** bar and tags: the field they show */ field?: string;
  max?: number;
  back?: Color;
}
export interface Custom {
  id: string;
  name: Say;
  about?: Say;
  icon?: string;
  w: number;
  h: number;
  title?: Say;
  color?: string;
  fields: Field[];
  look: Block[];
  buttons?: { id: string; label: Say }[];
  plugin?: string;
}
export interface Plugin {
  handyboard_plugin: 1;
  id: string;
  name: Say;
  version: string;
  about?: Say;
  author?: string;
  license?: string;
  homepage?: string;
  elements: Custom[];
}

const defs = new Map<string, Custom>();
let tongue: 'pl' | 'en' = 'en';
/** The elements installed on this server. The browser gets the list with the board, the server reads it from the database. */
export function setCustom(l: Custom[]) {
  defs.clear();
  for (const d of l) defs.set(d.id, d);
}
export const customOf = (id?: string) => (id ? defs.get(id) : undefined);
export const customList = () => [...defs.values()];
export const setTongue = (l: 'pl' | 'en') => {
  tongue = l;
};
export const say = (s: Say | undefined): string =>
  s === undefined ? '' : typeof s === 'string' ? s : s[tongue] || s.en || s.pl;

/** Values of a plugin's fields live on the element one by one, as "d.<field>", so two people can fill in two fields at the same time. */
export const FIELD = /^d\.[a-z][a-z0-9_]{0,39}$/;
export const dataOf = (e: El): Record<string, Value> => {
  const r: Record<string, Value> = {};
  for (const k of Object.keys(e)) if (k.startsWith('d.')) r[k.slice(2)] = (e as any)[k];
  return r;
};
export const toData = (d: Record<string, unknown>): Partial<El> =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => ['d.' + k, v])) as Partial<El>;
export const empty = (v: unknown) =>
  v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
/** One value in words, as it is printed on the element, in lists and for agents. */
export function shown(f: Field | undefined, v: Value | undefined): string {
  if (v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? '✓' : '';
  if (Array.isArray(v)) return v.join(', ');
  if (f?.type === 'select') {
    const o = f.options?.find((x) => x.id === v);
    return o ? say(o.label) : String(v);
  }
  return String(v) + (f?.unit && typeof v === 'number' ? ' ' + f.unit : '');
}
/** Checks one value against its field. Gives the value to store, or a sentence that says what is wrong. */
export function fits(f: Field, v: unknown): { v: Value | undefined } | { err: string } {
  if (v === null || v === undefined || v === '') return { v: undefined };
  const no = (s: string) => ({ err: `Field "${f.id}" ${s}.` });
  switch (f.type) {
    case 'number': {
      const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) return no('takes a number');
      if (f.min !== undefined && n < f.min) return no(`must be at least ${f.min}`);
      if (f.max !== undefined && n > f.max) return no(`must be at most ${f.max}`);
      return { v: n };
    }
    case 'check':
      return typeof v === 'boolean' ? { v } : no('takes true or false');
    case 'tags':
      return Array.isArray(v) && v.every((x) => typeof x === 'string')
        ? {
            v: v
              .map((x) => x.trim().slice(0, 40))
              .filter(Boolean)
              .slice(0, 12),
          }
        : no('takes a list of texts');
    case 'select':
      return f.options?.some((o) => o.id === v)
        ? { v: v as string }
        : no(`takes one of: ${(f.options ?? []).map((o) => o.id).join(', ')}`);
    case 'date':
      return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? { v } : no('takes a date like 2027-01-31');
    case 'link':
      return typeof v === 'string' && /^https?:\/\/\S+$/i.test(v) && v.length <= 2000
        ? { v }
        : no('takes an http or https address');
    default:
      return typeof v === 'string' || typeof v === 'number' ? { v: String(v).slice(0, 5000) } : no('takes text');
  }
}
/** What a new element of this kind starts with. */
export const starting = (d: Custom): Partial<El> => ({
  w: d.w,
  h: d.h,
  ct: d.id,
  color: d.color,
  ...toData(Object.fromEntries(d.fields.filter((f) => f.default !== undefined).map((f) => [f.id, f.default]))),
});
/** The whole element in one line of words. */
export function inWords(e: El): string {
  const d = customOf(e.ct);
  const v = dataOf(e);
  return Object.keys(v)
    .map((k) => {
      const f = d?.fields.find((x) => x.id === k);
      return [say(f?.label) || k, shown(f, v[k])];
    })
    .filter(([, s]) => s)
    .map(([k, s]) => `${k}: ${s}`)
    .join('; ');
}

export const SIZE = /^(-?\d+(?:\.\d+)?)%([+-]\d+(?:\.\d+)?)?$/;
export function size(s: Size | undefined, whole: number, d: number): number {
  if (typeof s === 'number') return s;
  const m = s ? SIZE.exec(s) : null;
  return m ? (whole * +m[1]) / 100 + +(m[2] ?? 0) : d;
}
export function holds(w: When | undefined, e: El): boolean {
  if (w === undefined) return true;
  const q = typeof w === 'string' ? { field: w } : w;
  const v = valueOf(e, q.field);
  const one = (x: Value | Value[]) => (Array.isArray(x) ? (x as Value[]).includes(v as Value) : x === v);
  const c = q as Exclude<When, string>;
  if (c.is !== undefined) return one(c.is);
  if (c.not !== undefined) return !one(c.not);
  if (c.over !== undefined) return typeof v === 'number' && v > c.over;
  if (c.under !== undefined) return typeof v === 'number' && v < c.under;
  return !empty(v);
}
export const valueOf = (e: El, f: string): Value | undefined =>
  f === 'text' ? e.text : f === 'key' ? e.ext?.k : (e as any)['d.' + f];
/** The colour as a palette name or #hex. */
export function colorOf(c: Color | undefined, e: El): string | undefined {
  if (c === undefined) return undefined;
  if (typeof c === 'string') return c === '$color' ? (e.color ?? customOf(e.ct)?.color ?? 'white') : c;
  const v = valueOf(e, c.by);
  const hit =
    c.map && Object.hasOwn(c.map, String(v))
      ? c.map[String(v)]
      : customOf(e.ct)
          ?.fields.find((f) => f.id === c.by)
          ?.options?.find((o) => o.id === v)?.color;
  return hit ?? c.else;
}
export const fill = (t: string, e: El) =>
  t.replace(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g, (_, k) =>
    shown(
      customOf(e.ct)?.fields.find((f) => f.id === k),
      valueOf(e, k),
    ),
  );

const STEP: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 };
/** Reads a path drawn on a 100 by 100 grid. Anything but plain absolute commands and numbers makes it null. */
export function parsePath(d: string): [string, number[]][] | null {
  const out: [string, number[]][] = [];
  if (d.length > 4000 || !/^\s*M/.test(d) || /[^MLHVCQZ0-9.,\s-]/.test(d)) return null;
  for (const m of d.matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/g)) {
    const n = (m[2].match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const k = STEP[m[1]];
    if (n.some((x) => !Number.isFinite(x)) || (k === 0 ? n.length : !n.length || n.length % k)) return null;
    out.push([m[1], n]);
  }
  return out.length ? out : null;
}
