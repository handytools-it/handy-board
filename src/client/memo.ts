// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What this browser remembers between visits: the language, the look, a name, a few settings of the view.
 *  A browser may refuse to remember (storage switched off, a private window, no room left). Then nothing is kept and nothing else breaks.
 *  The rest of the program does not touch `localStorage` itself; tests/unit.test.ts holds that. */
export const memo = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* not remembered this time */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* nothing to forget */
    }
  },
  /** The names of everything remembered. */
  keys(): string[] {
    try {
      return Object.keys(localStorage);
    } catch {
      return [];
    }
  },
};
