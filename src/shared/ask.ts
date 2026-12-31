// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The Question element (`t: 'ask'`): its limits, the rules for one answer and for the result, and where everything sits on the card.
 *  The server, the demo in the browser and the drawing all use this file, so they cannot disagree. Nothing here knows who answered. */
import type { AskKind, AskRes, El } from './types';
import { LH, textW, wrap } from './text';

export const ASK_MAX_OPTS = 8,
  ASK_MIN_OPTS = 2,
  ASK_MAX_OPT = 120,
  ASK_MAX_WORD = 40,
  ASK_MAX_WORDS = 3,
  ASK_MAX_CLOUD = 60,
  ASK_MAX_END = 40,
  ASK_MAX_TEXT = 300,
  ASK_MIN_W = 240;
/** What only the server writes on a question: the state, how many people answered, the result, the right options and who started it. */
export const ASK_SERVER = ['st', 'n', 'res', 'right', 'host'] as const;
/** What cannot change while a question is open or its result is shown: the answers were given to these options. */
export const ASK_HELD = ['ask', 'opts'] as const;
/** What somebody who edits the board and does not lead it may still change on a question: where it lies, never what it asks. */
export const ASK_FREE: readonly string[] = ['x', 'y', 'w', 'h', 'r', 'z', 'g', 'ord', 'lock', 'hid'];
export const kindOf = (e: El): AskKind => e.ask ?? 'choice';
/** The same question as it is before anybody opens it: a copy, a file and a template never carry answers or a result. */
export function bare<T extends El>(e: T): T {
  if (e.t !== 'ask') return e;
  const r: any = { ...e };
  for (const k of ASK_SERVER) delete r[k];
  return r;
}

// ---- answers and results

const one = (s: unknown, max: number): string =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
/** Two entries are the same word when they differ only in case and in spaces around them. */
export const wordKey = (s: string) => one(s, ASK_MAX_WORD).normalize('NFC').toLowerCase();
/** A choice question can be started when it has at least two options with something in them. */
export const ready = (e: El) => kindOf(e) !== 'choice' || (e.opts ?? []).filter((s) => s.trim()).length >= ASK_MIN_OPTS;
/** One person's answer as it is stored: the number of an option, a number from 1 to 5, or up to three different entries. Null when it does not fit the question. */
export function cleanAnswer(e: El, raw: unknown): number | string[] | null {
  const k = kindOf(e);
  const int = (lo: number, hi: number) =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= lo && raw <= hi ? raw : null;
  if (k === 'choice') {
    const i = int(0, (e.opts?.length ?? 0) - 1);
    return i !== null && e.opts![i].trim() ? i : null;
  }
  if (k === 'scale') return int(1, 5);
  if (!Array.isArray(raw) || raw.length > ASK_MAX_WORDS) return null;
  const out: string[] = [],
    seen = new Set<string>();
  for (const x of raw) {
    if (typeof x !== 'string' || x.length > 200) return null;
    const w = one(x, 200);
    if (w.length > ASK_MAX_WORD) return null;
    if (!w) continue;
    const key = wordKey(w);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(w);
    }
  }
  return out.length ? out : null;
}
/** The result that everybody gets to see: how many people chose each option or each number, or the words with how often they came, the most frequent first and at most sixty. `answers` are in the order they were given. */
export function askResult(e: El, answers: unknown[]): AskRes {
  const k = kindOf(e);
  if (k === 'words') {
    const m = new Map<string, [string, number]>();
    for (const a of answers) {
      const l = cleanAnswer(e, a);
      if (Array.isArray(l))
        for (const w of l) {
          const q = m.get(wordKey(w));
          if (q) q[1]++;
          else m.set(wordKey(w), [w, 1]);
        }
    }
    return [...m.values()].sort((a, b) => b[1] - a[1]).slice(0, ASK_MAX_CLOUD);
  }
  const counts: number[] = Array(k === 'scale' ? 5 : (e.opts?.length ?? 0)).fill(0);
  for (const a of answers) {
    const v = cleanAnswer(e, a);
    if (typeof v === 'number') counts[k === 'scale' ? v - 1 : v]++;
  }
  return counts;
}
/** Right options are kept by their text, so moving options around, or taking a change back, never puts the mark on another option. */
export const cleanMarks = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [
        ...new Set(
          raw
            .slice(0, ASK_MAX_OPTS)
            .map((s) => one(s, ASK_MAX_OPT))
            .filter(Boolean),
        ),
      ]
    : [];
