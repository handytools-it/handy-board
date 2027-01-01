// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type * as Y from 'yjs';
import { all, one, run, tx } from './db';
import { okId } from '../shared/valid';

/**
 * What changed on a board since a given moment. Integrations ask for it (`/api/v1/…/changes`) and webhooks carry it.
 * One row per element, not one per edit: for every field it keeps the number of the last change, so the table never grows beyond the board itself.
 * Contents are not stored here. They are read from the board when somebody asks, with the same masking as everywhere else.
 */
export interface Who {
  by?: string;
  via: 'person' | 'api' | 'server';
}
export interface Touched {
  id: string;
  kind: 'created' | 'updated' | 'deleted';
  fields: string[];
  seq: number;
  by: string | null;
  via: Who['via'];
  at: number;
}
interface Pending {
  add: boolean;
  gone: boolean;
  fields: Set<string>;
  who: Who;
}
/** One listener: told after changes of a board were written down. `before` is the cursor just before them. */
export const journaled: { fn?: (board: string, before: number) => void } = {};
const KEEP = 30 * 864e5,
  MOST = 5000; // how long, and how many, deleted elements are remembered

const whoOf = (o: any): Who =>
  o?.ws
    ? { by: String(o.name ?? ''), via: 'person' }
    : o?.agent
      ? { by: String(o.agent), via: 'api' }
      : { via: 'server' };
