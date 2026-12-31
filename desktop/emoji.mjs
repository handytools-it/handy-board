// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Draws emoji for pictures of boards (src/server/emoji.ts asks). The system has the pictures, and only a browser window can draw all of them: families, skin colours, flags. The window is never shown, has an empty page and no network, and is gone right after.
import { BrowserWindow, session } from 'electron';

/** Runs in the empty page. The same numbers as SHAPE in src/server/emoji.ts: 96 px letters, a square of 1.5, the line at 1.1. */
const paint = (list) => {
  const out = {},
    c = document.createElement('canvas');
  c.width = c.height = 144;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.font = "96px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";
  for (const s of list) {
    g.clearRect(0, 0, 144, 144);
    const w = g.measureText(s).width;
    g.save();
    // some systems have no picture for a flag or a rare family and draw its parts side by side: they are made to fit
    g.translate(72, 105.6);
    if (w > 140) g.scale(140 / w, 140 / w);
    g.fillText(s, 0, 0);
    g.restore();
    out[s] = c.toDataURL('image/png');
  }
  return out;
};
let line = Promise.resolve();
export function drawEmoji(list) {
  const ask = (Array.isArray(list) ? list : []).filter((s) => typeof s === 'string' && s.length <= 40).slice(0, 200);
  const r = line.then(async () => {
    if (!ask.length) return {};
    const s = session.fromPartition('emoji');
    s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('about:') }));
    const w = new BrowserWindow({
      show: false,
      width: 200,
      height: 200,
      skipTaskbar: true,
      webPreferences: { session: s, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    try {
      await w.loadURL('about:blank');
      return await w.webContents.executeJavaScript(`(${paint})(${JSON.stringify(ask)})`);
    } finally {
      w.destroy();
    }
  });
  line = r.catch(() => {});
  return r;
}
