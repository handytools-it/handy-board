// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import dagre from '@dagrejs/dagre';
import { type El, type Op, type ShapeKind, newId } from './types';
import { type Box, type Get, bounds, center, inside, overlaps, route, union } from './geometry';
import { fit, textW } from './text';
import { cardLayout, normalize } from './draw';

/** Elements whose centre lies in the frame. Geometry is the only source of truth for membership. */
export function inFrame(f: El, els: Iterable<El>, get: Get): El[] {
  const r: El[] = [];
  for (const e of els)
    if (e.id !== f.id && inside(center(bounds(e, get)), f)) {
      if (e.t === 'frame' && e.w * e.h >= f.w * f.h) continue;
      r.push(e);
    }
  return r;
}
/** What lies on a table and belongs to it: everything above it whose centre is inside. It moves, copies and hides with the table, like the contents of a frame. */
export function laidOn(t: El, els: Iterable<El>, get: Get): El[] {
  const r: El[] = [];
  for (const e of els) {
    if (e.id === t.id || e.t === 'frame' || e.z < t.z) continue;
    const b = bounds(e, get);
    if (inside(center(b), t) && (e.t === 'line' || b.w * b.h <= t.w * t.h)) r.push(e);
  }
  return r;
}
/** What a covered element looks like to people who may not see its content: a place on the board and nothing more. */
export const coverOf = (e: El): El => ({
  id: e.id,
  t: 'shape',
  x: e.x,
  y: e.y,
  w: e.w,
  h: e.h,
  r: e.r,
  z: e.z,
  hid: true,
});
/** A covered frame or table hides what lies on it; a covered note hides only itself. So covering one of these is more than covering an element. */
export const WALL: ReadonlySet<string> = new Set(['frame', 'table']);
/** What only somebody who leads the board moves, changes or deletes: a covered frame or table (made smaller or moved, it would show what lies on it) and what is under the lock of the owner. Its place in the order of slides is free. The browser, the server and the tools of agents all ask here. */
export const held = (e: Pick<El, 't' | 'hid' | 'lock'> | undefined) =>
  !!e && (e.lock === 'owner' || (!!e.hid && WALL.has(e.t)));
