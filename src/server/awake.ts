// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { one } from './db';
import { env } from './env';

/** Accounts of the demo that opens by e-mail are awake only during a visit. Between visits their boards are closed for everybody, also for guests and agents. Everything about visits is in demo.ts; this small file is what the rest of the server asks. */
export const awake = new Set<string>();
/** Counts every demo account, also one left from the open demo (DEMO=on), which never had a visit. Otherwise it stays signed in and its page, finding no visit, loads again and again. */
export const asleep = (user: string) =>
  env.demoMail && !awake.has(user) && !!one("SELECT 1 FROM users WHERE id=? AND email LIKE '%@demo.invalid'", user);
/** Something really happened in this person's demo: an edit, a moved cursor, a step of an agent. */
export const busy = new Map<string, number>();
export const seen = (user?: string | null) => {
  if (user && awake.has(user)) busy.set(user, Date.now());
};
