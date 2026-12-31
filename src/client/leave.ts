// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The page goes away by its own decision: it loads again after an update, moves to a new address, or starts a download. Then the browser is not to ask "leave this page?" (see Net.guard in board/net.ts). Said just before leaving, and forgotten after a few seconds in case the page stayed. */
let own = 0;
export const leavingNow = () => {
  own = Date.now();
};
export const ownLeave = () => Date.now() - own < 3000;

/** Leaving a board inside the program: the button to the list of boards, or the browser's Back. No tab closes then, so the browser asks nothing, and what has not reached the server would go with the board. The open board says here whether it may be left. */
let ask: (() => true | Promise<boolean>) | null = null;
export const onLeave = (f: () => true | Promise<boolean>) => {
  ask = f;
  return () => {
    if (ask === f) ask = null;
  };
};
/** `true` at once when nothing is in the way, so that an ordinary click waits for nothing. */
export const mayLeave = (): true | Promise<boolean> => (ask ? ask() : true);
