// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The picker wheel: who starts, who goes next, which topic. One browser draws the winner, and all the others show the same spin. */
import { newId, type Spin, type Wheel } from './types';

export const MAX_NAMES = 300,
  SPIN_MS = 5500;

/** A whole number from 0 to n - 1, every one equally likely. Taken from the system's source of randomness, not from Math.random. */
export function fair(n: number): number {
  const top = Math.floor(2 ** 32 / n) * n;
  const b = new Uint32Array(1);
  do crypto.getRandomValues(b);
  while (b[0] >= top);
  return b[0] % n;
}
export function shuffle<T>(l: T[]): T[] {
  const r = [...l];
  for (let i = r.length - 1; i > 0; i--) {
    const j = fair(i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** Which name is under the pointer at the top when the wheel is turned clockwise by `deg`. */
export const under = (deg: number, n: number) => Math.min(n - 1, Math.floor(((((-deg % 360) + 360) % 360) / 360) * n));
/** Draws first, turns later: the winner does not depend on how fast or from where the wheel starts. */
export function spin(w: Wheel, now: number, by: string): Spin {
  const n = w.names.length,
    win = fair(n),
    from = (((w.spin?.to ?? w.rest ?? 0) % 360) + 360) % 360;
  const inside = 0.1 + fair(801) / 1000; // stops anywhere on the slice, but never on a line
  const goal = 360 - ((win + inside) / n) * 360;
  return {
    id: newId(),
    at: now,
    from,
    to: from + (6 + fair(4)) * 360 + ((((goal - from) % 360) + 360) % 360),
    win,
    name: w.names[win],
    by,
  };
}
/** How far the wheel is turned at a given moment. */
export function turned(w: Wheel, now: number): number {
  const s = w.spin;
  if (!s) return w.rest ?? 0;
  const t = Math.max(0, Math.min(1, (now - s.at) / SPIN_MS));
  return s.from + (s.to - s.from) * (1 - (1 - t) ** 4);
}
export const spinning = (w: Wheel | undefined, now: number) => !!w?.spin && now - w.spin.at < SPIN_MS;

/** Adds the people who are on the board and not on the list yet. Two people with the same name both get a place. Whoever has already been drawn does not come back. */
export function withPeople(w: Wheel, people: string[]): string[] {
  const left = [...w.names, ...(w.out ?? [])].map((s) => s.toLowerCase());
  const add: string[] = [];
  for (const q of people) {
    const p = q.trim().slice(0, 60);
    if (!p) continue;
    const i = left.indexOf(p.toLowerCase());
    if (i >= 0) left.splice(i, 1);
    else add.push(p);
  }
  return [...w.names, ...add].slice(0, MAX_NAMES);
}
