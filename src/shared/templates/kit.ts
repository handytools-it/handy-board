// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type Act, type El, type End, newId, type Step } from '../types';
import { normalize } from '../draw';
import { layoutGraph, mindGraph } from '../layout';

/** Building blocks of the ready templates. Hints for the facilitator are a document, areas for notes are frames or table cells, actions are task cards. */
export type P = Partial<El> & { t: El['t'] };
export type Say = (pl: string, en: string) => string;
export type Group = 'start' | 'retro' | 'ideas' | 'research' | 'product' | 'analysis' | 'plan' | 'ddd' | 'map' | 'ls';
/** `plan` is a ready workshop plan: which frame (counted from 0, in the order they are made), how many minutes, what kind of work, and votes for each person. The name of a step is the name of its frame. */
export interface Template {
  id: string;
  pl: string;
  en: string;
  dpl: string;
  den: string;
  group: Group;
  make: (L: Say) => El[];
  plan?: [frame: number, min: number, act: Act, per?: number][];
}
export const stepsOf = (t: Template | undefined, els: El[]): Step[] => {
  const f = els.filter((e) => e.t === 'frame');
  return (t?.plan ?? []).map(([n, min, act, per]) => ({
    id: newId(),
    title: f[n].text ?? '',
    min,
    act,
    frame: f[n].id,
    ...(act === 'vote' ? { per: per ?? 3 } : {}),
  }));
};

export const mk = (ps: P[]): El[] => {
  let z = 1;
  return ps.map((p) =>
    normalize({
      id: newId(),
      x: 0,
      y: 0,
      w: p.t === 'line' ? 0 : 100,
      h: p.t === 'line' ? 0 : 100,
      z: p.t === 'frame' ? 0 : z++,
      ...p,
    } as El),
  );
};
export const F = (
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  color = 'white',
  o: Partial<El> = {},
): P => ({ t: 'frame', x, y, w, h, text, color, ...o });
export const S = (x: number, y: number, text: string, color = 'yellow', w = 150, h = 150, o: Partial<El> = {}): P => ({
  t: 'sticky',
  x,
  y,
  w,
  h,
  text,
  color,
  ...o,
});
export const T = (x: number, y: number, text: string, fs = 16, w?: number, o: Partial<El> = {}): P => ({
  t: 'text',
  x,
  y,
  text,
  fs,
  ...(w ? { w, aw: false } : { aw: true }),
  ...o,
});
export const SH = (
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  kind: El['kind'] = 'round',
  color = 'white',
  o: Partial<El> = {},
): P => ({ t: 'shape', x, y, w, h, text, kind, color, stroke: 'ink', sw: 2, ...o });
export const C = (x: number, y: number, w: number, text: string, o: Partial<El> = {}): P => ({
  t: 'card',
  x,
  y,
  w,
  h: 100,
  text,
  color: 'white',
  status: 'todo',
  ...o,
});
export const TB = (x: number, y: number, w: number, cells: string[][], cw?: number[], o: Partial<El> = {}): P => ({
  t: 'table',
  x,
  y,
  w,
  h: 100,
  cells,
  ...(cw ? { cw } : {}),
  head: true,
  color: 'white',
  ...o,
});
export const LN = (from: End, to: End, o: Partial<El> = {}): P => ({
  t: 'line',
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  from,
  to,
  ls: 'straight',
  stroke: 'gray',
  sw: 2,
  a0: 'none',
  a1: 'triangle',
  ...o,
});
/** How to run it, as a document: people can read it on the big screen and change it. */
/** A question for everybody to answer: a choice, words or a scale from 1 to 5. Its height comes from what is in it. */
export const Q = (
  x: number,
  y: number,
  w: number,
  ask: NonNullable<El['ask']>,
  text: string,
  o: Partial<El> = {},
): P => ({ t: 'ask', x, y, w, h: ask === 'words' ? 260 : 100, ask, text, ...o });
export const guide = (x: number, y: number, w: number, h: number, title: string, lines: string[]): P[] => [
  { t: 'doc', x, y, w, h, text: `## ${title}\n\n${lines.join('\n')}` },
];
export const gridS = (
  x: number,
  y: number,
  count: number,
  color: string,
  w = 150,
  h = 150,
  gap = 18,
  cols = count,
): P[] =>
  Array.from({ length: count }, (_, i) =>
    S(x + (i % cols) * (w + gap), y + Math.floor(i / cols) * (h + gap), '', color, w, h),
  );