export const markOf = (s: string) => one(s, ASK_MAX_OPT);
/** Which options of this question are the right ones. */
export const rightOf = (e: El, marks: string[]): number[] => {
  if (kindOf(e) !== 'choice' || !marks.length) return [];
  const m = new Set(marks);
  return (e.opts ?? []).flatMap((o, i) => (m.has(markOf(o)) ? [i] : []));
};
/** The average of a scale with one decimal, or null when nobody answered. */
export function askAverage(counts: number[]): string | null {
  let sum = 0,
    all = 0;
  for (let i = 0; i < 5; i++) {
    const c = counts[i] ?? 0;
    sum += c * (i + 1);
    all += c;
  }
  return all ? (sum / all).toFixed(1) : null;
}
const total = (l: number[]) => l.reduce((a, b) => a + (b > 0 ? b : 0), 0);

// ---- the few words on the card. The browser sets them in the language of the person; a picture made by the server is in English.

export interface AskSay {
  closed: string;
  answers: (n: number) => string;
  average: (a: string) => string;
  none: string;
  hint: string;
  question: string;
}
let say: AskSay = {
  closed: 'Not open yet',
  answers: (n) => (n === 1 ? '1 answer' : `${n} answers`),
  average: (a) => `Average: ${a}`,
  none: 'No answers',
  hint: 'The words will appear here.',
  question: 'Question',
};
export const setAskSay = (s: AskSay) => {
  say = s;
};
export const askSay = () => say;

// ---- where things sit. The same in every state and in every language, so the buttons laid over the card always fit and nothing jumps when the result comes.

export interface AskRow {
  i: number;
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  count: number;
  share: number;
  right: boolean;
}
export interface AskLayout {
  kind: AskKind;
  pad: number;
  iw: number;
  q: string[];
  qy: number;
  qfs: number;
  rows: AskRow[];
  /** the area of the words */ box: { x: number; y: number; w: number; h: number } | null;
  ends: [string[], string[]];
  ey: number;
  fy: number;
  avg: string | null;
  h: number;
}
const QFS = 17,
  PAD = 16,
  FOOT = 34;
