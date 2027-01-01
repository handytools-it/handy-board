// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Pictures on the board: what is on the screen is fetched, a small copy first when that is enough, a few at a time. */
import { api } from '../api';
import { Gif } from './gif';

type Shown = HTMLImageElement | HTMLCanvasElement | Gif;
type Size = 'small' | 'full';
interface Pic {
  full?: Shown;
  small?: Shown;
  /** the small one was made here in a hurry when the whole picture was let go: it stands in until the real one comes */
  rough?: boolean;
  /** pixels of the whole one and of the small one */
  fp: number;
  sp: number;
  /** when somebody last asked for it, the last painting that showed it, the last painting that needed the whole one */
  at: number;
  shown: number;
  needs: number;
  since: number;
  fails: number;
  again: number;
}
/** The longer side of a small copy. The server answers with the picture itself when it has no copy yet, see the /f/ address in api.ts. */
export const SMALL = 512;
/** The longer side of a copy that stands in for a picture that was let go. */
const ROUGH = 256;
/** How many are fetched at once: as many as the server says (`PICTURES` in rooms.ts). With many people on the board it is fewer for each, because they all come through one line. Then whole pictures come one by one: they take most of the time, and more of them side by side would only slow down the board itself. */
const AT_ONCE = 6,
  TRIES = 4;
let most = AT_ONCE;
export const atOnce = (n: unknown) => {
  most = typeof n === 'number' && n >= 1 ? Math.min(AT_ONCE, Math.floor(n)) : AT_ONCE;
};
/** How many pixels of whole pictures stay in memory, four bytes each once unpacked: less on a phone, a tablet and a computer with little memory. Small copies get half of it on top.
 *  What the screen shows right now and what an export waits for never leaves, also when that alone is more. */
