// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { El } from '../shared/types';
import type { Get } from '../shared/geometry';
import { inFrame } from '../shared/layout';
import { countRx } from '../shared/outline';
import { dataOf } from '../shared/custom';
import { kindOf } from '../shared/ask';
import { revs, since } from './journal';
import type { Room } from './rooms';

/** Elements as the HTTP API and webhooks show them: the same names as in `add_elements`, so what was read can be sent back. */
const NAMES: Record<string, string> = {
  w: 'width',
  h: 'height',
  tc: 'text_color',
  fs: 'font_size',
  kind: 'shape',
  desc: 'description',
  who: 'assignee',
  rh: 'row_heights',
  rx: 'reactions',
  cw: 'column_widths',
  href: 'link',
  ls: 'line',
  dash: 'dashed',
  a0: 'arrow',
  a1: 'arrow',
  way: 'points',
  ext: 'key',
  ct: 'element',
  by: 'created_by',
  lock: 'locked',
  hid: 'covered',
  act: 'button',
  t: 'type',
  ask: 'kind',
  opts: 'options',
  ends: 'labels',
  st: 'state',
  n: 'answers',
  res: 'result',
  right: 'right',
};
const SAME = ['x', 'y', 'text', 'color', 'stroke', 'bold', 'align', 'tags', 'due', 'status', 'cells', 'from', 'to'];
/** Name of a field for the outside, or null for what only the app itself needs. */
export const outName = (k: string): string | null =>
  k.startsWith('d.') ? 'data.' + k.slice(2) : (NAMES[k] ?? (SAME.includes(k) ? k : null));
export type Out = Record<string, unknown> & { id: string; type: string };
export function out(e: El, o: { rev?: number; frame?: string; busy?: string; priv?: boolean } = {}): Out {
  const r: Out = {
    id: e.id,
    type: e.t === 'line' && !e.loose ? 'connector' : e.t === 'draw' ? 'drawing' : e.t === 'ask' ? 'question' : e.t,
    x: Math.round(e.x),
    y: Math.round(e.y),
    width: Math.round(e.w),
    height: Math.round(e.h),
  };
  const set = (k: string, v: unknown) => {
    if (v !== undefined && v !== '') r[k] = v;
  };
  for (const k of SAME) if (k !== 'x' && k !== 'y' && k !== 'from' && k !== 'to') set(k, (e as any)[k]);
  for (const k of ['tc', 'fs', 'kind', 'desc', 'who', 'rh', 'cw', 'href', 'ct', 'by'] as const) set(NAMES[k], e[k]);
  if (e.t === 'ask') {
    r.kind = kindOf(e);
    if (e.opts?.length) r.options = e.opts;
    if (e.ends?.some(Boolean)) r.labels = e.ends;
    r.state = e.st === 'on' ? 'open' : e.st === 'done' ? 'done' : 'draft';
    if (e.st) r.answers = e.n ?? 0;
    if (e.st === 'done') {
      r.result = e.res ?? [];
      if (e.right?.length) r.right = e.right;
    }
  }
  if (e.t === 'line') {
    const end = (p: El['from']) => (p?.id ? p.id : { x: Math.round(p?.x ?? 0), y: Math.round(p?.y ?? 0) });
    r.from = end(e.from);
    r.to = end(e.to);
    set('line', e.ls);
    r.arrow = e.a0 && e.a0 !== 'none' ? 'both' : e.a1 === 'none' ? 'none' : 'end';
    if (e.way) r.points = e.way.flatMap((v, i) => (i % 2 ? [] : [[Math.round(v), Math.round(e.way![i + 1])]]));
  }
  if (e.dash) r.dashed = e.dash !== 'solid';
  if (e.t === 'custom') r.data = dataOf(e);
  if (e.ext) {
    r.source = e.ext.s;
    r.key = e.ext.k;
  }
  if (e.act) r.button = e.act;
  if (e.lock) r.locked = true;
  if (e.hid) r.covered = true;
  if (e.rx) r.reactions = countRx(e.rx);
  if (o.priv) r.private = true;
  if (o.frame) r.frame = o.frame;
  if (o.busy) r.typing = o.busy;
  r.rev = o.rev ?? 0;
  return r;
}
/** Everything needed to show elements of one board: what the caller may see, in which frame it lies, its last change, who is typing in it. */
export function shower(r: Room, edit: boolean) {
  r.journal.flush();
  const { els, get, meta } = r.view(edit);
  const rev = revs(r.id),
    busy = r.typing();
  const home = new Map<string, string>();
  const G: Get = get;
  for (const f of [...els.values()].filter((e) => e.t === 'frame').sort((a, b) => b.w * b.h - a.w * a.h))
    for (const e of inFrame(f, els.values(), G)) home.set(e.id, f.id); // the smallest frame wins
  const pv = meta.priv?.id;
  return {
    els,
    get,
    meta,
    rev,
    busy,
    show: (e: El) =>
      out(e, { rev: rev.get(e.id), frame: home.get(e.id), busy: busy.get(e.id), priv: !!pv && e.pv === pv }),
  };
}
/** Changes after a cursor, with the present content of every changed element. */
export function feed(r: Room, edit: boolean, from: number, limit: number) {
  const s = shower(r, edit);
  const f = since(r.id, from, limit);
  const pv = s.meta.priv?.id;
  const changes = f.changes.flatMap((c) => {
    const e = s.els.get(c.id);
    if (c.kind !== 'deleted' && !e) return [];
    const secret = !!pv && e?.pv === pv;
    const fields = [...new Set(c.fields.flatMap((k) => outName(k) ?? []))];
    if (c.kind === 'updated' && !fields.length) return [];
    return [
      {
        id: c.id,
        change: c.kind,
        ...(c.kind === 'updated' ? { fields } : {}),
        by: secret ? null : c.by,
        via: c.via,
        at: new Date(c.at).toISOString(),
        ...(e && c.kind !== 'deleted' ? { element: s.show(e) } : {}),
      },
    ];
  });
  return { cursor: f.cursor, more: f.more, reset: f.reset, changes };
}
