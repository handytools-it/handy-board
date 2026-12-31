// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Colours of the interface: classic, dark, or picked by the person. They are kept in this browser, like the language. On a dark background the board gets dark too, see shared/night.ts; what is stored on it does not change.
 *  The names are the CSS variables of `:root` in styles.css. Classic is written there; the others are laid over it. */
import { fromLch, NIGHT, toLch } from '../shared/night';
import { memo } from './memo';
export type LookId = 'classic' | 'dark' | 'own';
export interface Own {
  mat: string;
  card: string;
  fill: string;
  ai: string;
}
export interface LookState {
  id: LookId;
  own: Own;
}
type Css = Record<string, string>;

export const CLASSIC: Own = { mat: '#17463a', card: '#ffffff', fill: '#0f6f68', ai: '#c24f05' };
const DARK: Css = {
  mat: '#0f2f27',
  mat2: '#1b4539',
  mline: '#2c5e50',
  tick: '#4f7a6d',
  onmat: '#dcebe5',
  onmat1: '#ffffff',
  lit: '#ffdc2e',
  rule: '#e3c22a',
  rulet: '#0e2b20',
  btn: '#ffdc2e',
  btnh: '#ffe667',
  onbtn: '#0e2b20',
  btnl: '#0a1f17',
  btnf: '#f2ae22',
  paper: '#141c19',
  card: '#1c2623',
  field: '#141c19',
  desk: '#101714',
  ink: '#e6eeea',
  mute: '#a3b4ad',
  line: '#33413c',
  hair: '#2b3733',
  edge: '#4a5b54',
  edge2: '#687c73',
  soft: '#2b3934',
  soft1: '#283530',
  soft0: '#222d29',
  soft2: '#3a4b45',
  blue: '#74d8d0',
  blue2: '#17403c',
  fill: '#0f766e',
  fillh: '#0b625b',
  onfill: '#ffffff',
  pencil: '#f4975a',
  pencil2: '#43291a',
  pencil3: '#ffc59c',
  ai: '#c24f05',
  aih: '#a84404',
  onai: '#ffffff',
  red: '#ff9389',
  ok: '#6fd39a',
  inv: '#3a4a44',
  oninv: '#ffffff',
  rim: 'rgba(255, 255, 255, .3)',
  warn: '#3d3312',
  warnl: '#6f5d1f',
  warni: '#f5e3a6',
  good: '#1d3b2b',
  goodi: '#8fe0b1',
  veil: 'rgba(0, 0, 0, .6)',
  sheet: NIGHT,
  'sheet-mute': '#9fb0a9',
  mini: 'rgba(28, 38, 35, .94)',
  thumb: '#1c2623',
};

