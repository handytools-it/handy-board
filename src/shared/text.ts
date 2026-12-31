// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import * as W from './widths';
import type { FontKey } from './types';

export const FAMILY: Record<FontKey, string> = {
  sans: 'Atkinson Hyperlegible Next',
  hand: 'Patrick Hand',
  mono: 'JetBrains Mono',
};
export const LH = 1.24;
/** Baseline position inside a line box, as a share of font size. */
export const BASE: Record<FontKey, number> = { sans: 0.955, hand: 0.985, mono: 0.98 };

/** Letters written from right to left: Hebrew, Arabic and their relatives. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const LETTER = /\p{L}/u;
/** Whether a line reads from right to left: its first letter decides, as in a browser. */
export function rtl(s: string): boolean {
  if (!RTL.test(s)) return false;
  for (const c of s) if (LETTER.test(c)) return RTL.test(c);
  return false;
}
/** A line that reads from right to left, marked as such for a program that draws it: then a full stop at its end and Latin words inside it stand where a reader expects them. Other lines come back unchanged. The marks are not seen and take no room. */
export const sided = (s: string) => (rtl(s) ? '\u202b' + s + '\u202c' : s);

const tables: Record<string, Map<string, number>> = {};
for (const [k, rows] of Object.entries({ sans: W.sans, sansb: W.sansb, hand: W.hand, mono: W.mono })) {
  const m = (tables[k] = new Map<string, number>());
  for (const [w, cs] of rows) for (const c of cs) m.set(c, w);
  for (const c of '\u00a0\u202f') if (!m.has(c)) m.set(c, m.get(' ') ?? 250);
}
const tableFor = (f: FontKey = 'sans', b?: boolean) => tables[f === 'sans' && b ? 'sansb' : f] ?? tables.sans;

/** Marks that sit on another letter (the vowels of Thai, Hindi, Hebrew and Arabic) and marks that are never seen: they take no room. */
const NO_ROOM = /[\p{Mn}\p{Me}\p{Cf}]/u;
const BESIDE = /\p{Mc}/u;
const rest = new Map<number, number>();
/** A character that is not in the table of its font. Other alphabets have no table, so this is a guess, the same in the browser and on the server. */
function guessW(c: number, ch: string): number {
  if (c === 0x20e3) return 600;
  if ((c >= 0x1f3fb && c <= 0x1f3ff) || NO_ROOM.test(ch)) return 0;
  // vowel signs of Indian writing that stand beside their letter are narrow
  if (c < 0x2000 && BESIDE.test(ch)) return 300;
  if (c >= 0x20000 && c < 0xe0000) return 1000;
  if (c >= 0x1f000 || (c >= 0x2600 && c < 0x27c0)) return 1250;
  // Arabic letters join and are narrow, Hebrew ones a little narrower than Latin capitals
  if ((c >= 0x600 && c < 0x780) || (c >= 0xfb50 && c < 0xfe00) || (c >= 0xfe70 && c < 0xff00)) return 500;
  if ((c >= 0x590 && c < 0x600) || (c >= 0xfb1d && c < 0xfb50)) return 550;
  if (c >= 0xff61 && c <= 0xffdc) return 500;
  if (c >= 0x2e80 && c < 0xffef) return 1000;
  // the letters of India and of its neighbours are wide, most of all in the south
  if (c >= 0x900 && c < 0xe00) return c < 0xa80 ? 650 : c < 0xb80 ? 700 : 850;
  if ((c >= 0x1000 && c < 0x10a0) || (c >= 0x1200 && c < 0x13a0) || (c >= 0x1780 && c < 0x1800)) return 800;
  return 600;
}
function charW(ch: string, t: Map<string, number>): number {
  const w = t.get(ch);
  if (w !== undefined) return w;
  const c = ch.codePointAt(0)!;
  if (c < 0x300) return 600;
  let g = rest.get(c);
  if (g === undefined) {
    if (rest.size > 8000) rest.clear();
    rest.set(c, (g = guessW(c, ch)));
  }
  return g;
}

/** Chinese and Japanese: no spaces at all, and a line may end after any sign. */
const OPEN =
  /[\u2e80-\u2fdf\u3000-\u312f\u3190-\u4dbf\u4e00-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3ffff}]/u;
/** Thai, Lao, Khmer and Burmese: spaces only between phrases. A phrase stays whole where it fits a line; a longer one is cut between letters, never before a mark that sits on its letter. */
const SOFT = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/;
/** What must not begin a line: closing marks, and marks that sit on the letter before. */
const NOT_FIRST =
  /[\p{Mn}\p{Mc}\p{Me}\p{Pe}\p{Pf}、。，．・：；！？‥…ー々〻ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ!%),.:;?\]}\u0e2f\u0e30\u0e32\u0e33\u0e45\u0e46\u0eb0\u0eb2\u0eb3\u0ec6]/u;
