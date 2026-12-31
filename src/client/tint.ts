// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The colour of a person: the same on every board and in every list, worked out from their id. White text is readable on all of them. */
export const TINTS = ['#2A4BD7', '#C62A82', '#1D8549', '#7440DB', '#0C817D', '#B3261E', '#8A5A00', '#3F5C9A'];
export const tint = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length]!;
};
