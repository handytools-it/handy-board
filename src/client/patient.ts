// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A way in that is full (a free tunnel lets only so many requests through at once) answers 429 by itself, and the request never reaches the board. Then it is simply asked again a little later, each time after a longer wait and never at the same moment as the others. A 429 of our own server carries JSON and means something else, "you try too often", so that one is passed on as it is. */
const TRIES = 7;
/** How long to wait before try number `n` (from 0), in ms. `say` is what the answer itself asked for (Retry-After, in seconds). */
export const pause = (n: number, say: string | null = null, chance = Math.random()): number => {
  const told = say && /^\d{1,4}$/.test(say) ? Math.min(+say, 30) * 1000 : 0;
  return told + Math.min(8000, 500 * 2 ** n) * (0.5 + chance);
};
export async function patient(url: string, o?: RequestInit): Promise<Response> {
  for (let n = 0; ; n++) {
    const r = await fetch(url, o);
    if (r.status !== 429 || n >= TRIES || /json/.test(r.headers.get('content-type') ?? '') || o?.signal?.aborted)
      return r;
    await new Promise((f) => setTimeout(f, pause(n, r.headers.get('retry-after'))));
  }
}
