// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The rules of a dot vote. The server, the browser and the demo that runs in the browser alone ask them here, so the three cannot drift apart. */
import { type El, type Vote, isNote } from './types';
import { type Get, center, inside } from './geometry';
import { hiddenIds } from './layout';

/** Kinds of elements nobody votes on. */
const NEVER = ['line', 'frame', 'stamp', 'draw'];
/** An element people could vote on: of a kind that takes votes, not covered, and not lying under a cover. */
export const takesVotes = (e: El, hidden: ReadonlySet<string>) => !e.hid && !hidden.has(e.id) && !NEVER.includes(e.t);
/** Whether this vote is about this element: the chosen ones, or notes only, or what lies in the frame of the step. */
export function votable(v: Vote | undefined, e: El, hidden: ReadonlySet<string>, get: Get): boolean {
  if (!takesVotes(e, hidden)) return false;
  if (v?.only) return v.only.includes(e.id);
  if (v?.notes && !isNote(e.t)) return false;
  const f = v?.frame ? get(v.frame) : undefined;
  return !f || inside(center(e), f);
}
/** The votes of one person that count against their number: those on elements that are still on the board. Votes on a deleted element are free again. */
export function votesUsed(mine: Iterable<readonly [string, number]>, has: (id: string) => boolean, but?: string) {
  let n = 0;
  for (const [id, k] of mine) if (id !== but && has(id)) n += k;
  return n;
}
/** One ballot: `n` votes of this person on `el`, in place of what they gave it before. Says how many votes are left, or why not.
 *  Taking votes away (n = 0) always works while the vote runs, also from an element that was covered or deleted in the meantime. */
export function ballot(
  v: Vote | undefined,
  els: Map<string, El>,
  el: string,
  n: number,
  mine: Iterable<readonly [string, number]>,
): { left: number } | { no: 'closed' | 'gone' | 'limit' } {
  if (!v?.on) return { no: 'closed' };
  if (n > 0) {
    const e = els.get(el),
      get: Get = (i) => els.get(i);
    if (!e || !votable(v, e, hiddenIds(els.values(), get), get)) return { no: 'gone' };
    if (v.max && n > v.max) return { no: 'limit' };
  }
  const used = votesUsed(mine, (i) => els.has(i), el);
  return used + n > v.per ? { no: 'limit' } : { left: v.per - used - n };
}
