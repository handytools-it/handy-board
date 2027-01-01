// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { Fail } from './http';
import { langL } from './langs';
import { awake, busy } from './awake';
import { rmSync, readdirSync, existsSync, mkdirSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { one, all, run } from './db';
import { DATA, env } from './env';
import { initialDoc, room, closeRoom, openRoom, recheckBoard, slim } from './rooms';
import { type El, type Meta, newId, type Role, roleRank, type Thread } from '../shared/types';
import { copyMarks, dropUserAsk, marksFromFile, purgeAsk } from './ask';
import { bare } from '../shared/ask';
import { stepsOf, TEMPLATES } from '../shared/templates';
import { copyFile } from './render';
import { dropThumbs } from './thumbs';
import { tooManyPixels } from './pixels';
import { cleanEl, cleanMeta, cleanThread } from '../shared/valid';
import { boardsOf } from './access';

/** Keeps a picture or a PDF with a board. The kind is read from the first bytes, never from a name. */
/** `first` is called when the board did not have this very file yet. */
export function saveFile(b: Buffer, board: string, first?: (src: string) => void): string | null {
  const ext =
    b.subarray(0, 4).toString('hex') === '89504e47'
      ? 'png'
      : b.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'jpg'
        : b.subarray(0, 4).toString() === 'GIF8'
          ? 'gif'
          : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'
            ? 'webp'
            : b.subarray(0, 1024).includes('%PDF-')
              ? 'pdf'
              : null;
  if (!ext || (ext !== 'pdf' && tooManyPixels(b))) return null;
  const f = createHash('sha256').update(b).digest('hex').slice(0, 40) + '.' + ext;
  mkdirSync(path.join(DATA, 'files', board), { recursive: true });
  const to = path.join(DATA, 'files', board, f),
    src = `/f/${board}/${f}`;
  if (!existsSync(to)) first?.(src);
  writeFileSync(to, b);
  return src;
}
const weight = (board: string) => {
  const d = path.join(DATA, 'files', board);
  if (!existsSync(d)) return 0;
  let n = 0;
  for (const f of readdirSync(d)) n += statSync(path.join(d, f)).size;
  return n;
};
const DEMO_FILES = 20 * 1024 * 1024;
/** Is the disk itself far from full? */
export const spare = (more = 0) => {
  const s = statfsSync(DATA);
  return s.bavail * s.bsize >= more + 1024 ** 3;
};
/** A demo account keeps a handful of boards, however they are made. */
export const mayAdd = (owner: string) =>
  !one('SELECT 1 FROM users WHERE id=? AND email LIKE ?', owner, '%@demo.invalid') ||
  (one('SELECT count(*) n FROM boards WHERE owner_id=?', owner)?.n ?? 0) < 12;
/** Is there room for this many more bytes of files? A demo account has one small shelf for all its boards, any other board has its own, and the last gigabyte of the disk stays free for everything else on the machine. */
export function fits(board: string, more = 0): boolean {
  const b = one('SELECT b.owner_id,u.email FROM boards b LEFT JOIN users u ON u.id=b.owner_id WHERE b.id=?', board);
  if (!b || !spare(more)) return false;
  if (!b.email?.endsWith('@demo.invalid')) return weight(board) + more <= env.maxFiles;
  let n = more;
  for (const x of all('SELECT id FROM boards WHERE owner_id=?', b.owner_id)) n += weight(x.id);
  return n <= Math.min(env.maxFiles, DEMO_FILES);
}
/** The most elements in one file. More than fits a board of the usual limit, so a file made here always comes back. */
export const MOST_ELS = 100000;
/** A board file can carry its pictures: `files` maps a name to base64, and an element points at one with src "file:name". */
/** Comments that came with a file. Nobody here can know who wrote them, so they are never tied to an account of this server (`uid` is dropped: no person here owns, moves or edits them as "mine") and every name says "(import)". Ids are new, and a comment pinned to an element that is not in the file stands on its own. */
export const FROM_FILE = ' (import)';
export function threadsFromFile(list: unknown, has: (el: string) => boolean): Thread[] {
  if (!Array.isArray(list)) return [];
  const name = (by: string) => (by.endsWith(FROM_FILE) ? by : by.slice(0, 80 - FROM_FILE.length) + FROM_FILE);
  return list.slice(0, 5000).flatMap((raw): Thread[] => {
    const t = cleanThread(
      raw && typeof raw === 'object' && Array.isArray((raw as any).msgs)
        ? {
            ...raw,
            msgs: (raw as any).msgs
              .slice(0, 5000)
              .map((m: any) => (m && typeof m === 'object' ? { ...m, id: newId() } : m)),
          }
        : raw,
      newId(),
    );
    if (!t) return [];
    const on = t.el && has(t.el);
    return [
      {
        ...t,
        ...(on ? {} : { el: undefined, dx: undefined, dy: undefined }),
        msgs: t.msgs.map((m) => ({ ...m, uid: '', by: name(m.by), edited: undefined })),
      },
    ];
  });
}
export function boardFromFile(
  owner: string,
  j: { title?: unknown; els?: unknown; files?: unknown; askRight?: unknown; comments?: unknown; plan?: unknown },
  title: string,
  allowed?: (src: string) => boolean,
  space?: string,
): string | null {
  if (!mayAdd(owner)) throw new Fail('demo_limit', 403);
  const raw = Array.isArray(j.els) ? j.els : [];
  if (raw.length > MOST_ELS) return null;
  const pack = j.files && typeof j.files === 'object' ? (j.files as Record<string, unknown>) : {};
  const id = newId() + newId();
  const put = new Map<string, string | null>();
  const src = (v: unknown) => {
    if (typeof v !== 'string' || !v.startsWith('file:')) return v;
    const k = v.slice(5);
    if (!put.has(k)) {
      const d = pack[k];
      put.set(k, typeof d === 'string' && d.length < 70e6 ? saveFile(Buffer.from(d, 'base64'), id) : null);
    }
    return put.get(k) ?? undefined;
  };
  const els = raw
    .flatMap(
      (e: any) =>
        cleanEl(
          e && typeof e === 'object' && typeof e.src === 'string' && e.src.startsWith('file:')
            ? { ...e, src: src(e.src) }
            : e,
        ) ?? [],
    )
    .map(bare);
  if (raw.length && !els.length) {
    rmSync(path.join(DATA, 'files', id), { recursive: true, force: true });
    return null;
  }
  const kept = new Set(els.map((e) => e.id));
  const steps = cleanMeta({ plan: j.plan }).plan?.steps;
  const nid = createBoard(owner, title, {
    els,
    files: (s) => s.startsWith(`/f/${id}/`) || !!allowed?.(s),
    id,
    space,
    threads: threadsFromFile(j.comments, (e) => kept.has(e)),
    plan: steps?.length ? { steps } : undefined,
  });
  marksFromFile(nid, els, j.askRight, owner);
  return nid;
}
/** Makes a board for `owner`. With `space` the board belongs to that space instead: the person is only its author and starts with the right to manage it, like anybody else who is given that right later. The caller has checked that the person is in the space. */
export function createBoard(
  owner: string,
  title: string,
  o: {
    template?: string;
    lang?: string;
    els?: El[];
    files?: (src: string) => boolean;
    id?: string;
    space?: string;
    /** from a file: comments and the plan of the workshop, already checked */ threads?: Thread[];
    plan?: Meta['plan'];
  } = {},
): string {
  if (!mayAdd(owner)) throw new Fail('demo_limit', 403);
  const id = o.id ?? newId() + newId();
  const t = TEMPLATES.find((x) => x.id === o.template);
  const els =
    o.els
      ?.map((e) => bare({ ...e, rx: undefined }))
      .map((e) => (e.src && o.files ? { ...e, src: (o.files(e.src) && copyFile(e.src, id)) || undefined } : e)) ??
    t?.make(langL(o.lang)) ??
    [];
  const steps = o.els ? [] : stepsOf(t, els);
  const now = Date.now();
  run(
    'INSERT INTO boards(id,title,owner_id,created,updated,doc,author,jdoc) VALUES(?,?,?,?,?,?,?,0)',
    id,
    title,
    o.space ?? owner,
    now,
    now,
    initialDoc(title, els, steps.length ? { plan: { steps } } : o.plan ? { plan: o.plan } : {}, o.threads),
    o.space ? owner : null,
  );
  if (o.space) run("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'owner')", id, owner);
  return id;
}
/** Every board a person can open. The rule is in access.ts, shared with the check of a single board. */
export const listBoards = boardsOf;
/** A copy holds what the person may see: the owner everything, others no words from private writing, and people who cannot edit nothing that is covered. Only files that are on the copy come along. */
export function duplicateBoard(id: string, owner: string, title: string, role: Role, space?: string) {
  const r0 = room(id);
  const els = [...(role === 'owner' ? r0.els() : r0.view(role === 'edit').els).values()];
  const nid = createBoard(owner, title, { els: [], space });
  const r = els.map((e) =>
    bare(e.src ? { ...e, src: (e.src.startsWith(`/f/${id}/`) && copyFile(e.src, nid)) || undefined } : e),
  );
  run('UPDATE boards SET doc=? WHERE id=?', initialDoc(title, r), nid);
  if (roleRank[role] >= roleRank.edit)
    copyMarks(
      id,
      nid,
      r.filter((e) => e.t === 'ask').map((e) => [e.id, e.id]),
      owner,
      role,
    );
  return nid;
}
export function purge(id: string) {
  closeRoom(id);
  run('DELETE FROM votes WHERE board_id=?', id);
  purgeAsk(id);
  run('DELETE FROM sessions WHERE board_id=?', id);
  run('DELETE FROM boards WHERE id=?', id);
  rmSync(path.join(DATA, 'files', id), { recursive: true, force: true });
  dropThumbs(id);
  recheckBoard(id);
}
/** A demo account goes together with its boards and files. A visit that runs ends; its date stays, so the limit of visits still holds. */
/** The account goes, and with it the visits this person made with a link to somebody's board: such a visit has no user_id, only as_user. */
export function dropUser(uid: string) {
  dropUserAsk(uid, openRoom);
  run('DELETE FROM sessions WHERE as_user=?', uid);
  run('DELETE FROM hosts WHERE who=?', uid);
  run('DELETE FROM users WHERE id=?', uid);
}
export function removeDemo(uid: string) {
  awake.delete(uid);
  busy.delete(uid);
  run("UPDATE demo_visits SET over=?,why='left' WHERE user_id=? AND over IS NULL", Date.now(), uid);
  for (const b of all('SELECT id FROM boards WHERE owner_id=?', uid)) purge(b.id);
  dropUser(uid);
}
/** Trash is emptied after 30 days. Not while a backup is being packed: the copy of the database already lists boards whose pictures would be gone from the archive. */
export function cleanup() {
  try {
    if (Date.now() - statSync(path.join(DATA, 'backup.db')).mtimeMs < 3600e3) {
      setTimeout(cleanup, 600e3).unref();
      return;
    }
  } catch {
    /* no backup is running */
  }
  for (const b of all('SELECT id FROM boards WHERE deleted IS NOT NULL AND deleted<?', Date.now() - 30 * 864e5))
    purge(b.id);
  // demo accounts live a few days; then the account, its boards and their files go
  for (const u of all(
    'SELECT id FROM users WHERE email LIKE ? AND created<?',
    '%@demo.invalid',
    Date.now() - env.demoDays * 864e5,
  ))
    if (!awake.has(u.id)) removeDemo(u.id);
  for (const b of all(
    'SELECT id FROM boards WHERE deleted IS NULL AND length(doc)>300000 AND updated<? LIMIT 50',
    Date.now() - 864e5,
  ))
    try {
      slim(b.id);
    } catch (e) {
      console.error('slim', b.id, e);
    }
  run('UPDATE boards SET was=NULL, was_e=NULL, was_at=NULL WHERE was_at<?', Date.now() - 14 * 864e5);
  run(
    'DELETE FROM sessions WHERE expires<? OR (as_user IS NOT NULL AND as_user NOT IN (SELECT id FROM users))',
    Date.now(),
  );
  run('DELETE FROM invites WHERE expires<?', Date.now());
  run('DELETE FROM resets WHERE expires<?', Date.now());
  run('DELETE FROM tokens WHERE refresh_expires IS NOT NULL AND refresh_expires<?', Date.now());
  run("DELETE FROM tokens WHERE kind='invite' AND expires<?", Date.now());
  run(
    'DELETE FROM oauth_clients WHERE created<? AND id NOT IN (SELECT client_id FROM tokens WHERE client_id IS NOT NULL)',
    Date.now() - 7 * 864e5,
  );
  const known = new Set(all('SELECT id FROM boards').map((b) => b.id));
  for (const d of readdirSync(path.join(DATA, 'files')))
    if (!known.has(d)) rmSync(path.join(DATA, 'files', d), { recursive: true, force: true });
}
export const boardExists = (id: string) => !!one('SELECT 1 FROM boards WHERE id=? AND deleted IS NULL', id);