export const BUDGET =
  (matchMedia('(pointer: coarse)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4
    ? 32
    : 160) * 1e6;
const pics = new Map<string, Pic>();
const wish = new Map<string, { src: string; size: Size }>();
const active = new Set<string>();
const waiting = new Map<string, (() => void)[]>();
const kept = new Map<string, number>();
let whole = 0,
  smalls = 0,
  round = 0,
  painting = false;
let repaint = () => {},
  mayStore = () => false;
export const onImage = (f: () => void, store: () => boolean) => {
  repaint = f;
  mayStore = store;
};
const pic = (src: string) => {
  let p = pics.get(src);
  if (!p)
    pics.set(
      src,
      (p = { since: performance.now(), fails: 0, again: 0, fp: 0, sp: 0, at: performance.now(), shown: -1, needs: -1 }),
    );
  return p;
};
const isGif = (src: string) => src.endsWith('.gif');
const PAGE = /^(.*)\.p(\d+)\.jpg$/;
/** Where the small copy of a picture lives. */
export const smallOf = (src: string) => src.replace(/\.(\w+)$/, (_, x) => (x === 'jpg' ? '.s.jpg' : '.s.png'));
const flat = (i: Shown) => (i instanceof Gif ? i.canvas : i);
const sides = (i: Shown): [number, number] =>
  i instanceof HTMLImageElement ? [i.naturalWidth, i.naturalHeight] : [flat(i).width, flat(i).height];
/** What a picture costs. A GIF also holds its file and a second sheet to build the frames on. */
const pixels = (i: Shown) =>
  sides(i)[0] * sides(i)[1] * (i instanceof Gif ? 2 : 1) + (i instanceof Gif ? i.bytes / 4 : 0);
/** Gives the memory of a picture back now, without waiting for the browser to notice that nobody uses it. */
function free(i?: Shown) {
  if (!i) return;
  if (i instanceof Gif) i.free();
  else if (i instanceof HTMLImageElement) i.removeAttribute('src');
  else i.width = i.height = 0;
}
function setFull(p: Pic, i?: Shown) {
  if (p.full && p.full !== i) free(p.full);
  whole -= p.fp;
  p.full = i;
  whole += p.fp = i ? pixels(i) : 0;
}
function setSmall(p: Pic, i?: Shown, rough = false) {
  if (p.small && p.small !== i) free(p.small);
  smalls -= p.sp;
  p.small = i;
  p.rough = !!i && rough;
  smalls += p.sp = i ? pixels(i) : 0;
}
/** A copy of a picture with the longer side of at most `side`. */
function shrink(i: Shown, side: number) {
  const [w, h] = sides(i),
    k = Math.min(1, side / Math.max(w, h, 1));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(flat(i), 0, 0, c.width, c.height);
  return c;
}

/** The picture for an address, if some of it is here: the best copy there is. Asks for what is missing; `px` is how large it is on the screen. */
export function picture(src: string, px: number): { img: Shown | null; state: 'ok' | 'wait' | 'bad'; since: number } {
  const p = pic(src),
    size: Size = px > SMALL || isGif(src) ? 'full' : 'small';
  p.at = performance.now();
  if (painting) {
    p.shown = round;
    if (size === 'full') p.needs = round;
  }
  if (!p.full && !(size === 'small' && p.small && !p.rough)) {
    // the small copy comes first also when the whole picture is needed: it is here in a moment, and then the whole one takes its place
    const first: Size = p.small || isGif(src) ? size : 'small';
    wish.set(first + src, { src, size: first });
  }
  const img = p.full ?? p.small ?? null;
  return { img, state: img ? 'ok' : p.fails >= TRIES ? 'bad' : 'wait', since: p.since };
}
/** Before a painting of the screen: forget what the last one asked for, so pictures that left the screen do not hold up the others. */
export const startWishes = () => {
  round++;
  painting = true;
  if (!waiting.size) wish.clear();
};
/** After a painting of the screen: fetch what it asked for, and let go of what is too much. */
export function fetchWishes() {
  painting = false;
  pump();
  trim();
}
function pump() {
  const now = performance.now();
  let next = Infinity;
  // small copies go before whole pictures: everybody sees something everywhere before anything gets sharp
  for (const [k, w] of [...wish].sort((a, b) => +(a[1].size === 'full') - +(b[1].size === 'full'))) {
    if (active.size >= most) break;
    if (active.has(k)) continue;
    if (w.size === 'full' && most < AT_ONCE && [...active].some((x) => x.startsWith('full'))) break;
    const p = pic(w.src);
    if (p.again > now) {
      next = Math.min(next, p.again - now);
      continue;
    }
    wish.delete(k);
    active.add(k);
    get(w.src, w.size)
      .then(
        () => {
          p.fails = 0;
          p.again = 0;
        },
        () => {
          p.fails++;
          // not everybody at the same moment: what failed for one may have failed for the whole room
          p.again = performance.now() + (p.fails < TRIES ? 400 * 2 ** p.fails : 30e3) * (0.6 + Math.random() * 0.8);
        },
      )
      .finally(() => {
        active.delete(k);
        tell(w.src);
        repaint();
        if (waiting.size) pump();
        trim();
      });
  }
  if (next < Infinity) {
    clearTimeout(later);
    later = window.setTimeout(() => {
      repaint();
      if (waiting.size) pump();
    }, next + 20);
  }
}
let later = 0,
  more = 0;
addEventListener('online', () => {
  for (const p of pics.values()) p.fails = p.again = 0;
  repaint();
});
const here = (src: string, size: Size) => {
  const p = pic(src);
  return !!p.full || (size === 'small' && !!p.small && !p.rough);
};

/** Lets go of what is over the budget: first whole pictures that the screen does not need, the longest unseen first, then small copies that are not on the screen.
 *  A whole picture leaves a rough copy behind, so that it does not blink when it comes back into view. */
function trim() {
  clearTimeout(more);
  if (whole > BUDGET) {
    const l = [...pics]
      .filter(([src, p]) => p.full && p.needs !== round && !kept.has(src))
      .sort((a, b) => a[1].at - b[1].at);
    let made = 0,
      onScreen = false;
    for (const [src, p] of l) {
      if (whole <= BUDGET) break;
      if (!p.small && smalls < BUDGET / 2) {
        // unpacking a large picture once more takes a moment: a few in one go, the rest right after
        if (made++ >= 3) {
          more = window.setTimeout(trim, 30);
          break;
        }
        try {
          setSmall(p, shrink(p.full!, ROUGH), true);
        } catch {
          /* a picture that cannot be read leaves no copy */
        }
      }
      setFull(p);
      if (!p.small) gone(src, p);
      else if (p.shown === round) onScreen = true;
    }
    // what is on the screen, small, is drawn from its small copy from now on
    if (onScreen) repaint();
  }
  if (smalls > BUDGET / 2) {
    const l = [...pics]
      .filter(([src, p]) => p.small && p.shown !== round && !kept.has(src))
      .sort((a, b) => a[1].at - b[1].at);
    for (const [src, p] of l) {
      if (smalls <= BUDGET / 2) break;
      setSmall(p);
      if (!p.full) gone(src, p);
    }
  }
}
/** Nothing of this picture is here any more. It starts anew when it is asked for again, so its loading sign waits a moment as for a new one. */
const gone = (src: string, p: Pic) => {
  if (!p.fails && !active.has('full' + src) && !active.has('small' + src)) pics.delete(src);
  else p.since = performance.now();
};
/** Keeps these pictures in memory until the answer is called, however many they are. For an export that draws them in many steps. */
export function keep(list: string[]) {
  let l = [...new Set(list)];
  for (const s of l) kept.set(s, (kept.get(s) ?? 0) + 1);
  return () => {
    for (const s of l) {
      const n = (kept.get(s) ?? 0) - 1;
      if (n > 0) kept.set(s, n);
      else kept.delete(s);
    }
    l = [];
    trim();
  };
}
/** Waits until these pictures are here, or cannot be had. For exports and thumbnails, which also show what nobody has looked at yet.
 *  They stay a few seconds more (`stay`), so that whoever asked can draw them; who holds them with `keep` needs no such time. */
export async function allPictures(list: string[], size: Size = 'full', stay = 3000) {
  const free = keep(list);
  try {
    const l = [...new Set(list)]
      .filter((src) => !here(src, size))
      .map((src) => {
        const p = pic(src),
          k = size + src;
        if (p.fails >= TRIES) p.fails = p.again = 0;
        wish.set(k, { src, size });
        return new Promise<void>((ok) => waiting.set(k, [...(waiting.get(k) ?? []), ok]));
      });
    pump();
    await Promise.all(l);
  } finally {
    if (stay) setTimeout(free, stay);
    else free();
  }
}
/** Lets go of whoever waits for this picture, or asks again when it failed but may still come. */
function tell(src: string) {
  for (const size of ['small', 'full'] as const) {
    const k = size + src,
      l = waiting.get(k);
    if (!l) continue;
    if (here(src, size) || pic(src).fails >= TRIES) {
      waiting.delete(k);
      l.forEach((f) => f());
    } else wish.set(k, { src, size });
  }
}
/** The board is left: none of its pictures stays in memory, and nobody waits for one any more. */
export function forgetPictures() {
  for (const p of pics.values()) {
    free(p.full);
    free(p.small);
  }
  pics.clear();
  wish.clear();
  whole = smalls = 0;
  clearTimeout(later);
  clearTimeout(more);
  const l = [...waiting.values()].flat();
  waiting.clear();
  l.forEach((f) => f());
  repaint = () => {};
  mayStore = () => false;
  atOnce(AT_ONCE);
}
/** For tests and for looking into a slow board: how much is held right now. Only with #debug in the address. */
export const DEBUG = import.meta.env.DEV || /[#?]debug$/.test(location.hash);
if (DEBUG)
  (window as any).handyPics = (src?: string) => {
    const l = [...pics.values()],
      p = src ? pics.get(src) : undefined;
    if (src) return { full: !!p?.full, small: !!p?.small, rough: !!p?.rough };
    return {
      known: l.length,
      full: l.filter((p) => p.full).length,
      small: l.filter((p) => p.small).length,
      rough: l.filter((p) => p.rough).length,
      px: whole + smalls,
      budget: BUDGET,
    };
  };

const image = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = no;
    i.src = src;
  });