/** What must not end a line: opening marks, and the Thai and Lao vowels that are written before their letter. */
const NOT_LAST = /[\p{Ps}\p{Pi}\u0e40-\u0e44\u0ec0-\u0ec4]/u;
/** A word cut where a line may end: after every character for which `at` says so, except where a mark has to stay with its neighbour. */
function cut(w: string, at: (c: string, last: string) => boolean): string[] {
  const out: string[] = [];
  let cur = '',
    last = '';
  for (const c of w) {
    if (cur && at(c, last) && !NOT_FIRST.test(c) && !NOT_LAST.test(last)) {
      out.push(cur);
      cur = '';
    }
    cur += c;
    last = c;
  }
  if (cur) out.push(cur);
  return out;
}
const anywhere = () => true,
  bySign = (c: string, last: string) => OPEN.test(c) || OPEN.test(last);
/** The pieces a paragraph may be broken into: runs of spaces, and what stands between them. Chinese and Japanese are cut after every sign. */
function pieces(para: string): string[] {
  const words = para.match(/[^\S\u00a0\u202f]+|[\S\u00a0\u202f]+/g) ?? [];
  return OPEN.test(para) ? words.flatMap((w) => (OPEN.test(w) ? cut(w, bySign) : [w])) : words;
}

export function textW(s: string, fs: number, font: FontKey = 'sans', bold?: boolean): number {
  const t = tableFor(font, bold);
  let w = 0;
  for (const ch of s) w += charW(ch, t);
  return (w * fs) / 1000;
}

/** Greedy word wrap. A no-break space (French puts it before ? and !) holds two words together. Words longer than the box are broken by character. Chinese, Japanese and Thai have no spaces: there a line may end after any sign. */
export function wrap(text: string, max: number, fs: number, font: FontKey = 'sans', bold?: boolean): string[] {
  const out: string[] = [];
  const t = tableFor(font, bold);
  const k = fs / 1000;
  const lim = max + 0.01;
  for (const para of text.replace(/\r/g, '').split('\n')) {
    if (!para) {
      out.push('');
      continue;
    }
    let line = '',
      lw = 0;
    for (const tok of pieces(para)) {
      let tw = 0;
      for (const c of tok) tw += charW(c, t) * k;
      if (/^[^\S\u00a0\u202f]/.test(tok)) {
        line += tok;
        lw += tw;
        continue;
      }
      if (lw + tw <= lim) {
        line += tok;
        lw += tw;
        continue;
      }
      if (line.trim()) {
        out.push(line.trimEnd());
        line = '';
        lw = 0;
      } else {
        line = '';
        lw = 0;
      }
      if (tw <= lim) {
        line = tok;
        lw = tw;
        continue;
      }
      for (const c of SOFT.test(tok) ? cut(tok, anywhere) : tok) {
        const cw = c.length > 1 ? textW(c, fs, font, bold) : charW(c, t) * k;
        if (lw + cw > lim && line) {
          out.push(line);
          line = '';
          lw = 0;
        }
        line += c;
        lw += cw;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

const fitCache = new Map<string, { fs: number; lines: string[] }>();
/** Largest font size (between min and max) at which the text fits the box without breaking words. */
export function fit(text: string, w: number, h: number, max = 64, min = 7, font: FontKey = 'sans', bold?: boolean) {
  const key = `${font}|${bold ? 1 : 0}|${Math.round(w)}|${Math.round(h)}|${max}|${text}`;
  const hit = fitCache.get(key);
  if (hit) return hit;
  const words = OPEN.test(text)
    ? text.split('\n').flatMap((p) => pieces(p))
    : text.split(/[^\S\u00a0\u202f]+/).filter(Boolean);
  // a long Thai phrase does not make the whole text small: beyond ten letter heights it is cut instead
  const most = SOFT.test(text) ? 10000 : Infinity;
  const longest = words.reduce(
    (a, b) => Math.max(a, Math.min(textW(b, 1000, font, bold), most < Infinity && SOFT.test(b) ? most : Infinity)),
    1,
  );
  let lo = min,
    hi = Math.max(min, Math.min(max, (w / longest) * 1000 >= 12 ? (w / longest) * 1000 : 12));
  for (let i = 0; i < 9 && hi - lo > 0.4; i++) {
    const mid = (lo + hi) / 2;
    if (wrap(text, w, mid, font, bold).length * mid * LH <= h) lo = mid;
    else hi = mid;
  }
  const fs = Math.floor(lo * 2) / 2;
  const r = { fs, lines: wrap(text, w, fs, font, bold) };
  if (fitCache.size > 4000) fitCache.clear();
  fitCache.set(key, r);
  return r;
}

export function measure(text: string, fs: number, font: FontKey = 'sans', bold?: boolean, maxW = Infinity) {
  const lines = maxW === Infinity ? text.split('\n') : wrap(text, maxW, fs, font, bold);
  return {
    w: Math.ceil(Math.max(10, ...lines.map((l) => textW(l, fs, font, bold)))) + 2,
    h: Math.ceil(lines.length * fs * LH),
    lines,
  };
}
