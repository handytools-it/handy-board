// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
export type ElType =
  | 'sticky'
  | 'shape'
  | 'text'
  | 'line'
  | 'draw'
  | 'frame'
  | 'image'
  | 'card'
  | 'table'
  | 'stamp'
  | 'pdf'
  | 'doc'
  | 'link'
  | 'custom'
  | 'ask';
export type AskKind = 'choice' | 'words' | 'scale';
export type AskRes = number[] | [string, number][];
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type ShapeKind =
  | 'rect'
  | 'round'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'parallelogram'
  | 'hexagon'
  | 'cylinder'
  | 'pill'
  | 'star'
  | 'cloud'
  | 'bubble'
  | 'arrow';
export type LineStyle = 'straight' | 'elbow' | 'curve';
export type Cap = 'none' | 'arrow' | 'triangle' | 'dot' | 'diamond' | 'bar';
export type FontKey = 'sans' | 'hand' | 'mono';

/** A line end: glued to an element (id, optional side) or free at a point. */
export interface End {
  id?: string;
  side?: Side;
  x?: number;
  y?: number;
}

/** What people can answer a sticky note with. One person may use several, each once. */
export const NOTE_REACTIONS = ['👍', '❤️', '🎉', '💡', '😂', '❓'];
export interface Rx {
  e: string;
  u: string;
  n: string;
}
export interface El {
  id: string;
  /** sticky notes: who reacted with what; written only by the server */
  rx?: Rx[];
  t: ElType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** rotation in degrees */
  r?: number;
  z: number;
  text?: string;
  /** fill: palette name or #hex, 'none' for transparent */
  color?: string;
  stroke?: string;
  sw?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  /** font size; 0 or missing means "fit to the box" */
  fs?: number;
  font?: FontKey;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  tc?: string;
  /** text elements: width follows the text */
  aw?: boolean;
  kind?: ShapeKind;
  pts?: number[];
  hl?: boolean;
  from?: End;
  to?: End;
  ls?: LineStyle;
  a0?: Cap;
  a1?: Cap;
  /** lines: points the line has to pass through, [x, y, x, y…] on the board */
  way?: number[];
  /** lines: a plain line or curve; its ends never stick to other elements */
  loose?: boolean;
  /** documents: the height somebody chose; the text may need more */
  mh?: number;
  src?: string;
  /** animated image that stands still */
  still?: boolean;
  /** PDF: page on show, number of pages, page height ÷ width, and whether it is a single page taken out of the document */
  page?: number;
  pages?: number;
  ar?: number;
  solo?: boolean;
  /** link card: the preview was asked for once, so nobody asks again */
  got?: boolean;
  desc?: string;
  tags?: string[];
  who?: string;
  due?: string;
  status?: 'todo' | 'doing' | 'done';
  cells?: string[][];
  cw?: number[];
  /** heights people gave to rows; a row still grows with its text, 0 = as tall as the text */ rh?: number[];
  head?: boolean;
  g?: string;
  href?: string;
  /** true: any editor can unlock; 'owner': only the board owner can */
  lock?: boolean | 'owner';
  /** covered: people see a plate with a closed eye instead of the content; a covered frame hides what is inside it */
  hid?: boolean;
  /** frames as slides: position in the presentation, and whether to leave it out */
  ord?: number;
  skip?: boolean;
  /** author name, author id, and whether an agent made it */
  by?: string;
  uid?: string;
  agent?: boolean;
  /** written during private writing with this id; hidden from others until it ends */
  pv?: string;
  /** where this element comes from in another system: the system's name and the key there. An integration finds its own elements by it */
  ext?: { s: string; k: string };
  /** an element from a plugin: which one ("plugin.element"). Its fields are stored next to it as "d.<field>" */
  ct?: string;
  [field: `d.${string}`]: string | number | boolean | string[] | undefined;
  /** the last button pressed on a plugin's element; integrations watch it */
  act?: { id: string; at: number; by: string };
  /** a question: its kind, the options of a choice, the words under 1 and 5 of a scale */
  ask?: AskKind;
  opts?: string[];
  ends?: [string, string];
  /** a question, written only by the server: open or shown, how many people answered, the result, the right options (only with the result), who started it */
  st?: 'on' | 'done';
  n?: number;
  res?: AskRes;
  right?: number[];
  host?: string;
}

export type Op =
  { op: 'add'; el: El } | { op: 'update'; id: string; patch: Partial<El> } | { op: 'delete'; id: string };

export interface Change {
  id: string;
  by: string;
  at: number;
  note?: string;
  ops: Op[];
  inv?: Op[];
  status: 'pending' | 'applied' | 'accepted' | 'rejected' | 'undone';
}

export interface Msg {
  id: string;
  by: string;
  uid: string;
  at: number;
  text: string;
  agent?: boolean;
  edited?: boolean;
}
/** A comment with its replies. Pinned to an element (`el`), it keeps its place there as a part of the width and height (`dx`, `dy`). */
export interface Thread {
  id: string;
  x: number;
  y: number;
  el?: string;
  dx?: number;
  dy?: number;
  done?: boolean;
  msgs: Msg[];
}

