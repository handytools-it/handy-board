// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A line for each key. What is asked under one key runs one after another, and at most `most` may be in that line; one more gets null. So somebody who asks for a lot waits behind their own requests, not in front of everybody else's. */
export function turns(most: number) {
  const lines = new Map<string, { n: number; last: Promise<unknown> }>();
  return <T>(key: string, f: () => Promise<T>): Promise<T> | null => {
    let l = lines.get(key);
    if (!l) lines.set(key, (l = { n: 0, last: Promise.resolve() }));
    if (l.n >= most) return null;
    l.n++;
    const mine = l;
    const r = l.last.then(f, f).finally(() => {
      if (!--mine.n) lines.delete(key);
    });
    l.last = r.catch(() => {});
    return r;
  };
}