/** What lies on covered frames and tables. Until somebody who leads takes the cover off, all of it is as if locked for everybody else, on top of locks set by hand, which stay afterwards. A line that is tied to something outside is not of this group: it may only pass over the cover. */
export function underCover(els: Iterable<El>, get: Get): Set<string> {
  const all = [...els],
    s = new Set<string>();
  for (const w of all)
    if (w.hid && WALL.has(w.t)) (w.t === 'frame' ? inFrame : laidOn)(w, all, get).forEach((k) => s.add(k.id));
  if (s.size)
    for (const e of all)
      if (e.t === 'line' && s.has(e.id) && [e.from?.id, e.to?.id].some((i) => i && !s.has(i))) s.delete(e.id);
  return s;
}
/** Everything that is out of sight: what lies in covered frames and on covered tables, and lines that touch it. The covered frames and covered elements themselves stay in place as a plate. */
export function hiddenIds(els: Iterable<El>, get: Get): Set<string> {
  const all = [...els];
  const s = new Set<string>();
  for (const e of all)
    if (e.hid) {
      if (e.t === 'frame') inFrame(e, all, get).forEach((k) => s.add(k.id));
      else if (e.t === 'table') laidOn(e, all, get).forEach((k) => s.add(k.id));
      else if (e.t === 'line') s.add(e.id);
    }
  if (s.size)
    for (const e of all)
      if (e.t === 'line' && ((e.from?.id && s.has(e.from.id)) || (e.to?.id && s.has(e.to.id)))) s.add(e.id);
  return s;
}
/** Slides in order: the chosen one if somebody arranged them, otherwise as they are read on the board. */
export function slideOrder(frames: El[]): El[] {
  const auto = [...frames].sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.h, b.h) / 2 ? a.y - b.y : a.x - b.x));
  const pos = new Map(auto.map((f, i) => [f.id, i]));
  return auto.sort((a, b) => (a.ord ?? 1e6 + pos.get(a.id)!) - (b.ord ?? 1e6 + pos.get(b.id)!));
}
export function readingOrder(els: El[]): El[] {
  const s = [...els].sort((a, b) => a.y - b.y);
  const rows: El[][] = [];
  for (const e of s) {
    const row = rows.find(
      (r) => Math.abs(r[0].y + r[0].h / 2 - (e.y + e.h / 2)) < Math.max(20, Math.min(r[0].h, e.h) * 0.5),
    );
    if (row) row.push(e);
    else rows.push([e]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
/** First free spot for a w×h box: in the frame if given, otherwise next to existing content. */
export function freeSpot(w: number, h: number, els: El[], get: Get, area?: Box): { x: number; y: number } {
  const taken = els.filter((e) => e.t !== 'frame' && e.t !== 'line').map((e) => bounds(e, get));
  if (area) {
    const step = 20;
    for (let y = area.y + 30; y + h <= area.y + area.h - 10; y += step)
      for (let x = area.x + 24; x + w <= area.x + area.w - 10; x += step)
        if (!taken.some((b) => overlaps(b, { x, y, w, h }, 14))) return { x, y };
    const low = taken.filter((b) => overlaps(b, area)).reduce((m, b) => Math.max(m, b.y + b.h), area.y + 10);
    return { x: area.x + 24, y: low + 20 };
  }
  const u = union(els.filter((e) => e.t !== 'line').map((e) => bounds(e, get)));
  return u
    ? { x: Math.round(u.x + u.w + 80), y: Math.round(u.y + (els.some((e) => e.t === 'frame') ? 0 : 0)) }
    : { x: 0, y: 0 };
}

export function arrange(
  items: El[],
  mode: 'grid' | 'row' | 'column',
  gap = 20,
  cols?: number,
  at?: { x: number; y: number },
  asGiven = false,
): Op[] {
  if (!items.length) return [];
  const o = asGiven ? items : readingOrder(items);
  const u = union(items)!;
  const x0 = at?.x ?? u.x,
    y0 = at?.y ?? u.y;
  const n =
    mode === 'row' ? o.length : mode === 'column' ? 1 : (cols ?? Math.max(1, Math.ceil(Math.sqrt(o.length * 1.3))));
  const cw: number[] = [];
  const rh: number[] = [];
  o.forEach((e, i) => {
    const c = i % n,
      r = Math.floor(i / n);
    cw[c] = Math.max(cw[c] ?? 0, e.w);
    rh[r] = Math.max(rh[r] ?? 0, e.h);
  });
  return o.map((e, i) => {
    const c = i % n,
      r = Math.floor(i / n);
    return {
      op: 'update',
      id: e.id,
      patch: {
        x: Math.round(x0 + cw.slice(0, c).reduce((a, b) => a + b + gap, 0)),
        y: Math.round(y0 + rh.slice(0, r).reduce((a, b) => a + b + gap, 0)),
      },
    };
  });
}

/** Moves items into new titled frames, side by side. */
export function cluster(
  groups: { title: string; ids: string[]; color?: string }[],
  els: Map<string, El>,
  get: Get,
): Op[] {
  const ops: Op[] = [];
  const all = groups.flatMap((g) => g.ids.map((i) => els.get(i)).filter(Boolean) as El[]);
  const src = union(all.map((e) => bounds(e, get)));
  if (!src) return [];
  const rest = [...els.values()].filter((e) => !all.includes(e));
  const built = groups.map((g) => {
    const items = g.ids.map((i) => els.get(i)).filter((e): e is El => !!e && e.t !== 'line' && e.t !== 'frame');
    const o = arrange(items, 'grid', 16, Math.max(1, Math.min(3, Math.ceil(Math.sqrt(items.length)))), {
      x: 0,
      y: 0,
    }) as Extract<Op, { op: 'update' }>[];
    const b = union(o.map((p) => ({ x: p.patch.x!, y: p.patch.y!, w: els.get(p.id)!.w, h: els.get(p.id)!.h }))) ?? {
      x: 0,
      y: 0,
      w: 200,
      h: 160,
    };
    return { g, o, w: Math.max(260, b.w + 48), h: b.h + 48 };
  });
  const total = built.reduce((a, b) => a + b.w + 40, 0);
  const maxRow = Math.max(1400, Math.sqrt(total * Math.max(...built.map((b) => b.h))) * 1.5);
  const place = (ox: number, oy: number) => {
    let x = ox,
      y = oy,
      rowH = 0;
    return built.map((b) => {
      if (x > ox && x + b.w > ox + maxRow) {
        x = ox;
        y += rowH + 70;
        rowH = 0;
      }
      const p = { x, y };
      x += b.w + 40;
      rowH = Math.max(rowH, b.h);
      return p;
    });
  };
  // stay where the notes were if that spot is clear, otherwise move next to the board's content
  let pos = place(Math.round(src.x), Math.round(src.y));
  const clash = pos.some((p, i) =>
    rest.some((e) => e.t !== 'line' && overlaps(bounds(e, get), { ...p, w: built[i].w, h: built[i].h }, 10)),
  );
  if (clash) {
    const u = union([...els.values()].filter((e) => e.t !== 'line').map((e) => bounds(e, get)))!;
    pos = place(Math.round(u.x + u.w + 100), Math.round(u.y));
  }
  built.forEach((b, i) => {
    ops.push({
      op: 'add',
      el: {
        id: newId(),
        t: 'frame',
        x: pos[i].x,
        y: pos[i].y,
        w: b.w,
        h: b.h,
        z: 0,
        text: b.g.title,
        color: b.g.color ?? 'white',
      },
    });
    for (const p of b.o)
      ops.push({ op: 'update', id: p.id, patch: { x: p.patch.x! + pos[i].x + 24, y: p.patch.y! + pos[i].y + 24 } });
  });
  return ops;
}

export interface GNode {
  id: string;
  text: string;
  kind?: ShapeKind | 'sticky' | 'card';
  color?: string;
  group?: string;
}
export interface GEdge {
  from: string;
  to: string;
  text?: string;
  dash?: boolean;
  arrow?: boolean;
}
export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
  dir?: 'TB' | 'LR' | 'BT' | 'RL';
  groups?: { id: string; title: string }[];
  mind?: boolean;
}

export function layoutGraph(g: Graph, at = { x: 0, y: 0 }, z = 1): { els: El[]; ids: Record<string, string> } {
  const G = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  G.setGraph({ rankdir: g.dir ?? 'TB', nodesep: g.mind ? 18 : 44, ranksep: g.mind ? 70 : 64, marginx: 0, marginy: 0 });
  G.setDefaultEdgeLabel(() => ({}));
  const groups = (g.groups ?? []).filter((x) => g.nodes.some((n) => n.group === x.id));
  groups.forEach((x) => G.setNode('grp:' + x.id, {}));
  const size: Record<string, { w: number; h: number }> = {};
  for (const n of g.nodes) {
    const k = n.kind ?? 'round';
    let w: number, h: number;
    if (k === 'sticky') w = h = 150;
    else if (k === 'card') {
      w = 240;
      h = cardLayout({ t: 'card', w, h: 0, text: n.text } as El).h;
    } else {
      const tw = textW(n.text, 16);
      w = Math.max(110, Math.min(240, tw + 44));
      let lines = Math.max(n.text.split('\n').length, Math.ceil(tw / (w - 36)));
      h = Math.max(g.mind ? 44 : 60, lines * 20 + 30);
      if (k === 'diamond') {
        w = Math.max(150, w * 1.35);
        h = Math.max(100, h * 1.6);
      }
      if (k === 'ellipse') {
        w *= 1.15;
        h *= 1.25;
      }
      if (k === 'cylinder') h += 26;
    }
    size[n.id] = { w: Math.round(w), h: Math.round(h) };
    G.setNode(n.id, { width: w, height: h });
    if (n.group && groups.some((x) => x.id === n.group)) G.setParent(n.id, 'grp:' + n.group);
  }
  const known = new Set(g.nodes.map((n) => n.id));
  const edges = g.edges.filter((e) => known.has(e.from) && known.has(e.to));
  edges.forEach((e, i) =>
    G.setEdge(e.from, e.to, e.text ? { width: textW(e.text, 14) + 12, height: 20, labelpos: 'c' } : {}, 'e' + i),
  );
  dagre.layout(G);
  const ids: Record<string, string> = {};
  const els: El[] = [];
  for (const x of groups) {
    const n = G.node('grp:' + x.id) as any;
    els.push({
      id: newId(),
      t: 'frame',
      z: 0,
      x: Math.round(at.x + n.x - n.width / 2 - 14),
      y: Math.round(at.y + n.y - n.height / 2 - 14),
      w: Math.round(n.width + 28),
      h: Math.round(n.height + 28),
      text: x.title,
      color: 'white',
    });
  }
  for (const n of g.nodes) {
    const p = G.node(n.id) as any,
      s = size[n.id];
    const id = (ids[n.id] = newId());
    const k = n.kind ?? 'round';
    const base = {
      id,
      x: Math.round(at.x + p.x - s.w / 2),
      y: Math.round(at.y + p.y - s.h / 2),
      w: s.w,
      h: s.h,
      z: z++,
      text: n.text,
    };
    els.push(
      k === 'sticky'
        ? { ...base, t: 'sticky', color: n.color ?? 'yellow' }
        : k === 'card'
          ? { ...base, t: 'card', color: n.color ?? 'white' }
          : { ...base, t: 'shape', kind: k, color: n.color ?? 'white', stroke: 'ink', sw: 2 },
    );
  }
  for (const e of edges)
    els.push({
      id: newId(),
      t: 'line',
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      z: z++,
      from: { id: ids[e.from] },
      to: { id: ids[e.to] },
      ls: g.mind ? 'curve' : 'elbow',
      stroke: g.mind ? 'gray' : 'ink',
      sw: 2,
      a0: 'none',
      a1: e.arrow === false || g.mind ? 'none' : 'triangle',
      dash: e.dash ? 'dashed' : undefined,
      text: e.text,
    });
  // lines that would run through another box leave from the side instead
  if (!g.mind) {
    const m = new Map(els.map((e) => [e.id, e]));
    const boxes = els.filter((e) => e.t !== 'line' && e.t !== 'frame');
    const G2: Get = (i) => m.get(i);
    const hits = (l: El) => {
      const P = route(l, G2).pts;
      let n = 0;
      for (const b of boxes) {
        if (b.id === l.from!.id || b.id === l.to!.id) continue;
        for (let i = 1; i < P.length; i++) {
          const x = Math.min(P[i - 1].x, P[i].x),
            y = Math.min(P[i - 1].y, P[i].y);
          if (overlaps({ x, y, w: Math.abs(P[i].x - P[i - 1].x), h: Math.abs(P[i].y - P[i - 1].y) }, b, 4)) {
            n++;
            break;
          }
        }
      }
      return n;
    };
    const alt: [any, any][] = [
      ['right', 'right'],
      ['left', 'left'],
      ['right', 'top'],
      ['left', 'top'],
      ['bottom', 'right'],
      ['bottom', 'left'],
      ['top', 'top'],
      ['bottom', 'bottom'],
    ];
    els.forEach((l, i) => {
      if (l.t !== 'line') return;
      let best = l,
        bh = hits(l);
      for (const [a, b] of alt) {
        if (!bh) break;
        const c = { ...l, from: { ...l.from, side: a }, to: { ...l.to, side: b } };
        const h = hits(c);
        if (h < bh) {
          bh = h;
          best = c;
        }
      }
      els[i] = best;
    });
  }
  return { els, ids };
}

const MIND = ['green', 'blue', 'orange', 'pink', 'violet', 'teal', 'lime', 'coral'];
export interface Tree {
  text: string;
  children?: Tree[];
}
export function mindGraph(t: Tree): Graph {
  const g: Graph = { nodes: [], edges: [], dir: 'LR', mind: true };
  let i = 0;
  const walk = (n: Tree, parent: string | null, depth: number, color: string) => {
    const id = 'm' + i++;
    g.nodes.push({ id, text: n.text, kind: depth === 0 ? 'pill' : 'round', color });
    if (parent) g.edges.push({ from: parent, to: id, arrow: false });
    n.children?.forEach((c, k) => walk(c, id, depth + 1, depth === 0 ? MIND[k % MIND.length] : color));
  };
  walk(t, null, 0, 'yellow');
  return g;
}
export function outlineToTree(src: string): Tree | null {
  const root: Tree = { text: '', children: [] };
  const stack: { d: number; n: Tree }[] = [{ d: -1, n: root }];
  for (const raw of src.split('\n')) {
    if (!raw.trim()) continue;
    const d = raw.match(/^\s*/)![0].replace(/\t/g, '  ').length;
    const text = raw
      .trim()
      .replace(/^([-*•]|\d+[.)])\s+/, '')
      .replace(/^\w*\(\((.*)\)\)$/, '$1')
      .replace(/^\w*[[({]+(.*?)[\])}]+$/, '$1')
      .replace(/^"|"$/g, '');
    while (stack.length > 1 && stack[stack.length - 1].d >= d) stack.pop();
    const n: Tree = { text, children: [] };
    stack[stack.length - 1].n.children!.push(n);
    stack.push({ d, n });
  }
  const c = root.children!;
  return !c.length ? null : c.length === 1 ? c[0] : { text: '…', children: c };
}

const SH: [RegExp, ShapeKind][] = [
  [/^\(\(\((.*)\)\)\)$/s, 'ellipse'],
  [/^\(\((.*)\)\)$/s, 'ellipse'],
  [/^\(\[(.*)\]\)$/s, 'pill'],
  [/^\[\((.*)\)\]$/s, 'cylinder'],
  [/^\[\[(.*)\]\]$/s, 'rect'],
  [/^\{\{(.*)\}\}$/s, 'hexagon'],
  [/^\[\/(.*)[/\\]\]$/s, 'parallelogram'],
  [/^\[\\(.*)[/\\]\]$/s, 'parallelogram'],
  [/^\{(.*)\}$/s, 'diamond'],
  [/^\((.*)\)$/s, 'round'],
  [/^\[(.*)\]$/s, 'rect'],
  [/^>(.*)\]$/s, 'arrow'],
];
/** Reads the everyday part of Mermaid: flowchart/graph and mindmap. Returns null for anything else. */
export function parseMermaid(src: string): Graph | null {
  const text = src
    .replace(/^```\w*\s*|```\s*$/gm, '')
    .replace(/%%.*$/gm, '')
    .trim();
  const lines = text.split('\n');
  if (lines.some((l) => l.length > 3000)) return null; // no real line is this long, and the pattern below gets slow on one
  const head = lines[0]?.trim() ?? '';
  if (/^mindmap\b/.test(head)) {
    const t = outlineToTree(lines.slice(1).join('\n'));
    return t && mindGraph(t);
  }
  const m = head.match(/^(?:flowchart|graph)(?:\s+(TB|TD|LR|RL|BT))?\s*;?(.*)$/);
  if (!m) return null;
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];
  const groups: { id: string; title: string }[] = [];
  const gs: string[] = [];
  const unq = (s: string) =>
    s
      .trim()
      .replace(/^"(.*)"$/s, '$1')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/#quot;/g, '"');
  const node = (s: string): string[] =>
    s
      .split(/\s+&\s+/)
      .map((part) => {
        const p = part.trim().replace(/:::\w+$/, '');
        const k = p.match(/^([\p{L}\p{N}_.-]+?)\s*((?:\(|\[|\{|>).*)?$/su);
        if (!k) return '';
        const id = k[1];
        let n = nodes.get(id);
        if (!n) {
          n = { id, text: id, kind: 'rect' };
          nodes.set(id, n);
        }
        if (k[2])
          for (const [re, kind] of SH) {
            const q = k[2].match(re);
            if (q) {
              n.text = unq(q[1]);
              n.kind = kind;
              break;
            }
          }
        if (gs.length && !n.group) n.group = gs[gs.length - 1];
        return id;
      })
      .filter(Boolean);
  for (let line of [m[2], ...lines.slice(1)].flatMap((l) => l.split(';'))) {
    line = line.trim();
    if (!line || /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) continue;
    const sg = line.match(/^subgraph\s+(.+)$/);
    if (sg) {
      const q = sg[1].match(/^(\S+?)\s*\[(.*)\]$/);
      const id = q ? q[1] : unq(sg[1]);
      groups.push({ id, title: q ? unq(q[2]) : id });
      gs.push(id);
      continue;
    }
    if (line === 'end') {
      gs.pop();
      continue;
    }
    // hide bracketed text so arrows inside labels are not mistaken for edges
    const keep: string[] = [];
    const hidden = line.replace(/"[^"]*"/g, (s) => `\u0001${keep.push(s) - 1}\u0002`);
    const show = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]);
    const re =
      /\s*(<?(?:--+|==+|-\.+-?)(?:[ox>])?)(?:\s*\|([^|]*)\||(?<=--|==|-\.)\s+([^|>=-][^|]*?)\s+(--+[ox>]?|==+[ox>]?|\.+-[ox>]?))?\s*/g;
    let prev: string[] | null = null,
      last = 0,
      pend: { t?: string; op: string } | null = null;
    let q: RegExpExecArray | null;
    const flush = (seg: string) => {
      const ids = node(show(seg));
      if (prev && pend)
        for (const a of prev)
          for (const b of ids)
            edges.push({
              from: a,
              to: b,
              text: pend.t ? unq(show(pend.t)) : undefined,
              dash: pend.op.includes('.'),
              arrow: />|x$|o$/.test(pend.op),
            });
      prev = ids;
    };
    while ((q = re.exec(hidden))) {
      if (!q[0].trim()) {
        re.lastIndex++;
        continue;
      }
      flush(hidden.slice(last, q.index));
      pend = { t: q[2] ?? q[3], op: q[1] + (q[4] ?? '') };
      last = re.lastIndex;
    }
    flush(hidden.slice(last));
  }
  if (!nodes.size) return null;
  return { nodes: [...nodes.values()], edges, groups, dir: (m[1] === 'TD' ? 'TB' : (m[1] as any)) ?? 'TB' };
}
export { fit, normalize };
