// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A document on the board: one block of longer text with headings, lists, bold and italic. Written like Markdown. */
import { textW, LH } from './text';

export const DOC_PAD = 30;
export interface DocRun {
  x: number;
  y: number;
  s: string;
  fs: number;
  b?: boolean;
  i?: boolean;
}
export type Piece = { s: string; b?: boolean; i?: boolean };
export type DocKind = 'p' | 'h1' | 'h2' | 'h3' | 'ul' | 'ol';
/** One line of the document: what it is, how deep it sits in a list, and its text with the marks for bold and italic. */
export interface DocBlock {
  k: DocKind;
  l: number;
  s: string;
  /** in the middle of the page, kept as `-> text <-` */ c?: boolean;
}

/** `**bold**`, `*italic*`, `_italic_` inside a line. */
export function inline(s: string, bold = false): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  const re = /\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|\*([^*\s][^*\n]*?)\*|(?<![\w])_([^_\n]+?)_(?![\w])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ s: s.slice(last, m.index), b: bold || undefined });
    out.push(
      m[1] !== undefined
        ? { s: m[1], b: true, i: true }
        : m[2] !== undefined
          ? { s: m[2], b: true }
          : { s: m[3] ?? m[4], b: bold || undefined, i: true },
    );
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ s: s.slice(last), b: bold || undefined });
  return out;
}
const middle = (s: string): { s: string; c?: boolean } => {
  const m = s.match(/^->\s*(.*?)\s*<-$/);
  return m && m[1] ? { s: m[1], c: true } : { s };
};
/** The text as lines of a known kind. The drawing and the editor both read the document this way. */
export function docBlocks(text: string): DocBlock[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((raw) => {
      let m: RegExpMatchArray | null;
      if (!raw.trim()) return { k: 'p', l: 0, s: '' };
      if ((m = raw.match(/^(#{1,3})(?:\s+(.*))?$/)))
        return { k: ('h' + m[1].length) as DocKind, l: 0, ...middle((m[2] ?? '').trim()) };
      if ((m = raw.match(/^(\s*)([-*•]|\d{1,3}[.)])(?:\s+(.*))?$/)))
        return {
          k: /\d/.test(m[2]) ? 'ol' : 'ul',
          l: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)),
          s: (m[3] ?? '').trim(),
        };
      return { k: 'p', l: 0, ...middle(raw.trim()) };
    });
}
/** The sign in front of each list line: a dot, a dash, or the next number. Empty for other lines. */
export function docMarks(bl: { k: DocKind; l: number }[]): string[] {
  const cnt: number[] = [];
  return bl.map((b) => {
    if (b.k !== 'ul' && b.k !== 'ol') {
      cnt.length = 0;
      return '';
    }
    cnt.length = b.l + 1;
    if (b.k === 'ul') {
      cnt[b.l] = 0;
      return ['•', '–', '·', '·'][b.l];
    }
    cnt[b.l] = (cnt[b.l] ?? 0) + 1;
    return cnt[b.l] + '.';
  });
}
/** Lines back into the text that is stored. */
export function docText(bl: DocBlock[]): string {
  const marks = docMarks(bl);
  const body = (b: DocBlock) => (b.c && b.s.trim() ? `-> ${b.s.trim()} <-` : b.s);
  return bl
    .map((b, n) =>
      (b.k[0] === 'h'
        ? '#'.repeat(+b.k[1]) + ' ' + body(b)
        : b.k === 'ul'
          ? '  '.repeat(b.l) + '- ' + b.s
          : b.k === 'ol'
            ? '  '.repeat(b.l) + marks[n] + ' ' + b.s
            : body(b)
      ).trimEnd(),
    )
    .join('\n');
}
/** Pieces of one line back into text with marks. Spaces stay outside the marks, so the marks are read back the same. */
export function piecesMd(ps: Piece[]): string {
  const out: Piece[] = [];
  for (const p of ps) {
    if (!p.s) continue;
    const q = out[out.length - 1];
    if (q && !q.b === !p.b && !q.i === !p.i) q.s += p.s;
    else out.push({ ...p });
  }
  return out
    .map((p) => {
      const core = p.s.trim();
      if (!core || (!p.b && !p.i)) return p.s;
      const mk = p.b && p.i ? '***' : p.b ? '**' : '*';
      return p.s.slice(0, p.s.length - p.s.trimStart().length) + mk + core + mk + p.s.slice(p.s.trimEnd().length);
    })
    .join('');
}
/** The same text without the marks, for lists of elements and for search. */
export const docPlain = (text: string) =>
  docBlocks(text)
    .map((b) =>
      inline(b.s)
        .map((p) => p.s)
        .join(''),
    )
    .join('\n');
export const docTitle = (text: string) =>
  docPlain(text)
    .split('\n')
    .find((l) => l.trim())
    ?.trim() ?? '';

export const DOC_HEAD = [
  { fs: 28, before: 18, after: 10 },
  { fs: 21, before: 16, after: 8 },
  { fs: 17, before: 12, after: 6 },
];
const cache = new Map<string, { h: number; runs: DocRun[] }>();
export function docLayout(e: { w: number; text?: string }): { h: number; runs: DocRun[] } {
  const text = (e.text ?? '').replace(/\r/g, '');
  const key = Math.round(e.w) + '|' + text;
  const hit = cache.get(key);
  if (hit) return hit;
  const W = Math.max(80, e.w - 2 * DOC_PAD);
  const runs: DocRun[] = [];
  let y = DOC_PAD,
    first = true,
    gap = 0;
  const bl = docBlocks(text),
    marks = docMarks(bl);
  for (let n = 0; n < bl.length; n++) {
    const b = bl[n];
    if (b.k === 'p' && !b.s) {
      y += 9;
      continue;
    }
    let fs = 15,
      bold = false,
      ind = 0,
      before = 0,
      after = 6;
    const mark = marks[n],
      body = b.s;
    if (b.k[0] === 'h') {
      const h = DOC_HEAD[+b.k[1] - 1];
      fs = h.fs;
      bold = true;
      before = first ? 0 : h.before;
      after = h.after;
    } else if (mark) {
      ind = 6 + b.l * 24;
      after = 4;
    }
    y += before;
    first = false;
    const mw = mark ? Math.max(16, textW(mark, fs) + 7) : 0;
    const x0 = DOC_PAD + ind + mw,
      max = W - ind - mw;
    if (mark) runs.push({ x: DOC_PAD + ind, y, s: mark, fs });
    let x = 0,
      wide = 0,
      first1 = runs.length;
    const endLine = () => {
      if (b.c) for (let i = first1; i < runs.length; i++) runs[i].x += Math.max(0, (max - wide) / 2);
      first1 = runs.length;
      wide = 0;
    };
    let cur: (Piece & { x: number }) | null = null;
    const flush = () => {
      if (cur && cur.s.trim()) {
        const lead = cur.s.match(/^\s+/)?.[0] ?? '';
        runs.push({ x: x0 + cur.x + textW(lead, fs, 'sans', cur.b), y, s: cur.s.trim(), fs, b: cur.b, i: cur.i });
      }
      cur = null;
    };
    for (const p of inline(body, bold))
      for (const tok of p.s.match(/\s+|[^\s]+/g) ?? []) {
        const w = textW(tok, fs, 'sans', p.b);
        const space = /^\s/.test(tok);
        if (!space && x + w > max + 0.01 && x > 0) {
          flush();
          endLine();
          y += fs * LH;
          x = 0;
        }
        if (space && x === 0) continue;
        if (cur && cur.b === p.b && cur.i === p.i) cur.s += tok;
        else {
          flush();
          cur = { s: tok, b: p.b, i: p.i, x };
        }
        x += w;
        if (!space) wide = x;
      }
    flush();
    endLine();
    y += fs * LH + after;
    gap = after;
  }
  const r = { h: Math.ceil(y - gap + DOC_PAD), runs };
  if (cache.size > 300) cache.clear();
  cache.set(key, r);
  return r;
}
