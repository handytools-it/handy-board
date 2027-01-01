// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { checkLang, fill, lookUp, pluralIn } from '../src/shared/lang';
// @ts-ignore plain JavaScript
import { collect, transform as textsTransform } from '../scripts/texts.mjs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { fit, textW, wrap } from '../src/shared/text';
import { finder, gridSpot, inside, overlaps as meet } from '../src/shared/geometry';
import { parseMermaid, layoutGraph, outlineToTree, mindGraph, cluster, arrange, freeSpot } from '../src/shared/layout';
import { applyOps, elsMap, patchEl, putEl, readAll, readThreads, threadsMap, tidyThreads } from '../src/shared/ops';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { liveMessage, readLive } from '../src/shared/live';
import { bounds, overlaps, pinAt, pinTo, route } from '../src/shared/geometry';
import { boardSvg } from '../src/shared/svg';
import { countRx, outline } from '../src/shared/outline';
import { cellBox, covered, places, spotIn, spotNear, together } from '../src/shared/place';
import { groupsOf, stepsOf, TEMPLATES } from '../src/shared/templates';
import { normalize, prims } from '../src/shared/draw';
import { newId, type El, type Op, type Vote } from '../src/shared/types';
import { ballot, takesVotes, votable, votesUsed } from '../src/shared/vote';
import { leadOnly, undoes } from '../src/shared/ops';
import { decode, textOf } from '../src/shared/html';
import { faceOf } from '../src/shared/face';
import { cleanChange, cleanEl, cleanLive, cleanMeta, cleanPeer, cleanThread } from '../src/shared/valid';
import { ROLES, calledRole, privateAddr } from '../src/shared/roles';
import { groups, helpFor, type Who } from '../src/client/help/topics';
import { levels, rights } from '../src/client/help/rights';
import { FNS } from './who';
import { fold, search } from '../src/client/help/search';
import {
  ASK_MAX_CLOUD,
  ASK_MAX_END,
  ASK_MAX_OPT,
  ASK_MAX_OPTS,
  ASK_MAX_TEXT,
  ASK_MAX_WORD,
  ASK_MIN_W,
  askAverage,
  askLayout,
  askResult,
  bare,
  cleanAnswer,
  rightOf,
  wordCloud,
} from '../src/shared/ask';

const el = (o: Partial<El>): El => ({ id: newId(), t: 'sticky', x: 0, y: 0, w: 150, h: 150, z: 1, ...o }) as El;
const map = (l: El[]) => new Map(l.map((e) => [e.id, e]));
test('wrapping keeps every character and every line fits', () => {
  const s = 'Zażółć gęślą jaźń, a potem konstantynopolitańczykowianeczka śpi';
  const l = wrap(s, 90, 16);
  assert.ok(l.every((x) => textW(x, 16) <= 90.5));
  assert.equal(l.join('').replace(/\s/g, ''), s.replace(/\s/g, ''));
});
test('text fitted to a box stays inside it', () => {
  for (const t of ['A', 'Krótki tekst', 'Dłuższy tekst '.repeat(12)]) {
    const f = fit(t, 140, 140);
    assert.ok(f.lines.length * f.fs * 1.24 <= 141 || f.fs <= 7.5);
  }
});
test('Mermaid flowcharts', () => {
  const g = parseMermaid(
    '```mermaid\nflowchart LR\n  A[Start] --> B{Limit > 0?}\n  B -->|tak| C([Koniec])\n  B -- nie --> D[(Baza)]\n  subgraph x [Ryzyko]\n    D -.-> E((Ola))\n  end\n  C & D ==> F["a --> b"]\n```',
  )!;
  assert.equal(g.dir, 'LR');
  const n = Object.fromEntries(g.nodes.map((x) => [x.id, x]));
  assert.deepEqual(
    [n.A.kind, n.B.kind, n.C.kind, n.D.kind, n.E.kind],
    ['rect', 'diamond', 'pill', 'cylinder', 'ellipse'],
  );
  assert.equal(n.B.text, 'Limit > 0?');
  assert.equal(n.F.text, 'a --> b');
  assert.equal(n.E.group, 'x');
  const e = g.edges.map((x) => `${x.from}${x.to}${x.text ?? ''}${x.dash ? '~' : ''}`);
  assert.deepEqual(e, ['AB', 'BCtak', 'BDnie', 'DE~', 'CF', 'DF']);
  assert.equal(parseMermaid('sequenceDiagram\nA->>B: hi'), null);
  assert.equal(parseMermaid('zwykły tekst'), null);
});
test('diagram boxes do not overlap', () => {
  const g = parseMermaid(
    'graph TD\n' +
      Array.from({ length: 14 }, (_, i) => `n${i} --> n${(i * 2 + 1) % 14}\nn${i} --> n${(i * 2 + 2) % 14}`).join('\n'),
  )!;
  const b = layoutGraph(g).els.filter((e) => e.t === 'shape');
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(!overlaps(b[i], b[j]));
});
test('an indented list becomes a tree', () => {
  const t = outlineToTree('Temat\n  - Raz\n    - Raz a\n  - Dwa')!;
  assert.equal(t.text, 'Temat');
  assert.deepEqual(
    t.children!.map((c) => c.text),
    ['Raz', 'Dwa'],
  );
  assert.equal(mindGraph(t).nodes.length, 4);
});
test('every batch of changes can be taken back exactly', () => {
  const d = new Y.Doc();
  const a = el({ text: 'a', color: 'yellow' }),
    b = el({ text: 'b' });
  d.transact(() => {
    putEl(d, a);
    putEl(d, b);
  });
  const before = JSON.stringify([...readAll(d)].sort());
  const c = el({ text: 'c' });
  const ops: Op[] = [
    { op: 'update', id: a.id, patch: { x: 40, bold: true, color: undefined } },
    { op: 'delete', id: b.id },
    { op: 'add', el: c },
    { op: 'update', id: c.id, patch: { text: 'cc' } },
  ];
  let inv: Op[] = [];
  d.transact(() => {
    inv = applyOps(d, ops);
  });
  assert.equal(readAll(d).get(c.id)!.text, 'cc');
  d.transact(() => {
    applyOps(d, inv);
  });
  const norm = (s: string) =>
    JSON.stringify(
      (JSON.parse(s) as [string, any][]).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).sort())]),
    );
  assert.equal(norm(JSON.stringify([...readAll(d)].sort())), norm(before));
});
test('connectors leave and enter from sensible sides', () => {
  const a = el({ x: 0, y: 0 }),
    b = el({ x: 400, y: 0 });
  const m = map([a, b]);
  const l = el({ t: 'line', from: { id: a.id }, to: { id: b.id }, ls: 'elbow' });
  const r = route(l, (i) => m.get(i));
  assert.deepEqual(
    [r.pts[0], r.pts.at(-1)],
    [
      { x: 150, y: 75 },
      { x: 400, y: 75 },
    ],
  );
  m.delete(b.id);
  assert.ok(Number.isFinite(bounds(l, (i) => m.get(i)).w));
});
test('grouping puts every note in its frame without overlap', () => {
  const l = Array.from({ length: 9 }, (_, i) => el({ x: i * 30, y: i * 20, text: 'n' + i }));
  const m = map(l);
  const ops = cluster(
    [
      { title: 'A', ids: l.slice(0, 5).map((e) => e.id) },
      { title: 'B', ids: l.slice(5).map((e) => e.id) },
    ],
    m,
    (i) => m.get(i),
  );
  const f = ops.filter((o) => o.op === 'add');
  assert.equal(f.length, 2);
  const pos = ops
    .filter((o): o is Extract<Op, { op: 'update' }> => o.op === 'update')
    .map((o) => ({ x: o.patch.x!, y: o.patch.y!, w: 150, h: 150 }));
  assert.equal(pos.length, 9);
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) assert.ok(!overlaps(pos[i], pos[j]));
});
test('free spots and grids', () => {
  const l = [el({ x: 24, y: 30 })];
  const s = freeSpot(150, 150, l, () => undefined, { x: 0, y: 0, w: 500, h: 300 });
  assert.ok(!overlaps({ ...s, w: 150, h: 150 }, l[0]));
  assert.equal(arrange([el({}), el({ x: 5 }), el({ x: 9 })], 'row').length, 3);
});
test('an agent reads what the layout means: what lies on a picture or in a table cell, stickers, notes put together', () => {
  const E = (o: Partial<El> & { id: string; t: El['t'] }): El => ({ x: 0, y: 0, w: 100, h: 100, z: 1, ...o }) as El;
  const l: El[] = [
    E({ id: 'img', t: 'image', x: 0, y: 0, w: 1000, h: 600, z: 1, text: 'Canvas' }),
    E({ id: 'n1', t: 'sticky', x: 50, y: 30, w: 100, h: 100, z: 2, text: 'Segment A' }),
    E({ id: 'n2', t: 'sticky', x: 750, y: 450, w: 100, h: 100, z: 3, text: 'Koszty' }),
    E({ id: 'st', t: 'stamp', x: 80, y: 40, w: 30, h: 30, z: 4, text: '👍' }),
    E({ id: 'under', t: 'sticky', x: 400, y: 250, w: 100, h: 100, z: 0, text: 'Pod spodem' }),
    E({
      id: 'tb',
      t: 'table',
      x: 0,
      y: 1000,
      w: 600,
      z: 5,
      cells: [
        ['Etap', 'Szuka', 'Kupuje'],
        ['Emocje', '', ''],
        ['Okazje', '', ''],
      ],
    }),
    E({ id: 'c1', t: 'sticky', x: 440, y: 1040, w: 30, h: 26, z: 6, text: 'Stres' }),
    E({ id: 'a1', t: 'sticky', x: 2000, y: 0, z: 7, text: 'Razem 1' }),
    E({ id: 'a2', t: 'sticky', x: 2120, y: 0, z: 8, text: 'Razem 2' }),
    E({ id: 'b1', t: 'sticky', x: 2000, y: 600, z: 9, text: 'Osobno 1' }),
    E({ id: 'b2', t: 'sticky', x: 2120, y: 600, z: 10, text: 'Osobno 2' }),
    E({ id: 'solo', t: 'sticky', x: 3000, y: 0, z: 11, text: 'Sama' }),
  ];
  const m = map(l),
    get = (i: string) => m.get(i);
  const pl = places(l, get);
  assert.deepEqual([pl.get('n1')!.on.id, pl.get('n1')!.left, pl.get('n1')!.top], ['img', 10, 13]);
  assert.equal(pl.get('n2')!.left, 80);
  assert.equal(pl.get('st')!.on.id, 'n1');
  assert.ok(!pl.has('under'), 'a note under the picture does not lie on it');
  assert.deepEqual([pl.get('c1')!.row, pl.get('c1')!.col], [2, 3]);
  assert.ok(!pl.has('solo'));
  const o = outline({ title: 'T' } as any, m, get);
  assert.match(
    o,
    /- image: Canvas[^\n]*\n  lying on it \(2\):\n  - \[10% from left, 13% from top\] \(yellow sticky\) Segment A[^\n]*\[marked 👍\]/,
  );
  assert.match(o, /\[80% from left, 83% from top\] \(yellow sticky\) Koszty/);
  assert.match(o, /\[row 2 "Emocje", column 3 "Kupuje"\] \(yellow sticky\) Stres/);
  assert.equal((o.match(/lying close together \(2\)/g) ?? []).length, 2);
  assert.match(o, /\n- \(yellow sticky\) Sama/);
  assert.doesNotMatch(o, /\n- 👍/);
  assert.equal(together([m.get('a1')!, m.get('a2')!], get).length, 1);
  const cb = cellBox(m.get('tb')!, 2, 3)!;
  assert.ok(cb.x === 400 && cb.w === 200 && cb.y > 1000);
  assert.equal(cellBox(m.get('tb')!, 4, 1), null);
  const s1 = spotIn(100, 100, { x: 0, y: 0, w: 1000, h: 600 }, l, get, { x: 100, y: 80 });
  assert.ok(
    !covered({ ...s1, w: 100, h: 100 }, l, get, new Set()).length,
    'a taken point moves to the nearest free one',
  );
  const s2 = spotIn(100, 100, { x: 0, y: 0, w: 1000, h: 600 }, l, get, { x: 500, y: 100 });
  assert.deepEqual(s2, { x: 450, y: 50 });
  const s3 = spotNear(100, 100, m.get('a2')!, l, get);
  assert.deepEqual(s3, { x: 2240, y: 0 });
  assert.equal(
    covered({ x: 60, y: 40, w: 100, h: 100 }, l, get, new Set())
      .map((e) => e.id)
      .sort()
      .join(),
    'n1,st',
  );
});
test('a table: own row heights, things on it keep their cell when it changes, and hide with it', async () => {
  const { reseat, room, rowsFor } = await import('../src/shared/place');
  const { hiddenIds, laidOn } = await import('../src/shared/layout');
  const t = normalize(
    el({
      id: 'tb',
      t: 'table',
      x: 0,
      y: 0,
      w: 600,
      h: 1,
      z: 2,
      cells: [
        ['A', 'B', 'C'],
        ['', '', ''],
        ['', '', ''],
      ],
      rh: [0, 200, 200],
    }),
  );
  const h0 = t.h - 400;
  assert.ok(h0 >= 34 && h0 < 60);
  const l = [
    t,
    el({ id: 'n1', x: 210, y: h0 + 210, z: 3 }),
    el({ id: 'low', x: 10, y: h0 + 10, z: 1 }),
    el({ id: 'out', x: 700, y: 60, z: 4 }),
    el({ id: 'fr', t: 'frame', x: 10, y: 10, w: 100, h: 100, z: 9 }),
  ];
  const m = map(l),
    get = (i: string) => m.get(i);
  assert.deepEqual(
    laidOn(t, l, get).map((e) => e.id),
    ['n1'],
    'only what lies above the table and inside it',
  );
  const kids = laidOn(t, l, get);
  const n = normalize({ ...t, rh: [0, 300, 200], cw: [300, 200, 200], w: 700 });
  assert.equal(n.h, t.h + 100);
  assert.deepEqual(reseat(t, n, kids, get), [{ id: 'n1', patch: { x: 310, y: h0 + 310 } }]);
  assert.deepEqual(reseat(t, t, kids, get), []);
  assert.deepEqual(room(t, kids, get).rows, [0, 0, 168]);
  const gone = reseat(t, t, kids, get, () => -1)[0].patch;
  assert.ok(gone.y! > t.h, 'things from a removed row land below the table');
  assert.ok(Math.abs(normalize({ ...t, rh: rowsFor(t, 640) }).h - 640) <= 2);
  assert.ok(hiddenIds([{ ...t, hid: true }, ...l.slice(1)], get).has('n1'));
  assert.deepEqual(cleanEl({ ...t, rh: [0, 200, 'x', 1e9] })!.rh, [0, 200, 1e5]);
});
test('templates: unique ids, known groups, and the workshop methods carry their own notation', () => {
  const ids = TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 60);
  for (const t of TEMPLATES) {
    assert.ok(
      groupsOf((a) => a).some(([g]) => g === t.group),
      t.id,
    );
    assert.ok(t.pl && t.en && t.dpl && t.den, t.id);
  }
  const en = (id: string) => TEMPLATES.find((t) => t.id === id)!.make((_: string, b: string) => b);
  const colours = (id: string) =>
    new Set(
      en(id)
        .filter((e) => e.t === 'sticky')
        .map((e) => e.color),
    );
  for (const id of ['event-storming-big', 'event-storming', 'event-storming-design'])
    assert.ok(
      TEMPLATES.some((t) => t.id === id),
      id,
    );
  for (const c of ['orange', 'coral', 'yellow', 'pink']) assert.ok(colours('event-storming-big').has(c), c);
  assert.ok(!colours('event-storming-big').has('blue'), 'the big picture has no commands');
  for (const c of ['orange', 'blue', 'yellow', 'violet', 'green', 'pink', 'coral'])
    assert.ok(colours('event-storming-design').has(c), c);
  assert.ok(
    en('event-storming-design').some(
      (e) => e.t === 'sticky' && e.color === 'yellow' && e.w > e.h * 1.3 && /Aggregate/.test(e.text ?? ''),
    ),
    'aggregate is a wide yellow note',
  );
  const im = en('impact-map').filter((e) => e.t !== 'line');
  for (const [word, c] of [
    ['Goal', 'orange'],
    ['Actor', 'yellow'],
    ['Behaviour', 'blue'],
    ['Idea', 'green'],
  ])
    assert.ok(
      im.some((e) => e.t !== 'frame' && (e.text ?? '').startsWith(word) && e.color === c),
      word,
    );
  for (const e of TEMPLATES.flatMap((t) => t.make((a: string) => a)))
    if (e.t === 'sticky') assert.ok(e.w >= 60 && e.h >= 60, 'note too small');
});
test('templates keep their things in place in every language: nothing leaves its frame, covers a neighbour or runs out of its box', () => {
  const bad: string[] = [];
  for (const t of TEMPLATES)
    for (const [lang, L] of [
      ['pl', (a: string) => a],
      ['en', (_: string, b: string) => b],
      ['long', (_: string, b: string) => b.replace(/[A-Za-z]{5,}/g, (w) => w + 'en')],
    ] as [string, (a: string, b: string) => string][]) {
      const els = t.make(L),
        m = map(els),
        get = (i: string) => m.get(i),
        frames = els.filter((e) => e.t === 'frame');
      const say = (s: string) => bad.push(`${t.id} (${lang}) ${s}`);
      for (const e of els) {
        const clean = cleanEl(structuredClone(e));
        if (!clean) say(`${e.t} is refused`);
        else if (clean.text !== e.text) say(`${e.t} loses text`);
        if (e.t === 'line') for (const p of [e.from, e.to]) if (p?.id && !m.has(p.id)) say('a line leads nowhere');
      }
      frames.forEach((f, i) =>
        frames.slice(i + 1).forEach((g) => {
          if (overlaps(f, g)) say(`frames "${f.text}" and "${g.text}" overlap`);
        }),
      );
      const body = els
        .filter((e) => e.t !== 'frame' && e.t !== 'line' && e.t !== 'draw')
        .map((e) => ({ e, b: bounds(e, get) }));
      for (const { e, b } of body) {
        const f = frames.find(
          (q) => b.x + b.w / 2 > q.x && b.x + b.w / 2 < q.x + q.w && b.y + b.h / 2 > q.y && b.y + b.h / 2 < q.y + q.h,
        );
        if (f && (b.x < f.x || b.y < f.y || b.x + b.w > f.x + f.w || b.y + b.h > f.y + f.h))
          say(`${e.t} "${e.text ?? ''}" leaves "${f.text}"`);
      }
      body.forEach(({ e, b }, i) =>
        body.slice(i + 1).forEach(({ e: g, b: c }) => {
          const under = e.z < g.z ? e : g;
          if (overlaps(b, c) && under.t !== 'table' && !(under.t === 'shape' && !under.text))
            say(`${e.t} "${e.text ?? ''}" and ${g.t} "${g.text ?? ''}" overlap`);
        }),
      );
      for (const s of stepsOf(t, els)) if (!s.title || !m.has(s.frame!)) say('a step without its frame');
      if (
        cleanMeta({ plan: { steps: stepsOf(t, els) } }).plan?.steps.length !== (t.plan?.length || undefined) &&
        t.plan
      )
        say('the plan is cut');
    }
  assert.deepEqual([...new Set(bad)].slice(0, 60), []);
});
test('Liberating Structures: every board names its authors and links to the page of its own method, and no card fetches anything', () => {
  const l = TEMPLATES.filter((t) => t.group === 'ls'),
    pages = new Set<string>();
  assert.equal(l.length, 13);
  for (const t of l) {
    assert.equal(t.pl, t.en, 'the names of the methods stay in English');
    assert.ok(t.plan?.length, t.id);
    const els = t.make((a) => a),
      links = els.filter((e) => e.t === 'link'),
      page = links[0].href!;
    assert.match(page, /^https:\/\/www\.liberatingstructures\.com\/[a-z0-9-]+$/);
    pages.add(page);
    assert.deepEqual(
      links.map((e) => [e.href, e.got, e.src]),
      [
        [page, true, undefined],
        ['https://creativecommons.org/licenses/by-sa/4.0/', true, undefined],
      ],
    );
    assert.ok(
      els.some(
        (e) =>
          e.t === 'text' &&
          [t.en, page, 'Henri Lipmanowicz', 'Keith McCandless', 'Nancy White', 'CC BY-SA 4.0'].every((w) =>
            e.text!.includes(w),
          ),
      ),
      t.id,
    );
  }
  assert.equal(pages.size, l.length);
});
test('templates are complete in both languages and draw without errors', () => {
  for (const t of TEMPLATES)
    for (const L of [(a: string) => a, (_: string, b: string) => b]) {
      const l = t.make(L);
      const m = map(l);
      assert.ok(l.length, t.id);
      const { svg } = boardSvg(l, (i) => m.get(i));
      assert.doesNotMatch(svg, /NaN|undefined/);
      assert.ok(outline({ title: 't' }, m, (i) => m.get(i)).length > 20);
    }
});
test('text on a board cannot break out of SVG', () => {
  const e = normalize(el({ t: 'text', text: '<script>alert(1)</script>"&', aw: true, color: '"><img src=x>' }));
  const { svg } = boardSvg([e], () => undefined);
  assert.doesNotMatch(svg, /<script|<img/);
});