const HEX = /^#[0-9a-f]{6}$/i;
/** "#ABC", "abc123" and the like, as "#aabbcc"; null when it is not a colour. */
export function asHex(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  let h = s.trim().replace(/^#/, '').toLowerCase();
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return HEX.test('#' + h) ? '#' + h : null;
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) =>
  '#' +
  c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a),
    y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
};
const light = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How well two colours can be told apart, 1 to 21 (WCAG). Text needs 4.5. */
export const contrast = (a: string, b: string) => {
  const x = light(a),
    y = light(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Black or white, whichever reads better on this colour. */
const over = (bg: string) => (contrast(bg, '#ffffff') >= contrast(bg, '#000000') ? '#ffffff' : '#000000');
/** The colour itself, or as much of it as can stay so that text in it reads well on all these backgrounds. */
function readable(c: string, on: string[], min = 4.5): string {
  const end = over(on[0]);
  for (let t = 0; t < 1; t += 0.05) {
    const r = mix(c, end, t);
    if (on.every((b) => contrast(r, b) >= min)) return r;
  }
  return end;
}

/** The bare board under a dark interface: the same hue, always dark enough for the lines on it. */
const nightSheet = (card: string) => {
  const [L, C, H] = toLch(card);
  return fromLch(Math.min(L * 0.85, 0.235), Math.min(C, 0.05), H);
};

/** All the colours of the interface from the four a person picks. Text colours are worked out here, so no choice can make the text unreadable. */
export function paint(o: Own): Css {
  const { mat, card, fill, ai } = o;
  const ink0 = over(card),
    dark = ink0 === '#ffffff';
  const tint = (c: string, t: number) => {
    let r = mix(card, c, t);
    while (t > 0.01 && contrast(r, ink0) < 4.6) r = mix(card, c, (t -= 0.01));
    return r;
  };
  const soft = tint(ink0, 0.09),
    soft2 = tint(ink0, 0.16);
  const ink = readable(mix(card, ink0, 0.88), [card, soft2], 7);
  const blue2 = tint(fill, 0.16),
    pencil2 = tint(ai, 0.14);
  const on1 = over(mat),
    on = mix(on1, mat, 0.08);
  const press = (c: string) => mix(c, over(c) === '#ffffff' ? '#000000' : '#ffffff', 0.16);
  const inv = dark ? mix(card, ink0, 0.2) : ink;
  const paper = dark ? mix(card, '#000000', 0.25) : tint(ink0, 0.045);
  const warn = tint('#e6b800', 0.2),
    good = tint('#1d9a55', 0.18);
  return {
    mat,
    mat2: mix(mat, on1, 0.1),
    mline: mix(mat, on1, 0.2),
    tick: mix(mat, on1, 0.42),
    onmat: contrast(on, mat) >= 4.5 ? on : on1,
    onmat1: on1,
    lit: on1,
    rule: mat,
    rulet: mix(mat, on1, 0.42),
    btn: fill,
    btnh: press(fill),
    onbtn: over(fill),
    btnl: press(fill),
    btnf: press(fill),
    paper,
    card,
    field: card,
    desk: tint(ink0, 0.12),
    ink,
    mute: readable(mix(card, ink0, 0.6), [card, soft]),
    line: mix(card, ink0, 0.17),
    hair: mix(card, ink0, 0.1),
    edge: mix(card, ink0, 0.28),
    // the border of a field: it has to be seen on the card and on the page (3:1)
    edge2: readable(mix(card, ink0, 0.38), [card, paper], 3),
    soft,
    soft1: tint(ink0, 0.07),
    soft0: tint(ink0, 0.05),
    soft2,
    blue: readable(fill, [card, soft, blue2]),
    blue2,
    fill,
    fillh: press(fill),
    onfill: over(fill),
    pencil: readable(ai, [card, soft, pencil2]),
    pencil2,
    pencil3: readable(ai, [pencil2], 6),
    ai,
    aih: press(ai),
    onai: over(ai),
    red: readable('#c22a20', [card, soft]),
    ok: readable('#1a7340', [card, soft]),
    inv,
    oninv: over(inv),
    rim: dark ? 'rgba(255, 255, 255, .3)' : 'rgba(22, 35, 31, .28)',
    warn,
    warnl: mix(card, '#e6b800', 0.5),
    warni: readable(mix('#4a3b00', card, dark ? 0.2 : 0), [warn]),
    good,
    goodi: readable('#14613a', [good]),
    veil: dark ? 'rgba(0, 0, 0, .6)' : 'rgba(0, 0, 0, .42)',
    ...(dark ? { sheet: nightSheet(card), 'sheet-mute': '#a8b0ad', mini: card, thumb: card } : {}),
  };
}
const cssOf = (s: LookState): Css => (s.id === 'dark' ? DARK : s.id === 'own' ? paint(s.own) : {});

const KEY = 'kb-look';
const listeners = new Set<() => void>();
function read(): LookState {
  let j: any;
  try {
    j = JSON.parse(memo.get(KEY) ?? 'null');
  } catch {
    /* private mode or damaged */
  }
  const own = { ...CLASSIC };
  for (const k of Object.keys(own) as (keyof Own)[]) own[k] = asHex(j?.own?.[k]) ?? own[k];
  return { id: j?.id === 'dark' || j?.id === 'own' ? j.id : 'classic', own };
}
let now = read();
let used: string[] = [];
let dark: string | null = null;
/** Colour of the bare board when it is dark; null by day. */
export const night = () => dark;
function show() {
  const css = cssOf(now),
    s = document.documentElement.style;
  for (const k of used) s.removeProperty('--' + k);
  used = Object.keys(css);
  for (const k of used) s.setProperty('--' + k, css[k]);
  dark = css.sheet ?? null;
  s.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', css.mat ?? CLASSIC.mat);
  listeners.forEach((f) => f());
}
export const look = () => now;
export function setLook(s: LookState) {
  now = s;
  show();
  try {
    memo.set(KEY, JSON.stringify({ ...s, css: cssOf(s) }));
  } catch {
    /* private mode: until the page is closed */
  }
}
export const onLook = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
/** Called once at the start. `public/look.js` has already set the colours kept last time; this takes over. */
export function startLook() {
  used = Object.keys(DARK);
  show();
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) {
      now = read();
      show();
    }
  });
}

/** Hue 0–360, saturation and lightness 0–100, for the sliders. */
export function toHsl(h: string): [number, number, number] {
  const [r, g, b] = rgb(h).map((v) => v / 255);
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo,
    l = (hi + lo) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const u = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(u * 60), Math.round(s * 100), Math.round(l * 100)];
}
export function fromHsl(h: number, s: number, l: number): string {
  const S = s / 100,
    L = l / 100,
    a = S * Math.min(L, 1 - L);
  return hex(
    [0, 8, 4].map((n) => {
      const k = (n + h / 30) % 12;
      return 255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    }),
  );
}
