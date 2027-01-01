// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Questions on a board. Every browser gets the whole board, so answers and the right options are not on it: they sit in two tables here until somebody shows the result.
 *  Nothing in this file gives out who answered what. A person can read back only their own answer. */
import { all, one, run } from './db';
import { Fail } from './http';
import type { El, Role } from '../shared/types';
import { askResult, cleanAnswer, cleanMarks, kindOf, ready, rightOf } from '../shared/ask';
import { patchEl } from '../shared/ops';
import { hiddenIds } from '../shared/layout';
import { normalize } from '../shared/draw';
import type { Room } from './rooms';

const el = (r: Room, id: string): El => {
  const e = r.els().get(id);
  if (!e || e.t !== 'ask') throw new Fail('gone', 404);
  return e;
};
/** The state of a question is written here and nowhere else. The height goes with it, in case the text was changed by somebody who did not measure it. */
const write = (r: Room, e: El, p: Partial<El>) =>
  r.doc.transact(() => patchEl(r.doc, e.id, { ...p, h: normalize({ ...e, ...p } as El).h }), 'server');
const count = (board: string, id: string): number =>
  one<{ n: number }>('SELECT count(*) n FROM ask_answers WHERE board_id=? AND el=?', board, id)?.n ?? 0;
/** A question is run by people who lead the board, whoever of them began it. */
const leads = (_r: Room, _e: El, _who: string, role: Role) => role === 'owner';

// ---- the right options of a quiz, kept by the text of the option

/** People who join a workshop can often edit the board, so the right to edit is not enough to read the marks: only who wrote them, the owner of the board and co-hosts. */
const row = (board: string, id: string) =>
  one<{ opts: string; who: string }>('SELECT opts,who FROM ask_right WHERE board_id=? AND el=?', board, id);
const sees = (x: { who: string } | undefined, who: string, role: Role) => !x || role === 'owner' || x.who === who;
const read = (x: { opts: string } | undefined): string[] => {
  try {
    return x ? cleanMarks(JSON.parse(x.opts)) : [];
  } catch {
    return [];
  }
};
const keep = (board: string, id: string, marks: string[], who: string) => {
  if (marks.length)
    run(
      'INSERT INTO ask_right(board_id,el,opts,who) VALUES(?,?,?,?) ON CONFLICT(board_id,el) DO UPDATE SET opts=excluded.opts',
      board,
      id,
      JSON.stringify(marks),
      who,
    );
  else run('DELETE FROM ask_right WHERE board_id=? AND el=?', board, id);
};
/** The marks for the window where a question is written. `hidden`: there are some, and this person may not see them. */
export function marksFor(r: Room, id: string, who: string, role: Role): { right: string[]; hidden?: true } {
  el(r, id);
  const x = row(r.id, id);
  return sees(x, who, role) ? { right: read(x) } : { right: [], hidden: true };
}
/** Marks change only before the question is opened: afterwards people have answered to what it was. */
export function setMarks(r: Room, id: string, raw: unknown, who: string, role: Role): string[] {
  const e = el(r, id);
  if (role !== 'owner') throw new Fail('role', 403);
  if (e.st) throw new Fail('ask_open', 409);
  if (!sees(row(r.id, id), who, role)) throw new Fail('role', 403);
  const m = kindOf(e) === 'choice' ? cleanMarks(raw) : [];
  keep(r.id, id, m, who);
  return m;
}
/** The same by the number of the option, as agents and the API give them. */
export const setMarksAt = (r: Room, id: string, at: number[], who: string, role: Role) => {
  const e = el(r, id);
  return setMarks(
    r,
    id,
    at.map((i) => e.opts?.[i] ?? ''),
    who,
    role,
  );
};
/** Marks go along with a copy of a question, on one board or to another. The caller has checked that the person may edit both boards. They go only when the person may see them: otherwise an editor could copy a question of somebody else, open the copy and show its result, and read the right options before their time. Marks that are already there stay. Answers are never copied. */
export function copyMarks(from: string, to: string, pairs: [string, string][], who: string, role: Role) {
  for (const [a, b] of pairs.slice(0, 2000)) {
    const x = row(from, a);
    if (x && sees(x, who, role) && (a === b && from !== to ? true : !row(to, b))) {
      const m = read(x);
      if (m.length) keep(to, b, m, from === to ? x.who : who);
    }
  }
}
/** The marks this person may see, for the file they save. */
export function allMarks(board: string, els: Map<string, El>, who: string, role: Role): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const x of all<{ el: string; opts: string; who: string }>(
    'SELECT el,opts,who FROM ask_right WHERE board_id=?',
    board,
  )) {
    const e = els.get(x.el);
    if (e?.t !== 'ask' || kindOf(e) !== 'choice' || !sees(x, who, role)) continue;
    const m = read(x);
    if (m.length) out[x.el] = m;
  }
  return out;
}
/** Marks read from a file: only for questions that are on the new board. */
export function marksFromFile(board: string, els: El[], raw: unknown, who: string) {
  if (!raw || typeof raw !== 'object') return;
  for (const e of els) {
    if (e.t !== 'ask' || kindOf(e) !== 'choice' || !Object.hasOwn(raw, e.id)) continue;
    const m = cleanMarks((raw as Record<string, unknown>)[e.id]);
    if (m.length) keep(board, e.id, m, who);
  }
}

// ---- running a question

