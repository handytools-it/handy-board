// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What the page and the server say to each other on the live connection of a board. The number grows when a page that was opened before could no longer work well with the server. The page sends its number in the address of the connection (`?v=`), the server says its own in `hello`; a page that sees another number than its own asks to be loaded again, after sending what was written. A page from before this number was told is told nothing it knows, and works as it did. */
export const PROTO = 2;
/** A page from before the light channel for cursors and drags (it sent no number, or a lower one). The server still talks to it the old way. */
export const LIGHT = 2;
/** A page asks "are you there?" with this one byte, and the server answers with the same. The answer says two things: the connection lives, and everything the page sent before the question has arrived. A server that tells its number in the greeting answers it. */
export const PING = 5;
