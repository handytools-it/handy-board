// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { emojiFor, fetchEmoji } from './emoji';
import { bare } from '../shared/ask';
import { renderAsync } from '@resvg/resvg-js';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { pixels, tooManyPixels } from './pixels';
import { Fail } from './http';
import path from 'node:path';
import { DATA } from './env';
import type { El } from '../shared/types';
import { overlaps, type Box, type Get } from '../shared/geometry';
import { boardSvg, visualBounds, type Runs } from '../shared/svg';
import { drop, fontFinder, type Fonts } from './fonts';

/** Fonts of the machine for the alphabets that our own fonts lack. Asked only by a picture with such a text. */
const fontsFor = fontFinder();
const told = new Set<string>();

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
};
export const mimeOf = (f: string) => MIME[f.split('.').pop() ?? ''] ?? 'application/octet-stream';
/** Only files uploaded to the same board can be embedded; anything else is drawn as a placeholder. */
export function filePath(src: string): string | null {
  const m = src.match(/^\/f\/([\w-]{6,40})\/([\w-]{8,64}(?:\.p\d{1,4})?(?:\.s)?\.(?:png|jpg|gif|webp|pdf))$/);
  return m ? path.join(DATA, 'files', m[1], m[2]) : null;
}
/** What a small copy was made from. */
export const largeOf = (f: string) => {
  const m = f.match(/^(.*)\.s\.(jpg|png)$/);
  return m
    ? ((m[2] === 'jpg' ? ['jpg'] : ['png', 'webp']).map((x) => `${m[1]}.${x}`).find((x) => existsSync(x)) ?? null)
    : null;
};
export const ownFile = (board: string, src: string) => (src.startsWith(`/f/${board}/`) ? filePath(src) : null);
/** A board as a file that can be read back: its elements, and its own pictures inside it up to `most` bytes. `left` says how many pictures did not fit. */
export function boardJson(
  id: string,
  title: string,
  list: El[],
  most = 40e6,
  askRight: Record<string, string[]> = {},
): { text: string; left: number } {
  const files: Record<string, string> = {};
  let size = 0,
    left = 0;
  const out = list.map((e0) => {
    const e = bare(e0);
    const p = e.src && ownFile(id, e.src);
    if (!p || !existsSync(p)) return e;
    const k = path.basename(p);
    if (!(k in files)) {
      const b = readFileSync(p);
      if (size + b.length > most) {
        left++;
        return e;
      }
      size += b.length;
      files[k] = b.toString('base64');
    }
    return { ...e, src: 'file:' + k };
  });
  return {
    text: JSON.stringify(
      {
        format: 'handy-board',
        version: 1,
        title,
        els: out,
        ...(size ? { files } : {}),
        ...(Object.keys(askRight).length ? { askRight } : {}),
      },
      null,
      1,
    ),
    left,
  };
}
/** Pictures for a drawing. With `dots`, every place where a picture is shown costs its pixels: the picture maker unpacks each one anew and holds them all, so a dozen huge ones would take gigabytes. When the measure is nearly full, the small copies step in. */
/** How many bytes of pictures go into an SVG file that somebody downloads. The file is made in one go and held in memory until it is sent, a third longer than the pictures. */
export const SVG_BYTES = 40e6;
/** `dots`: how many pixels the pictures may have together (what a drawing costs in memory). `bytes`: how big the files may be together. Near the end of either budget a big picture gives way to its small copy, so the last quarter is left for small ones. */
export const embed = (board: string, dots = Infinity, bytes = 80e6) => {
  const have = new Map<string, { data: string; px: number } | null>();
  let left = bytes;
  const SMALL = 3e5,
    KEPT = 50e6;
  const read = (f: string) => {
    const was = have.get(f);
    if (was !== undefined) return was;
    let r: { data: string; px: number } | null = null;
    const size = existsSync(f) ? statSync(f).size : Infinity;
    if (size <= left - (size > 1e6 ? bytes / 4 : 0)) {
      const b = readFileSync(f),
        p = pixels(b);
      if (p && !tooManyPixels(b)) {
        left -= b.length;
        r = { data: `data:${mimeOf(f)};base64,${b.toString('base64')}`, px: p.w * p.h };
      }
    }
    have.set(f, r);
    return r;
  };
  return (src: string) => {
    const f = ownFile(board, src);
    if (!f || f.endsWith('.pdf')) return null;
    for (const x of [f, f.replace(/\.\w+$/, '.s.jpg'), f.replace(/\.\w+$/, '.s.png')]) {
      const p = read(x);
      if (p && p.px <= dots - (p.px > SMALL ? KEPT : 0)) {
        dots -= p.px;
        return p.data;
      }
    }
    return null;
  };
};

/** Text of a PDF, one entry per page. The browser that adds the file extracts it, so the server never parses PDFs. */
export const textPath = (src: string) => {
  const f = filePath(src);
  return f?.endsWith('.pdf') ? f.replace(/\.pdf$/, '.txt.json') : null;
};
export function docText(board: string, src: string): string[] | null {
  const f = ownFile(board, src) && textPath(src);
  try {
    return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  } catch {
    return null;
  }
}