export class Journal {
  private wait = new Map<string, Pending>();
  private timer?: NodeJS.Timeout;
  private first = 0;
  constructor(
    private board: string,
    els: Y.Map<any>,
  ) {
    els.observeDeep((events, tr) => {
      const who = whoOf(tr.origin);
      for (const ev of events) {
        if (ev.target === els)
          ev.changes.keys.forEach((c, id) => {
            if (!okId(id)) return;
            const p = this.of(id, who);
            if (c.action === 'delete') {
              p.gone = true;
              p.add = false;
              p.fields.clear();
            } else {
              p.gone = false;
              p.add = c.action === 'add';
              const m = els.get(id);
              if (typeof m?.keys === 'function') for (const k of m.keys()) p.fields.add(k);
            }
          });
        else if (okId(ev.path[0])) {
          const p = this.of(ev.path[0], who);
          if (ev.path.length > 1) p.fields.add(String(ev.path[1]));
          else ev.changes.keys.forEach((_, k) => p.fields.add(k));
        } // a text that changes in place reports its own letters, so the field is named by the path
      }
      if (!this.wait.size) return;
      const now = Date.now();
      this.first ||= now;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), Math.max(0, Math.min(800, this.first + 3000 - now)));
    });
  }
  private of(id: string, who: Who) {
    let p = this.wait.get(id);
    if (!p) this.wait.set(id, (p = { add: false, gone: false, fields: new Set(), who }));
    p.who = who;
    return p;
  }
  /** Marks elements whose content became readable without being edited, for example when private writing ends. */
  touch(ids: string[], who: any) {
    for (const i of ids) {
      const p = this.of(i, whoOf(who));
      for (const k of ['text', 'desc', 'who', 'due', 'tags']) p.fields.add(k);
    }
  }
  /** Nothing waits to be written down. */
  get done() {
    return !this.wait.size;
  }
  /** Writes down what waited and gives the current cursor. Runs before every answer, so a cursor is never behind the content next to it. */
  flush(): number {
    clearTimeout(this.timer);
    this.first = 0;
    const before = cursor(this.board);
    if (!this.wait.size) return before;
    if (!one('SELECT 1 FROM boards WHERE id=?', this.board)) {
      this.wait.clear();
      return before;
    }
    let seq = before;
    const at = Date.now();
    const l = [...this.wait];
    run('BEGIN');
    this.wait.clear();
    try {
      for (const [id, p] of l) {
        const old = one('SELECT made,gone,fields FROM journal WHERE board_id=? AND el=?', this.board, id);
        seq++;
        const fresh = p.add || !!old?.gone;
        const f: Record<string, number> = fresh || !old ? {} : JSON.parse(old.fields);
        for (const k of p.fields) if (k.length <= 60 && Object.keys(f).length < 200) f[k] = seq;
        run(
          'INSERT OR REPLACE INTO journal(board_id,el,seq,made,gone,fields,by_name,via,at) VALUES(?,?,?,?,?,?,?,?,?)',
          this.board,
          id,
          seq,
          p.gone ? (old?.made ?? 0) : fresh ? seq : (old?.made ?? 0),
          p.gone ? 1 : 0,
          p.gone ? '{}' : JSON.stringify(f),
          p.who.by ?? null,
          p.who.via,
          at,
        );
      }
      const old = Math.max(
        one('SELECT max(seq) s FROM journal WHERE board_id=? AND gone=1 AND at<?', this.board, at - KEEP)?.s ?? 0,
        one(
          'SELECT seq s FROM journal WHERE board_id=? AND gone=1 ORDER BY seq DESC LIMIT 1 OFFSET ?',
          this.board,
          MOST,
        )?.s ?? 0,
      );
      if (old) {
        run('DELETE FROM journal WHERE board_id=? AND gone=1 AND seq<=?', this.board, old);
        run('UPDATE boards SET jfloor=max(jfloor,?) WHERE id=?', old, this.board);
      }
      run('UPDATE boards SET jseq=? WHERE id=?', seq, this.board);
      run('COMMIT');
    } catch (e) {
      run('ROLLBACK');
      console.error('journal', e);
      for (const [id, p] of l) {
        const n = this.wait.get(id);
        if (!n) this.wait.set(id, p);
        else if (!n.gone && !n.add) {
          n.add = p.add;
          for (const k of p.fields) n.fields.add(k);
        }
      }
      this.timer = setTimeout(() => this.flush(), 5000);
      this.timer.unref?.();
      return before;
    } // nothing was written, so everything waits for the next try
    if (journaled.fn) {
      const f = journaled.fn;
      queueMicrotask(() => {
        try {
          f(this.board, before);
        } catch (e) {
          console.error('journal', e);
        }
      });
    }
    return seq;
  }
}
/** After a crash the journal can be ahead of the board: it is written at once, the content a moment later. Then every cursor given out before is too old, so integrations read the board again instead of trusting changes that are not there. */
export function agree(board: string, has: (el: string) => boolean) {
  const b = one('SELECT jseq,jdoc FROM boards WHERE id=?', board);
  if (!b || b.jdoc === null || b.jdoc >= b.jseq) return;
  const seq = b.jseq + 1;
  try {
    tx(() => {
      for (const { el } of all('SELECT el FROM journal WHERE board_id=? AND seq>?', board, b.jdoc))
        if (has(el)) run('UPDATE journal SET seq=?,gone=0 WHERE board_id=? AND el=?', seq, board, el);
        else run('DELETE FROM journal WHERE board_id=? AND el=?', board, el);
      run('UPDATE boards SET jseq=?,jfloor=?,jdoc=? WHERE id=?', seq, seq, seq, board);
    });
  } catch (e) {
    console.error('journal', board, e);
  }
}
export const cursor = (board: string): number => one('SELECT jseq FROM boards WHERE id=?', board)?.jseq ?? 0;
/** Changes after a cursor, oldest first. `reset`: the cursor is too old or not from this board, so the caller has to read the board again. */
export function since(
  board: string,
  from: number,
  limit: number,
): { changes: Touched[]; cursor: number; more: boolean; reset: boolean } {
  const b = one('SELECT jseq,jfloor FROM boards WHERE id=?', board);
  const now = b?.jseq ?? 0;
  if (from > now || from < (b?.jfloor ?? 0)) return { changes: [], cursor: now, more: false, reset: true };
  const l = all('SELECT * FROM journal WHERE board_id=? AND seq>? ORDER BY seq LIMIT ?', board, from, limit + 1);
  const more = l.length > limit;
  if (more) l.pop();
  // something that came and went after the cursor was never seen by the caller, so it is left out
  const changes = l
    .filter((r) => !(r.gone && r.made > from))
    .map((r): Touched => ({
      id: r.el,
      kind: r.gone ? 'deleted' : r.made > from ? 'created' : 'updated',
      fields:
        r.gone || r.made > from
          ? []
          : Object.entries(JSON.parse(r.fields) as Record<string, number>)
              .filter(([, s]) => s > from)
              .map(([k]) => k),
      seq: r.seq,
      by: r.by_name,
      via: r.via,
      at: r.at,
    }));
  return { changes, cursor: more ? l[l.length - 1].seq : now, more, reset: false };
}
export const revs = (board: string): Map<string, number> =>
  new Map(all('SELECT el,seq FROM journal WHERE board_id=? AND gone=0', board).map((r) => [r.el, r.seq]));