test('checking data keeps every field of real elements', () => {
  const full: El = {
    id: 'a1',
    t: 'sticky',
    x: -5.5,
    y: 2,
    w: 180,
    h: 180,
    z: 3,
    r: -12,
    text: 'Zażółć\ngęślą',
    color: '#AABBCC',
    stroke: 'red',
    sw: 2,
    dash: 'dotted',
    fs: 14,
    font: 'hand',
    bold: true,
    italic: false,
    align: 'left',
    valign: 'top',
    tc: 'blue',
    aw: false,
    desc: 'x',
    tags: ['a', 'b'],
    who: 'Ala',
    due: '2026-12-24',
    status: 'doing',
    g: 'g1',
    href: 'https://example.com/a?b=c',
    lock: 'owner',
    hid: true,
    ord: 2,
    skip: true,
    by: 'Ala',
    uid: 'u1',
    agent: true,
    pv: 'p1',
  };
  const all: El[] = [
    full,
    {
      id: 'a2',
      t: 'line',
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      z: 1,
      from: { id: 'a1', side: 'top' },
      to: { x: 5, y: -6 },
      ls: 'curve',
      a0: 'dot',
      a1: 'arrow',
    },
    { id: 'a3', t: 'draw', x: 0, y: 0, w: 10, h: 10, z: 1, pts: [0, 0, 5.25, 6], hl: true },
    {
      id: 'a4',
      t: 'table',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      z: 1,
      cells: [
        ['a', 'b'],
        ['', 'd'],
      ],
      cw: [10, 20],
      head: false,
    },
    {
      id: 'a5',
      t: 'pdf',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      z: 1,
      src: '/f/abcdefgh/' + 'a'.repeat(40) + '.pdf',
      page: 2,
      pages: 9,
      ar: 1.41,
      solo: true,
    },
    {
      id: 'a6',
      t: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      z: 1,
      src: '/f/abcdefgh/' + 'b'.repeat(40) + '.gif',
      still: true,
    },
    ...TEMPLATES.flatMap((t) => t.make((pl) => pl)),
  ];
  for (const e of all) {
    const want = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined));
    assert.deepEqual(cleanEl(e), want);
    assert.deepEqual(cleanEl(cleanEl(e)), want);
  }
});
test('checking data drops what is wrong and never throws', () => {
  const junk: any[] = [
    null,
    undefined,
    0,
    'x',
    [],
    {},
    { a: 1 },
    NaN,
    Infinity,
    -1,
    true,
    [[null]],
    { id: {} },
    '__proto__',
    'x'.repeat(99),
    1e308,
  ];
  for (const t of ['sticky', 'shape', 'text', 'line', 'draw', 'frame', 'image', 'card', 'table', 'stamp', 'pdf'])
    for (const j of junk) {
      const e = cleanEl({
        id: 'q1',
        t,
        ...Object.fromEntries(
          [
            'x',
            'y',
            'w',
            'h',
            'z',
            'r',
            'text',
            'color',
            'from',
            'to',
            'pts',
            'cells',
            'cw',
            'tags',
            'src',
            'href',
            'page',
            'pages',
            'ar',
            'kind',
            'font',
            'lock',
          ].map((k) => [k, j]),
        ),
      });
      if (!e) continue;
      const m = new Map([[e.id, e]]);
      const { svg } = boardSvg([e], (i) => m.get(i), {});
      assert.ok(!/NaN|Infinity|undefined/.test(svg), `${t} ${JSON.stringify(j)}`);
    }
  for (const j of junk) {
    cleanEl(j);
    cleanMeta({ vote: j, timer: j, priv: j, title: j });
    cleanPeer(j);
    cleanPeer({ name: 'x', cursor: j, view: j, sel: j, ed: j, color: j });
    assert.equal(cleanThread({ msgs: [j] }, 't1'), null);
    assert.equal(cleanChange({ status: 'pending', ops: [j] }, 'c1'), null);
  }
  assert.equal(cleanEl({ id: 'a', t: 'sticky', href: 'javascript:alert(1)' })!.href, undefined);
  assert.equal(cleanEl({ id: 'a', t: 'image', src: 'https://example.com/x.png' })!.src, undefined);
});
test('a standing agent is called only by its own name', () => {
  const ids = ROLES.map((r) => r.id);
  const hit = (t: string, l = ids) => calledRole(t, l)?.role.id ?? null;
  assert.equal(hit('@skryba zapisz to'), 'scribe');
  assert.equal(hit('Hej @Scribe, write it down'), 'scribe');
  assert.equal(calledRole('@scribe', ids)!.en, true);
  assert.equal(hit('Proszę, @porządkowy.'), 'tidy');
  assert.equal(hit('(@PORZĄDKOWY)'), 'tidy');
  assert.equal(hit('@adwokat?\n@skryba'), 'advocate');
  for (const t of [
    'skryba',
    '@skrybaX',
    '@skryba_2',
    'a@skryba.example',
    '@skryba.pl',
    '@@skryba',
    '@agent',
    '@porzadkowy',
    '',
  ])
    assert.equal(hit(t), null, t);
  assert.equal(hit('@skryba', ['tidy']), null);
});
test('addresses outside the public internet are recognised', () => {
  for (const a of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    '[::1]',
    'fe80::1%eth0',
    'fd12::1',
    'fc00::',
    'ff02::1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '::127.0.0.1',
    '64:ff9b::a00:1',
    '2002:c0a8:101::1',
    '1.2.3',
    '1.2.3.999',
    'example.com',
    'g::1',
    '1::2::3',
    '',
  ])
    assert.equal(privateAddr(a), true, a);
  for (const a of [
    '8.8.8.8',
    '1.1.1.1',
    '172.32.0.1',
    '100.63.0.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '2001:db9::1',
    '64:ff9b::808:808',
  ])
    assert.equal(privateAddr(a), false, a);
});

test('text comes out of HTML: lines, dots, characters, and nothing breaks on rubbish', () => {
  assert.equal(
    textOf('<p>Raz &amp; dwa</p><ul><li>a</li><li class="x">b</li></ul><h2>T</h2>x<br/>y<span>z</span>'),
    'Raz & dwa\n• a\n• b\nT\nx\nyz',
  );
  assert.equal(textOf('<p>a  </p><p></p><p></p><p></p><p>b</p>'), 'a\n\nb');
  assert.equal(textOf(null), '');
  assert.equal(textOf('2 < 3'), '2 < 3');
  assert.equal(
    decode('&#261;&#x105;&#X105; &lt;b&gt; &nic; &; & &amp;lt; &#0;&#xD800;&#99999999;'),
    'ąąą <b> &nic; &; & &lt; ',
  );
  const t = Date.now();
  textOf('<'.repeat(300000));
  decode('&'.repeat(300000));
  assert.ok(Date.now() - t < 1500, 'long rubbish is quick');
});

test('formatted text from elsewhere becomes plain text', () => {
  assert.equal(
    textOf('<ul><li>a</li><li>b &amp; c</li></ul><script>x</script>&#128512;&#x41;&bogus;'),
    '• a\n• b & c\nx😀A&bogus;',
  );
});
test('a reaction in presence is short text with a time, or nothing', () => {
  const p = (rx: any) => cleanPeer({ name: 'Ola', rx })!.rx;
  assert.deepEqual(p({ e: '🎉', at: 1700000000000, more: 1 }), { e: '🎉', at: 1700000000000 });
  for (const bad of [
    null,
    '🎉',
    { e: '', at: 1 },
    { e: 'x'.repeat(17), at: 1 },
    { e: 5, at: 1 },
    { e: '🎉' },
    { e: '🎉', at: 'now' },
  ])
    assert.equal(p(bad), undefined);
});

test('a workshop plan keeps only sensible steps, and runs only on a step that exists', () => {
  const ok = { id: 'a', title: 'Pomysły', min: 5, act: 'write', frame: 'f1', per: 2, extra: 1 };
  assert.deepEqual(
    cleanMeta({
      plan: { steps: [ok, { id: 'b', title: 7, min: 9999, act: 'dance' }, null, { title: 'no id' }], at: 1, on: true },
    }).plan,
    {
      steps: [
        { id: 'a', title: 'Pomysły', min: 5, act: 'write', frame: 'f1', per: 2 },
        { id: 'b', title: '7', min: 600, act: 'talk', frame: undefined, per: undefined },
      ],
      on: true,
      at: 1,
    },
  );
  for (const at of [2, -1, 1.5, '0', undefined])
    assert.deepEqual(
      [
        cleanMeta({ plan: { steps: [ok], at, on: true } }).plan!.on,
        cleanMeta({ plan: { steps: [ok], at, on: true } }).plan!.at,
      ],
      [undefined, undefined],
      String(at),
    );
  assert.equal(
    cleanMeta({ plan: { steps: Array.from({ length: 90 }, (_, i) => ({ id: 's' + i })) } }).plan!.steps.length,
    40,
  );
  for (const bad of [null, 5, 'x', [], { steps: 'x' }, {}]) assert.equal(cleanMeta({ plan: bad }).plan, undefined);
});

test('a document: headings, lists, bold and italic inside a line, height from the text', async () => {
  const { docLayout, docPlain, docTitle, inline } = await import('../src/shared/doc');
  const { normalize, textBox } = await import('../src/shared/draw');
  const { cleanEl } = await import('../src/shared/valid');
  assert.deepEqual(inline('a **b** *c* d_e_f'), [
    { s: 'a ', b: undefined },
    { s: 'b', b: true },
    { s: ' ', b: undefined },
    { s: 'c', b: undefined, i: true },
    { s: ' d_e_f', b: undefined },
  ]);
  const text = '# Tytuł\nZwykły akapit z **mocnym słowem** i dalszym ciągiem.\n- punkt\n  - podpunkt\n1. pierwszy';
  const L = docLayout({ w: 400, text });
  const head = L.runs.find((r) => r.s === 'Tytuł')!;
  assert.ok(head.b && head.fs > 20);
  const strong = L.runs.find((r) => r.s === 'mocnym słowem')!,
    after = L.runs.find((r) => r.s.startsWith('i dalszym'))!;
  assert.ok(strong.b && !after.b);
  assert.ok(
    after.y === strong.y ? after.x > strong.x + 60 : after.y > strong.y,
    'the plain words follow the bold ones with a gap',
  );
  const dot = L.runs.find((r) => r.s === '•')!,
    sub = L.runs.find((r) => r.s === '–')!;
  assert.ok(sub.x > dot.x && L.runs.some((r) => r.s === '1.'));
  assert.ok(docLayout({ w: 200, text }).h > L.h, 'a narrower page is taller');
  assert.equal(docTitle(text), 'Tytuł');
  assert.ok(!docPlain(text).includes('**'));
  const { docBlocks, docText, piecesMd } = await import('../src/shared/doc');
  const src =
    '# Tytuł\nAkapit z **mocnym** i *pochylonym* oraz ***oboma***.\n\n- punkt\n  - podpunkt\n1. pierwszy\n2. drugi\n### Mały';
  assert.equal(docText(docBlocks(src)), src, 'lines and back give the same text');
  assert.equal(docText(docBlocks('5) a\n9) b\n-\n#')), '1. a\n2. b\n-\n#');
  assert.deepEqual(
    docBlocks('-  \n## ').map((b) => b.k),
    ['ul', 'h2'],
  );
  assert.equal(
    piecesMd([
      { s: 'a ' },
      { s: ' b', b: true },
      { s: 'c ', b: true },
      { s: 'd', i: true },
      { s: 'e', b: true, i: true },
    ]),
    'a  **bc** *d****e***',
  );
  assert.deepEqual(inline('***x***'), [{ s: 'x', b: true, i: true }]);
  const e = normalize(cleanEl({ id: 'doc00001', t: 'doc', x: 0, y: 0, w: 400, h: 10, z: 1, text })!);
  assert.equal(e.t, 'doc');
  assert.equal(e.h, Math.max(120, L.h));
  const thin = textBox({
      id: 'a',
      t: 'shape',
      kind: 'rect',
      x: 0,
      y: 0,
      w: 300,
      h: 200,
      z: 1,
      sw: 2,
      text: 'x',
      fs: 12,
    } as any),
    thick = textBox({
      id: 'a',
      t: 'shape',
      kind: 'rect',
      x: 0,
      y: 0,
      w: 300,
      h: 200,
      z: 1,
      sw: 14,
      text: 'x',
      fs: 12,
    } as any);
  assert.ok(thick.x > thin.x + 10, 'text in a shape keeps clear of a thick border');
});

