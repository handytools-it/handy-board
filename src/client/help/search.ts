// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Group, Topic } from './topics';

/** "Żółta Łódź" and "zolta lodz" are the same word here. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe');
const words = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}@]+/u)
    .filter(Boolean);
/** Little words that say nothing about the topic: "how do I add a note" looks for "add note". */
const SMALL = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'do',
  'i',
  'how',
  'can',
  'my',
  'is',
  'jak',
  'na',
  'w',
  'z',
  'sie',
  'czy',
  'moge',
  'co',
  'der',
  'die',
  'das',
  'wie',
  'ich',
  'ein',
  'eine',
  'el',
  'la',
  'un',
  'una',
  'como',
  'le',
  'les',
  'une',
  'o',
  'os',
  'as',
  'um',
  'uma',
]);
/** How well one searched word fits: the title counts most, then the words people would type, then the text. A word fits from its beginning; a longer one may differ in its ending ("karteczki" finds "karteczka"). */
const hit = (list: string[], q: string) => {
  let best = 0;
  for (const w of list) {
    if (w === q) return 3;
    if (w.startsWith(q)) best = Math.max(best, 2);
    else if (q.length >= 5 && w.length >= 4) {
      let n = 0;
      while (n < q.length && q[n] === w[n]) n++;
      if (n >= Math.max(4, q.length - 2)) best = Math.max(best, 1);
    }
  }
  return best;
};
export function search(groups: Group[], text: string): Topic[] {
  const typed = words(text);
  const q = typed.filter((w) => !SMALL.has(w));
  const need = q.length ? q : typed;
  if (!need.length) return [];
  const out: { t: Topic; n: number; got: number }[] = [];
  for (const g of groups)
    for (const t of g.topics) {
      const title = words(t.title),
        keys = words(t.words),
        rest = words([g.title, t.lead, ...(t.steps ?? []), ...(t.points ?? []), t.tip ?? ''].join(' '));
      let sum = 0,
        got = 0;
      for (const w of need) {
        const a = hit(title, w),
          b = hit(keys, w),
          c = hit(rest, w);
        const n = a ? 100 + a : b ? 20 + b : c;
        if (n) got++;
        sum += n;
      }
      if (got) out.push({ t, n: sum, got });
    }
  /* Topics with every word. Only when there are none, those that have the most of them. */
  const most = Math.max(0, ...out.map((x) => x.got));
  return out
    .filter((x) => x.got === most)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.t);
}