export const colFrame = (
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  hint: string,
  color: string,
  n = 3,
  sw = 150,
  sh = 150,
): P[] => [
  F(x, y, w, h, title),
  T(x + 24, y + 20, hint, 18, w - 48, { tc: 'gray' }),
  ...gridS(x + 24, y + 104, n, color, sw, sh, 18, Math.max(1, Math.floor((w - 48 + 18) / (sw + 18)))),
];
/** Frames with a hint and empty notes, in rows of `per`. */
export const areas = (
  cells: [title: string, hint: string, color: string, n?: number][],
  o: { x?: number; y?: number; w?: number; h?: number; per?: number } = {},
): P[] => {
  const w = o.w ?? 540,
    h = o.h ?? 700,
    per = o.per ?? cells.length;
  return cells.flatMap(([t, hint, c, n = 3], i) =>
    colFrame((o.x ?? 0) + (i % per) * (w + 40), (o.y ?? 0) + Math.floor(i / per) * (h + 70), w, h, t, hint, c, n),
  );
};
/** Named fields big enough for notes: one table for every `per` names, each with a row of names and a tall empty row. */
export const fields = (x: number, y: number, w: number, names: string[], per: number, tall: number): P[] =>
  Array.from({ length: Math.ceil(names.length / per) }, (_, i) =>
    TB(x, y + i * (tall + 46), w, [names.slice(i * per, (i + 1) * per), Array<string>(per).fill('')], undefined, {
      rh: [46, tall],
    }),
  );
export const actions = (x: number, h: number, L: Say): P[] => [
  F(x, 0, 420, h, L('Działania', 'Actions')),
  T(x + 24, 20, L('Najwyżej trzy. Każde ma osobę i termin.', 'Three at most. Each has a person and a date.'), 18, 372, {
    tc: 'gray',
  }),
  ...[1, 2].map((n) =>
    C(x + 24, 104 + (n - 1) * 180, 372, `${L('Działanie', 'Action')} ${n}`, {
      desc: L(
        'Co dokładnie zrobimy i po czym poznamy, że się udało?',
        'What exactly will we do, and how will we know it worked?',
      ),
    }),
  ),
];
/** Four fields in two rows, for matrices with two axes. */
export const quad = (cells: [string, string, string][], across: string, up: string): P[] => [
  ...areas(cells, { x: 60, w: 620, h: 470, per: 2 }),
  T(60, 1030, across, 18, undefined, { tc: 'gray' }),
  T(-110, 480, up, 18, 150, { tc: 'gray' }),
];
/** A tree drawn as a mind map, one colour per level. */
export const levels = (t: Parameters<typeof mindGraph>[0], colors: string[]): El[] => {
  const g = mindGraph(t);
  const d = new Map<string, number>([[g.nodes[0].id, 0]]);
  for (let k = 0; k < g.nodes.length; k++)
    for (const e of g.edges) if (d.has(e.from) && !d.has(e.to)) d.set(e.to, d.get(e.from)! + 1);
  for (const n of g.nodes) n.color = colors[Math.min(d.get(n.id) ?? 0, colors.length - 1)];
  return layoutGraph(g).els;
};
/** The legend of an Event Storming board: one note of each kind, in its usual colour and shape. */
export const legend = (items: [string, string, number, number][], h: number, title: string): P[] => {
  let y = 30;
  return [
    F(0, 0, 280, h, title),
    ...items.map(([t, c, w, hh]) => {
      const n = S(30, y, t, c, w, hh);
      y += hh + 16;
      return n;
    }),
  ];
};