test('a link card: films are recognised, page tags are read, private addresses are refused', async () => {
  const { videoOf, videoEmbed, webUrl, pageMeta, linkLayout } = await import('../src/shared/link');
  const { privateIp } = await import('../src/server/preview');
  const { normalize } = await import('../src/shared/draw');
  const { cleanEl } = await import('../src/shared/valid');
  for (const u of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ?feature=share',
  ])
    assert.equal(videoOf(u)?.id, 'dQw4w9WgXcQ', u);
  assert.equal(videoOf('https://youtu.be/dQw4w9WgXcQ?t=1m30s')?.start, 90);
  assert.equal(videoOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42')?.start, 42);
  assert.match(
    videoEmbed({ id: 'dQw4w9WgXcQ', start: 42 }),
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1&rel=0&start=42$/,
  );
  assert.match(videoEmbed({ id: 'dQw4w9WgXcQ' } as any, true), /^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?/);
  for (const u of [
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
    'javascript:alert(1)',
    'two words https://youtu.be/dQw4w9WgXcQ',
  ])
    assert.equal(videoOf(u), null, u);
  assert.equal(webUrl(' https://example.com/a?b=1 '), 'https://example.com/a?b=1');
  for (const u of [
    'ftp://example.com',
    'example.com',
    'https://localhost',
    'file:///etc/passwd',
    'to jest zdanie https://example.com',
  ])
    assert.equal(webUrl(u), null, u);
  const m = pageMeta(
    `<html><head><title>Zwykły &amp; tytuł</title><meta property="og:title" content="Tytuł z &quot;og&quot;"><meta name='description' content='Kilka   słów o stronie'><meta content="/img/a.png" property="og:image"></head>`,
    'https://example.com/x/y',
  );
  assert.deepEqual(m, { title: 'Tytuł z "og"', desc: 'Kilka słów o stronie', image: 'https://example.com/img/a.png' });
  assert.deepEqual(
    pageMeta('<title>Sam tytuł</title><meta property="og:image" content="javascript:alert(1)">', 'https://example.com'),
    { title: 'Sam tytuł', desc: undefined, image: undefined },
  );
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '64:ff9b::7f00:1',
    'not-an-ip',
  ])
    assert.equal(privateIp(ip), true, ip);
  for (const ip of [
    '8.8.8.8',
    '172.32.0.1',
    '100.63.0.1',
    '1.1.1.1',
    '2606:4700:4700::1111',
    '2a00:1450:4001:80b::200e',
  ])
    assert.equal(privateIp(ip), false, ip);
  const plain = normalize(
      cleanEl({
        id: 'link0001',
        t: 'link',
        x: 0,
        y: 0,
        w: 400,
        h: 10,
        z: 1,
        href: 'https://example.com/a',
        text: 'Tytuł',
      })!,
    ),
    pic = normalize({
      ...plain,
      src: '/f/abcdefgh/0123456789abcdef.png',
      desc: 'Opis strony, który jest dość długi, żeby zająć więcej niż dwie linie w karcie o tej szerokości, a nawet jeszcze trochę więcej tekstu na zapas.',
    }),
    film = normalize({ ...plain, href: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.equal(plain.t, 'link');
  assert.ok(plain.h < 80 && pic.h > 225 + 80 && film.h === 225 + 64, `${plain.h} ${pic.h} ${film.h}`);
  assert.equal(linkLayout(pic).lines.length, 2);
  assert.ok(linkLayout(pic).lines[1].endsWith('…'));
  assert.equal(
    cleanEl({
      id: 'link0002',
      t: 'link',
      x: 0,
      y: 0,
      w: 400,
      h: 10,
      z: 1,
      href: 'javascript:alert(1)',
      src: 'https://evil.example/a.png',
    })!.href,
    undefined,
  );
});
test('a line passes through its points, in every style, and can be found there', async () => {
  const { hit, trace } = await import('../src/shared/geometry');
  const get = () => undefined;
  const base = el({
    t: 'line',
    from: { x: 0, y: 0 },
    to: { x: 400, y: 0 },
    way: [100, 200, 300, -150],
    w: 0,
    h: 0,
    sw: 2,
  });
  for (const ls of ['straight', 'curve', 'elbow'] as const) {
    const e = { ...base, ls };
    const r = route(e, get);
    assert.equal(r.mids.length, 3);
    const t = trace(r);
    assert.ok(t.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
    for (const [x, y] of [
      [0, 0],
      [100, 200],
      [300, -150],
      [400, 0],
    ])
      assert.ok(hit(e, { x, y }, 2, get), `${ls} goes through ${x},${y}`);
    const b = bounds(e, get);
    assert.ok(b.y <= -150 && b.y + b.h >= 200);
  }
  assert.ok(!hit({ ...base, ls: 'curve' }, { x: 200, y: 180 }, 4, get));
  const c = cleanEl({ ...base, loose: true, way: [1, 2, 3] });
  assert.equal(c!.way, undefined, 'an odd list of numbers is not a way');
  assert.equal(c!.loose, true);
  assert.deepEqual(cleanEl(base)!.way, base.way);
});
test('a covered element is drawn as a plate without its content', () => {
  const secret = el({ text: 'Tajna odpowiedź', hid: true });
  const l = [
    secret,
    el({ t: 'doc', text: '# Tajny dokument', hid: true, x: 300, w: 300, h: 200 }),
    el({ text: 'Jawne', x: 700 }),
  ];
  const s = boardSvg(l, (i) => map(l).get(i));
  const out = typeof s === 'string' ? s : (s as any).svg;
  assert.ok(!/Tajn/.test(out) && /Jawne/.test(out));
  assert.equal((out.match(/#DDE7E2/g) ?? []).length, 2);
});
test('votes: the finished ones stay in order, broken ones are dropped', () => {
  const v = {
    id: 'v1',
    on: false,
    per: 3,
    by: 'A',
    at: 5,
    title: 'Co dalej?',
    max: 1,
    only: ['a', 'b'],
    results: { a: 2, b: 'x' },
  };
  const m = cleanMeta({ title: 't', vote: v, votes: [v, 7, { on: true, id: 'v2', per: 1 }, { ...v, id: 'v3' }] });
  assert.deepEqual(m.vote!.only, ['a', 'b']);
  assert.equal(m.vote!.max, 1);
  assert.deepEqual(m.vote!.results, { a: 2 });
  assert.deepEqual(
    m.votes!.map((x) => x.id),
    ['v1', 'v3'],
  );
});
test('a document keeps centred lines and the height somebody chose', async () => {
  const { docBlocks, docLayout, docText } = await import('../src/shared/doc');
  const t = '# -> Tytuł <-\n-> na środku <-\nz lewej';
  assert.deepEqual(
    docBlocks(t).map((b) => [b.s, !!b.c]),
    [
      ['Tytuł', true],
      ['na środku', true],
      ['z lewej', false],
    ],
  );
  assert.equal(docText(docBlocks(t)), t);
  const d = el({ t: 'doc', text: t, w: 620, h: 160 });
  const xs = docLayout(d).runs.map((r) => r.x);
  assert.ok(xs[0] > 200 && xs[1] > 200 && xs[2] < 60);
  assert.equal(normalize({ ...d, mh: 700 }).h, 700);
  assert.ok(normalize({ ...d, mh: 10 }).h >= 120);
});

test('a plugin: the example from the docs is valid and paints its fields', async () => {
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'kbu-'));
  const { checkPlugin } = await import('../src/server/plugins');
  const { setCustom, starting, toData, parsePath } = await import('../src/shared/custom');
  const { cleanEl } = await import('../src/shared/valid');
  const { prims } = await import('../src/shared/draw');
  const doc = readFileSync('docs/PLUGINS.md', 'utf8');
  const r = checkPlugin(JSON.parse(/```json\n([\s\S]*?)\n```/.exec(doc)![1]));
  assert.ok('plugin' in r, JSON.stringify(r));
  const d = { ...r.plugin.elements[0], id: 'acme.order' };
  setCustom([d]);
  const e = cleanEl({
    id: 'a',
    t: 'custom',
    x: 0,
    y: 0,
    z: 1,
    text: 'Order 1042',
    ...starting(d),
    ...toData({ amount: 250, state: 'sent' }),
    'd.Bad!': 1,
    'd.deep': { x: 1 },
  })!;
  assert.equal((e as any)['d.amount'], 250);
  assert.ok(!('d.Bad!' in e) && !('d.deep' in e));
  const t = prims(e, () => undefined).flatMap((p) => (p.k === 't' ? [p.s] : []));
  assert.deepEqual(t, ['Order 1042', '250 EUR', 'Sent']);
  setCustom([]);
  assert.ok(
    prims(e, () => undefined).some((p) => p.k === 't' && p.s === 'acme.order'),
    'without the plugin the content still shows',
  );
  assert.equal(cleanEl({ id: 'b', t: 'custom', x: 0, y: 0, z: 1 }), null);
  const risk = checkPlugin(JSON.parse(readFileSync('examples/plugins/risk.json', 'utf8')));
  assert.ok('plugin' in risk);
  setCustom([{ ...risk.plugin.elements[0], id: 'risk.card' }]);
  const hot = cleanEl({ id: 'c', t: 'custom', ct: 'risk.card', x: 0, y: 0, w: 280, h: 170, z: 1, 'd.level': 'high' })!;
  assert.ok(
    prims(hot, () => undefined).some((p) => p.k === 'p' && p.f === '#D2342A'),
    'red is a colour for fills too',
  );
  setCustom([]);
  assert.ok(parsePath('M0 0L100 50V80H10Z'));
  for (const bad of ['m0 0', 'M0', 'M0 0A1 1 0 0 0 2 2', 'M0 0"/>', '']) assert.equal(parsePath(bad), null, bad);
});

test('own colours: text always reads well, whatever somebody picks', async () => {
  const { asHex, contrast, fromHsl, paint, toHsl } = await import('../src/client/look');
  const all = [
    '#ffffff',
    '#000000',
    '#808080',
    '#767676',
    '#ff0000',
    '#ffff00',
    '#0000ff',
    '#17463a',
    '#3b2a4d',
    '#fff4e0',
  ];
  for (const card of all)
    for (const c of all) {
      const v = paint({ mat: c, card, fill: c, ai: c });
      for (const [t, b] of [
        ['ink', 'card'],
        ['ink', 'paper'],
        ['ink', 'soft2'],
        ['mute', 'card'],
        ['mute', 'soft'],
        ['blue', 'card'],
        ['blue', 'blue2'],
        ['pencil', 'card'],
        ['red', 'card'],
        ['onfill', 'fill'],
        ['onai', 'ai'],
        ['onmat', 'mat'],
        ['oninv', 'inv'],
        ['warni', 'warn'],
        ['goodi', 'good'],
      ])
        assert.ok(
          contrast(v[t], v[b]) >= 4.5,
          `${t} on ${b}, background ${card}, colour ${c}: ${contrast(v[t], v[b]).toFixed(2)}`,
        );
    }
  assert.equal(asHex('ABC'), '#aabbcc');
  assert.equal(asHex('url(x)'), null);
  assert.equal(asHex(7), null);
  for (const c of all) {
    const [r, g] = [c, fromHsl(...toHsl(c))].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    assert.ok(
      r.every((x, i) => Math.abs(x - g[i]) <= 4),
      c,
    );
  }
});

test('the board by night: what could be read by day can be read, notes keep their colours', async () => {
  const { keeps, nightPrim, shade } = await import('../src/shared/night');
  const { contrast } = await import('../src/client/look');
  const { contrastInk, FILLS, INKS } = await import('../src/shared/types');
  const night = '#131917';
  assert.ok(contrast(shade('#16231F'), night) > 12, 'black lines turn light');
  assert.ok(contrast(shade('#FFFFFF'), night) < 1.6, 'white frames turn dark');
  assert.equal(shade('#F4F7F5'), night);
  assert.equal(shade('none'), 'none');
  assert.equal(shade('#fff'), shade('#FFFFFF'));
  assert.equal(shade('#16231F80').length, 9);
  for (const [k, c] of Object.entries(INKS))
    if (k !== 'white')
      assert.ok(
        contrast(shade(c, night, true), shade('#FFFFFF')) >= 4,
        `line ${k}: ${contrast(shade(c, night, true), shade('#FFFFFF')).toFixed(1)}`,
      );
  for (const [k, c] of Object.entries({ ...FILLS, own1: '#7a2230', own2: '#2A4BD7', own3: '#00ff88', own4: '#ff8800' }))
    assert.ok(
      contrast(shade(c), shade(contrastInk(c))) >= 4.5,
      `text on ${k}: ${contrast(shade(c), shade(contrastInk(c))).toFixed(1)}`,
    );
  const el = (o: any) => cleanEl({ id: 'a', x: 0, y: 0, w: 100, h: 100, z: 1, ...o })!;
  const pic = el({ id: 'p', t: 'image', x: 0, y: 0, w: 400, h: 400 }),
    on = el({ id: 'o', t: 'text', text: 'x', x: 50, y: 50, h: 30 }),
    off = el({ id: 'q', t: 'text', text: 'x', x: 900, h: 30 }),
    box = el({ id: 'b', t: 'shape', color: 'white' }),
    note = el({ id: 'n', t: 'sticky', color: 'yellow' }),
    pale = el({ id: 'w', t: 'sticky', color: 'white' });
  const get = () => undefined;
  assert.deepEqual(
    [
      [on, [pic, on]],
      [off, [pic, off]],
      [on, [pic, box, on]],
      [box, [pic, box]],
      [note, [note]],
      [pale, [pale]],
      [{ ...note, hid: true }, [note]],
    ].map(([e, l]) => keeps(e as any, l as any, get)),
    [true, false, false, false, true, false, false],
    'ink on a picture keeps its colour, ink on the board does not',
  );
  const film = prims(el({ t: 'link', href: 'https://youtu.be/dQw4w9WgXcQ', w: 400 }), get);
  assert.ok(
    film.some((p) => p.k === 'p' && p.keep && nightPrim(p) === p),
    'the play button stays white',
  );
});

test('picker wheel: fair, and the pointer shows who was drawn', async () => {
  const { fair, shuffle, spin, turned, under, withPeople, SPIN_MS } = await import('../src/shared/wheel');
  const names = ['Ala', 'Ola', 'Adam', 'Ewa', 'Jan'];
  const seen = names.map(() => 0),
    first = names.map(() => 0);
  let w: any = { names };
  for (let i = 0; i < 20000; i++) {
    const s = spin(w, 0, 'Ala');
    w = { names, spin: s };
    seen[s.win]++;
    first[names.indexOf(shuffle(names)[0])]++;
    assert.equal(under(turned(w, SPIN_MS + 1), 5), s.win);
    assert.equal(s.name, names[s.win]);
    assert.ok(s.to - s.from >= 6 * 360 && s.from < 360);
  }
  for (const n of [...seen, ...first]) assert.ok(Math.abs(n - 4000) < 350, 'everybody has the same chance: ' + n);
  for (const n of [1, 2, 3, 100])
    for (let i = 0; i < 300; i++) {
      const l = Array.from({ length: n }, (_, k) => 'n' + k);
      const s = spin({ names: l }, 0, '');
      assert.equal(under(s.to, n), s.win);
      assert.ok(fair(n) < n);
    }
  assert.deepEqual(shuffle(names).sort(), [...names].sort());
  assert.equal(
    turned({ names, spin: { ...w.spin, at: 1000 } }, 500),
    w.spin.from,
    'a clock that is behind does not turn it back',
  );
  assert.deepEqual(
    withPeople({ names: ['Ala', 'ręcznie'], out: ['Ola'] }, ['ala', 'Ola', 'Adam', 'Adam']),
    ['Ala', 'ręcznie', 'Adam', 'Adam'],
    'added once, namesakes both, nobody drawn comes back',
  );
  const keep = (x: any) => cleanMeta({ title: 'x', wheel: x }).wheel;
  assert.deepEqual(
    keep({ on: true, names: [' Ala ', 5, '', 'Ola'], spin: { ...spin({ names: ['Ala', 'Ola'] }, 9, 'x'), win: 7 } }),
    { on: true, names: ['Ala', 'Ola'], out: undefined, drop: undefined, rest: undefined },
  );
  assert.equal(keep({ names: 'Ala' }), undefined);
  assert.equal(keep({ names: Array(500).fill('a'.repeat(900)) })!.names.length, 300);
  assert.ok(keep(w)!.spin);
});

test('reactions on a note: only known ones, one of a kind per person, never copied from junk', () => {
  const e = cleanEl({
    id: 'n1',
    t: 'sticky',
    rx: [
      { e: '👍', u: 'a', n: 'Ola' },
      { e: '👍', u: 'a', n: 'Ola' },
      { e: '👍', u: 'b', n: 7 },
      { e: '<b>', u: 'c', n: 'x' },
      null,
      { e: '❤️', u: 'a', n: 'Ola' },
    ],
  })!;
  assert.deepEqual(countRx(e.rx!), { '👍': 2, '❤️': 1 });
  assert.equal(cleanEl({ id: 'n2', t: 'sticky', rx: 'nie' })!.rx, undefined);
  assert.match(
    outline({ title: 'T' }, new Map([['n1', { ...e, text: 'Pomysł' }]]), () => undefined),
    /Pomysł \[reactions 👍 2, ❤️ 1\]/,
  );
});

test('shown results: only a known place and a real vote id get through', () => {
  const m = (show: any) => cleanMeta({ title: 'T', show }).show;
  assert.deepEqual(m({ id: 'v1', how: 'window', at: 5, by: 'Ola', x: 1 }), {
    id: 'v1',
    how: 'window',
    at: 5,
    by: 'Ola',
  });
  for (const bad of [
    null,
    'v1',
    { id: 'v1', how: 'tv', at: 5 },
    { id: '<b>', how: 'board', at: 5 },
    { id: 'v1', how: 'board', at: 'x' },
  ])
    assert.equal(m(bad), undefined);
});

test('raised hands: one per person, junk left out', () => {
  assert.deepEqual(
    cleanMeta({
      title: 'T',
      hands: [
        { u: 'a', n: 'Ola', at: 1, x: 2 },
        { u: 'a', n: 'Ola', at: 2 },
        null,
        { u: '', n: 'x', at: 1 },
        { u: 'b', n: null, at: 3 },
        { u: 'c', n: 'C', at: 'x' },
      ],
    }).hands,
    [
      { u: 'a', n: 'Ola', at: 1 },
      { u: 'b', n: '?', at: 3 },
    ],
  );
  assert.equal(cleanMeta({ hands: 'x' }).hands, undefined);
});

test('comments: a place on the element, gone with it and back, old ones tidied', () => {
  const d = new Y.Doc();
  const e = { id: 'a1', t: 'sticky', x: 100, y: 100, w: 200, h: 100, z: 1, text: 'A' } as El;
  putEl(d, e);
  const get = (i: string) => readAll(d).get(i);
  const msgs = [{ id: 'm1', by: 'Ola', at: 1, text: 'x' }];
  const p = pinTo({ x: 150, y: 150 }, e, get);
  assert.deepEqual([p.dx, p.dy], [0.25, 0.5]);
  threadsMap(d).set('t1', { id: 't1', ...p, msgs } as any);
  threadsMap(d).set('t2', { id: 't2', x: 5, y: 5, el: 'a1', msgs } as any);
  threadsMap(d).set('t3', { id: 't3', x: 7, y: 8, el: 'zz', msgs } as any);
  assert.equal(readThreads(d).length, 3, 'an old comment without its element stays visible');
  tidyThreads(d);
  const by = (i: string) => readThreads(d).find((t) => t.id === i)!;
  assert.equal(by('t2').dx, 1);
  assert.equal(by('t3').el, undefined);
  elsMap(d).get('a1')!.set('x', 300);
  assert.deepEqual(pinAt(by('t1'), get), { x: 350, y: 150 }, 'moves with the element');
  elsMap(d).delete('a1');
  assert.deepEqual(
    readThreads(d).map((t) => t.id),
    ['t3'],
  );
  putEl(d, e);
  assert.equal(readThreads(d).length, 3, 'undo');
  elsMap(d).delete('a1');
  tidyThreads(d);
  assert.deepEqual([...threadsMap(d).keys()], ['t3']);
  assert.equal(cleanThread({ x: 0, y: 0, el: 'a1', dx: 'x', dy: 1, msgs }, 'k')!.dx, undefined);
});

test('the chosen picture of a board is checked', () => {
  assert.equal(cleanMeta({ title: 'a', face: 'all' }).face, 'all');
  assert.deepEqual(cleanMeta({ title: 'a', face: { x: 1, y: -2, w: 160, h: 100, z: 9 } }).face, {
    x: 1,
    y: -2,
    w: 160,
    h: 100,
  });
  for (const face of [
    null,
    'x',
    {},
    { x: 0, y: 0, w: 0, h: 5 },
    { x: NaN, y: 0, w: 99, h: 99 },
    { x: 0, y: 0, w: 1e99, h: 99 },
  ])
    assert.equal(cleanMeta({ title: 'a', face }).face, undefined);
});
test('the picture of a board starts at its top left corner, at one scale', () => {
  const m = (l: any[]) => {
    const els = l.map((e, i) => ({ id: 'e' + i, t: 'sticky', w: 180, h: 180, z: i, ...e }) as El);
    return { els, get: (i: string) => els.find((e) => e.id === i) };
  };
  const at = (l: any[], face?: any) => {
    const { els, get } = m(l);
    return faceOf(face, els, get);
  };
  assert.equal(at([]), null);
  assert.deepEqual(
    at([{ x: 0, y: 0 }]),
    { x: -270, y: -135, w: 720, h: 450 },
    'one note is in the middle and not blown up',
  );
  const some = at([
    { x: 0, y: 0 },
    { x: 900, y: 300 },
  ])!;
  assert.ok(some.w > 720 && some.w <= 1440 && some.x <= -40 && some.x + some.w >= 1120, 'a small board is whole');
  const strip = at([
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 60000, y: 0 },
  ])!;
  assert.deepEqual(
    [strip.x, strip.w, strip.h, strip.y + 450],
    [-40, 1440, 900, 90],
    'a long board shows its beginning',
  );
  const big = at([
    { x: 0, y: 5000 },
    { x: 5000, y: 0 },
    { x: 100, y: 100 },
    { x: 300, y: 20 },
  ])!;
  assert.deepEqual(big, { x: 60, y: -20, w: 1440, h: 900 }, 'a neighbour a little higher is not cut');
  const cut = { x: 59900, y: 0, w: 800, h: 500 };
  assert.deepEqual(
    at(
      [
        { x: 0, y: 0 },
        { x: 60000, y: 0 },
      ],
      cut,
    ),
    cut,
  );
  assert.equal(
    at(
      [
        { x: 0, y: 0 },
        { x: 9000, y: 0 },
      ],
      cut,
    )!.x,
    -40,
    'nothing is left there',
  );
  assert.equal(at([{ x: 0, y: 0 }], 'all'), null);
});
test('a picture of any part of a board never stops the picture maker', () => {
  // it runs in a process of its own here, because on some shapes far outside the picture it ends the whole program
  let seed = 7;
  const rnd = (a: number, b: number) => a + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (b - a);
  const pics: string[] = [];
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const kinds: any[] = [
    { t: 'sticky', text: 'Ala 🎉 ma kota' },
    { t: 'shape', text: 'x', dash: 'dashed' },
    { t: 'text', text: 'Długi tekst 🎉' },
    { t: 'draw', pts: [0, 0, 9000, 40, 30, 7000], hl: true, sw: 20 },
    { t: 'draw', pts: [0, 0, 60, 40] },
    { t: 'frame', text: 'Ramka', hid: true },
    { t: 'frame', text: 'Ramka' },
    { t: 'image', src: 'x' },
    { t: 'card', text: 'Karta', who: 'Ola', tags: ['a'], status: 'done' },
    {
      t: 'table',
      cells: [
        ['a', 'b'],
        ['c', 'd'],
      ],
      head: true,
    },
    { t: 'stamp', text: '👍' },
    { t: 'pdf', src: 'y' },
    { t: 'doc', text: '# Tytuł\n\n- punkt' },
    { t: 'link', href: 'https://example.com', text: 'Strona' },
    { t: 'line', a: { x: 0, y: 0 }, b: { x: 9000, y: 9000 }, text: 'opis' },
    { t: 'sticky', text: 'ukryta', hid: true, r: 40 },
  ];
  for (let n = 0; n < 160; n++) {
    const els = Array.from({ length: 12 }, (_, i) => {
      const big = rnd(0, 1) < 0.4;
      return cleanEl({
        id: 'q' + i,
        x: rnd(-9000, 9000),
        y: rnd(-9000, 9000),
        w: big ? rnd(3000, 15000) : rnd(20, 400),
        h: big ? rnd(3000, 15000) : rnd(20, 400),
        z: i,
        ...kinds[Math.floor(rnd(0, kinds.length))],
      });
    })
      .filter((e): e is El => !!e)
      .map((e) => normalize(e));
    const get = (i: string) => els.find((e) => e.id === i);
    const w = rnd(10, 1500);
    pics.push(
      boardSvg(els, get, {
        box: { x: rnd(-6000, 6000), y: rnd(-6000, 6000), w, h: w / 1.6 },
        img: () => png,
        night: n % 2 === 1,
      }).svg,
    );
  }
  for (const t of TEMPLATES) {
    const els = t.make((pl) => pl).map((e: any, i: number) => ({ z: i, ...e, id: e.id ?? 'k' + i })) as El[];
    pics.push(boardSvg(els, (i) => els.find((e) => e.id === i), { box: { x: 0, y: 0, w: 20, h: 12 } }).svg);
  }
  assert.ok(
    pics.some((p) => p.includes('fill-opacity')) && !pics.some((p) => / opacity=/.test(p)),
    'see-through things are drawn without a layer',
  );
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'hb-draw-')), 'pics.json');
  writeFileSync(f, JSON.stringify(pics));
  const r = spawnSync(
    process.execPath,
    [
      '-e',
      `const { renderAsync } = require('@resvg/resvg-js'); const l = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')); (async () => { for (let i = 0; i < l.length; i++) { require('fs').writeSync(1, '\\n' + i); await renderAsync(l[i], { fitTo: { mode: 'width', value: 200 }, font: { fontFiles: ['assets/fonts/sans-400.ttf'], loadSystemFonts: false } }); } require('fs').writeSync(1, '\\nall'); })();`,
      f,
    ],
    { encoding: 'utf8', timeout: 120000 },
  );
  assert.ok(r.stdout.endsWith('all'), `stopped at picture ${r.stdout.split('\n').pop()}: ${r.stderr.slice(0, 300)}`);
});
test('languages: every file has every text, with the same marks and spaces', () => {
  const { keys, odd } = collect();
  assert.deepEqual(odd, [], 'a text the script cannot read');
  const at = (c: string) => JSON.parse(readFileSync(`src/lang/${c}.json`, 'utf8'));
  assert.deepEqual(Object.keys(at('en').texts), keys, 'run: npm run lang');
  const marks = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
  for (const c of ['de', 'es', 'fr', 'pt-BR']) {
    const f = at(c);
    assert.equal(f.code, c);
    for (const k of keys) {
      const v = f.texts[k];
      assert.ok(typeof v === 'string' && v.trim(), `${c}: no text for ${JSON.stringify(k)}`);
      assert.equal(marks(v), marks(k), `${c}: ${k}`);
      assert.equal(/^\s/.test(v), /^\s/.test(k), `${c}, space at the start: ${k}`);
      assert.equal(/\s$/.test(v), /\s$/.test(k), `${c}, space at the end: ${k}`);
      assert.deepEqual(v.match(/@\w+/g), k.match(/@\w+/g), `${c}, a name called with @: ${k}`);
      if (k.includes('|')) assert.equal(v.split('|').length, 2, `${c}: ${k}`);
    }
  }
});
test('languages: values, plural forms and files from outside', () => {
  const out = textsTransform(
    'const a = L(`Masz ${n + 1}, ${L(`w ${x}`, `in ${x}`)}`, `You have ${n + 1}, ${L(`w ${x}`, `in ${x}`)}`);',
    'a.ts',
  );
  assert.equal(
    out,
    'const a = L(`Masz ${n + 1}, ${L(`w ${x}`, `in ${x}`)}`, `You have ${n + 1}, ${L(`w ${x}`, `in ${x}`)}`, "You have {1}, {2}", [n + 1, L(`w ${x}`, `in ${x}`, "in {1}", [x])]);'
      .replace('${L(`w ${x}`, `in ${x}`)}`, `You', '${L(`w ${x}`, `in ${x}`, "in {1}", [x])}`, `You')
      .replace('${L(`w ${x}`, `in ${x}`)}`, "You', '${L(`w ${x}`, `in ${x}`, "in {1}", [x])}`, "You'),
  );
  assert.equal(fill('{2} z {1}, {3}', ['$&', 5]), '5 z $&, {3}');
  const uk = {
    handyboard_lang: 1 as const,
    code: 'uk',
    name: 'Українська',
    texts: { 'vote|votes': 'голос|голоси|голосів|голосу' },
  };
  assert.deepEqual(
    [1, 3, 5, 21, 1.5].map((n) => pluralIn(uk, n, 'vote', 'votes')),
    ['голос', 'голоси', 'голосів', 'голос', 'голосу'],
  );
  assert.equal(pluralIn(uk, 2, 'reply', 'replies'), 'replies');
  const es = { ...uk, code: 'es', texts: { 'vote|votes': 'voto|votos' } };
  assert.deepEqual(
    [1, 2, 1000000].map((n) => pluralIn(es, n, 'vote', 'votes')),
    ['voto', 'votos', 'votos'],
  );
  const known = ['Save', '{1} left', 'toString'];
  const no = (x: any, re: RegExp) => assert.match((checkLang(x, known) as any).err, re);
  no(null, /handyboard_lang/);
  no({ handyboard_lang: 1, code: 'it', name: 'I', texts: [] }, /texts/);
  no({ handyboard_lang: 1, code: '../x', name: 'I', texts: {} }, /code/);
  no({ handyboard_lang: 1, code: 'pl', name: 'I', texts: { Save: 'x' } }, /built into/);
  no({ handyboard_lang: 1, code: 'it', texts: { Save: 'x' } }, /name/);
  no({ handyboard_lang: 1, code: 'it', name: 'I', texts: { Other: 'x' } }, /nothing/);
  const r = checkLang(
    {
      handyboard_lang: 1,
      code: 'pt-br',
      name: 'P',
      texts: { Save: 'Salvar', '{1} left': 'faltam', Other: 'x', __proto__: null },
    },
    known,
  ) as any;
  assert.equal(r.file.code, 'pt-BR');
  assert.deepEqual(r.file.texts, { Save: 'Salvar' });
  assert.deepEqual(r.skipped, ['{1} left']);
  assert.equal(lookUp(r.file, 'toString'), undefined);
});