const seen = new WeakMap<El, AskLayout>();
/** At most so many lines; what is cut ends with three dots. The limits on length make this rare. */
const few = (l: string[], n: number) => (l.length > n ? [...l.slice(0, n - 1), l[n - 1].replace(/.{0,2}$/, '…')] : l);
export function askLayout(e: El): AskLayout {
  const was = seen.get(e);
  if (was) return was;
  const kind = kindOf(e),
    W = Math.max(ASK_MIN_W, e.w),
    iw = W - 2 * PAD,
    done = e.st === 'done';
  const res = done && Array.isArray(e.res) ? e.res : [];
  const q = few(wrap((e.text ?? '').trim() || say.question, iw, QFS, 'sans', true), 6);
  const qy = PAD + 2;
  let y = Math.ceil(qy + q.length * QFS * LH + 12);
  const rows: AskRow[] = [];
  let box: AskLayout['box'] = null,
    ends: [string[], string[]] = [[], []],
    ey = y,
    avg: string | null = null;
  if (kind === 'choice') {
    const counts = res.map((c) => (typeof c === 'number' ? c : 0)),
      all = total(counts),
      right = new Set(done ? (e.right ?? []) : []);
    (e.opts ?? []).forEach((o, i) => {
      const lines = few(wrap(o.trim() || ' ', iw - 36 - 44, 14, 'sans', true), 4);
      const h = Math.ceil(Math.max(44, lines.length * 14 * LH + 20));
      rows.push({
        i,
        x: PAD,
        y,
        w: iw,
        h,
        lines,
        count: counts[i] ?? 0,
        share: all ? (counts[i] ?? 0) / all : 0,
        right: right.has(i),
      });
      y += h + 6;
    });
    if (rows.length) y -= 6;
    else y += 44;
  } else if (kind === 'scale') {
    const counts = [0, 1, 2, 3, 4].map((i) => (typeof res[i] === 'number' ? (res[i] as number) : 0)),
      all = total(counts),
      gap = 8,
      bw = (iw - 4 * gap) / 5;
    if (done) avg = askAverage(counts);
    for (let i = 0; i < 5; i++)
      rows.push({
        i,
        x: PAD + i * (bw + gap),
        y,
        w: bw,
        h: 64,
        lines: [String(i + 1)],
        count: counts[i],
        share: all ? counts[i] / all : 0,
        right: false,
      });
    y += 64;
    const [lo, hi] = e.ends ?? ['', ''];
    const ew = iw / 2 - 8;
    ends = [
      lo.trim() ? wrap(lo.trim(), ew, 12.5, 'sans').slice(0, 2) : [],
      hi.trim() ? wrap(hi.trim(), ew, 12.5, 'sans').slice(0, 2) : [],
    ];
    ey = y + 6;
    const n = Math.max(ends[0].length, ends[1].length);
    if (n) y = Math.ceil(ey + n * 12.5 * LH);
  } else {
    const h = Math.max(96, Math.round(e.h - y - FOOT - 12));
    box = { x: PAD, y, w: iw, h };
    y += h;
  }
  const r: AskLayout = {
    kind,
    pad: PAD,
    iw,
    q,
    qy,
    qfs: QFS,
    rows,
    box,
    ends,
    ey,
    fy: y + 12,
    avg,
    h: Math.ceil(y + 12 + FOOT),
  };
  seen.set(e, r);
  return r;
}

// ---- the cloud of words: the same picture for everybody, nothing on top of anything, nothing outside