async function get(src: string, size: Size) {
  const p = pic(src),
    left = () => pics.get(src) !== p; // the board was left in the meantime
  if (isGif(src)) {
    const r = await fetch(src);
    if (!r.ok) throw new Error('gone');
    const g = new Gif(await r.arrayBuffer());
    if (left()) return g.free();
    setFull(p, g);
    return;
  }
  let i: HTMLImageElement | HTMLCanvasElement;
  try {
    i = await image(size === 'small' ? smallOf(src) : src);
  } catch (e) {
    const m = src.match(PAGE);
    if (!m) throw e;
    i = await (await import('./pdfdoc')).missingPage(m[1] + '.pdf', +m[2], mayStore());
    size = 'full';
  }
  if (left()) return;
  if (size === 'small' && Math.max(i.width, i.height) <= SMALL) {
    setSmall(p, i);
    return;
  }
  setFull(p, i);
  if (size !== 'small') return;
  // the server had only the large one, and a small one was all that is needed: without one here the large one could never leave
  if (!p.small || p.rough) setSmall(p, shrink(i, SMALL));
  if (mayStore()) leaveSmall(src, i).catch(() => {});
}
/** Leaves a small copy next to a picture on the server, for everybody. */
export async function leaveSmall(src: string, i: HTMLImageElement | HTMLCanvasElement | ImageBitmap) {
  const m = src.match(/^\/f\/([\w-]+)\/([\w.-]+)$/),
    k = SMALL / Math.max(i.width, i.height);
  if (!m || k >= 1 || isGif(src)) return;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(i.width * k));
  c.height = Math.max(1, Math.round(i.height * k));
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(i, 0, 0, c.width, c.height);
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, src.endsWith('.jpg') ? 'image/jpeg' : 'image/png', 0.82));
  if (b) await api(`/boards/${m[1]}/files/${m[2]}/small`, { raw: b });
}
