// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Keeps what is open equal to what is wanted now: the listeners of the local app in the local network.
 *  One change at a time. What is wanted is looked at again after every wait, because the owner may have closed the network while a listener was still opening: such a listener is shut at once and never stays behind. */
export function held<T>(o: {
  /** the addresses to be open at this moment; empty when nothing should be */ want: () => string[];
  open: (at: string) => Promise<T>;
  shut: (s: T) => void;
  /** told before the open ones are replaced, for whoever has to let go of the people who came that way */ changing?: () => void;
}) {
  let now: { at: string; s: T }[] = [],
    turn: Promise<unknown> = Promise.resolve();
  const closeAll = () => {
    for (const x of now) o.shut(x.s);
    now = [];
  };
  const sync = async () => {
    const want = o.want();
    if (want.join() === now.map((x) => x.at).join()) return;
    closeAll();
    o.changing?.();
    for (const a of want) {
      let s: T;
      try {
        s = await o.open(a);
      } catch (e) {
        console.error('lan', a, (e as Error).message);
        continue;
      }
      if (!o.want().includes(a)) o.shut(s);
      else now.push({ at: a, s });
    }
    // closed, or moved to another network, while this was going on: nothing of the old wish stays
    if (o.want().join() !== want.join()) await sync();
  };
  return {
    /** What is open, in the order asked for. */
    list: () => now,
    /** Makes it so. Asked for again while one change runs, it waits its turn. */
    sync: () => (turn = turn.then(sync, sync)),
    /** Everything shut, now. A change that is still running finds on its next look that nothing is wanted. */
    close: closeAll,
  };
}
