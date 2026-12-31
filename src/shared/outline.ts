// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Rx, El, Meta, Thread } from './types';
import { bounds, type Get } from './geometry';
import { inFrame, readingOrder } from './layout';
import { places, together } from './place';
import { docPlain, docTitle } from './doc';
import { videoOf } from './link';
import { customOf, inWords, say } from './custom';
import { askAverage, kindOf } from './ask';

const one = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();
/** A board in the order people read it: frame by frame (nested ones right after their parent), then what lies outside. */
export function sections(all: El[], get: Get): { frame: El | null; depth: number; items: El[] }[] {
  const frames = readingOrder(all.filter((e) => e.t === 'frame')),
    out: ReturnType<typeof sections> = [];
  const parent = new Map<string, string>(); // smallest frame wins
  for (const f of [...frames].sort((a, b) => b.w * b.h - a.w * a.h))
    for (const e of inFrame(f, all, get)) parent.set(e.id, f.id);
  const kids = new Map<string, El[]>();
  for (const e of all) {
    if (e.t === 'line') continue;
    const p = parent.get(e.id) ?? '';
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p)!.push(e);
  }
  const walk = (f: El, depth: number) => {
    const l = readingOrder(kids.get(f.id) ?? []);
    out.push({ frame: f, depth, items: l.filter((e) => e.t !== 'frame') });
    for (const s of l) if (s.t === 'frame') walk(s, depth + 1);
  };
  frames.filter((f) => !parent.has(f.id)).forEach((f) => walk(f, 0));
  const loose = readingOrder((kids.get('') ?? []).filter((e) => e.t !== 'frame'));
  if (loose.length) out.push({ frame: null, depth: 0, items: loose });
  return out;
}
/** Reactions on a note as numbers: `{ "👍": 3 }`. */
export function countRx(l: Rx[]): Record<string, number> {
  const r: Record<string, number> = {};
  for (const x of l) r[x.e] = (r[x.e] ?? 0) + 1;
  return r;
}
/** Compact text form of a board. Built for language models: short ids, reading order, frames as sections. */
export function outline(
  meta: Meta,
  els: Map<string, El>,
  get: Get,
  o: { ids?: boolean; geo?: boolean; threads?: Thread[]; only?: Set<string>; hidden?: Set<string> } = {},
): string {
  const all = [...els.values()].filter((e) => !o.only || o.only.has(e.id));
  const ids = o.ids !== false;
  const tag = (e: El) =>
    (o.hidden?.has(e.id) || e.hid ? ' [hidden from participants]' : '') +
    (ids ? ` {${e.id}}` : '') +
    (o.geo ? ` @${Math.round(e.x)},${Math.round(e.y)} ${Math.round(e.w)}x${Math.round(e.h)}` : '');
  const votes = meta.vote?.results ?? {};
  const line = (e: El): string => {
    const v = votes[e.id] ? ` [${votes[e.id]} votes]` : '';
    const T = one(e.text);
    switch (e.t) {
      case 'sticky':
        return `- (${e.color ?? 'yellow'} sticky) ${T || '(empty)'}${v}${
          e.rx
            ? ` [reactions ${Object.entries(countRx(e.rx))
                .map(([k, n]) => `${k} ${n}`)
                .join(', ')}]`
            : ''
        }${e.by ? ` by ${e.by}` : ''}${tag(e)}`;
      case 'shape':
        return `- [${e.kind ?? 'round'}] ${T || '(no text)'}${v}${tag(e)}`;
      case 'text':
        return `- ${(e.fs ?? 24) >= 32 ? 'heading' : 'text'}: ${T}${tag(e)}`;
      case 'card':
        return `- card: ${T}${e.status ? ` (${e.status})` : ''}${e.who ? ` @${e.who}` : ''}${e.due ? ` due ${e.due}` : ''}${e.ext ? ` [${e.ext.s} ${e.ext.k}]` : ''}${e.tags?.length ? ` #${e.tags.join(' #')}` : ''}${e.desc ? `: ${one(e.desc)}` : ''}${v}${tag(e)}`;
      case 'link':
        return `- ${videoOf(e.href) ? 'film' : 'link'}${T ? ` "${T}"` : ''}: ${e.href ?? ''}${tag(e)}`;
      case 'doc':
        return `- document "${one(docTitle(e.text ?? '')) || 'untitled'}"${tag(e)}:\n${docPlain(e.text ?? '')
          .split('\n')
          .filter((l) => l.trim())
          .slice(0, 80)
          .map((l) => '    ' + l.trimEnd().slice(0, 300))
          .join('\n')}`;
      case 'custom':
        return `- ${one(say(customOf(e.ct)?.name)) || 'element'} (${e.ct}): ${T}${e.ext ? ` [${e.ext.s} ${e.ext.k}]` : ''}${inWords(e) ? `${T ? '; ' : ''}${one(inWords(e))}` : ''}${v}${tag(e)}`;
      case 'table':
        return `- table${tag(e)}:\n${(e.cells ?? []).map((r) => '  | ' + r.map(one).join(' | ') + ' |').join('\n')}`;
      case 'image':
        return `- image${T ? `: ${T}` : ''}${ids ? ' (to see it: view_board with element)' : ''}${tag(e)}`;
      case 'pdf':
        return `- PDF "${T || 'document'}", page ${e.page} of ${e.pages}${ids ? ' (text: read_document)' : ''}${tag(e)}`;
      case 'draw':
        return `- freehand drawing${tag(e)}`;
      case 'stamp':
        return `- ${T}${tag(e)}`;
      case 'ask': {
        // answers and right options are not on the board before the result is shown, so there is nothing here to give away
        const k = kindOf(e),
          done = e.st === 'done',
          res = done && Array.isArray(e.res) ? e.res : [],
          right = new Set(done ? (e.right ?? []) : []),
          n = e.n ?? 0,
          l = [
            `- question (${k}, ${e.st === 'on' ? `open, ${n} ${n === 1 ? 'answer' : 'answers'} so far` : done ? `result shown, ${n} ${n === 1 ? 'answer' : 'answers'}` : 'not open yet'}): ${T || '(no text)'}${tag(e)}`,
          ];
        if (k === 'choice')
          (e.opts ?? []).forEach((o, i) =>
            l.push(
              `  - ${one(o) || '(empty)'}${done ? `: ${typeof res[i] === 'number' ? res[i] : 0}${right.has(i) ? ' (right)' : ''}` : ''}`,
            ),
          );
        if (k === 'scale') {
          if (e.ends?.some(Boolean)) l.push(`  1 = ${one(e.ends[0]) || '?'}, 5 = ${one(e.ends[1]) || '?'}`);
          if (done)
            l.push(
              `  ${[1, 2, 3, 4, 5].map((v) => `${v}: ${typeof res[v - 1] === 'number' ? res[v - 1] : 0}`).join(', ')}${askAverage(res as number[]) ? `, average ${askAverage(res as number[])}` : ''}`,
            );
        }
        if (k === 'words' && done)
          l.push(
            '  ' +
              ((res as [string, number][])
                .filter((w) => Array.isArray(w))
                .map(([w, c]) => `${one(w)} (${c})`)
                .join(', ') || 'no answers'),
          );
        return l.join('\n');
      }
      default:
        return `- ${T}${tag(e)}`;
    }
  };
  const out: string[] = [`# ${meta.title || 'Untitled'}`];
  const parts = sections(all, get);
  // what lies on a picture, a PDF, a table or a shape is listed under it, with its place there; stickers are shown on the thing they mark
  const pl = places(all, get);
  const kids = new Map<string, El[]>(),
    marks = new Map<string, string[]>();
  for (const e of all) {
    const p = pl.get(e.id);
    if (!p) continue;
    if (e.t === 'stamp') {
      if (!marks.has(p.on.id)) marks.set(p.on.id, []);
      marks.get(p.on.id)!.push(one(e.text));
    } else {
      if (!kids.has(p.on.id)) kids.set(p.on.id, []);
      kids.get(p.on.id)!.push(e);
    }
  }
  const where = (e: El) => {
    const p = pl.get(e.id)!;
    if (p.on.t !== 'table') return `[${p.left}% from left, ${p.top}% from top] `;
    const c = p.on.cells ?? [];
    const rn = one(c[p.row! - 1]?.[0]).slice(0, 40),
      cn = one(c[0]?.[p.col! - 1]).slice(0, 40);
    return `[row ${p.row}${rn ? ` "${rn}"` : ''}, column ${p.col}${cn ? ` "${cn}"` : ''}] `;
  };
  const put = (e: El, pad: string, pre = '') => {
    const m = marks.get(e.id);
    const l = line(e).split('\n');
    l[0] = pad + '- ' + pre + l[0].slice(2) + (m ? ` [marked ${m.join(' ')}]` : '');
    out.push(l[0], ...l.slice(1).map((x) => pad + x));
    const k = kids.get(e.id);
    if (k) {
      out.push(`${pad}  lying on it (${k.length}):`);
      readingOrder(k).forEach((c) => put(c, pad + '  ', where(c)));
    }
  };
  for (const { frame: f, depth, items } of parts) {
    if (f) out.push('', `${'#'.repeat(Math.min(6, depth + 2))} ${one(f.text) || 'Frame'}${tag(f)}`);
    else if (parts.length > 1) out.push('', '## Outside frames');
    const top = items.filter((e) => !pl.has(e.id));
    const groups = together(
      top.filter((e) => !kids.has(e.id)),
      get,
    );
    const inGroup = new Map<string, El[]>();
    groups.forEach((g) => g.forEach((e) => inGroup.set(e.id, g)));
    const split = groups.length > 0;
    const seen = new Set<El[]>();
    for (const e of top) {
      const g = split ? inGroup.get(e.id) : undefined;
      if (!g) {
        put(e, '');
        continue;
      }
      if (seen.has(g)) continue;
      seen.add(g);
      out.push(`- lying close together (${g.length}):`);
      readingOrder(g).forEach((x) => put(x, '  '));
    }
  }
  const lines = all.filter((e) => e.t === 'line');
  if (lines.length) {
    const nm = (x?: { id?: string; x?: number; y?: number }) => {
      const e = x?.id ? els.get(x.id) : undefined;
      return e ? `"${one(e.text).slice(0, 60) || e.t}"${ids ? ` {${e.id}}` : ''}` : 'free point';
    };
    out.push('', '## Connections');
    for (const l of lines)
      out.push(
        l.loose
          ? `- free ${l.ls === 'curve' ? 'curve' : 'line'} from ${Math.round(l.from?.x ?? 0)},${Math.round(l.from?.y ?? 0)} to ${Math.round(l.to?.x ?? 0)},${Math.round(l.to?.y ?? 0)}${l.text ? `: ${one(l.text)}` : ''}${ids ? ` {${l.id}}` : ''}`
          : `- ${nm(l.from)} ${l.a1 === 'none' && (l.a0 ?? 'none') === 'none' ? '--' : '->'} ${nm(l.to)}${l.text ? `: ${one(l.text)}` : ''}${ids ? ` {${l.id}}` : ''}`,
      );
  }
  const th = (o.threads ?? []).filter((t) => !t.done);
  if (th.length) {
    out.push('', '## Open comments');
    for (const t of th)
      out.push(
        `- ${ids ? `{${t.id}} ` : ''}${t.el && els.get(t.el) ? `on "${one(els.get(t.el)!.text).slice(0, 40)}": ` : ''}${t.msgs.map((m) => `${m.by}: ${one(m.text)}`).join(' / ')}`,
      );
  }
  return out.join('\n');
}
export { bounds };