/** `max`: most votes one person may give one element. `only`: the elements this vote is about; without it and without `frame` it is the whole board. */
/** `host` is the person who started it: they and the owner of the board see the buttons that move everybody on. `notes`: only sticky notes and task cards can be voted on. */
export interface Vote {
  id: string;
  on: boolean;
  per: number;
  by: string;
  host?: string;
  notes?: boolean;
  at: number;
  title?: string;
  max?: number;
  only?: string[];
  frame?: string;
  results?: Record<string, number>;
  voters?: number;
  cast?: number;
}
export interface Timer {
  end: number;
  dur: number;
  left?: number;
  by: string;
}
/** A workshop plan: steps with a time and a kind of work. `at` is the step that runs now. */
export type Act = 'talk' | 'write' | 'group' | 'vote';
export interface Step {
  id: string;
  title: string;
  min: number;
  act: Act;
  frame?: string;
  per?: number;
}
export interface Plan {
  steps: Step[];
  at?: number;
  on?: boolean;
  host?: string;
}
/** What a vote on notes is about. */
export const isNote = (t: string) => t === 'sticky' || t === 'card';
/** One turn of the picker wheel: the winner is known when it starts. Angles in degrees, clockwise. */
export interface Spin {
  id: string;
  at: number;
  from: number;
  to: number;
  win: number;
  name: string;
  by: string;
}
/** `drop`: everybody is drawn only once, and those already drawn are in `out`. `rest`: how the wheel stands when nothing has been drawn. */
export interface Wheel {
  on?: boolean;
  names: string[];
  out?: string[];
  drop?: boolean;
  rest?: number;
  spin?: Spin;
}
/** Results of the vote `id`: as numbers on the elements or as a table in a window. */
export interface Shown {
  id: string;
  how: 'board' | 'window';
  at: number;
  by: string;
}
export interface Meta {
  title: string;
  bg?: 'dots' | 'grid' | 'none';
  /** the part of the board shown in the list of boards; its beginning without it */ face?:
    'all' | { x: number; y: number; w: number; h: number };
  vote?: Vote;
  /** finished votes, oldest first */ votes?: Vote[];
  /** results somebody shows to everyone */ show?: Shown;
  /** raised hands, first come first; written only by the server */ hands?: { u: string; n: string; at: number }[];
  timer?: Timer;
  priv?: { id: string; by: string; host?: string };
  plan?: Plan;
  wheel?: Wheel;
}

export type Role = 'view' | 'comment' | 'edit' | 'owner';
export const roleRank: Record<Role, number> = { view: 0, comment: 1, edit: 2, owner: 3 };

/** Paper colours: used for stickies, shapes, frames. */
export const FILLS: Record<string, string> = {
  yellow: '#FBE38E',
  orange: '#FBC48C',
  coral: '#F8A99C',
  pink: '#F5B7D7',
  violet: '#CFC0F6',
  blue: '#B1D0FA',
  teal: '#A4E0DB',
  green: '#B7E3AC',
  lime: '#DDEC92',
  gray: '#DCE2DF',
  white: '#FFFFFF',
  ink: '#16231F',
};
/** Ink colours: used for lines, borders, text. */
export const INKS: Record<string, string> = {
  ink: '#16231F',
  gray: '#75837E',
  red: '#D2342A',
  orange: '#DD5F0C',
  yellow: '#C99700',
  green: '#1D8549',
  teal: '#0C817D',
  blue: '#2A4BD7',
  violet: '#7440DB',
  pink: '#C62A82',
  white: '#FFFFFF',
};
const hexRe = /^#[0-9a-f]{3}([0-9a-f]{3})?([0-9a-f]{2})?$/i;
const tone = (set: Record<string, string>, c: string | undefined, d: string) => {
  const named = (k: string) => (Object.hasOwn(set, k) ? set[k] : undefined);
  return c === 'none' ? 'none' : (c && (named(c) ?? (hexRe.test(c) ? c : undefined))) || (named(d) ?? d);
};
export const fillHex = (c?: string, d = 'white') => tone(FILLS, c, d);
export const inkHex = (c?: string, d = 'ink') => tone(INKS, c, d);

export function contrastInk(fill: string): string {
  if (fill === 'none' || !fill.startsWith('#')) return INKS.ink;
  let h = fill.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 < 125 ? '#FFFFFF' : INKS.ink;
}

export const SHAPES: ShapeKind[] = [
  'rect',
  'round',
  'ellipse',
  'diamond',
  'pill',
  'triangle',
  'parallelogram',
  'hexagon',
  'cylinder',
  'cloud',
  'bubble',
  'star',
  'arrow',
];

export const newId = () => {
  const a = new Uint8Array(9);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join('');
};

/** Frame sizes people know: slide, old projector, printed page, phone. */
export const FRAME_SIZES: Record<string, [number, number]> = {
  '16:9': [1280, 720],
  '4:3': [1024, 768],
  A4: [794, 1123],
  phone: [390, 844],
};

export const DEFAULTS: Record<ElType, Partial<El>> = {
  sticky: { w: 180, h: 180, color: 'yellow', align: 'center', valign: 'middle' },
  shape: { w: 180, h: 100, kind: 'round', color: 'white', stroke: 'ink', sw: 2, align: 'center', valign: 'middle' },
  text: { w: 220, h: 34, fs: 24, aw: true, align: 'left' },
  line: { w: 0, h: 0, stroke: 'ink', sw: 2, ls: 'elbow', a0: 'none', a1: 'triangle' },
  draw: { stroke: 'ink', sw: 4 },
  frame: { w: 960, h: 600, color: 'white' },
  image: { w: 400, h: 300 },
  card: { w: 260, h: 120, color: 'white' },
  doc: { w: 620, h: 160, color: 'white' },
  table: { w: 480, h: 160, head: true, color: 'white' },
  stamp: { w: 56, h: 56 },
  pdf: { w: 460, h: 690, page: 1, pages: 1, ar: 1.414 },
  link: { w: 400, h: 281 },
  custom: { w: 240, h: 140 },
  ask: { w: 360, h: 260, ask: 'choice' },
};