test('a no-break space holds words together, also before a French question mark', () => {
  const q = 'Qui décide des exceptions\u00a0?';
  for (let w = 90; w < 400; w += 7) for (const l of wrap(q, w, 14)) assert.notEqual(l.trim(), '?', `width ${w}`);
  assert.deepEqual(wrap('a b', 1, 14), ['a', 'b']);
});

test('a note has a thin edge that shows on its own paper, so it does not melt into a frame of the same colour', async () => {
  const { prims } = await import('../src/shared/draw');
  const { contrastInk, fillHex } = await import('../src/shared/types');
  for (const color of ['white', 'yellow', 'black', undefined]) {
    const l = prims({ id: 'n', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, color } as any, () => undefined).filter(
      (p) => p.k === 'p' && p.s,
    );
    assert.equal(l.length, 1, String(color));
    const p = l[0] as any;
    assert.equal(p.s, contrastInk(fillHex(color, 'yellow')));
    assert.ok(p.o > 0.1 && p.o < 0.4 && !p.f);
  }
});

// ---- the light channel, and writing kept as a text that changes in place
test('a cursor is a few bytes, and a preview of a gesture carries places and sizes only', () => {
  const m = liveMessage([[1234567890, { x: -1520, y: 3310 }]]);
  assert.ok(m.length <= 12, `a cursor takes ${m.length} bytes`);
  const d = dec.createDecoder(m);
  assert.equal(dec.readVarUint(d), 2);
  assert.equal(dec.readVarUint(d), 1);
  assert.deepEqual(readLive(d), [1234567890, { x: -1520, y: 3310 }]);
  const moving = liveMessage([[1234567890, { x: -1520, y: 3310, d: [-340, 75] }]]);
  assert.ok(moving.length <= 16, `a step of a move takes ${moving.length} bytes`);
  assert.deepEqual(
    cleanLive({
      x: 1.4,
      y: 'a',
      d: [1, 2.6, 9],
      p: {
        a: {
          x: 5,
          w: -3,
          r: undefined,
          text: 'tajne',
          hid: false,
          lock: true,
          color: 'red',
          cells: [['x']],
          src: '/f/abcdefgh/abcdefgh.png',
          from: { id: 'b', x: 1 },
          way: [1, 2, 3, 4],
        },
        'zły klucz': { x: 1 },
        __proto__: { x: 1 },
      },
      extra: 1,
    }),
    { d: [1, 3], p: { a: { x: 5, w: 0, r: undefined, from: { id: 'b', x: 1 }, way: [1, 2, 3, 4] } } },
  );
  assert.deepEqual(cleanLive('x'), {});
  assert.deepEqual(cleanLive({ x: 1e99, y: 0, d: 'no', p: [] }), { x: 1e7, y: 0 });
  assert.equal(
    Object.keys(cleanLive({ p: Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['e' + i, { x: i }])) }).p!)
      .length,
    60,
  );
  const e = enc.createEncoder();
  enc.writeVarUint(e, 7);
  enc.writeUint8(e, 4);
  enc.writeVarString(e, '{"a":{"x":null,"r":null,"text":"x"}}');
  assert.deepEqual(
    readLive(dec.createDecoder(enc.toUint8Array(e))),
    [7, { p: { a: { x: null, r: null } } }],
    '"null" takes a field away, as in a patch',
  );
  assert.equal(cleanPeer({ name: 'A', mv: Array.from({ length: 400 }, (_, i) => 'e' + i) })!.mv!.length, 300);
  assert.deepEqual(cleanPeer({ name: 'A', mv: ['a', 5, 'b b', { id: 'c' }] })!.mv, ['a']);
});
test('a keystroke costs a few bytes however long the text is', () => {
  const d = new Y.Doc();
  let t = 'Zdanie do powtórzenia. '.repeat(900);
  putEl(d, el({ id: 'a', text: t, desc: 'opis' }));
  assert.equal(typeof elsMap(d).get('a')!.get('text'), 'string', 'a new element holds a plain string');
  const sent: number[] = [];
  d.on('update', (u: Uint8Array) => sent.push(u.length));
  patchEl(d, 'a', { text: (t += '!') });
  assert.ok(elsMap(d).get('a')!.get('text') instanceof Y.Text, 'the first edit makes it a text that changes in place');
  const size = Y.encodeStateAsUpdate(d).length;
  sent.length = 0;
  for (const c of 'Pięćdziesiąt znaków pisanych jeden po drugim, o tak'.slice(0, 50))
    patchEl(d, 'a', { text: (t += c) });
  assert.equal(sent.length, 50);
  assert.ok(Math.max(...sent) <= 64, `a key sends ${Math.max(...sent)} bytes`);
  const grew = Y.encodeStateAsUpdate(d).length - size;
  assert.ok(grew <= 200, `fifty keys add ${grew} bytes`);
  d.transact(() => patchEl(d, 'a', { text: (t = t.slice(0, 100) + 'wstawka' + t.slice(130)) }));
  assert.ok(sent[sent.length - 1] <= 64);
  patchEl(d, 'a', { text: t });
  assert.equal(sent.length, 51, 'the same text writes nothing');
  assert.equal(readAll(d).get('a')!.text, t);
  assert.equal(JSON.parse(JSON.stringify(elsMap(d).get('a')!.toJSON())).text, t);
  patchEl(d, 'a', { desc: 'opis dłuższy' });
  assert.equal(readAll(d).get('a')!.desc, 'opis dłuższy');
  patchEl(d, 'a', { text: undefined });
  assert.equal(readAll(d).get('a')!.text, undefined);
  patchEl(d, 'a', { text: '' });
  patchEl(d, 'a', { text: 'od nowa' });
  assert.equal(readAll(d).get('a')!.text, 'od nowa');
});
test('characters made of two code units survive every edit', () => {
  const d = new Y.Doc();
  putEl(d, el({ id: 'a', text: '' }));
  const steps = ['😀', '😁', '😁😀', '😀😀', 'a😀b', 'a😁b', 'a👩‍👩‍👧b', 'a👩‍👩‍👦b', '👍🏽', '👍🏿', '𝒳😀', '😀', ''];
  for (const s of steps) {
    patchEl(d, 'a', { text: s });
    assert.equal(readAll(d).get('a')!.text ?? '', s);
    assert.ok(!elsMap(d).get('a')!.get('text').toString().includes('\ufffd'));
  }
  const c = new Y.Doc();
  Y.applyUpdate(c, Y.encodeStateAsUpdate(d));
  assert.equal(readAll(c).get('a')!.text ?? '', '');
});
test('undo, taking a change back, copying and an older tab all work with such a text', () => {
  const d = new Y.Doc();
  putEl(d, el({ id: 'a', text: 'ala ma kota' }));
  const u = new Y.UndoManager(elsMap(d), { trackedOrigins: new Set(['me']), captureTimeout: 0 });
  const type = (s: string) => d.transact(() => patchEl(d, 'a', { text: s }), 'me');
  const now = () => readAll(d).get('a')!.text;
  type('ala ma kota i psa');
  type('ala ma kota i psa.');
  u.undo();
  assert.equal(now(), 'ala ma kota i psa');
  u.undo();
  assert.equal(now(), 'ala ma kota');
  u.redo();
  u.redo();
  assert.equal(now(), 'ala ma kota i psa.');
  let inv: Op[] = [];
  d.transact(() => {
    inv = applyOps(d, [{ op: 'update', id: 'a', patch: { text: 'inaczej' } }]);
  });
  assert.equal(now(), 'inaczej');
  d.transact(() => {
    applyOps(d, inv);
  });
  assert.equal(now(), 'ala ma kota i psa.');
  const copy = new Y.Doc();
  copy.transact(() => elsMap(d).forEach((m, k) => elsMap(copy).set(k, m.clone())));
  assert.equal(readAll(copy).get('a')!.text, 'ala ma kota i psa.');
  patchEl(copy, 'a', { text: 'ala ma kota i psa!' });
  assert.equal(readAll(copy).get('a')!.text, 'ala ma kota i psa!');
  const old = new Y.Doc();
  Y.applyUpdate(old, Y.encodeStateAsUpdate(d));
  const m = elsMap(old).get('a')!;
  assert.equal(m.toJSON().text, 'ala ma kota i psa.', 'an older tab reads it as a string');
  if (JSON.stringify(m.get('text')) !== JSON.stringify('stara karta')) m.set('text', 'stara karta');
  /* what patchEl did before */ Y.applyUpdate(d, Y.encodeStateAsUpdate(old));
  assert.equal(now(), 'stara karta');
  assert.equal(typeof elsMap(d).get('a')!.get('text'), 'string');
  type('stara karta i nowa');
  assert.equal(now(), 'stara karta i nowa');
  Y.applyUpdate(old, Y.encodeStateAsUpdate(d));
  assert.equal(elsMap(old).get('a')!.toJSON().text, 'stara karta i nowa');
});
test('two people typing in one note at the same time: what both wrote stays', () => {
  const a = new Y.Doc(),
    b = new Y.Doc();
  putEl(a, el({ id: 'n', text: 'ala ma kota' }));
  patchEl(a, 'n', { text: 'Ala ma kota' });
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const swap = () => {
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  };
  patchEl(a, 'n', { text: 'Ala ma dużego kota' });
  patchEl(b, 'n', { text: 'Ala ma kota i psa' });
  swap();
  assert.equal(readAll(a).get('n')!.text, 'Ala ma dużego kota i psa');
  assert.equal(readAll(b).get('n')!.text, readAll(a).get('n')!.text);
  // on a board made before, the first edit of each replaces the whole string: one of the two wins, as it always did, and both screens agree
  const c = new Y.Doc(),
    e = new Y.Doc();
  putEl(c, el({ id: 'n', text: 'stary tekst' }));
  Y.applyUpdate(e, Y.encodeStateAsUpdate(c));
  patchEl(c, 'n', { text: 'stary tekst A' });
  patchEl(e, 'n', { text: 'B stary tekst' });
  Y.applyUpdate(e, Y.encodeStateAsUpdate(c));
  Y.applyUpdate(c, Y.encodeStateAsUpdate(e));
  assert.equal(readAll(c).get('n')!.text, readAll(e).get('n')!.text);
  assert.ok(['stary tekst A', 'B stary tekst'].includes(readAll(c).get('n')!.text!));
});

test('no list of the browser is left in the interface: they look like a window of the system, ours are in Pick.tsx', async () => {
  const { readdirSync } = await import('node:fs');
  const files = (readdirSync('src/client', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));
  assert.ok(files.length > 20);
  for (const f of files)
    assert.ok(
      !/<select[\s>]/.test(
        readFileSync(path.join('src/client', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|`<select>`/g, ''),
      ),
      f,
    );
});

const PL = (pl: string) => pl,
  EN = (_: string, en: string) => en;
const saysAll = (l: (a: string, b: string) => string, w: Who) =>
  helpFor(l, w).flatMap((g) =>
    g.topics.map((t) => ({
      id: t.id,
      text: [t.title, t.lead, ...(t.steps ?? []), ...(t.points ?? []), t.tip ?? ''].join(' '),
    })),
  );
test('help: every topic has its own id, both languages, something to do, and links that lead somewhere', () => {
  const all = groups(EN).flatMap((g) => g.topics),
    ids = all.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  groups((pl, en) => {
    assert.ok(pl.trim() && en.trim() && pl !== en, pl || en);
    return en;
  });
  for (const t of all) {
    assert.ok(t.keys || t.steps?.length || t.points?.length, t.id);
    assert.ok((t.steps?.length ?? 0) <= 5 && (t.points?.length ?? 0) <= 5, t.id + ' is too long');
    for (const s of t.see ?? []) assert.ok(ids.includes(s) && s !== t.id, `${t.id} -> ${s}`);
  }
});
test('help: every [label] stands on the screen, word for word, in every language', async () => {
  const { globSync } = await import('node:fs');
  const { parseAst } = await import('vite');
  const real = new Set<string>();
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const of = (k: string) => n.properties?.find((x: any) => (x.key?.name ?? x.key?.value) === k)?.value?.value;
    if (n.type === 'CallExpression' && n.callee.name === 'L')
      real.add(`${n.arguments[0]?.value} | ${n.arguments[1]?.value}`);
    if (n.type === 'ObjectExpression') real.add(`${of('pl')} | ${of('en')}`);
    for (const k in n) walk(n[k]);
  };
  for (const f of globSync('src/**/*.{ts,tsx}'))
    if (!f.includes(path.join('client', 'help')) && !/HelpBody|Help\.tsx/.test(f))
      walk(parseAst(readFileSync(f, 'utf8'), { lang: f.endsWith('x') ? 'tsx' : 'ts' } as any));
  assert.ok(real.size > 1500);
  const labels = (s: string) => [...s.matchAll(/\[([^\]]+)\]/g)].map((x) => x[1]),
    sorted = (l: string[]) => [...l].sort().join(' | ');
  const files = ['de', 'es', 'fr', 'pt-BR'].map(
    (c) => [c, JSON.parse(readFileSync(`src/lang/${c}.json`, 'utf8')).texts] as const,
  );
  groups((pl, en) => {
    const p = labels(pl),
      e = labels(en);
    assert.equal(p.length, e.length, pl);
    for (const x of p)
      assert.ok(
        e.some((y) => real.has(`${x} | ${y}`)),
        `no such label: [${x}] in: ${pl}`,
      );
    for (const y of e)
      assert.ok(
        p.some((x) => real.has(`${x} | ${y}`)),
        `no such label: [${y}] in: ${en}`,
      );
    for (const [c, t] of files) assert.equal(sorted(labels(t[en])), sorted(e.map((y) => t[y])), `${c}: ${t[en]}`);
    return en;
  });
});
test('who can do what: the table people read says the same as the list the tests run on', () => {
  const rows = rights(EN).flatMap((g) => g.rows);
  rights((pl, en) => {
    assert.ok(pl && en && pl !== en);
    return en;
  });
  assert.equal(levels(PL).length, 5);
  for (const r of rows)
    for (const i of r.is) {
      const f = FNS.find((x) => x.id === i);
      assert.ok(f, i);
      assert.equal(Math.min(r.need, 4), f.need, `${r.what}: ${i}`);
    }
  const told = new Set(rows.flatMap((r) => r.is));
  assert.deepEqual(
    FNS.filter((f) => f.need === 4 && !told.has(f.id)).map((f) => f.id),
    ['vote-delete', 'plan-ai', 'space-role', 'tunnel', 'board-space'],
    'everything else that takes the right to lead is in the table',
  );
});
test('help: people see only topics that are for them, and a guest reads nothing about accounts', () => {
  const ids = (w: Who) => saysAll(EN, w).map((t) => t.id),
    account: Who = { user: true, can: [] },
    owner: Who = {
      user: true,
      owner: true,
      trial: true,
      can: ['invite', 'help', 'remove', 'spaces', 'signin', 'extend', 'network', 'demo'],
    };
  const server = groups(EN)
    .find((g) => g.id === 'server')!
    .topics.map((t) => t.id);
  assert.deepEqual(
    ids(account).filter((i) => server.includes(i)),
    [],
  );
  assert.deepEqual(
    ids(owner).filter((i) => server.includes(i)),
    server,
  );
  assert.deepEqual(
    ids({ ...account, can: ['help'] }).filter((i) => server.includes(i)),
    ['help-person'],
  );
  assert.ok(!ids({ ...owner, trial: false }).includes('demo-accounts'));
  const local = ids({ user: true, local: true, owner: true, can: owner.can });
  for (const x of ['space', 'safe', 'members', 'share', 'invite', 'roles', 'signin'])
    assert.ok(!local.includes(x), 'local: ' + x);
  for (const x of ['share-local', 'host-tunnel', 'host-trouble', 'agent-desk', 'backup', 'plugins', 'door'])
    assert.ok(local.includes(x), 'local: ' + x);
  for (const x of ['agent', 'agent-stay']) assert.ok(!local.includes(x), 'local: ' + x);
  for (const x of ['host-tunnel', 'host-trouble', 'agent-desk', 'backup'])
    assert.ok(
      !ids(account).includes(x) && !ids({ user: true, local: true, try: true, can: [] }).includes(x),
      'only the program on a computer: ' + x,
    );
  const demo = ids({ user: true, demo: true, can: [] });
  assert.ok(demo.includes('demo') && !demo.includes('space') && !demo.includes('safe'));
  for (const role of [undefined, 'view', 'comment', 'edit'] as const)
    for (const l of [PL, EN])
      for (const t of saysAll(l, { user: false, role }))
        if (t.id !== 'link')
          assert.doesNotMatch(
            t.text,
            /\bkont(o|a|em|u|cie)\b|zalog|logowan|hasł|\baccount|sign.?in|log.?in\b|password/i,
            `${role}: ${t.id}`,
          );
  for (const g of helpFor(EN, { user: false, role: 'view' }))
    for (const t of g.topics) for (const s of t.see ?? []) assert.ok(ids({ user: false, role: 'view' }).includes(s));
});
test('help: searching works without Polish letters, by other words, and puts titles first', () => {
  const g = helpFor(PL, { user: true, can: [] }),
    find = (q: string) => search(g, q).map((t) => t.id);
  assert.equal(fold('Żółta ŁÓDŹ'), 'zolta lodz');
  for (const [q, id] of [
    ['karteczki', 'note'],
    ['zolta', 'note'],
    ['GŁOSOWANIE', 'vote'],
    ['glosow', 'vote'],
    ['minutnik', 'timer'],
    ['wyrzucic', 'door'],
    ['jak dodać tabelę', 'table'],
    ['ciemny tryb', 'look-app'],
    ['usunąć tablicę', 'trash'],
    ['zapomniane hasło', 'safe'],
  ])
    assert.equal(find(q)[0], id, q);
  assert.deepEqual(find('xyzxyz'), []);
  assert.deepEqual(find('  '), []);
  const e = helpFor(EN, { user: true, can: [] });
  for (const [q, id] of [
    ['how do I add a sticky note', 'note'],
    ['kick', 'door'],
    ['countdown', 'timer'],
    ['dark mode', 'look-app'],
    ['undo', 'undo'],
    ['add', 'note'],
  ])
    assert.ok(
      search(e, q)
        .slice(0, 3)
        .some((t) => t.id === id),
      q,
    );
});