export function startAsk(r: Room, id: string, who: string) {
  const e = el(r, id);
  if (e.st) throw new Fail('ask_open', 409);
  if (!ready(e)) throw new Fail('ask_empty', 400);
  run('DELETE FROM ask_answers WHERE board_id=? AND el=?', r.id, id);
  write(r, e, { st: 'on', n: 0, host: who, res: undefined, right: undefined });
  r.save(); // an answer may come at once, and answers of a question that is not open on the disk would be thrown away after a crash
}
export function showAsk(r: Room, id: string, who: string, role: Role) {
  const e = el(r, id);
  if (e.st !== 'on') throw new Fail('ask_closed', 409);
  if (!leads(r, e, who, role)) throw new Fail('role', 403);
  const rows = all<{ val: string }>(
    'SELECT val FROM ask_answers WHERE board_id=? AND el=? ORDER BY at, rowid',
    r.id,
    id,
  );
  const right = rightOf(e, read(row(r.id, id)));
  write(r, e, {
    st: 'done',
    n: rows.length,
    res: askResult(
      e,
      rows.map((x) => {
        try {
          return JSON.parse(x.val);
        } catch {
          return null;
        }
      }),
    ),
    right: right.length ? right : undefined,
  });
  // the result has to be written down before the answers go, or a crash in between would lose both. When writing fails, tidyAsk() takes them away later
  r.save();
  if (!r.dirty) run('DELETE FROM ask_answers WHERE board_id=? AND el=?', r.id, id); // who answered what is not kept any longer
}
/** Throws the answers away. `open`: starts the question again at once; otherwise it goes back to how it was before anybody opened it, so it can be changed. */
export function againAsk(r: Room, id: string, who: string, role: Role, open = true) {
  const e = el(r, id);
  if (!e.st) throw new Fail('ask_closed', 409);
  if (!leads(r, e, who, role)) throw new Fail('role', 403);
  if (open && !ready(e)) throw new Fail('ask_empty', 400);
  run('DELETE FROM ask_answers WHERE board_id=? AND el=?', r.id, id);
  write(
    r,
    e,
    open
      ? { st: 'on', n: 0, host: who, res: undefined, right: undefined }
      : { st: undefined, n: undefined, host: undefined, res: undefined, right: undefined },
  );
}
/** One answer per person; a new one takes the place of the old one. Nobody answers a question under a cover. */
export function answerAsk(r: Room, id: string, who: string, raw: unknown): number | string[] {
  const els = r.els(),
    e = els.get(id);
  if (!e || e.t !== 'ask') throw new Fail('gone', 404);
  if (e.hid || hiddenIds(els.values(), (k) => els.get(k)).has(id)) throw new Fail('covered', 403);
  if (e.st !== 'on') throw new Fail('ask_closed', 409);
  const v = cleanAnswer(e, raw);
  if (v === null) throw new Fail('bad_request', 400);
  run(
    'INSERT INTO ask_answers(board_id,el,who,val,at) VALUES(?,?,?,?,?) ON CONFLICT(board_id,el,who) DO UPDATE SET val=excluded.val',
    r.id,
    id,
    who,
    JSON.stringify(v),
    Date.now(),
  );
  const n = count(r.id, id);
  if (n !== e.n) r.doc.transact(() => patchEl(r.doc, id, { n }), 'server');
  return v;
}
/** What this person answered to the questions that are open now. */
export function mine(r: Room, who: string): Record<string, number | string[]> {
  const out: Record<string, number | string[]> = {},
    els = r.els();
  for (const row of all<{ el: string; val: string }>(
    'SELECT el,val FROM ask_answers WHERE board_id=? AND who=?',
    r.id,
    who,
  )) {
    const e = els.get(row.el);
    if (e?.t !== 'ask' || e.st !== 'on') continue;
    try {
      const v = cleanAnswer(e, JSON.parse(row.val));
      if (v !== null) out[row.el] = v;
    } catch {
      /* an answer nobody can read is no answer */
    }
  }
  return out;
}

// ---- what goes away, and when

/** Where comments of deleted elements are tidied too: when a board is opened and when the last person has left. An element that was deleted for good takes its answers and marks with it; a question that is not open keeps no answers. */
export function tidyAsk(board: string, els: Map<string, El>) {
  for (const { el: id } of all<{ el: string }>('SELECT DISTINCT el FROM ask_answers WHERE board_id=?', board)) {
    const e = els.get(id);
    if (e?.t !== 'ask' || e.st !== 'on') run('DELETE FROM ask_answers WHERE board_id=? AND el=?', board, id);
  }
  for (const { el: id } of all<{ el: string }>('SELECT el FROM ask_right WHERE board_id=?', board)) {
    const e = els.get(id);
    if (e?.t !== 'ask' || kindOf(e) !== 'choice') run('DELETE FROM ask_right WHERE board_id=? AND el=?', board, id);
  }
}
export function purgeAsk(board: string) {
  run('DELETE FROM ask_answers WHERE board_id=?', board);
  run('DELETE FROM ask_right WHERE board_id=?', board);
}
/** An account that goes takes its answers with it. Open questions on boards somebody has open count again. */
export function dropUserAsk(uid: string, open: (board: string) => Room | undefined) {
  const at = all<{ board_id: string; el: string }>('SELECT board_id,el FROM ask_answers WHERE who=?', uid);
  run('DELETE FROM ask_answers WHERE who=?', uid);
  for (const { board_id, el: id } of at) {
    const r = open(board_id),
      e = r?.els().get(id);
    if (r && e?.t === 'ask' && e.st === 'on')
      r.doc.transact(() => patchEl(r.doc, id, { n: count(board_id, id) }), 'server');
  }
}