/** Only what is inside the picture is drawn. The picture maker stops the whole program on an image that lies fully outside, so this is not just for speed. */
export function svgOf(
  board: string,
  els: El[],
  get: Get,
  box?: Box,
  bg?: string,
  extra?: string,
  night?: boolean,
  dots?: number,
  bytes?: number,
  runs?: Runs,
) {
  const seen = box
    ? els.filter((e) => {
        const b = visualBounds([e], get);
        return !!b && overlaps(b, box, 40);
      })
    : els;
  return boardSvg(seen, get, { box, bg, img: embed(board, dots, bytes), extra, night, runs });
}
// One picture at a time, away from the thread that serves everybody: a huge board takes seconds and a lot of memory
/** About 600 MB of memory at the very most. */
const DOTS = 150e6;
let line: Promise<unknown> = Promise.resolve(),
  queued = 0;
const inLine = <T>(f: () => Promise<T>): Promise<T> => {
  queued++;
  const r = line.then(f, f).finally(() => {
    queued--;
  });
  line = r.catch(() => {});
  return r;
};
export async function pngOf(
  board: string,
  els: El[],
  get: Get,
  o: {
    box?: Box;
    max?: number;
    scale?: number;
    bg?: string;
    extra?: string;
    night?: boolean;
    /** how many may stand in line before this one; big pictures leave room for the others */ wait?: number;
    /** hears which fonts the picture takes, and may name others (for tests) */ fonts?: (f: Fonts) => Fonts | void;
  } = {},
): Promise<Buffer> {
  if (queued >= (o.wait ?? 60)) throw new Fail('slow_down', 503);
  // Words smaller than about a pixel cannot be seen, but laying them out takes most of the time
  const all = o.box ?? visualBounds(els, get),
    small = all ? Math.min(o.scale ?? 1, (o.max ?? 1600) / all.w, (o.max ?? 1600) / all.h) : 1;
  if (small < 0.05)
    els = els.map((e) =>
      (e.t === 'sticky' || e.t === 'shape' || e.t === 'card') && e.text && Math.max(e.w, e.h) * small < 9
        ? { ...e, text: '' }
        : e,
    );
  // Drawn only when its turn comes: with pictures inside, the text of one drawing can take a hundred megabytes, and only one may be held at a time
  return inLine(async () => {
    // Every line of text is shown to the font helper. An ordinary board has nothing that our own fonts lack, and then no font of the machine is touched
    const drawn = () => {
      const page = fontsFor((like) => els.some((e) => !!e.text && like.test(e.text))),
        pics = emojiFor(page.line);
      return { page, pics, ...svgOf(board, els, get, o.box, o.bg, o.extra, o.night, DOTS, undefined, pics.line) };
    };
    // emoji that are new to this program come from its window first, and the board is drawn again with them
    let d = drawn();
    if (await fetchEmoji(d.pics.missing)) d = drawn();
    const { page, svg, box } = d;
    if (o.extra) page.text(o.extra);
    const found = page.fonts(),
      fonts = o.fonts?.(found) ?? found;
    for (const n of fonts.none)
      if (!told.has(n)) {
        told.add(n);
        console.warn(`No font for ${n} on this machine: pictures of boards show empty boxes there (docs/INSTALL.md).`);
      }
    for (const n of fonts.slow)
      if (!told.has(n)) {
        told.add(n);
        console.warn(`Too much text for the font ${n} in one picture of a board: it is drawn as empty boxes there.`);
      }
    const max = o.max ?? 1600,
      k = Math.min(o.scale ?? 1, max / box.w, max / box.h);
    try {
      return Buffer.from(
        (
          await renderAsync(svg, {
            fitTo: { mode: 'width', value: Math.max(1, Math.round(box.w * k)) },
            font: {
              fontFiles: fonts.files,
              loadSystemFonts: fonts.all,
              defaultFontFamily: 'Atkinson Hyperlegible Next',
            },
          })
        ).asPng(),
      );
    } finally {
      drop(found.temp);
    }
  });
}
/** Brings a file, with its page pictures and text, over from another board. Returns the new address. */
export function copyFile(src: string, board: string): string | null {
  const f = filePath(src);
  if (!f || !existsSync(f)) return null;
  const name = path.basename(f);
  const stem = name.slice(0, name.indexOf('.') + 1);
  const to = path.join(DATA, 'files', board);
  if (path.dirname(f) === to) return src;
  if (existsSync(path.join(to, name))) return `/f/${board}/${name}`; // the name says what is inside, so it is the same file; a board may show one picture thousands of times
  mkdirSync(to, { recursive: true });
  for (const x of readdirSync(path.dirname(f)))
    if (x.startsWith(stem) && !existsSync(path.join(to, x)))
      copyFileSync(path.join(path.dirname(f), x), path.join(to, x));
  return `/f/${board}/${name}`;
}
/** How much copyFile would add to a board: the file and everything that goes with it. */
export function copySize(src: string, board: string): number {
  const f = filePath(src);
  if (!f || !existsSync(f)) return 0;
  const name = path.basename(f),
    stem = name.slice(0, name.indexOf('.') + 1),
    from = path.dirname(f),
    to = path.join(DATA, 'files', board);
  return from === to || existsSync(path.join(to, name))
    ? 0
    : readdirSync(from)
        .filter((x) => x.startsWith(stem) && !existsSync(path.join(to, x)))
        .reduce((n, x) => n + statSync(path.join(from, x)).size, 0);
}
