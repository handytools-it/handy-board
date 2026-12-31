// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Where the window of the program opens.
 *  The remembered place counts only when enough of the window is on a screen that is there now: a second screen may have been unplugged since the last time, and a window that opens beyond the edge cannot be found.
 *  Otherwise only the size stays, made to fit, and the system chooses the place.
 *  `saved` is what was written at the last close ({ x, y, width, height, max }), `areas` the usable parts of the screens of today ({ x, y, width, height }). */
export function placeOn(saved, areas) {
  const num = (k) => Number.isFinite(saved?.[k]);
  if (!num('width') || !num('height')) return {};
  const w = Math.max(420, Math.round(saved.width)),
    h = Math.max(480, Math.round(saved.height)),
    max = !!saved.max;
  if (num('x') && num('y'))
    for (const a of areas) {
      // enough of the title bar to take hold of: 120 points across, and the top edge on the screen
      const across = Math.min(saved.x + w, a.x + a.width) - Math.max(saved.x, a.x);
      if (across >= 120 && saved.y >= a.y - 4 && saved.y <= a.y + a.height - 60)
        return { x: Math.round(saved.x), y: Math.round(saved.y), width: w, height: h, max };
    }
  const a = areas[0];
  return { width: a ? Math.min(w, a.width) : w, height: a ? Math.min(h, a.height) : h, max };
}

/** A log that grew past `max` bytes becomes `name.1` (the one from before goes) and a new one starts, so what happened before the trouble can still be read. `fs` is node:fs. */
export function turnLog(file, fs, max = 2e6) {
  if (!fs.existsSync(file) || fs.statSync(file).size <= max) return false;
  fs.renameSync(file, file + '.1');
  return true;
}

/** May the window close? `ask` is the page's own question, and the owner may think about it as long as they like.
 *  A page that does not even answer `probe` within `ms` hangs. Then it is not waited for, unless boards are shared (`shared()`): closing would end the meeting for the guests, so the app waits on.
 *  `gone` ends when the page itself is gone. */
export function mayClose({ ask, probe, shared, gone, ms = 4000 }) {
  const hung = new Promise((r) => {
    const t = setTimeout(() => r(true), ms);
    const alive = () => {
      clearTimeout(t);
      r(false);
    };
    Promise.resolve().then(probe).then(alive, alive);
  });
  return Promise.race([
    Promise.resolve()
      .then(ask)
      .then(
        (v) => v !== false,
        () => true,
      ),
    gone.then(() => true),
    hung.then((h) => (h && !shared() ? true : new Promise(() => {}))),
  ]);
}