test('a new cookie does not come in unnoticed: the text "What your browser keeps" in About.tsx describes exactly these', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const found = readdirSync('src/server')
    .filter((f) => f.endsWith('.ts'))
    .flatMap((f) =>
      [...readFileSync('src/server/' + f, 'utf8').matchAll(/setCookie\(c, ([^,]+),/g)].map((m) => `${f}: ${m[1]}`),
    )
    .sort();
  assert.deepEqual([...new Set(found)], ['auth.ts: COOKIE', 'auth.ts: GUEST + board', 'auth.ts: name']);
  for (const f of ['Auth.tsx', 'Try.tsx'])
    assert.ok(readFileSync('src/client/pages/' + f, 'utf8').includes('<CookieNote />'), f);
});

test('"About" says what an ordinary server keeps and for how long, with the numbers the code uses', () => {
  const about = readFileSync('src/client/pages/About.tsx', 'utf8');
  const part = about.slice(about.indexOf('const keeps = '), about.indexOf('function Contact('));
  const code = (f: string) => readFileSync('src/server/' + f, 'utf8');
  for (const [file, does, said] of [
    ['boards.ts', "deleted<?', Date.now() - 30 * 864e5", 'in the bin for 30 days'],
    ['boards.ts', "was_at<?', Date.now() - 14 * 864e5", 'for up to 14 days'],
    ['rooms.ts', 'ORDER BY at DESC LIMIT 60)', 'at most the newest 60 stay'],
    ['rooms.ts', '> 15 * 60e3) this.snapshot(null, null, true)', 'a quarter of an hour'],
    ['journal.ts', 'const KEEP = 30 * 864e5', 'usually for 30 days'],
    ['talk.ts', 'ORDER BY rowid DESC LIMIT 300)', 'the last 300 messages'],
    ['door.ts', 'const MONTH = 30 * 864e5', 'for up to 30 days'],
    ['index.ts', 'setInterval(cleanup, 6 * 3600e3)', 'every few hours'],
    ['preview.ts', "process.env.LINK_PREVIEWS !== 'off'", 'fetches its title and picture once'],
  ]) {
    assert.ok(code(file).includes(does), `${file} no longer does: ${does}`);
    assert.ok(part.includes(said), `About.tsx no longer says: ${said}`);
  }
  // who reads it: everybody on an ordinary server, an ordinary account on a server with the demo; the app says what it opens itself
  assert.ok(about.includes('const ordinary = !me.local && !__TRY__ && (!me.demo || (!!me.user && !me.user.demo));'));
  assert.ok(about.includes('keeps(!!me.previews).map('));
  assert.ok(about.includes('this computer opens that page once'));
  // the screen that asks for an address in the demo has no number of days of its own
  const ask = readFileSync('src/client/pages/Try.tsx', 'utf8');
  assert.ok(!/\b7 (dni|days)\b/.test(ask), 'a number of days typed by hand');
  assert.ok(ask.includes('Math.max(7, me.demoDays ?? 7)'));
});

test('no test file is left out of the run: what is in tests/ is run by one of the commands or is a named helper', async () => {
  const { readdirSync } = await import('node:fs');
  const { SUITES } = await import('./run');
  const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts as Record<string, string>;
  assert.match(scripts['test:e2e'], /tests\/run\.ts/);
  const run = new Set([
    ...['test', 'test:random', 'test:perf', 'test:safari'].flatMap((k) =>
      [...scripts[k].matchAll(/tests\/([\w.-]+\.ts)/g)].map((m) => m[1]),
    ),
    ...SUITES.map((s) => s + '.ts'),
  ]);
  // not tests of their own: tables and tools the tests share, and the ones that need the real world (a real tunnel, a real agent, Windows)
  const helpers = /^(who|who-server|who-scan|who-doc|who-world|pick|tunnel-fake|ports|run|live-[\w-]+)\.ts$/;
  const left = readdirSync('tests').filter((f) => f.endsWith('.ts') && !helpers.test(f) && !run.has(f));
  assert.deepEqual(left, []);
  assert.deepEqual(
    SUITES.filter((s) => !existsSync(`tests/${s}.ts`)),
    [],
    'the runner names a file that is not there',
  );
});

test('the runner goes on after a test that fails, sums up, and says "failed" at the end', async () => {
  const { runAll, chosen, SUITES } = await import('./run');
  const lines: string[] = [];
  const ran: string[] = [];
  const r = runAll(
    ['a', 'b', 'c'],
    (n) => {
      ran.push(n);
      if (n === 'c') throw new Error('could not even start');
      return n === 'a' ? 3 : 0;
    },
    (l) => lines.push(l),
  );
  assert.deepEqual(ran, ['a', 'b', 'c'], 'the first failure does not stop the rest');
  assert.equal(r.failed, 2);
  assert.deepEqual(
    r.done.map((d) => d.ok),
    [false, true, false],
  );
  assert.match(lines.join('\n'), /FAILED a[\s\S]*ok +b[\s\S]*FAILED c[\s\S]*2 of 3 failed: a, c/);
  assert.equal(
    runAll(
      ['b'],
      () => 0,
      () => {},
    ).failed,
    0,
  );
  assert.deepEqual(chosen([]), SUITES);
  assert.deepEqual(chosen(['tests/security.ts', 'ask']), ['security', 'ask']);
  assert.throws(() => chosen(['securty']), /not a test/);
});

test('every test file has ports of its own: none is written by hand, and no two files get the same', async () => {
  const { readdirSync } = await import('node:fs');
  const { FILES, GIVEN, portOf } = await import('./ports');
  const { pathToFileURL } = await import('node:url');
  const all = [...FILES, ...Object.keys(GIVEN)].flatMap((f) =>
    [0, 1, 2, 3, 4, 5].map((n) => portOf(pathToFileURL('tests/' + f).href, n)),
  );
  assert.equal(new Set(all).size, all.length);
  assert.ok(Math.min(...all) >= 4500 && Math.max(...all) < 5000, 'away from the ports of other programs');
  assert.equal(portOf(pathToFileURL('tests/e2e-caught.ts').href), 4550);
  assert.throws(() => portOf(pathToFileURL('tests/nowy.ts').href), /add it at the end/);
  assert.throws(() => portOf(pathToFileURL('tests/e2e.ts').href, 6), /asks for number 6/);
  for (const f of readdirSync('tests').filter((x) => /\.ts$/.test(x) && !/^live-|\.test\.ts$|^ports\.ts$/.test(x))) {
    const s = readFileSync('tests/' + f, 'utf8');
    // a port written by hand is fine only when the table knows it (files that came from work done side by side)
    const hand = /\b(PORT\d?|APP|FRONT|EAR|MAIL|FAKE|FP)\s*=\s*(\d{4,5})\b/.exec(s);
    assert.ok(
      !hand || GIVEN[f] === +hand[2],
      f + ' names a port by hand: use portOf, or put the file into GIVEN in tests/ports.ts',
    );
    assert.ok(!/\.listen\(\d{4,5}\b/.test(s), f + ' listens on a port written by hand');
    assert.ok(!/(localhost|127\.0\.0\.1):(39|4[4-9])\d\d\b/.test(s), f + ' has an address with a port written by hand');
    // "PORT + 1" would land on another port of the same file, which may be in use there
    assert.ok(!/\bPORT\d?\s*\+\s*\d/.test(s) || f === 'local.ts', f + ' adds to a port: ask portOf for another number');
    if (/\bportOf\(import\.meta\.url/.test(s))
      assert.ok(FILES.includes(f) || f in GIVEN, f + ' is not in tests/ports.ts');
  }
});

test('the page reaches the storage of the browser only through memo.ts, which does not break when the browser refuses', async () => {
  const { readdirSync } = await import('node:fs');
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? walk(d + '/' + f.name) : /\.tsx?$/.test(f.name) ? [d + '/' + f.name] : [],
    );
  // the demo in the browser keeps whole boards there and has its own care for a full or missing storage (try/store.ts)
  const direct = walk('src/client').filter(
    (f) =>
      f !== 'src/client/memo.ts' &&
      !f.startsWith('src/client/try/') &&
      /\blocalStorage\b/.test(readFileSync(f, 'utf8')),
  );
  assert.deepEqual(direct, []);
  const { memo } = await import('../src/client/memo');
  const g = globalThis as any,
    was = Object.getOwnPropertyDescriptor(g, 'localStorage');
  Object.defineProperty(g, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('The operation is insecure.');
    },
  });
  try {
    assert.equal(memo.get('kb-lang'), null);
    memo.set('kb-lang', 'pl');
    memo.del('kb-lang');
    assert.deepEqual(memo.keys(), []);
  } finally {
    if (was) Object.defineProperty(g, 'localStorage', was);
    else delete g.localStorage;
  }
});

test('a listener that was still opening when the owner chose "Only me" does not stay behind', async () => {
  const { held } = await import('../src/server/held');
  let want: string[] = ['192.168.1.20'];
  const opened: string[] = [],
    shut: string[] = [];
  let release!: () => void;
  let wait: Promise<void> = new Promise<void>((r) => (release = r));
  const h = held<string>({
    want: () => want,
    open: async (at) => {
      await wait;
      opened.push(at);
      return at;
    },
    shut: (s) => void shut.push(s),
  });
  const first = h.sync(); // the listener is on its way
  await new Promise((r) => setImmediate(r));
  want = []; // "Only me"
  const second = h.sync(); // and the program is asked again in the meantime
  release();
  await Promise.all([first, second]);
  assert.deepEqual(h.list(), [], 'nothing listens');
  assert.deepEqual([opened, shut], [['192.168.1.20'], ['192.168.1.20']], 'what did open was shut');
  // the ordinary way: open, another network, closed at once
  wait = Promise.resolve();
  want = ['192.168.1.20'];
  await h.sync();
  assert.deepEqual(
    h.list().map((x) => x.at),
    ['192.168.1.20'],
  );
  const same = h.list();
  await h.sync();
  assert.equal(h.list(), same, 'nothing changes when nothing changed');
  want = ['10.0.0.7'];
  await h.sync();
  assert.deepEqual(
    h.list().map((x) => x.at),
    ['10.0.0.7'],
  );
  h.close();
  assert.deepEqual(h.list(), []);
  assert.deepEqual(shut, ['192.168.1.20', '192.168.1.20', '10.0.0.7']);
});

test('a second start of the app takes only a plain port and token from the note of the first', async () => {
  process.env.DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'kbu-'));
  const { lockOf } = await import('../src/server/local');
  const token = 'Zr8_made-up-token-0123456789abcd';
  assert.deepEqual(lockOf(JSON.stringify({ port: 34730, token, pid: 7 })), { port: 34730, token });
  for (const bad of [
    { port: 34730, token: token + '&calc' },
    { port: 34730, token: token + '" x' },
    { port: 34730, token: 'short' },
    { port: 34730, token: 7 },
    { port: '34730&calc', token },
    { port: 0, token },
    { port: 70000, token },
    { port: 34730.5, token },
    null,
    [],
  ])
    assert.equal(lockOf(JSON.stringify(bad)), null, JSON.stringify(bad));
  assert.equal(lockOf('{not json'), null);
});

test('without a window the program keeps a Mac, Windows and Linux awake with what the system has, and what it starts ends with it', async () => {
  const { keeper } = await import('../src/server/wake');
  const none = () => null;
  assert.deepEqual(keeper('darwin', 4321, none), { cmd: '/usr/bin/caffeinate', args: ['-i', '-w', '4321'] });
  const w = keeper('win32', 4321, none, { SystemRoot: 'C:\\Windows' })!;
  assert.equal(w.cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  const script = w.args[w.args.length - 1];
  assert.match(script, /SetThreadExecutionState\(0x80000001\)/, 'the system stays up, the screen may rest');
  assert.match(script, /Wait-Process -Id 4321\b/, 'it ends when the program ends');
  assert.ok(w.args.includes('-NoProfile') && w.args.includes('-NonInteractive'));
  assert.equal(
    keeper('win32', 4321, (c) => (c === 'powershell' ? 'D:\\ps\\powershell.exe' : null))!.cmd,
    'D:\\ps\\powershell.exe',
  );
  const l = keeper('linux', 4321, (c) => '/usr/bin/' + c)!;
  assert.equal(l.cmd, '/usr/bin/systemd-inhibit');
  assert.deepEqual(l.args.slice(-4), ['/usr/bin/tail', '--pid=4321', '-f', '/dev/null']);
  assert.ok(l.args.includes('--what=idle:sleep'));
  assert.equal(keeper('linux', 4321, none), null, 'a Linux without systemd-inhibit: as before, nothing');
  assert.equal(
    keeper('freebsd', 4321, (c) => '/usr/bin/' + c),
    null,
  );
  assert.equal(keeper('darwin', 0, none), null);
  // on this computer: the command really runs, and goes away with the process it watches
  const k = keeper(process.platform, process.pid, (c) => (existsSync('/usr/bin/' + c) ? '/usr/bin/' + c : null));
  if (!k || process.platform === 'win32') return;
  const { spawn, spawnSync } = await import('node:child_process');
  // a Linux where nobody sits at the screen (a server, a machine that only runs tests) may refuse to be kept awake; then the program does without, as before
  if (
    process.platform === 'linux' &&
    spawnSync(k.cmd, [...k.args.slice(0, 4), '/bin/true'], { stdio: 'ignore' }).status
  )
    return;
  const sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  const kk = keeper(process.platform, sleeper.pid!, (c) => (existsSync('/usr/bin/' + c) ? '/usr/bin/' + c : null))!;
  const p = spawn(kk.cmd, kk.args, { stdio: 'ignore' });
  const gone = new Promise<number | null>((r) => p.on('exit', (code) => r(code)));
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(p.exitCode, null, 'it holds while the program lives');
  sleeper.kill();
  await Promise.race([gone, new Promise((_, no) => setTimeout(() => no(new Error('the keeper stayed behind')), 8000))]);
});

test('what stands around the program is set for the long run: logs that rotate, a web server that lets a board file through, a database closed in order', () => {
  const compose = readFileSync('docker-compose.yml', 'utf8');
  assert.match(compose, /logging:\n\s+driver: json-file\n\s+options:\n\s+max-size: "10m"\n\s+max-file: "3"/);
  const limit = +/client_max_body_size (\d+)m;/.exec(readFileSync('deploy/proxy/nginx.conf', 'utf8'))![1];
  const most = +/p === '\/api\/boards'\s*\?\s*env\.local\s*\?\s*230e6\s*:\s*(\d+)e6/.exec(
    readFileSync('src/server/api.ts', 'utf8'),
  )![1];
  assert.ok(limit > most, `nginx lets ${limit} MB through, a board file may have ${most} MB`);
  const stop = readFileSync('src/server/index.ts', 'utf8');
  const at = stop.indexOf('const stop = (code = 0) => {');
  assert.match(stop.slice(at, at + 700), /db\.close\(\);[\s\S]*process\.exit\(code\)/);
});

test('the parts of the server and the shared parts do not import each other in a circle', async () => {
  const { readdirSync } = await import('node:fs');
  const dirs = ['src/server', 'src/shared', 'src/shared/templates'];
  const files = dirs.flatMap((d) =>
    readdirSync(d)
      .filter((f) => /\.ts$/.test(f))
      .map((f) => path.normalize(d + '/' + f)),
  );
  const needs = new Map<string, string[]>();
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    const l: string[] = [];
    // only what is needed when the program runs: an import of types alone ties nothing
    for (const m of s.matchAll(/^(import|export)\s+(type\s+)?([^;]*?)\s+from\s+'(\.[^']+)'/gm)) {
      if (m[2]) continue;
      const inner = /\{([^}]*)\}/.exec(m[3]);
      const rest = m[3].replace(/\{[^}]*\}/, '').replace(/[\s,]/g, '');
      if (inner && !rest && inner[1].split(',').every((x) => !x.trim() || x.trim().startsWith('type '))) continue;
      const to = path.normalize(path.join(path.dirname(f), m[4]));
      const hit = [to + '.ts', to + '/index.ts'].find((x) => files.includes(x));
      if (hit) l.push(hit);
    }
    needs.set(f, l);
  }
  const state = new Map<string, 1 | 2>(),
    circles: string[] = [];
  const walk = (f: string, way: string[]) => {
    if (state.get(f) === 2) return;
    if (state.get(f) === 1) return void circles.push([...way.slice(way.indexOf(f)), f].join(' -> '));
    state.set(f, 1);
    for (const n of needs.get(f)!) walk(n, [...way, f]);
    state.set(f, 2);
  };
  for (const f of files) walk(f, []);
  assert.ok(files.length > 60, String(files.length));
  assert.deepEqual(circles, []);
});