const SMALLEST = 8;
export interface CloudWord {
  text: string;
  count: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fs: number;
  bold: boolean;
  ink: number;
}
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
/** Lays words in a box of bw × bh, from its middle outwards. Bigger means said more often. When they do not fit they all get smaller together, and at the end they are set in plain rows. Letters never get too small to read: in a box too small for all the words, those said least often are left out, and a bigger card shows more. No chance is involved: the place of a word comes from its letters. */
export function wordCloud(words: [string, number][], bw: number, bh: number): CloudWord[] {
  const l = words
    .filter((w) => Array.isArray(w) && typeof w[0] === 'string' && w[0].trim() && typeof w[1] === 'number' && w[1] > 0)
    .slice(0, ASK_MAX_CLOUD)
    .map(([t, c]) => [one(t, ASK_MAX_WORD), Math.floor(c)] as [string, number]);
  if (!l.length || bw < 20 || bh < 12) return [];
  const most = Math.max(...l.map((w) => w[1])),
    least = Math.min(...l.map((w) => w[1]));
  const big = Math.max(16, Math.min(40, bw / 7, bh / 3.2)),
    small = Math.max(11, Math.min(15, big * 0.5));
  const items = l.map(([text, count], i) => {
    const t = most === least ? (l.length < 6 ? 0.6 : 0.25) : (count - least) / (most - least);
    return {
      text,
      count,
      fs: small + (big - small) * Math.sqrt(t),
      bold: t >= 0.5,
      ink: i === 0 && most > least ? 0 : 1 + (hash(text) % 3),
      a: ((hash(text) % 360) * Math.PI) / 180,
    };
  });
  const size = (it: (typeof items)[0], k: number) => {
    let fs = Math.max(SMALLEST, it.fs * k);
    const w1 = textW(it.text, 1, 'sans', it.bold);
    if (fs * w1 > bw - 2) fs = (bw - 2) / w1;
    fs = Math.floor(fs * 10) / 10;
    return { fs, w: Math.ceil(textW(it.text, fs, 'sans', it.bold)) + 1, h: Math.ceil(fs * LH) };
  };
  const out = (it: (typeof items)[0], s: { fs: number; w: number; h: number }, x: number, y: number): CloudWord => ({
    text: it.text,
    count: it.count,
    x,
    y,
    w: s.w,
    h: s.h,
    fs: s.fs,
    bold: it.bold,
    ink: it.ink,
  });
  const cx = bw / 2,
    cy = bh / 2,
    kx = bw >= bh ? 1 : bw / bh,
    ky = bw >= bh ? bh / bw : 1,
    far = Math.hypot(bw, bh) / 2;
  for (let k = 1; k > 0.3; k *= 0.86) {
    const put: CloudWord[] = [];
    let ok = true;
    for (const it of items) {
      const s = size(it, k),
        gx = Math.max(3, s.fs * 0.45),
        gy = Math.max(1, s.fs * 0.1);
      let hit = false;
      for (let r = 0, a = it.a; r <= far * 1.05; r += Math.max(1.5, far / 150), a += 0.55) {
        const x = Math.round(cx + Math.cos(a) * r * kx - s.w / 2),
          y = Math.round(cy + Math.sin(a) * r * ky - s.h / 2);
        if (x < 0 || y < 0 || x + s.w > bw || y + s.h > bh) continue;
        if (
          put.every((p) => x + s.w + gx <= p.x || p.x + p.w + gx <= x || y + s.h + gy <= p.y || p.y + p.h + gy <= y)
        ) {
          put.push(out(it, s, x, y));
          hit = true;
          break;
        }
        if (!put.length) break;
      }
      if (!hit) {
        ok = false;
        break;
      }
    }
    if (ok) return put;
  }
  // plain rows, the most frequent first: this always ends, because the letters only get smaller, down to the smallest size
  for (let k = 0.9; ; k *= 0.88) {
    const put: CloudWord[] = [];
    let x = 0,
      y = 0,
      row = 0,
      line: CloudWord[] = [];
    const close = () => {
      const free = (bw - (x - 6)) / 2;
      line.forEach((w) => (w.x = Math.round(w.x + Math.max(0, free))));
      line = [];
    };
    for (const it of items) {
      const s = size(it, k);
      if (x && x + s.w > bw) {
        close();
        x = 0;
        y += row + 2;
        row = 0;
      }
      const w = out(it, s, x, y);
      put.push(w);
      line.push(w);
      x += s.w + 6;
      row = Math.max(row, s.h);
    }
    close();
    const tall = y + row;
    if (tall <= bh || k * big <= SMALLEST) {
      const dy = Math.max(0, Math.floor((bh - tall) / 2));
      return put.filter((w) => w.y + w.h <= bh).map((w) => ({ ...w, y: w.y + dy }));
    }
  }
}
const clouds = new WeakMap<El, CloudWord[]>();
/** The words of a shown result, placed inside the box of the card. */
export function askCloud(e: El): CloudWord[] {
  let c = clouds.get(e);
  if (!c) {
    const b = askLayout(e).box;
    c =
      b && e.st === 'done' && Array.isArray(e.res)
        ? wordCloud(e.res as [string, number][], b.w - 16, b.h - 12).map((w) => ({
            ...w,
            x: w.x + b.x + 8,
            y: w.y + b.y + 6,
          }))
        : [];
    clouds.set(e, c);
  }
  return c;
}
