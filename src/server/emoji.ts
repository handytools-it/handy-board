// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Coloured pictures (emoji) in pictures of boards, in the app for Mac and Windows. The picture maker cannot read the emoji fonts of these systems, and the window of the app can: it draws the ones a board needs (desktop/emoji.mjs), and here they are kept and put into the lines of text. On a server without a window nobody answers, and the font of the machine (NotoColorEmoji) is used as before.
import type { Run } from '../shared/svg';
import { rtl } from '../shared/text';

/** What people see as one picture: families, skin colours, flags and keys are several characters that belong together. */
const cut = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const PICTURE = /\p{Emoji_Presentation}|\p{Emoji}\ufe0f|\p{Regional_Indicator}|\p{Extended_Pictographic}\u200d/u;
/** `false` for nearly every line, after one quick look. */
const MAYBE = /[\u200d\u20e3\ufe0f\u231a-\u2b55\u{1f000}-\u{1faff}]/u;
const LONG = 40,
  MANY = 200,
  KEPT = 600,
  WAIT = 4000;
export const isPicture = (s: string) => s.length <= LONG && PICTURE.test(s);

/** Draws each of these and gives PNG pictures back as data addresses. How they lie: see SHAPE. */
export type Painter = (list: string[]) => Promise<Record<string, string>>;
let painter: Painter | null = null;
export const paintWith = (p: Painter | null) => {
  painter = p;
  kept.clear();
};
/** A square picture 1.5 times as wide as the letters are high, with the line the letters stand on at 1.1. The same numbers are in desktop/emoji.mjs. */
export const SHAPE = { size: 1.5, base: 1.1 };
const kept = new Map<string, string>();
const PNG = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

/** A helper for one drawing. `line` answers like the helper for fonts and leaves the rest of the line to it; `missing` are the ones to ask for before drawing again. */
export function emojiFor(next: (s: string, width: (part: string) => number) => Run[] | null) {
  const missing = new Set<string>();
  return {
    missing,
    line(s: string, width: (part: string) => number): Run[] | null {
      if (!painter || !MAYBE.test(s)) return next(s, width);
      const out: Run[][] = [];
      let text = '',
        any = false;
      const flush = () => {
        if (text) out.push(next(text, width) ?? [{ s: text, w: width(text) }]);
        text = '';
      };
      for (const { segment } of cut.segment(s)) {
        const pic = isPicture(segment) ? kept.get(segment) : undefined;
        if (pic) {
          flush();
          out.push([{ s: segment, w: width(segment), pic }]);
          any = true;
        } else {
          if (isPicture(segment) && missing.size < MANY) missing.add(segment);
          text += segment;
        }
      }
      if (!any) return next(s, width);
      flush();
      return (rtl(s) ? out.reverse() : out).flat();
    },
  };
}
/** Asks the window for what is missing. `true` when at least one came, so drawing again makes sense. A window that is busy or gone costs a few seconds once, and the picture is made without them. */
export async function fetchEmoji(missing: Set<string>): Promise<boolean> {
  if (!painter || !missing.size) return false;
  let t: NodeJS.Timeout | undefined;
  try {
    const got = await Promise.race([
      painter([...missing]),
      new Promise<null>((r) => {
        t = setTimeout(() => r(null), WAIT);
      }),
    ]);
    if (!got) return false;
    if (kept.size + missing.size > KEPT) kept.clear();
    let any = false;
    for (const s of missing) {
      const p = got[s];
      if (typeof p !== 'string' || p.length > 200e3 || !PNG.test(p)) continue;
      kept.set(s, p);
      any = true;
    }
    return any;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** In the app with its own window the server is a process beside it, and this is the way there and back. */
export function askWindow(port: { postMessage(m: unknown): void; on(e: 'message', f: (e: any) => void): unknown }) {
  const waits = new Map<number, (r: Record<string, string>) => void>();
  let n = 0;
  port.on('message', (e) => {
    const m = e?.data?.emoji;
    if (!m || typeof m !== 'object') return;
    waits.get(m.id)?.(m.pics && typeof m.pics === 'object' ? m.pics : {});
    waits.delete(m.id);
  });
  paintWith(
    (list) =>
      new Promise((done) => {
        const id = ++n;
        waits.set(id, done);
        port.postMessage({ emoji: { id, list } });
        setTimeout(() => waits.delete(id), WAIT * 2).unref();
      }),
  );
}