test('webhooks and link previews share one list of names that are never on the public internet', async () => {
  const { privateName } = await import('../src/shared/roles');
  for (const h of [
    'localhost',
    'LOCALHOST.',
    'nas.local',
    'x.localhost',
    'db.internal',
    'wiki.intranet',
    'printer.lan',
    'pi.home',
    'git.corp',
    'app.test',
    'router.home.arpa',
  ])
    assert.equal(privateName(h), true, h);
  for (const h of ['example.com', 'localhost.example.com', 'corp.example.org', 'testing.dev', 'mylan.io'])
    assert.equal(privateName(h), false, h);
  for (const f of ['src/server/hooks.ts', 'src/server/preview.ts']) {
    const s = readFileSync(f, 'utf8');
    assert.ok(s.includes('privateName('), f);
    assert.ok(!/\(local\|/.test(s) && !/\|internal\|/.test(s), f + ' has a list of its own');
  }
});

test('the menu and the windows of the app itself have every text in every language of the program', () => {
  const s = readFileSync('desktop/main.mjs', 'utf8');
  const texts = [...s.matchAll(/\bL\(\s*'(?:[^'\\]|\\.)*',\s*'((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(texts.length > 15, String(texts.length));
  const words = s.slice(s.indexOf('const WORDS = {'), s.indexOf('const L = '));
  for (const code of ['de', 'es', 'fr', 'pt']) {
    const at = words.indexOf(`\n  ${code}: {`);
    assert.ok(at >= 0, code);
    const block = words.slice(at, words.indexOf('\n  },', at));
    const missing = texts.filter(
      (t) =>
        !block.includes(/^[A-Za-z]+$/.test(t) ? `    ${t}: ` : `'${t.replace(/'/g, "\\'")}'`) &&
        !block.includes(`"${t}"`),
    );
    assert.deepEqual(missing, [], code);
  }
});

test('a request of the page gets its time limit also in a browser without AbortSignal.timeout', async () => {
  const { within } = await import('../src/client/within');
  const had = AbortSignal.timeout;
  try {
    (AbortSignal as any).timeout = undefined;
    const s = within(20);
    assert.equal(s.aborted, false);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(s.aborted, true);
  } finally {
    AbortSignal.timeout = had;
  }
  for (const f of ['src/client/moving.ts', 'src/client/i18n.ts'])
    assert.ok(!readFileSync(f, 'utf8').includes('AbortSignal.timeout'), f);
});

test('the example settings say what to set when the board is opened to the network without a web server in front', () => {
  const l = readFileSync('.env.example', 'utf8').split('\n');
  const at = l.findIndex((x) => /^# HOST_BIND=/.test(x));
  assert.ok(at >= 0 && l.slice(at + 1, at + 4).some((x) => /^# TRUST_PROXY=false$/.test(x)));
});

test('the window of the program never opens where there is no screen any more', async () => {
  // @ts-expect-error a plain .mjs file of the desktop app
  const { placeOn } = await import('../desktop/place.mjs');
  const laptop = { x: 0, y: 25, width: 1440, height: 875 },
    second = { x: 1440, y: 0, width: 1920, height: 1080 };
  const on = { x: 1700, y: 100, width: 1200, height: 800, max: false };
  assert.deepEqual(placeOn(on, [laptop, second]), on, 'the second screen is there: the same place');
  assert.deepEqual(placeOn(on, [laptop]), { width: 1200, height: 800, max: false }, 'unplugged: the system chooses');
  assert.deepEqual(placeOn({ ...on, x: 200, y: 60 }, [laptop]), { ...on, x: 200, y: 60 });
  assert.deepEqual(placeOn({ ...on, x: -1150, y: 60 }, [laptop]), { width: 1200, height: 800, max: false }, 'a sliver');
  assert.deepEqual(placeOn({ ...on, x: 200, y: 890 }, [laptop]), { width: 1200, height: 800, max: false }, 'below');
  assert.deepEqual(placeOn({ ...on, x: 200, y: -300 }, [laptop]), { width: 1200, height: 800, max: false }, 'above');
  assert.deepEqual(placeOn({ x: 0, y: 30, width: 3000, height: 2000, max: true }, [laptop]), {
    x: 0,
    y: 30,
    width: 3000,
    height: 2000,
    max: true,
  });
  assert.deepEqual(placeOn({ x: 5000, y: 30, width: 3000, height: 2000 }, [laptop]), {
    width: 1440,
    height: 875,
    max: false,
  });
  assert.deepEqual(placeOn({ width: 'x' }, [laptop]), {});
  assert.deepEqual(placeOn(null, [laptop]), {});
  assert.deepEqual(placeOn(on, []), { width: 1200, height: 800, max: false });
  // the window uses it, and the installer carries the file
  assert.match(readFileSync('desktop/main.mjs', 'utf8'), /placeOn\(\s*JSON\.parse/);
  assert.match(readFileSync('desktop/build.mjs', 'utf8'), /'place\.mjs'/);
});

test('the app keeps the log from before, closes when its page hangs and nobody is a guest, and its frame follows the look', async () => {
  // @ts-expect-error a plain .mjs file of the desktop app
  const { turnLog, mayClose } = await import('../desktop/place.mjs');
  const fs = await import('node:fs');
  const dir = mkdtempSync(path.join(tmpdir(), 'hb-log-')),
    file = path.join(dir, 'app.log');
  assert.equal(turnLog(file, fs, 100), false, 'no log yet');
  writeFileSync(file, 'stare\n');
  assert.equal(turnLog(file, fs, 100), false, 'a small log stays');
  writeFileSync(file, 'a'.repeat(200));
  writeFileSync(file + '.1', 'jeszcze starsze');
  assert.equal(turnLog(file, fs, 100), true);
  assert.deepEqual([existsSync(file), readFileSync(file + '.1', 'utf8').length], [false, 200]);
  rmSync(dir, { recursive: true, force: true });
  const never = new Promise<never>(() => {}),
    soon = <T>(p: Promise<T>) => Promise.race([p, new Promise((r) => setTimeout(() => r('waits'), 120))]);
  const base = { gone: never, ms: 30 };
  assert.equal(
    await mayClose({ ...base, ask: async () => false, probe: async () => true, shared: () => false }),
    false,
  );
  assert.equal(await mayClose({ ...base, ask: async () => true, probe: async () => true, shared: () => true }), true);
  assert.equal(
    await soon(mayClose({ ...base, ask: () => never, probe: async () => true, shared: () => false })),
    'waits',
    'the owner is thinking: no hurry',
  );
  assert.equal(
    await mayClose({ ...base, ask: () => never, probe: () => never, shared: () => false }),
    true,
    'a page that hangs, nobody is a guest: close',
  );
  assert.equal(
    await soon(mayClose({ ...base, ask: () => never, probe: () => never, shared: () => true })),
    'waits',
    'a page that hangs while boards are shared: the meeting is not ended behind the owner',
  );
  assert.equal(
    await mayClose({ ...base, ask: () => never, probe: () => never, shared: () => true, gone: Promise.resolve() }),
    true,
  );
  assert.equal(
    await mayClose({ ...base, ask: () => Promise.reject(new Error('x')), probe: async () => true, shared: () => true }),
    true,
    'a page that cannot be asked does not hold the window',
  );
  const main = readFileSync('desktop/main.mjs', 'utf8');
  assert.match(main, /turnLog\(logFile/);
  assert.doesNotMatch(main, /writeFileSync\(logFile, ''\)/);
  assert.match(main, /go = await mayClose\(/);
  assert.match(main, /on\('did-change-theme-color', match\)/);
  // the page says its colour whenever the look changes, which is what the app listens to
  assert.match(readFileSync('src/client/look.ts', 'utf8'), /meta\[name=theme-color\]'\)\?\.setAttribute\('content'/);
});

test('the program for Mac and Windows has the same mark as the board', () => {
  const marks = (f: string) => [...readFileSync(f, 'utf8').matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(marks('desktop/build/icon.svg'), marks('public/icon.svg'));
});

test('a question: checking data keeps what a question may hold and drops the rest', () => {
  const q = (o: any) => cleanEl({ id: 'q1', t: 'ask', x: 0, y: 0, w: 360, h: 260, z: 1, ...o })!;
  const many = Array.from({ length: 12 }, (_, i) => 'o' + i),
    a = q({
      ask: 'choice',
      text: 'x'.repeat(400),
      opts: [...many.slice(0, 3), 'y'.repeat(200), null],
      st: 'on',
      n: 3,
      host: 'u1',
      res: [1, 2, 0, 0, 0],
      right: [0],
    });
  assert.equal(a.text!.length, ASK_MAX_TEXT);
  assert.equal(a.opts![3].length, ASK_MAX_OPT);
  assert.equal(a.opts![4], '', 'what is not text is an empty option, so the numbers of the others hold');
  assert.equal(a.n, 3);
  assert.equal(a.host, 'u1');
  assert.equal(a.res, undefined, 'no result while it is open');
  assert.equal(a.right, undefined, 'and no right option');
  assert.equal(q({ ask: 'choice', opts: many }).opts!.length, ASK_MAX_OPTS);
  const off = q({ ask: 'choice', opts: ['a', 'b'], n: 5, host: 'u1', res: [1, 1], right: [1] });
  for (const k of ['n', 'host', 'res', 'right', 'st'] as const) assert.equal(off[k], undefined, k + ' without a start');
  const done = q({
    ask: 'choice',
    opts: ['a', 'b', 'c'],
    st: 'done',
    n: 4,
    res: [1, -2, 3, 9, 9],
    right: [2, 2, 0, 9, -1, 1.5, '1'],
  });
  assert.deepEqual(done.res, [1, 0, 3]);
  assert.deepEqual(
    q({ ask: 'choice', opts: ['a', 'b'], st: 'done', res: [1, 'x'] }).res,
    [0, 0],
    'a result that is not numbers counts as nothing',
  );
  assert.deepEqual([...done.right!].sort(), [0, 2]);
  const w = q({
    ask: 'words',
    opts: ['a', 'b'],
    ends: ['x', 'y'],
    st: 'done',
    n: 2,
    res: [...Array.from({ length: 80 }, (_, i) => ['w' + i, 2]), ['bad'], 5],
    right: [0],
  });
  assert.equal(w.opts, undefined);
  assert.equal(w.ends, undefined);
  assert.equal(w.right, undefined);
  assert.equal((w.res as unknown[]).length, ASK_MAX_CLOUD);
  assert.deepEqual((w.res as unknown[])[0], ['w0', 2]);
  const s = q({ ask: 'scale', ends: ['za wolno', 'z'.repeat(90)], opts: ['a'], st: 'done', n: 2, res: [1, 0, 1] });
  assert.equal(s.opts, undefined);
  assert.equal(s.ends![1].length, ASK_MAX_END);
  assert.deepEqual(s.res, [1, 0, 1, 0, 0]);
  assert.equal(q({ ask: 'nonsense' }).ask, 'choice', 'an unknown kind is a choice');
  assert.equal(q({ st: 'yes' }).st, undefined);
  assert.equal(
    cleanEl({
      id: 'n1',
      t: 'sticky',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      z: 1,
      ask: 'choice',
      opts: ['a'],
      st: 'on',
      n: 1,
      res: [1],
      right: [0],
    } as any)!.st,
    undefined,
    'only a question has these',
  );
  for (const e of [a, done, w, s]) assert.deepEqual(cleanEl(e), e);
});
test('a question: answers are checked, counted and never tied to a person', () => {
  const c: El = { id: 'q', t: 'ask', x: 0, y: 0, w: 360, h: 260, z: 1, ask: 'choice', opts: ['a', ' ', 'c'] },
    w: El = { ...c, ask: 'words', opts: undefined },
    s: El = { ...c, ask: 'scale', opts: undefined };
  assert.equal(cleanAnswer(c, 2), 2);
  for (const bad of [1, 3, -1, 0.5, '0', null, [0], {}])
    assert.equal(cleanAnswer(c, bad), null, 'choice ' + JSON.stringify(bad));
  for (const v of [1, 5]) assert.equal(cleanAnswer(s, v), v);
  for (const bad of [0, 6, 2.5, '3', [3]]) assert.equal(cleanAnswer(s, bad), null, 'scale ' + JSON.stringify(bad));
  assert.deepEqual(cleanAnswer(w, [' Kawa ', 'KAWA', 'sen']), ['Kawa', 'sen'], 'the same word twice counts once');
  assert.equal(cleanAnswer(w, ['a', 'b', 'c', 'd']), null, 'more than three');
  assert.equal(cleanAnswer(w, ['x'.repeat(ASK_MAX_WORD + 1)]), null);
  assert.equal(cleanAnswer(w, []), null);
  assert.equal(cleanAnswer(w, 'kawa'), null);
  assert.equal(cleanAnswer(w, [5]), null);
  assert.deepEqual(askResult(c, [0, 2, 2, 7, 'x']), [1, 0, 2]);
  assert.deepEqual(askResult(s, [5, 5, 1, 9]), [1, 0, 0, 0, 2]);
  assert.deepEqual(
    askResult(w, [['Kawa', 'sen'], ['kawa'], ['SEN', 'kawa'], ['ruch']]),
    [
      ['Kawa', 3],
      ['sen', 2],
      ['ruch', 1],
    ],
    'shown as first written, most frequent first',
  );
  assert.equal(
    (
      askResult(
        w,
        Array.from({ length: 200 }, (_, i) => ['w' + i]),
      ) as unknown[]
    ).length,
    ASK_MAX_CLOUD,
  );
  assert.equal(askAverage([1, 0, 0, 0, 1]), '3.0');
  assert.equal(askAverage([0, 0, 0, 0, 0]), null);
  assert.deepEqual(rightOf(c, ['c', 'zz']), [2]);
  assert.deepEqual(
    rightOf({ ...c, opts: ['c', 'a', 'c '] }, ['c']),
    [0, 2],
    'marks follow the text of an option, not its place',
  );
  assert.deepEqual(rightOf(s, ['1']), []);
  const run: El = { ...c, st: 'done', n: 3, res: [1, 0, 2], right: [2], host: 'u1' };
  assert.deepEqual(bare(run), c);
  assert.equal(
    bare({ id: 's', t: 'sticky', x: 0, y: 0, w: 1, h: 1, z: 1, n: 3 } as El).n,
    3,
    'other elements are left alone',
  );
});
test('a question: the cloud puts every word inside the box, none over another, the same way every time', () => {
  const long = [
    'odpowiedzialność',
    'informacja zwrotna',
    'Konstantynopolitańczykowianeczka',
    'bezpieczeństwo psychologiczne',
    'współodpowiedzialność',
    'x'.repeat(40),
    'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
  ];
  const words = (n: number): [string, number][] =>
    Array.from({ length: n }, (_, i) => [
      i < long.length ? long[i] : `${long[i % 5]} ${i}`.slice(0, 40),
      Math.max(1, Math.round(40 / (i + 1))),
    ]);
  for (const [n, bw, bh, all] of [
    [60, 312, 150, 0],
    [60, 208, 96, 0],
    [60, 700, 420, 1],
    [1, 208, 96, 1],
    [7, 312, 150, 1],
    [25, 900, 500, 1],
    [60, 2000, 90, 0],
    [60, 40, 500, 0],
  ] as const) {
    const c = wordCloud(words(n), bw, bh);
    console.log(`    cloud: ${c.length} of ${n} words in ${bw}×${bh}`);
    if (all) assert.equal(c.length, n, `${n} words in ${bw}×${bh}: all are shown`);
    else {
      assert.ok(c.length >= 1 && c.length <= n);
      assert.deepEqual(
        c.map((w) => w.text),
        words(n)
          .slice(0, c.length)
          .map((w) => w[0]),
        'a box too small for all keeps the most frequent',
      );
      assert.ok(
        c.every((w) => w.fs >= 8 || w.w >= bw - 4),
        'and letters stay big enough to read',
      );
    }
    assert.deepEqual(wordCloud(words(n), bw, bh), c, 'the same every time');
    for (const w of c) {
      assert.ok(
        w.x >= -0.01 && w.y >= -0.01 && w.x + w.w <= bw + 0.01 && w.y + w.h <= bh + 0.01,
        `${n} in ${bw}×${bh}: "${w.text}" is inside (${w.x},${w.y},${w.w},${w.h})`,
      );
      assert.ok(
        w.fs > 0 && w.w >= textW(w.text, w.fs, 'sans', w.bold) - 0.01,
        'the box of a word is as wide as the word',
      );
    }
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++) {
        const a = c[i],
          b = c[j];
        assert.ok(
          a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01,
          `${n} in ${bw}×${bh}: "${a.text}" lies over "${b.text}"`,
        );
      }
  }
  assert.ok(!/Math\.random|Date\.now/.test(readFileSync('src/shared/ask.ts', 'utf8')), 'nothing left to chance');
  const big = wordCloud(
    [
      ['kawa', 9],
      ['sen', 1],
    ],
    312,
    150,
  );
  assert.ok(big[0].fs > big[1].fs, 'a word said more often is bigger');
});
test('a question: the card has one size in every state and is drawn without anything a picture maker chokes on', () => {
  const pic = (e: El) => boardSvg([e], () => undefined).svg,
    base: El = {
      id: 'q',
      t: 'ask',
      x: 0,
      y: 0,
      w: 360,
      h: 10,
      z: 1,
      ask: 'choice',
      text: 'Który kierunek wybrać na następny kwartał, biorąc pod uwagę to, co mówią klienci?',
      opts: ['Dużo dłuższa odpowiedź, która potrzebuje więcej niż jednej linii', 'Krótka', '', 'x'.repeat(120)],
    };
  for (const k of [
    base,
    { ...base, ask: 'scale' as const, opts: undefined, ends: ['wcale', 'całkowicie'] as [string, string] },
    { ...base, ask: 'words' as const, opts: undefined, h: 300 },
    { ...base, w: 100 },
    { ...base, text: '', opts: [] },
  ]) {
    const res =
        k.ask === 'words'
          ? [
              ['kawa', 3],
              ['sen', 1],
            ]
          : k.ask === 'scale'
            ? [1, 2, 3, 4, 30]
            : [30, 1, 0, 9],
      states: El[] = [
        k,
        { ...k, st: 'on', n: 0 },
        { ...k, st: 'on', n: 40 },
        { ...k, st: 'done', n: 40, res: res as El['res'], right: k.ask === 'choice' ? [0, 3] : undefined },
        { ...k, st: 'done', n: 0, res: k.ask === 'words' ? [] : (res.map(() => 0) as El['res']) },
      ];
    const sizes = states.map((e) => {
      const n = normalize(e);
      assert.ok(n.w >= ASK_MIN_W);
      return [
        n.w,
        n.h,
        JSON.stringify(askLayout(n).rows.map((r) => [r.x, r.y, r.w, r.h])),
        JSON.stringify(askLayout(n).box),
      ].join('|');
    });
    assert.equal(new Set(sizes).size, 1, 'the places to answer do not move when the state changes');
    for (const e of states) {
      const n = normalize(e),
        l = askLayout(n),
        svg = pic(n);
      assert.ok(!svg.includes(' opacity='), 'no opacity');
      assert.ok(!/NaN|undefined|Infinity/.test(svg));
      for (const r of l.rows) {
        assert.ok(r.x >= 0 && r.x + r.w <= n.w + 0.01 && r.y + r.h <= l.fy, 'rows inside the card');
        if (l.kind === 'choice') assert.ok(r.h >= 44, 'a row is big enough to hit');
      }
      assert.ok(l.h <= n.h + 0.01);
      for (const p of prims(n, () => undefined))
        if (p.k === 't') assert.ok(textW(p.s, p.fs, p.fo, p.b) <= n.w + 0.5, `"${p.s}" fits the card`);
    }
  }
  const shown = pic(normalize({ ...base, st: 'done', n: 40, res: [30, 1, 0, 9], right: [1] })),
    open = pic(normalize({ ...base, st: 'on', n: 40 }));
  assert.match(shown, />30</);
  assert.ok(!/>30</.test(open));
  assert.match(open, /40 answers/);
  assert.match(pic(normalize(base)), /Not open yet/);
  const text = outline(
    {} as any,
    new Map([['q', normalize({ ...base, st: 'done', n: 40, res: [30, 1, 0, 9], right: [1] })]]),
    () => undefined,
    {},
  );
  assert.match(text, /result shown, 40 answers/);
  assert.match(text, /Krótka: 1 \(right\)/);
  assert.ok(
    !/\(right\)|: 30/.test(
      outline({} as any, new Map([['q', normalize({ ...base, st: 'on', n: 40 })]]), () => undefined, {}),
    ),
  );
});

test('a vote: one set of rules for the server, the browser and the demo', () => {
  const el = (id: string, t: string, x: number, o: Partial<El> = {}): El =>
    ({ id, t, x, y: 0, w: 180, h: 180, z: 1, text: id, ...o }) as El;
  const els = new Map(
    [
      el('frame', 'frame', -20, { w: 420, h: 260, y: -20 }),
      el('in1', 'sticky', 0),
      el('in2', 'card', 200),
      el('out', 'sticky', 600),
      el('cov', 'sticky', 900, { hid: true }),
      el('wall', 'frame', 1180, { w: 240, h: 260, y: -20, hid: true }),
      el('under', 'sticky', 1200),
      el('shape', 'shape', 1600),
      el('line', 'line', 0, { y: 400 }),
    ].map((e) => [e.id, e]),
  );
  const get = (i: string) => els.get(i),
    hidden = new Set(['under']);
  const v: Vote = { id: 'v', on: true, per: 3, by: 'x', at: 1 };
  assert.deepEqual(
    [...els.values()].filter((e) => takesVotes(e, hidden)).map((e) => e.id),
    ['in1', 'in2', 'out', 'shape'],
    'not a frame, a line, a covered element or what lies under a cover',
  );
  assert.equal(votable({ ...v, notes: true }, get('shape')!, hidden, get), false, 'notes only');
  assert.equal(votable({ ...v, notes: true }, get('in1')!, hidden, get), true);
  assert.equal(votable({ ...v, frame: 'frame' }, get('out')!, hidden, get), false, 'only in the frame of the step');
  assert.equal(votable({ ...v, frame: 'frame' }, get('in2')!, hidden, get), true);
  assert.equal(votable({ ...v, frame: 'gone' }, get('out')!, hidden, get), true, 'a frame that is gone holds nobody');
  assert.equal(votable({ ...v, only: ['out'], frame: 'frame' }, get('out')!, hidden, get), true, 'chosen ones');
  assert.equal(votable({ ...v, only: ['cov'] }, get('cov')!, hidden, get), false, 'a chosen one that got covered');
  assert.equal(
    votesUsed(
      [
        ['in1', 2],
        ['deleted', 5],
        ['out', 1],
      ],
      (i) => els.has(i),
    ),
    3,
  );
  assert.equal(
    votesUsed(
      [
        ['in1', 2],
        ['out', 1],
      ],
      (i) => els.has(i),
      'in1',
    ),
    1,
  );
  const B = (vote: Vote | undefined, id: string, n: number, mine: [string, number][] = []) =>
    ballot(vote, els, id, n, mine);
  assert.deepEqual(B(undefined, 'in1', 1), { no: 'closed' });
  assert.deepEqual(B({ ...v, on: false }, 'in1', 1), { no: 'closed' });
  assert.deepEqual(B(v, 'in1', 2), { left: 1 });
  assert.deepEqual(B(v, 'in1', 4), { no: 'limit' });
  assert.deepEqual(B({ ...v, max: 1 }, 'in1', 2), { no: 'limit' });
  assert.deepEqual(B(v, 'out', 2, [['in1', 2]]), { no: 'limit' });
  assert.deepEqual(B(v, 'in1', 3, [['in1', 2]]), { left: 0 }, 'the new number takes the place of the old one');
  assert.deepEqual(B(v, 'out', 3, [['deleted', 3]]), { left: 0 }, 'votes on what was deleted are free again');
  for (const id of ['cov', 'under', 'wall', 'line', 'nothing']) assert.deepEqual(B(v, id, 1), { no: 'gone' }, id);
  assert.deepEqual(B({ ...v, frame: 'frame' }, 'out', 1), { no: 'gone' });
  for (const id of ['cov', 'under', 'nothing', 'out'])
    assert.deepEqual(B({ ...v, frame: 'frame' }, id, 0, [[id, 2]]), { left: 3 }, 'a vote is always taken back: ' + id);
});
test('a line for each key: one after another under one key, nobody waits behind somebody else, and a full line says so', async () => {
  const { turns } = await import('../src/server/turns');
  const line = turns(3),
    log: string[] = [];
  const job =
    (name: string, ms: number, fail = false) =>
    async () => {
      log.push('start ' + name);
      await new Promise((r) => setTimeout(r, ms));
      log.push('end ' + name);
      if (fail) throw new Error(name);
      return name;
    };
  const a1 = line('a', job('a1', 30)),
    a2 = line('a', job('a2', 5, true)),
    a3 = line('a', job('a3', 5)),
    a4 = line('a', job('a4', 5)),
    b1 = line('b', job('b1', 5));
  assert.equal(a4, null, 'three wait already');
  assert.equal(await b1, 'b1');
  assert.deepEqual(log, ['start a1', 'start b1', 'end b1'], 'the other key did not wait');
  assert.equal(await a1, 'a1');
  await assert.rejects(a2!, /a2/);
  assert.equal(await a3, 'a3', 'a failure does not stop the line');
  assert.deepEqual(log.slice(3), ['end a1', 'start a2', 'end a2', 'start a3', 'end a3']);
  assert.equal(await line('a', job('a5', 1)), 'a5', 'and there is room again');
});

test('a change of an agent: what counts as leading, and what an "undo" may hold', () => {
  const up = (id: string, patch: object): Op => ({ op: 'update', id, patch: patch as any });
  const note = { id: 'n', t: 'sticky', x: 0, y: 0, w: 1, h: 1, z: 1 } as El;
  const isAsk = (i: string) => i === 'q';
  assert.equal(leadOnly([up('a', { text: 'x' }), { op: 'delete', id: 'a' }, { op: 'add', el: note }], isAsk), false);
  for (const o of [
    up('a', { hid: true }),
    up('a', { hid: null }),
    up('a', { lock: 'owner' }),
    up('a', { lock: null }),
    up('a', { t: 'frame' }),
    up('q', { x: 1 }),
    { op: 'delete', id: 'q' },
    { op: 'add', el: { ...note, hid: true } },
    { op: 'add', el: { ...note, lock: 'owner' } },
    { op: 'add', el: { ...note, t: 'ask' } },
  ] as Op[])
    assert.equal(leadOnly([up('a', { text: 'x' }), o], isAsk), true, JSON.stringify(o));
  const ops: Op[] = [up('a', { text: 'x', color: 'pink' }), { op: 'add', el: note }, { op: 'delete', id: 'b' }];
  const d = new Y.Doc();
  putEl(d, { ...note, id: 'a', text: 'a' });
  putEl(d, { ...note, id: 'b' });
  assert.equal(undoes(ops, applyOps(d, ops)), true, 'what applying the change gives back');
  assert.equal(undoes(ops, []), true, 'nothing to take back, when nothing was there');
  assert.equal(undoes(ops, [{ op: 'add', el: { ...note, id: 'b' } }, up('a', { text: 'a' })]), true);
  assert.equal(undoes(ops, [up('a', { text: 'a' }), { op: 'add', el: { ...note, id: 'b' } }]), false, 'the order');
  assert.equal(undoes(ops, [up('a', { text: 'a', hid: true })]), false, 'a field the change did not touch');
  assert.equal(undoes(ops, [{ op: 'delete', id: 'a' }]), false, 'another element');
  assert.equal(
    undoes(ops, [
      { op: 'delete', id: 'n' },
      { op: 'delete', id: 'n' },
    ]),
    false,
    'twice',
  );
  assert.equal(undoes(ops, [{ op: 'add', el: { ...note, id: 'c' } }]), false);
});
test('numbers and paths follow the language and the system of the person', async () => {
  const { figure, inHome } = await import('../src/shared/habits');
  assert.equal(figure('3.5', 'pl'), '3,5');
  assert.equal(figure('3.5', 'de'), '3,5');
  assert.equal(figure('3.5', 'pt-BR'), '3,5');
  assert.equal(figure('3.5', 'en'), '3.5');
  assert.equal(figure('3.5', 'ja'), '3.5', 'a language added on a server that writes a point keeps the point');
  assert.equal(figure('4.0', 'pl'), '4,0', 'the zero after the mark stays');
  assert.equal(figure('1234.5', 'pl'), '1234,5', 'no spaces between thousands');
  assert.equal(figure('3.5', 'not a language'), '3.5', 'a code the system does not know changes nothing');
  assert.equal(figure('', 'pl'), '');
  assert.equal(figure('n/a', 'pl'), 'n/a');
  assert.equal(inHome(false, '.codex', 'config.toml'), '~/.codex/config.toml');
  assert.equal(inHome(true, '.codex', 'config.toml'), '%USERPROFILE%\\.codex\\config.toml');
  assert.equal(inHome(true, '.cursor', 'mcp.json'), '%USERPROFILE%\\.cursor\\mcp.json');
});
test('dates and times on the screen are written in the language of the person', async () => {
  const { globSync } = await import('node:fs');
  const bad: string[] = [];
  for (const f of globSync('src/client/**/*.{ts,tsx}'))
    for (const m of readFileSync(f, 'utf8').matchAll(/\.toLocale(?:Date|Time)?String\(\s*(\)|\[\s*\]|undefined)/g))
      bad.push(`${f}: ${m[0]}`);
  assert.deepEqual(bad, [], 'give `lang` from i18n.ts, or the date follows the system instead of the chosen language');
  const agents = readFileSync('src/client/board/Agents.tsx', 'utf8');
  assert.ok(!/['"`][^'"`\n]*~\/\.[a-z]/.test(agents), 'a path written for Mac and Linux only: use inHome(WIN, …)');
});
test('an error while drawing the page gives a message, never a white page and never the details', () => {
  const main = readFileSync('src/client/main.tsx', 'utf8'),
    screen = readFileSync('src/client/Caught.tsx', 'utf8');
  assert.match(main, /\.render\(\s*<Caught>[\s\S]*<App \/>[\s\S]*<\/Caught>,\s*\)/, 'the whole app is inside');
  assert.ok(!/\.(message|stack)\b|String\(e|componentDidCatch/.test(screen), 'the text of an error can hold a secret');
  assert.ok(!/\b(alert|confirm|prompt)\(/.test(screen), 'no windows of the system');
});
// Made-up texts in other alphabets, for the pictures of boards (F18)
const ALPHABETS: [script: string, name: string, text: string][] = [
  ['han', 'Chinese', '你好，世界！白板上的便签'],
  ['kana', 'Japanese', 'こんにちは、世界。ふせんをはる'],
  ['hangul', 'Korean', '안녕하세요 세계 화이트보드'],
  ['arabic', 'Arabic', 'مرحبا بالعالم! لوحة بيضاء'],
  ['hebrew', 'Hebrew', 'שלום עולם! לוח לבן'],
  ['devanagari', 'Hindi', 'नमस्ते दुनिया! सफ़ेद बोर्ड'],
  ['thai', 'Thai', 'สวัสดีชาวโลก กระดานไวท์บอร์ด'],
  ['letters', 'Greek with breathings, Latin with rare marks', 'Ἀθῆναι ə ǝ ɛ Ԁ'],
  ['signs', 'Signs', '★ ☐ ⇒ ≥ ∑ ✓ ✗'],
  ['bengali', 'Bengali', 'নমস্কার বিশ্ব'],
  ['gurmukhi', 'Punjabi', 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ'],
  ['gujarati', 'Gujarati', 'નમસ્તે દુનિયા'],
  ['oriya', 'Odia', 'ନମସ୍କାର'],
  ['tamil', 'Tamil', 'வணக்கம் உலகம்'],
  ['telugu', 'Telugu', 'నమస్కారం'],
  ['kannada', 'Kannada', 'ನಮಸ್ಕಾರ'],
  ['malayalam', 'Malayalam', 'നമസ്കാരം'],
  ['sinhala', 'Sinhala', 'ආයුබෝවන්'],
  ['lao', 'Lao', 'ສະບາຍດີ'],
  ['tibetan', 'Tibetan', 'བཀྲ་ཤིས་བདེ་ལེགས'],
  ['myanmar', 'Burmese', 'မင်္ဂလာပါ'],
  ['georgian', 'Georgian', 'გამარჯობა'],
  ['armenian', 'Armenian', 'Բարեւ աշխարհ'],
  ['ethiopic', 'Amharic', 'ሰላም ዓለም'],
  ['khmer', 'Khmer', 'សួស្តី'],
];
test('pictures: in the app its window draws the emoji, each once, families and flags whole; without a window nothing changes', async () => {
  process.env.DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'kbu-'));
  const { pngOf } = await import('../src/server/render');
  const { askWindow, isPicture, paintWith } = await import('../src/server/emoji');
  const { Resvg } = await import('@resvg/resvg-js');
  const get = () => undefined;
  const draw = (text: string, more: object = {}) =>
    pngOf(
      'emoji1',
      [normalize(cleanEl({ id: 'n1', t: 'text', x: 0, y: 0, w: 420, h: 60, z: 1, fs: 32, text, ...more })!)] as El[],
      get,
    );
  /** how many dots of the picture are pure red, as no text or note is */
  const red = (png: Buffer) => {
    const r = new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="200"><image width="500" height="200" href="data:image/png;base64,${png.toString('base64')}"/></svg>`,
    ).render().pixels;
    let n = 0;
    for (let i = 0; i < r.length; i += 4) if (r[i] > 240 && r[i + 1] < 20 && r[i + 2] < 20) n++;
    return n;
  };
  for (const s of ['😀', '👍🏽', '👨‍👩‍👧', '🇵🇱', '❤️', '1️⃣', '✅']) assert.ok(isPicture(s), s);
  for (const s of ['a', '1', 'ł', '→', '✓', '©', '你', '#']) assert.ok(!isPicture(s), s);
  const plain = await draw('Hura 😀 koniec');
  assert.equal(red(plain), 0);
  const dot =
    'data:image/png;base64,' +
    new Resvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="#f00"/></svg>',
    )
      .render()
      .asPng()
      .toString('base64');
  const asked: string[][] = [];
  try {
    paintWith(async (l) => {
      asked.push(l);
      return Object.fromEntries(l.map((s) => [s, dot]));
    });
    assert.ok(red(await draw('Hura 😀 koniec 👨‍👩‍👧🇵🇱')) > 300, 'the pictures are there');
    assert.deepEqual(asked, [['😀', '👨‍👩‍👧', '🇵🇱']]);
    assert.ok(red(await draw('😀')) > 100, 'also alone in its line');
    assert.ok(red(await draw('שלום 😀 עולם')) > 100, 'and in a line from right to left');
    assert.equal(asked.length, 1, 'what is known is not asked for again');
    await draw('Zwykły tekst → bez obrazków ✓');
    assert.equal(asked.length, 1);
    // an answer that is not a picture is not put into the drawing, and a window that fails costs only the emoji
    paintWith(async (l) => Object.fromEntries(l.map((s) => [s, 'https://example.com/a.png'])));
    assert.deepEqual(await draw('Hura 😀 koniec'), plain);
    paintWith(async () => {
      throw new Error('gone');
    });
    assert.deepEqual(await draw('Hura 😀 koniec'), plain);
    // the way to the window and back
    let hear: (e: any) => void = () => {};
    askWindow({
      on: (_, f) => void (hear = f),
      postMessage: (m: any) =>
        setTimeout(() => {
          hear({ data: 'stop' });
          hear({ data: { emoji: { id: m.emoji.id, pics: { [m.emoji.list[0]]: dot } } } });
        }, 5),
    });
    assert.ok(red(await draw('Hura 😀 koniec')) > 100);
  } finally {
    paintWith(null);
  }
});
test('pictures: other alphabets are drawn with fonts of the machine, and an ordinary board touches none of them', async (t) => {
  process.env.DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'kbu-'));
  const { pngOf } = await import('../src/server/render');
  const { OWN, SCRIPTS, drop, facesOf, fontFinder, lacking } = await import('../src/server/fonts');
  const { existsSync, readdirSync, statSync } = await import('node:fs');
  const note = (text: string, more: object = {}) =>
    [normalize(cleanEl({ id: 'n1', t: 'sticky', x: 0, y: 0, w: 420, h: 200, z: 1, text, ...more })!)] as El[];
  const get = () => undefined;
  let took: { files: string[]; all: boolean; none: string[] } | undefined;
  const real = (text: string, more?: object) =>
    pngOf('alphabets1', note(text, more), get, { fonts: (f) => void (took = f) });
  // the same picture with our own fonts alone: what it was before, an empty box for every character they lack
  const boxes = (text: string) =>
    pngOf('alphabets1', note(text), get, { fonts: (f) => ({ ...f, files: OWN, all: false }) });

  // Our own fonts know what they can draw, from their own tables
  const [sans] = facesOf(OWN[0]);
  assert.equal(sans.family, 'Atkinson Hyperlegible Next');
  assert.equal(sans.weight, 400);
  for (const c of [0x41, 0x142, 0x20ac]) assert.ok(sans.chars.has(c));
  for (const c of [0x4f60, 0x5d0, 0x416]) assert.ok(!sans.chars.has(c));
  assert.equal(facesOf(OWN[2])[0].weight, 700);
  assert.deepEqual(facesOf('/no/such/file.ttf'), []);
  const odd = new Set<number>();
  lacking('Zażółć gęślą jaźń, «naïve» café: 100 € → ok\n\t Ωπ Привет', odd);
  assert.deepEqual([...odd], [], 'Latin, Greek and Cyrillic letters need nothing from the machine');
  lacking('a 你 b ש c 😀 d \u200d\ufe0f\u202b', odd);
  assert.deepEqual([...odd], [0x4f60, 0x5e9, 0x1f600]);

  // An ordinary board: our five fonts, nothing else, and the folders with fonts are not even looked into
  const plain = { files: OWN, all: false, none: [], slow: [], temp: [] };
  const latin = await real('Zażółć gęślą jaźń. What went well? Привет');
  assert.deepEqual(took, plain);
  const needs = (finder: ReturnType<typeof fontFinder>, text: string) => {
    const page = finder();
    const w = (part: string) => part.length;
    const runs = page.line(text, w),
      fonts = page.fonts();
    drop(fonts.temp);
    return { runs, ...fonts };
  };
  const nowhere = fontFinder(['/no/such/folder/a']);
  assert.deepEqual(
    needs(nowhere, 'Zażółć gęślą jaźń'),
    { runs: null, ...plain },
    'nothing lacking: nothing looked for',
  );
  assert.ok(!latin.equals(await real('')), 'the text is drawn');

  // A machine without fonts: the picture is still made. Letters ask for the whole collection as the last resort, signs and private characters do not
  assert.deepEqual(needs(nowhere, 'ก'), { runs: null, ...plain, all: true, none: ['thai'] });
  assert.deepEqual(needs(nowhere, '★'), { runs: null, ...plain, none: ['signs'] });
  assert.deepEqual(needs(nowhere, '\ue000\ufff0'), { runs: null, ...plain });
  assert.equal(needs(fontFinder(), '\u{10330}').all, true, 'a letter of an alphabet that is not on the list');
  assert.deepEqual(
    needs(fontFinder(), '\u{10330}'.repeat(501)),
    { runs: null, ...plain, slow: ['writing that is not on the list of fonts'] },
    'a board full of it does not get the whole collection: that would take minutes',
  );
  for (const [script] of ALPHABETS)
    assert.ok(
      SCRIPTS.some((s) => s[0] === script),
      script,
    );

  const here = fontFinder();
  const empty = await real('');
  const out = process.env.PICTURES;
  for (const [script, name, text] of ALPHABETS)
    await t.test(name, async (t) => {
      const need = new Set<number>();
      lacking(text, need);
      assert.ok(need.size, 'our own fonts do not draw it');
      if (needs(here, text).none.includes(script))
        return t.skip(`this machine has no font for ${name} (${script}): install one, see docs/INSTALL.md`);
      const whole = await real(text);
      assert.equal(took!.all, false, 'a file from the list, not the whole collection');
      assert.ok(took!.files.length > OWN.length);
      if (out) writeFileSync(path.join(out, `${script}.png`), whole);
      assert.ok(!whole.equals(await boxes(text)), 'not the picture with empty boxes');
      // every letter on its own: a real shape, neither a box nor nothing
      const letters = [...new Set([...text].filter((c) => /\p{L}|\p{S}/u.test(c) && need.has(c.codePointAt(0)!)))];
      for (const c of letters.slice(0, 5)) {
        const one = await real(c);
        assert.ok(!one.equals(await boxes(c)), `${c} is an empty box`);
        assert.ok(!one.equals(empty), `${c} is not drawn at all`);
      }
      // together with Latin words, in bold, and as the second alphabet on a line
      const mixed = await real(`Sprint 3: ${text} (ok)`, { bold: true });
      assert.ok(!mixed.equals(await boxes(`Sprint 3: ${text} (ok)`)));
      if (out) writeFileSync(path.join(out, `${script}-mixed.png`), mixed);
    });

  // A font for Chinese has tens of megabytes, and the picture maker reads the file again for every character. So the picture gets a small copy with its own signs, and the copy is gone when the picture is drawn
  await t.test('a big font is given as a small copy', async (t) => {
    const page = here();
    page.line('你好，世界', (part) => part.length);
    const small = page.fonts();
    if (!small.temp.length) {
      drop(small.temp);
      return t.skip('this machine has no big font for Chinese: nothing to make smaller');
    }
    assert.deepEqual(small.files, [...OWN, ...small.temp]);
    assert.ok(small.temp[0].startsWith(tmpdir()) && statSync(small.temp[0]).size < 3e6);
    const [face] = facesOf(small.temp[0]);
    assert.match(face.family, /^HB /);
    assert.deepEqual(
      [...face.chars].sort(),
      [...'你好，世界'].map((c) => c.codePointAt(0)!).sort(),
      'these and no others',
    );
    drop(small.temp);
    assert.ok(!existsSync(small.temp[0]));
    let mine: string[] = [];
    await pngOf('alphabets1', note('你好'), get, { fonts: (f) => void (mine = f.temp) });
    assert.ok(mine.length === 1 && !existsSync(mine[0]), 'removed when the picture is drawn');
    // a board with more text than a picture can take in a few seconds: boxes, as before, and no file is left behind
    const much = here();
    much.line('你'.repeat(200000), (part) => part.length);
    const none = much.fonts();
    assert.deepEqual(none.files, OWN);
    assert.equal(none.slow.length, 1);
    assert.deepEqual(none.temp, []);
    assert.deepEqual(readdirSync(path.dirname(mine[0])), []);
  });

  // A line with words from right to left: the pieces come back as they are seen, from left to right
  await t.test('Hebrew among Latin words', (t) => {
    const w = (part: string) => part.length;
    const first = here().line('Sprint 3: שלום עולם!', w);
    if (!first) return t.skip('this machine has no font for Hebrew: install one, see docs/INSTALL.md');
    const where = (runs: typeof first, word: string) => runs.findIndex((r) => r.s.includes(word));
    // the line begins with a Latin word: it reads from the left, and the Hebrew words stand inside it
    assert.ok(where(first, 'Sprint') < where(first, 'שלום') && where(first, 'שלום') <= where(first, 'עולם'));
    assert.ok(where(first, 'עולם') < where(first, '!'), 'the mark at the end stays at the right end');
    assert.ok(!first[where(first, 'Sprint')].family && !first[where(first, 'Sprint')].rtl, 'ours, as before');
    assert.ok(first[where(first, 'שלום')].family && first[where(first, 'שלום')].rtl);
    // the line begins with a Hebrew word: it reads from the right, so its first word is the rightmost piece
    const second = here().line('שלום Sprint עולם 12', w)!;
    assert.ok(where(second, '12') < where(second, 'עולם'));
    assert.ok(where(second, 'עולם') < where(second, 'Sprint') && where(second, 'Sprint') < where(second, 'שלום'));
    assert.equal(
      second.map((r) => r.s.length).reduce((a, b) => a + b),
      'שלום Sprint עולם 12'.length,
      'nothing lost',
    );
    // in the picture the pieces stand side by side, each in its font
    const el = note('Sprint 3: שלום עולם!', { fs: 20 });
    const { svg } = boardSvg(el, get, { runs: here().line });
    assert.match(svg, /font-family="'[^']+', Atkinson Hyperlegible Next[^>]*>\u202b[^<]*שלום/);
    assert.match(svg, /font-family="Atkinson Hyperlegible Next[^>]*>Sprint 3: </);
  });
});
test('pictures: a small copy of a font draws its characters like the font itself', async () => {
  const { OWN, facesOf } = await import('../src/server/fonts');
  const { slimFont, glyphFinder } = await import('../src/server/slim');
  const { renderAsync } = await import('@resvg/resvg-js');
  const { rmSync, statSync } = await import('node:fs');
  const [sans] = facesOf(OWN[0]);
  const chars = [...'Aż€'].map((c) => c.codePointAt(0)!);
  const small = slimFont(OWN[0], sans.at, [...chars, 0x4f60], 'HB Test')!;
  assert.ok(small.length < statSync(OWN[0]).size / 3, 'much smaller');
  const dir = mkdtempSync(path.join(tmpdir(), 'kbu-')),
    file = path.join(dir, 'small.ttf');
  writeFileSync(file, small);
  const [face] = facesOf(file);
  assert.equal(face.family, 'HB Test');
  assert.equal(face.weight, 400);
  assert.deepEqual([...face.chars].sort(), [...chars].sort(), 'a character the font lacks is not promised');
  const draw = async (font: string, family: string, s: string) =>
    (
      await renderAsync(
        `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="50"><text x="5" y="35" font-family="${family}" font-size="30">${s}</text></svg>`,
        { font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: family } },
      )
    ).asPng();
  for (const s of ['A', 'ż', '€'])
    assert.ok((await draw(file, 'HB Test', s)).equals(await draw(OWN[0], sans.family, s)), s);
  assert.ok(!(await draw(file, 'HB Test', 'B')).equals(await draw(OWN[0], sans.family, 'B')), 'and nothing else');
  // what cannot be read is left alone: the whole font is used then
  assert.equal(slimFont('/no/such/file.ttf', 0, chars, 'x'), null);
  assert.equal(slimFont(file, 4, chars, 'x'), null);
  assert.equal(glyphFinder(Buffer.alloc(3))(65), 0);
  rmSync(dir, { recursive: true, force: true });
});
test('text without spaces breaks inside a note, and a line from right to left is marked as one', async () => {
  // Chinese and Japanese: a line may end after any sign, a closing mark never begins a line and an opening one never ends it
  const zh = '你好，世界！白板上的便签「引用」结束。';
  const lines = wrap(zh, 120, 20);
  assert.equal(lines.join(''), zh, 'nothing lost');
  assert.ok(lines.length >= 4);
  for (const l of lines) {
    assert.ok(textW(l, 20) <= 120.01, l);
    assert.ok(!/^[，。！？」、]/.test(l) && !/[「（]$/.test(l), l);
  }
  // so the letters on a note stay big: before, the whole sentence was one word and the text shrank to fit it on a line
  const big = fit(zh, 380, 160);
  assert.ok(big.fs >= 30 && big.lines.length >= 2, JSON.stringify(big));
  assert.equal(fit('こんにちは、世界。ふせんをはる', 380, 160).lines.length, 2);
  // after Latin words the line is filled, not left
  assert.match(wrap('Sprint 3: 你好世界你好世界你好世界', 200, 20)[0], /^Sprint 3: 你好/);
  // Thai puts spaces between phrases only: a phrase stays whole where it fits, a longer one is cut between letters, never before a sign that sits on its letter
  const th = 'สวัสดีชาวโลก กระดานไวท์บอร์ด';
  assert.deepEqual(wrap(th, 300, 28), ['สวัสดีชาวโลก', 'กระดานไวท์บอร์ด']);
  const cut = wrap(th, 90, 28);
  assert.equal(cut.join(''), th.replace(' ', ''));
  for (const l of cut) assert.ok(!/^\p{M}/u.test(l) && !/[เแโใไ]$/.test(l), l);
  // Latin text breaks as it always did
  assert.deepEqual(wrap('Hello world this is plain', 100, 20), ['Hello world', 'this is', 'plain']);
  // marks that sit on a letter and marks that are never seen take no room
  assert.equal(textW('\u200b\u202b\u202c\u0e31\u05b8\u093c', 20), 0);
  assert.equal(textW('ก', 1000), 600);
  assert.equal(textW('你', 1000), 1000);
  assert.equal(textW('Ж', 1000), 600, 'as before');

  const { rtl, sided } = await import('../src/shared/text');
  assert.equal(rtl('שלום world'), true);
  assert.equal(rtl('123 مرحبا!'), true);
  assert.equal(rtl('Hello שלום'), false);
  assert.equal(rtl('Zażółć 123'), false);
  assert.equal(sided('abc'), 'abc');
  // a file somebody downloads: the line is marked, so the mark at its end stands on the left in every program that shows it
  const el = (text: string) => [normalize(cleanEl({ id: 'r1', t: 'sticky', x: 0, y: 0, w: 300, h: 200, z: 1, text })!)];
  const get = () => undefined;
  assert.ok(boardSvg(el('שלום עולם!'), get).svg.includes('>\u202bשלום עולם!\u202c<'));
  // an ordinary board is written exactly as before, with the server's helper for fonts or without it
  const { fontFinder } = await import('../src/server/fonts');
  const latin = el('Zażółć gęślą jaźń. What went well? Привет → 100 €');
  const plain = boardSvg(latin, get).svg;
  assert.equal(boardSvg(latin, get, { runs: fontFinder(['/no/such/folder/a'])().line }).svg, plain);
  assert.equal(boardSvg(latin, get, { runs: fontFinder()().line }).svg, plain);
  assert.ok(!/[\u202b\u202c]|xml:space|textLength/.test(plain));
});

test('the board by night: ink on a note or a photo is found the same way on a board of thousands', async () => {
  const { keeps, vivid } = await import('../src/shared/night');
  const { center, rot } = await import('../src/shared/geometry');
  const { linkLayout } = await import('../src/shared/link');
  // the rule as it was written first: from the ink down through everything under it, one by one
  type P = { x: number; y: number };
  const within = (p: P, e: El, h = e.h) => {
    const q = e.r ? rot(p, center(e), -e.r) : p;
    return q.x >= e.x && q.x <= e.x + e.w && q.y >= e.y && q.y <= e.y + h;
  };
  const bare = (e: El) =>
    e.t === 'draw' ||
    e.t === 'line' ||
    ((e.t === 'text' || e.t === 'shape') && (e.t === 'shape' ? e.color === 'none' : !e.color || e.color === 'none'));
  const slow = (e: El, order: El[], get: (i: string) => El | undefined) => {
    if (e.hid) return false;
    if (e.t === 'sticky') return vivid(e.color);
    if (!bare(e)) return false;
    const b = bounds(e, get),
      m = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    let i = order.indexOf(e);
    if (i < 0) i = order.length;
    while (i--) {
      const u = order[i];
      if (bare(u) || u.t === 'stamp' || !within(m, u)) continue;
      if (e.t === 'line' && !(within(b, u) && within({ x: b.x + b.w, y: b.y + b.h }, u))) continue;
      return (
        !u.hid &&
        (u.t === 'sticky'
          ? vivid(u.color)
          : u.t === 'image' || u.t === 'pdf' || (u.t === 'link' && within(m, u, linkLayout(u).pic)))
      );
    }
    return false;
  };
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)];
  for (const [n, span] of [
    [400, 3000],
    [3000, 40000],
  ]) {
    const l: El[] = [];
    for (let i = 0; i < n; i++) {
      const t = pick([
        'sticky',
        'sticky',
        'image',
        'shape',
        'text',
        'draw',
        'draw',
        'line',
        'line',
        'stamp',
        'frame',
        'link',
        'pdf',
      ] as const);
      const big = rnd() < 0.03;
      const x = Math.round(rnd() * span - span / 2),
        y = Math.round(rnd() * span - span / 2),
        w = Math.round(big ? span * (0.3 + rnd()) : 60 + rnd() * 500),
        h = Math.round(big ? span * (0.3 + rnd()) : 60 + rnd() * 400);
      l.push(
        normalize({
          id: 'k' + i,
          t,
          x,
          y,
          w,
          h,
          z: i,
          r: rnd() < 0.2 ? Math.round(rnd() * 360) : 0,
          hid: rnd() < 0.05 || undefined,
          color: pick([undefined, 'none', 'white', 'yellow', 'blue', '#101010', '#E05020']),
          ...(t === 'line'
            ? {
                from: { x, y },
                to: { x: x + Math.round(rnd() * 300 - 150), y: y + Math.round(rnd() * 300 - 150) },
                ls: pick(['straight', 'curve', 'elbow'] as const),
              }
            : {}),
          ...(t === 'draw' ? { pts: [5, 5, w / 2, h / 2, w - 5, h - 5] } : {}),
          ...(t === 'image' || t === 'pdf' ? { src: '/f/b/a.jpg' } : {}),
          ...(t === 'link' ? { url: 'https://example.org/' } : {}),
        } as El),
      );
    }
    const order = [...l].sort((a, b) => (a.t === 'frame' ? 0 : 1) - (b.t === 'frame' ? 0 : 1) || a.z - b.z);
    const get = (i: string) => l.find((e) => e.id === i);
    let kept = 0;
    for (const e of order) {
      const want = slow(e, order, get);
      assert.equal(keeps(e, order, get), want, `${e.t} ${e.id} of ${n}`);
      if (want && e.t !== 'sticky') kept++;
    }
    assert.ok(kept > n / 100, `some ink lies on something that keeps its colours (${kept})`);
    // something that is not on the board at all is treated as lying on top of everything
    const loose = normalize({ ...l[0], id: 'loose', t: 'draw', hid: undefined, pts: [0, 0, 10, 10] } as El);
    assert.equal(keeps(loose, order, get), slow(loose, order, get));
  }
  // thousands of lines do not take long: the old way looked through the whole board for every one of them
  const many: El[] = [];
  for (let i = 0; i < 4000; i++)
    many.push(
      normalize({
        id: 's' + i,
        t: 'sticky',
        x: (i % 80) * 200,
        y: Math.floor(i / 80) * 200,
        w: 160,
        h: 120,
        z: i,
      } as El),
      normalize({
        id: 'd' + i,
        t: 'draw',
        x: (i % 80) * 200 + 400,
        y: Math.floor(i / 80) * 200,
        w: 100,
        h: 100,
        z: 4000 + i,
        pts: [0, 0, 50, 50],
      } as El),
    );
  many.sort((a, b) => a.z - b.z);
  const t0 = performance.now();
  for (const e of many) keeps(e, many, () => undefined);
  const took = performance.now() - t0;
  assert.ok(took < 1500, `8000 elements took ${Math.round(took)} ms`);
});
test('Docker: the health check asks the port the program listens on', async () => {
  const { createServer } = await import('node:http');
  const line = readFileSync('Dockerfile', 'utf8')
    .split('\n')
    .find((l) => l.startsWith('HEALTHCHECK'))!;
  const cmd = JSON.parse(line.slice(line.indexOf('CMD') + 3)) as string[];
  assert.equal(cmd[0], 'node');
  // a made-up board on a port that is not the usual one
  const server = createServer((req, res) => res.writeHead(req.url === '/api/health' ? 200 : 404).end('{}'));
  await new Promise<void>((done) => server.listen(4510, '127.0.0.1', done));
  const { spawn } = await import('node:child_process');
  const ask = (PORT: string) =>
    new Promise<number | null>((done) =>
      spawn(process.execPath, cmd.slice(1), { env: { ...process.env, PORT }, timeout: 20000 }).on('exit', done),
    );
  try {
    assert.equal(await ask('4510'), 0, 'healthy where the program is');
    assert.equal(await ask('4511'), 1, 'and not where nothing answers');
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test('a .zip with boards is unpacked also where the browser cannot do it (F11)', async () => {
  const { inflate, unzip } = await import('../src/client/zip');
  const { deflateRawSync } = await import('node:zlib');
  const { ZipFile } = await import('../src/server/zip');
  const { randomBytes } = await import('node:crypto');
  const board = Buffer.from(
    JSON.stringify({
      title: 'Zażółć',
      els: Array.from({ length: 900 }, (_, i) => ({
        id: 'e' + i,
        t: 'sticky',
        x: i * 7,
        text: 'gęślą jaźń ' + (i % 13),
      })),
    }),
  );
  // every way the packer can write a block: stored, fixed codes, codes of its own, with and without repeats
  for (const level of [0, 1, 6, 9])
    for (const strategy of [0, 2, 3, 4])
      for (const d of [
        Buffer.alloc(0),
        Buffer.from('a'),
        board,
        randomBytes(70000),
        Buffer.concat([randomBytes(300), Buffer.alloc(100000, 7), randomBytes(5)]),
      ])
        assert.ok(
          Buffer.from(inflate(new Uint8Array(deflateRawSync(d, { level, strategy })), d.length)).equals(d),
          `level ${level}, strategy ${strategy}, ${d.length} bytes`,
        );
  const packed = new Uint8Array(deflateRawSync(board));
  assert.throws(() => inflate(packed.subarray(0, 200), board.length), /damaged/, 'cut short');
  assert.throws(() => inflate(packed, board.length - 1), /damaged/, 'longer than the file says');
  assert.throws(() => inflate(packed, board.length + 1), /damaged/, 'shorter than the file says');
  assert.throws(() => inflate(new Uint8Array([7, 0, 0]), 10), /damaged/, 'not packed data at all');
  // the whole way, as the list of boards reads a copy, with the browser's own unpacking switched off
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'kbz-')), 'kopia.zip'),
    z = new ZipFile(file);
  z.add('Zażółć.handyboard.json', board);
  z.add('pusty.txt', Buffer.alloc(0));
  z.end();
  const bytes = readFileSync(file),
    whole = () => unzip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
  const usual = await whole();
  const had = globalThis.DecompressionStream;
  (globalThis as any).DecompressionStream = function () {
    throw new TypeError('Unsupported compression format');
  };
  try {
    const own = await whole();
    assert.deepEqual(
      own.map((x) => [x.name, Buffer.from(x.data).toString()]),
      usual.map((x) => [x.name, Buffer.from(x.data).toString()]),
    );
    assert.equal(Buffer.from(own[0].data).toString(), board.toString());
    // a file damaged on the way is refused, not read as something else
    const bad = Buffer.from(bytes);
    bad[bad.indexOf(Buffer.from('.json')) + 40] ^= 0x55;
    await assert.rejects(unzip(bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.length) as ArrayBuffer));
  } finally {
    globalThis.DecompressionStream = had;
  }
});

test('borders of fields can be seen in every look: 3:1 against the field, the card and the page (F13)', async () => {
  const { paint, contrast, asHex } = await import('../src/client/look');
  const css = readFileSync('src/client/styles.css', 'utf8'),
    root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))),
    classic = (n: string) => asHex(new RegExp(`--${n}: (#[0-9a-f]{3,6});`).exec(root)![1])!;
  for (const on of ['field', 'card', 'paper'])
    assert.ok(
      contrast(classic('edge2'), classic(on)) >= 3,
      `classic, on ${on}: ${contrast(classic('edge2'), classic(on))}`,
    );
  const look = readFileSync('src/client/look.ts', 'utf8'),
    dark = (n: string) =>
      new RegExp(`\\n  ${n}: '(#[0-9a-f]{6})',`).exec(
        look.slice(look.indexOf('const DARK'), look.indexOf('const HEX')),
      )![1];
  for (const on of ['field', 'card', 'paper'])
    assert.ok(contrast(dark('edge2'), dark(on)) >= 3, `dark, on ${on}: ${contrast(dark('edge2'), dark(on))}`);
  // own colours: whatever card somebody picks
  for (let r = 0; r <= 255; r += 51)
    for (let g = 0; g <= 255; g += 51)
      for (let b = 0; b <= 255; b += 51) {
        const card = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''),
          v = paint({ mat: '#17463a', card, fill: '#0f6f68', ai: '#c24f05' });
        for (const on of ['field', 'card', 'paper'])
          assert.ok(contrast(v.edge2, v[on]) >= 3, `own ${card}, on ${on}: ${contrast(v.edge2, v[on])}`);
      }
  // the fields themselves take this colour, not the paler one of quiet buttons
  for (const sel of [
    '.fbar input',
    '.say',
    '.ask textarea',
    '.askf input',
    '.tpl-l > input',
    '.plan .st2 input',
    '.pp',
    '.nav input',
  ]) {
    const at = css.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, sel);
    assert.match(css.slice(at, css.indexOf('}', at)), /border: 1px solid var\(--edge2\);/, sel);
  }
  // the quiet counter on a button and a lit button of the assistant: text that reads (4.5:1)
  assert.ok(contrast('#ffffff', /\.ib sup\.calm \{\s*background: (#[0-9a-f]{6});\s*color: #fff;/.exec(css)![1]) >= 4.5);
  assert.ok(contrast(classic('pencil3'), classic('pencil2')) >= 4.5);
  assert.match(css, /\.ib\.pencil\.on \{\s*background: var\(--pencil2\);\s*color: var\(--pencil3\);/);
});

test('the search for a free place finds the same place as trying each one, and never takes long', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const a = { x: rnd(50) - 25, y: rnd(50) - 25, w: 200 + rnd(900), h: 200 + rnd(900) };
    const taken = Array.from({ length: rnd(40) }, () => ({
      x: rnd(1000),
      y: rnd(1000),
      w: 10 + rnd(300),
      h: 10 + rnd(300),
    }));
    const w = 20 + rnd(200),
      h = 20 + rnd(200);
    let want: { x: number; y: number } | null = null;
    for (let y = a.y; y + h <= a.y + a.h && !want; y += 20)
      for (let x = a.x; x + w <= a.x + a.w && !want; x += 20)
        if (!taken.some((b) => meet(b, { x, y, w, h }, 14))) want = { x, y };
    assert.deepEqual(gridSpot(w, h, taken, a, 20, 14), want);
  }
  // a million wide, full of things, with gaps too narrow for anything
  const full = Array.from({ length: 10000 }, (_, i) => ({
    x: (i % 100) * 10000,
    y: Math.floor(i / 100) * 10000,
    w: 9900,
    h: 9900,
  }));
  const t = Date.now();
  for (let i = 0; i < 50; i++) assert.equal(gridSpot(180, 180, full, { x: 0, y: 0, w: 1e6, h: 1e6 }, 20, 14), null);
  assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
});
test('looking things up by place gives the same pairs and the same things at a point as looking at everything', () => {
  let seed = 7;
  const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 150; k++) {
    const W = 200 + r(6000),
      l = Array.from({ length: 1 + r(120) }, () => {
        const big = r(5) ? 300 : 3000;
        return { x: r(W) - W / 2, y: r(W) - W / 2, w: 10 + r(big), h: 10 + r(big) };
      }),
      f = finder(l),
      p = { x: r(W) - W / 2, y: r(W) - W / 2 },
      at = new Set(f.at(p)),
      met = new Set<string>();
    f.pairs(30, (i, j) => met.add([Math.min(i, j), Math.max(i, j)].join()));
    l.forEach((b, i) => {
      if (inside(p, b)) assert.ok(at.has(i), 'a box at this point is missing');
      for (let j = i + 1; j < l.length; j++)
        if (overlaps(b, l[j], 30)) assert.ok(met.has([i, j].join()), 'a pair is missing');
    });
  }
  assert.deepEqual(finder([]).at({ x: 0, y: 0 }), []);
});
test('a request refused by a full way in is asked again, later each time and not by everybody at once; a refusal of our own server is passed on', async () => {
  const { patient, pause } = await import('../src/client/patient');
  assert.deepEqual(
    [0, 1, 2, 3, 9].map((n) => pause(n, null, 0.5)),
    [500, 1000, 2000, 4000, 8000],
  );
  assert.equal(pause(0, '5', 0.5), 5500, 'what the answer asks for is kept');
  assert.equal(pause(0, '9999', 0.5), 30500, 'within reason');
  assert.equal(pause(0, 'Wed, 21 Oct 2026 07:28:00 GMT', 0.5), 500);
  assert.ok(pause(3, null, 0) * 2 < pause(3, null, 1), 'people who were refused together come back apart');
  const was = globalThis.fetch,
    slow = globalThis.setTimeout;
  let asked = 0,
    answers: Response[] = [];
  globalThis.fetch = (async () => (asked++, answers.shift() ?? new Response('{}', { status: 200 }))) as typeof fetch;
  globalThis.setTimeout = ((f: () => void) => slow(f, 0)) as typeof setTimeout;
  try {
    answers = [new Response('error code: 429', { status: 429 }), new Response('', { status: 429 })];
    assert.equal((await patient('/x')).status, 200);
    assert.equal(asked, 3);
    asked = 0;
    answers = [Response.json({ error: 'slow_down' }, { status: 429 })];
    assert.equal((await patient('/x')).status, 429);
    assert.equal(asked, 1, 'our own "too often" is not asked again');
    asked = 0;
    answers = Array.from({ length: 50 }, () => new Response('', { status: 429 }));
    assert.equal((await patient('/x')).status, 429);
    assert.equal(asked, 8, 'and not for ever');
    asked = 0;
    answers = [new Response('', { status: 502 })];
    assert.equal((await patient('/x')).status, 502);
    assert.equal(asked, 1, 'what may have reached the board is not sent twice');
  } finally {
    globalThis.fetch = was;
    globalThis.setTimeout = slow;
  }
});
