// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { version } from '../../package.json';
import type { Context, Hono } from 'hono';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pixels, tooManyPixels } from './pixels';
import { createHash } from 'node:crypto';
import path from 'node:path';
import * as z from 'zod';
import { all, one, run } from './db';
import { DATA, env } from './env';
import {
  admit,
  bannedOf,
  doorOn,
  guestsOf,
  banned,
  agentsOn,
  dropHosts,
  knock,
  letBack,
  onDoor,
  passOf,
  setAgents,
  setDoor,
  setPass,
  showOut,
  waitingOf,
  hostsOf,
  isHost,
  nameHere,
  setHost,
} from './door';
import {
  DEMO_MAIL,
  hosting,
  isDemo,
  isSpace,
  DUMMY,
  checkPass,
  endSession,
  forgive,
  hashPass,
  ip,
  knownHere,
  limited,
  ourPage,
  resetPath,
  roleOf,
  same,
  secretToken,
  sha,
  spent,
  enterGuest,
  stopped,
  resting,
  startSession,
  who,
  type User,
  type Who,
} from './auth';
import { Fail, body, user, Name, Email, fileAnswer } from './http';
import { addUser, mountAccounts, welcome } from './accounts';
import { linkPreview } from './preview';
import { webUrl } from '../shared/link';
import { bodyLimit } from 'hono/body-limit';
import { cleanEl, MAX_ROUNDS } from '../shared/valid';
import { type El, type Role, type Vote, NOTE_REACTIONS, newId, roleRank } from '../shared/types';
import { metaMap, patchEl, readThread, threadsMap } from '../shared/ops';
import { pinTo } from '../shared/geometry';
import { drawn, thumb, tryFace } from './thumbs';
import { closeRoom, keeps, leads, openRoom, packed, recheckBoard, room, stuck } from './rooms';
import { turns } from './turns';
import {
  MOST_ELS,
  boardExists,
  boardFromFile,
  createBoard,
  duplicateBoard,
  listBoards,
  fits,
  purge,
  saveFile,
  mayAdd,
  spare,
} from './boards';
import { langL } from './langs';
import { demoFacts, mountDemo, overOf } from './demo';
import {
  SVG_BYTES,
  boardJson,
  copyFile,
  copySize,
  filePath,
  largeOf,
  mimeOf,
  ownFile,
  pngOf,
  svgOf,
  textPath,
} from './render';
import { commentRoom, postComment, ToolError } from './tools';
import { outline } from '../shared/outline';
import { TEMPLATES } from '../shared/templates';
import { installed } from './plugins';
import { rankOn, trashOf } from './access';
import { inSpace, mountSpaces, spaceOf } from './spaces';
import { addressOf, mountPeople } from './people';
import { moveNews } from './move';
import { againAsk, allMarks, answerAsk, copyMarks, marksFor, mine, setMarks, showAsk, startAsk } from './ask';
import { ASK_MAX_OPTS, bare } from '../shared/ask';
import { ballot } from '../shared/vote';

const need = (c: Context, r: Role): { id: string; w: Who; role: Role } => {
  const id = c.req.param('id')!;
  const w = who(c, id);
  const role = roleOf(w, id);
  if (!role) throw new Fail(stopped(w, id) ?? (resting(id) ? 'demo_rest' : w ? 'no_access' : 'login'), w ? 403 : 401);
  if (roleRank[role] < roleRank[r]) throw new Fail('role', 403);
  return { id, w: w!, role };
};

/** Next to a file a browser leaves things the server cannot check against it: pictures of the pages of a PDF, a small copy of a picture, the text of a PDF for agents. Everybody sees them and agents read them, so they are taken only from the browser of the person who brought the file to this board first (the same file added again gives nobody this right), within an hour, and from somebody who leads the board; and only once. Kept in memory: after a restart a browser of somebody who leads fills in what is missing, and until then every browser draws for itself. */
const added = new Map<string, number>(),
  ADDED = 3600e3;
const adds = (src: string, by: string) => {
  const now = Date.now();
  if (added.size >= 5000) for (const [k, t] of added) if (now - t > ADDED || added.size >= 5000) added.delete(k);
  added.set(src + ' ' + by, now);
};
const leaves = (n: { id: string; w: Who; role: Role }, file: string) => {
  const src = `/f/${n.id}/${file.replace(/\.p\d+\.jpg$/, '.pdf')}`;
  if (!leads(n.role) && !((added.get(src + ' ' + n.w.id) ?? 0) > Date.now() - ADDED)) throw new Fail('leads', 403);
};
/** Previews for the list: what one person asks for is drawn one after another, so a long list takes one place among the pictures drawn for everybody. A hundred may wait. */
const preview = turns(100);
/** A board file can be 70 MB, and reading one takes several times that in memory. So files are read one at a time, a person has one in that line, and eight people at most. */
const reading = turns(8),
  readers = new Set<string>();
const far = z.number().min(-1e7).max(1e7),
  FACE = z.union([z.literal('all'), z.object({ x: far, y: far, w: far.min(100), h: far.min(100) })]);
export function mountApi(app: Hono) {
  app.onError((e, c) => {
    if (e instanceof Fail) return c.json({ error: e.code }, e.status as any);
    if (e instanceof ToolError) return c.json({ error: e.message }, 400);
    console.error(c.req.method, c.req.path, e);
    return c.json({ error: 'server' }, 500);
  });
  // Cookies alone are not enough to change anything from another site
  app.use('/api/*', async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const o = c.req.header('origin');
      if (o && !ourPage(o, c.req.header('host'))) throw new Fail('origin', 403);
    }
    await next();
    // Nothing of the API is kept by a browser or by a server on the way, unless the handler itself said how: a picture of a board and a dictionary say "ask me each time" and answer "the same as you have"
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });
  // Nobody may make the server read more than an address can need
  const most = (p: string) =>
    /^\/api\/boards\/[^/]+\/files$/.test(p)
      ? env.maxUpload
      : /\/files\/[^/]+\/(page\/\d+|text)$/.test(p)
        ? 12e6
        : /\/files\/[^/]+\/small$/.test(p)
          ? 1e6
          : p === '/api/boards'
            ? env.local
              ? 230e6
              : 70e6
            : /* a board file holds its pictures as text, a third longer; boardJson packs up to 40 MB of them, the copy of all boards up to 150 MB */ p.startsWith(
                  '/api/v1/',
                )
              ? 4e6
              : p === '/api/plugins' || p === '/api/lang'
                ? 1e6
                : /^\/(mcp|api\/boards\/[^/]+\/ai)$/.test(p)
                  ? 4e6
                  : 256e3;
  app.use('*', (c, next) =>
    ['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)
      ? next()
      : bodyLimit({ maxSize: most(c.req.path), onError: (x) => x.json({ error: 'too_big' }, 413) })(c, next),
  );
  app.get('/api/health', (c) => {
    one('SELECT 1');
    // a board that could not be written for a while (a full disk): whoever watches the server should hear of it. Docker only marks the container, it does not restart it for this
    return stuck() ? c.json({ ok: false, error: 'cannot_save' }, 503) : c.json({ ok: true });
  });

  mountAccounts(app, { facts: demoFacts, over: overOf });
  mountSpaces(app);
  mountPeople(app);
  // Demo: one click gives a visitor an account of their own for a few days. It sees no other boards and never uses a shared AI key
  mountDemo(app);
  app.post('/api/demo', async (c) => {
    if (!env.demo || env.demoMail || !one('SELECT 1 FROM users')) throw new Fail('gone', 404);
    if (who(c)?.user) return c.json({ ok: true });
    const b = await body(c, z.object({ lang: z.string().max(8).optional() }));
    if (limited('demo:' + ip(c), 6, 3600e3)) throw new Fail('slow_down', 429);
    if ((one('SELECT count(*) n FROM users WHERE email LIKE ?', '%' + DEMO_MAIL)?.n ?? 0) >= 300)
      throw new Fail('demo_full', 429);
    const id = await addUser(
      {
        name: langL(b.lang)('Gość demo', 'Demo guest'),
        email: `demo-${(newId() + newId()).toLowerCase()}${DEMO_MAIL}`,
        password: secretToken(24),
      },
      {
        demo: true,
        gate: () => {
          if ((one('SELECT count(*) n FROM users WHERE email LIKE ?', '%' + DEMO_MAIL)?.n ?? 0) >= 300)
            throw new Fail('demo_full', 429);
        },
      },
    );
    welcome(id, b.lang);
    startSession(c, id);
    return c.json({ ok: true });
  });

  /** Leading the meeting, and what the board is as a whole: for the owner, those who manage the board and co-hosts. Somebody who only edits is told so in plain words. */
  const head = (c: Context) => {
    const n = need(c, 'view');
    if (!leads(n.role)) throw new Fail(roleRank[n.role] >= roleRank.edit ? 'leads' : 'role', 403);
    return n;
  };
  /** Things that belong to the owner alone (on a board of a space: to those who manage it), not to a co-host. */
  const chief = (c: Context) => {
    const n = need(c, 'owner');
    if (!n.w.user || rankOn(n.w.user.id, n.id) !== 4) throw new Fail('role', 403);
    return n;
  };
  // boards
  const demoRoom = (u: User) => {
    if (!mayAdd(u.id)) throw new Fail('demo_limit', 403);
  };
  app.get('/api/boards', (c) => c.json(listBoards(user(c).id, true)));
  app.get('/api/trash', (c) => c.json(trashOf(user(c).id)));
  /** A new board goes into a space only when the person asks for that and is in it. A space that is not theirs looks like one that does not exist. */
  const into = (u: User, space?: string) => {
    if (!space) return undefined;
    if (env.local || isDemo(u)) throw new Fail(env.local ? 'local' : 'demo', 403);
    if (!inSpace(u.id, space)) throw new Fail('no_space', 404);
    return space;
  };
  app.post('/api/boards', async (c) => {
    const u = user(c);
    demoRoom(u);
    // a new board from nothing or from a template is a small request; anything bigger is a file and waits for its turn. A request that does not say its size (sent in pieces) may be a file as well, so it waits too
    const said = c.req.header('content-length'),
      size = said !== undefined && /^\d{1,15}$/.test(said) ? +said : Infinity;
    if (size <= 256e3) return make(c, u, false);
    if (readers.has(u.id)) throw new Fail('slow_down', 429);
    readers.add(u.id);
    try {
      const r = reading('', () => make(c, u, size !== Infinity));
      if (!r) throw new Fail('slow_down', 429);
      return await r;
    } finally {
      readers.delete(u.id);
    }
  });
  const make = async (c: Context, u: User, file: boolean) => {
    const b = await body(
      c,
      z.object({
        title: z.string().trim().max(200).optional(),
        template: z.string().optional(),
        lang: z.string().optional(),
        els: z.array(z.unknown()).max(MOST_ELS).optional(),
        files: z.record(z.string().max(120), z.string()).optional(),
        askRight: z.record(z.string().max(80), z.array(z.string().max(500)).max(8)).optional(),
        /* from a copy of all boards made by the app: comments and the plan of the workshop, see boardFromFile */ comments:
          z.array(z.unknown()).max(5000).optional(),
        plan: z.unknown().optional(),
        space: z.string().max(80).optional(),
      }),
    );
    u = user(c);
    demoRoom(u);
    // a big request without a board in it: a broken or interrupted file, not a wish for an empty board
    // a board without elements can still hold comments and a plan: it comes back from a copy like any other
    const filled = !!b.els?.length || (!!b.els && (!!b.comments?.length || !!b.plan));
    if (file && !filled) throw new Fail('bad_file');
    const space = into(u, b.space);
    if (filled) {
      if (!spare(30e6)) throw new Fail('files_full', 413);
      if (!env.local && limited('import:' + u.id, 60, 600e3)) throw new Fail('slow_down', 429);
      /* on one's own computer a copy of all boards is read back in one go */ const id = boardFromFile(
        u.id,
        b,
        b.title || langL(b.lang)('Nowa tablica', 'New board'),
        (src) => {
          const from = src.split('/')[2];
          return !!roleOf(who(c, from), from);
        },
        space,
      );
      if (!id) throw new Fail('bad_file');
      if (!fits(id) || room(id).full()) {
        purge(id);
        throw new Fail('files_full', 413);
      }
      return c.json({ id });
    }
    const t = TEMPLATES.find((x) => x.id === b.template);
    const id = createBoard(
      u.id,
      b.title || (t ? langL(b.lang)(t.pl, t.en) : langL(b.lang)('Nowa tablica', 'New board')),
      {
        template: b.template,
        lang: b.lang,
        space,
        files: (src) => {
          const from = src.split('/')[2];
          return !!roleOf(who(c, from), from);
        },
      },
    );
    return c.json({ id });
  };
  app.get('/api/boards/:id', (c) => {
    const { id, w, role } = need(c, 'view');
    if (!hosting(w.user, id) && packed(id, w.id)) throw new Fail('demo_people', 403);
    const b = one('SELECT title FROM boards WHERE id=?', id);
    return c.json({
      id,
      title: b.title,
      role,
      mine: !!w.user && rankOn(w.user.id, id) === 4,
      me: { id: w.id, name: w.name, guest: !w.user, ...(hosting(w.user, id) ? { host: true } : {}) },
      custom: installed(),
    });
  });
  app.patch('/api/boards/:id', async (c) => {
    let { id } = head(c);
    const b = await body(
      c,
      z.object({ title: z.string().trim().min(1).max(200).optional(), face: z.union([FACE, z.null()]).optional() }),
    );
    ({ id } = head(c));
    const r = room(id);
    r.doc.transact(() => {
      const m = metaMap(r.doc);
      if (b.title) m.set('title', b.title);
      if (b.face) m.set('face', b.face);
      else if (b.face === null) m.delete('face');
    }, 'server');
    r.save();
    return c.json({ ok: true });
  });
  app.delete('/api/boards/:id', (c) => {
    const { id } = chief(c);
    // closing a board throws away what is only in memory, so it is written down first
    const r = openRoom(id);
    r?.save();
    if (r?.dirty) throw new Fail('not_saved', 503);
    closeRoom(id);
    run('UPDATE boards SET deleted=? WHERE id=?', Date.now(), id);
    recheckBoard(id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/untrash', (c) => {
    const id = c.req.param('id')!;
    if (rankOn(user(c).id, id, { trashed: true }) !== 4) throw new Fail('no_access', 403);
    run('UPDATE boards SET deleted=NULL WHERE id=?', id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/copy', async (c) => {
    let { id, role } = need(c, 'view');
    const u = user(c);
    if (limited('copy:' + u.id, 30, 60e3)) throw new Fail('slow_down', 429);
    demoRoom(u);
    if (hosting(u, id)) throw new Fail('demo_look', 403);
    /* what a visitor of the demo made goes away with the demo */ if (!spare()) throw new Fail('files_full', 413);
    const b = await body(
      c,
      z.object({ title: z.string().trim().min(1).max(200), space: z.string().max(80).optional() }),
    );
    ({ id, role } = need(c, 'view'));
    const current = user(c);
    demoRoom(current);
    if (hosting(current, id)) throw new Fail('demo_look', 403);
    const nid = duplicateBoard(id, current.id, b.title, role, into(current, b.space));
    if (!fits(nid)) {
      purge(nid);
      throw new Fail('files_full', 413);
    }
    return c.json({ id: nid });
  });
  app.post('/api/boards/:id/leave', (c) => {
    run('DELETE FROM members WHERE board_id=? AND user_id=?', c.req.param('id'), user(c).id);
    setHost(c.req.param('id')!, user(c).id, null);
    recheckBoard(c.req.param('id'));
    return c.json({ ok: true });
  });

  // sharing
  // On a board of a space the addresses of people are shown only to those who manage it, and the space itself only to its people
  app.get('/api/boards/:id/share', (c) => {
    const { id, role, w } = need(c, 'edit');
    const sp = spaceOf(id),
      mine = sp && w.user ? inSpace(w.user.id, sp.id) : undefined,
      rank = w.user ? rankOn(w.user.id, id) : 0,
      full = rank === 4 || (rank > 0 && !sp && !isDemo(w.user!));
    /* addresses are for people who have this board on their own list; somebody with a link sees names, also when they have an account, and also as a co-host */ const here =
      sp
        ? new Set(
            all<{ user_id: string }>('SELECT user_id FROM space_members WHERE space_id=?', sp.id).map((x) => x.user_id),
          )
        : null;
    return c.json({
      canManage: role === 'owner',
      canOwn: !!w.user && rankOn(w.user.id, id) === 4,
      hosts: hostsOf(id),
      owner: sp
        ? { name: mine ? sp.name : '' }
        : one(
            `SELECT u.id,u.name${full ? ',u.email' : ''} FROM boards b JOIN users u ON u.id=b.owner_id WHERE b.id=?`,
            id,
          ),
      space:
        sp && mine
          ? {
              id: sp.id,
              name: sp.name,
              role: one('SELECT space_role r FROM boards WHERE id=?', id).r,
              people: here!.size,
              lead: !!mine.lead,
            }
          : null,
      members: all(
        'SELECT u.id,u.name,u.email,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.board_id=? ORDER BY u.name',
        id,
      )
        .filter(
          (m) =>
            !here?.has(m.id) ||
            m.role === 'owner' ||
            roleRank[m.role as Role] > roleRank[one('SELECT space_role r FROM boards WHERE id=?', id).r as Role],
        )
        .map((m) => ({
          id: m.id,
          name: m.name,
          ...(full ? { email: m.email } : {}),
          role: m.role === 'owner' && !here?.has(m.id) ? 'edit' : m.role,
          ...(here?.has(m.id) ? { inSpace: true } : {}),
        })),
      links: role === 'owner' ? all('SELECT role,token FROM links WHERE board_id=?', id) : [],
      guests:
        role === 'owner'
          ? guestsOf(id).map((g) => ({ ...g, here: [...(openRoom(id)?.conns ?? [])].some((x) => x.who === g.id) }))
          : [],
      door: doorOn(id),
      agents: agentsOn(id),
      pass: role === 'owner' && !!passOf(id),
      waiting: role === 'owner' ? waitingOf(id) : [],
      banned: role === 'owner' ? bannedOf(id) : [],
    });
  });
  const R = z.enum(['view', 'comment', 'edit']),
    RM = z.enum(['view', 'comment', 'edit', 'owner']);
  app.post('/api/boards/:id/links', async (c) => {
    let { id } = need(c, 'owner');
    const b = await body(c, z.object({ role: R, on: z.boolean() }));
    ({ id } = need(c, 'owner'));
    if (b.on)
      run('INSERT OR IGNORE INTO links(id,board_id,role,token) VALUES(?,?,?,?)', newId(), id, b.role, secretToken(18));
    else {
      run('DELETE FROM links WHERE board_id=? AND role=?', id, b.role);
      dropHosts(id, (who) => !rankOn(who, id));
    }
    recheckBoard(id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/members', async (c) => {
    let { id, w } = need(c, 'owner');
    /* a co-host without an account does not search among the accounts of this server */ if (!w.user)
      throw new Fail('login', 401);
    if (isDemo(w.user)) throw new Fail('demo_link', 403);
    const b = await body(
      c,
      z
        .object({ email: Email.optional(), id: z.string().max(80).optional(), role: RM, host: z.boolean().optional() })
        .refine((x) => !!x.email !== !!x.id && !(x.host && x.role !== 'edit')),
    );
    ({ id, w } = need(c, 'owner'));
    if (!w.user) throw new Fail('login', 401);
    if (isDemo(w.user)) throw new Fail('demo_link', 403);
    /* co-hosting is given or taken in the same step, so nobody is on the board with half of it */ const co = () => {
      if (b.host === undefined) return;
      if (b.host && !banned(id, u!.id)) {
        if (hostsOf(id).length >= 50) throw new Fail('too_many');
        setHost(id, u!.id, nameHere(id, u!.id) ?? '');
      } else if (!b.host) setHost(id, u!.id, null);
      recheckBoard(id);
      openRoom(id)?.hosts();
    };
    if (limited('member:' + w.id, 60, 600e3)) throw new Fail('slow_down', 429);
    const u = one('SELECT id,email FROM users WHERE email=?', b.email ?? (w.user && addressOf(w.user, b.id!)) ?? '');
    if (!u || isSpace(u)) throw new Fail('no_user', 404);
    if (one('SELECT 1 FROM boards WHERE id=? AND owner_id=?', id, u.id)) throw new Fail('is_owner');
    /* "manage" exists only on a board of a space, and only for people of that space */ if (b.role === 'owner') {
      if (!w.user || rankOn(w.user.id, id) !== 4) throw new Fail('role', 403);
      const sp = spaceOf(id);
      if (!sp || !inSpace(u.id, sp.id)) throw new Fail('not_in_space');
    }
    const had = rankOn(u.id, id),
      at = inSpace(u.id, spaceOf(id)?.id ?? '');
    if (at?.lead || (had === 4 && (!w.user || rankOn(w.user.id, id) !== 4))) throw new Fail('manages');
    /* less than the space gives would be written down and change nothing */ if (
      at &&
      b.role !== 'owner' &&
      roleRank[b.role] <= roleRank[one('SELECT space_role r FROM boards WHERE id=?', id).r as Role]
    ) {
      run('DELETE FROM members WHERE board_id=? AND user_id=?', id, u.id);
      letBack(id, u.id);
      recheckBoard(id);
      if (b.host) {
        co();
        return c.json({ ok: true });
      }
      co();
      if (b.host === undefined && had >= rankOn(u.id, id) && had < 4) throw new Fail('space_has', 409);
      return c.json({ ok: true });
    }
    run(
      'INSERT INTO members(board_id,user_id,role) VALUES(?,?,?) ON CONFLICT DO UPDATE SET role=excluded.role',
      id,
      u.id,
      b.role,
    );
    letBack(id, u.id);
    recheckBoard(id);
    co();
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/out', async (c) => {
    let { id, w } = need(c, 'owner');
    const b = await body(c, z.object({ id: z.string().min(1).max(80) }));
    ({ id, w } = need(c, 'owner'));
    if (b.id === w.id) throw new Fail('self');
    if (rankOn(b.id, id) === 4) throw new Fail('manages');
    if (isHost(id, b.id)) throw new Fail('is_host');
    if (!showOut(id, b.id)) throw new Fail('not_member', 404);
    recheckBoard(id);
    return c.json({ ok: true });
  });
  // a co-host runs the board like its owner: for somebody who has been let in already, with or without an account
  app.post('/api/boards/:id/host', async (c) => {
    let { id } = need(c, 'owner');
    const b = await body(c, z.object({ id: z.string().min(1).max(80), on: z.boolean() }));
    ({ id } = need(c, 'owner'));
    if (rankOn(b.id, id) === 4) throw new Fail('manages');
    if (b.on) {
      const name = nameHere(id, b.id);
      if (!name || banned(id, b.id)) throw new Fail('not_member', 404);
      if (hostsOf(id).length >= 50) throw new Fail('too_many');
      setHost(id, b.id, name);
    } else setHost(id, b.id, null);
    recheckBoard(id);
    openRoom(id)?.hosts();
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/back', async (c) => {
    let { id } = need(c, 'owner');
    const b = await body(c, z.object({ id: z.string().min(1).max(80) }));
    ({ id } = need(c, 'owner'));
    letBack(id, b.id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/admit', async (c) => {
    let { id } = need(c, 'owner');
    const b = await body(c, z.object({ id: z.string().min(1).max(80) }));
    ({ id } = need(c, 'owner'));
    admit(id, b.id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/door', async (c) => {
    let { id } = need(c, 'owner');
    const b = await body(c, z.object({ on: z.boolean() }));
    ({ id } = need(c, 'owner'));
    setDoor(id, b.on);
    return c.json({ ok: true });
  });
  /* only whoever manages the board, not a co-host: this decides which companies get to see what is on it */
  app.post('/api/boards/:id/own-ai', async (c) => {
    let { id } = chief(c);
    const b = await body(c, z.object({ on: z.boolean() }));
    ({ id } = chief(c));
    setAgents(id, b.on);
    recheckBoard(id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/pass', async (c) => {
    let { id, w } = need(c, 'owner');
    const b = await body(c, z.object({ password: z.string().trim().min(4).max(100).nullable() }));
    ({ id, w } = need(c, 'owner'));
    if (b.password && limited('setpass:' + w.id, 30, 600e3)) throw new Fail('slow_down', 429);
    const hash = b.password ? await hashPass(b.password) : null;
    need(c, 'owner');
    setPass(id, hash);
    return c.json({ ok: true });
  });
  // the page of somebody who waits asks this every few seconds
  app.get('/api/boards/:id/door', (c) => {
    const id = c.req.param('id');
    const w = who(c, id);
    if (roleOf(w, id)) return c.json({ state: 'in' });
    const s = stopped(w, id);
    if (s !== 'waiting') return c.json({ state: s ? 'out' : 'none' });
    knock(id, w!.guest!.id, w!.guest!.name);
    return c.json({
      state: 'wait',
      title: one('SELECT title FROM boards WHERE id=?', id)?.title,
      move: moveNews() ?? undefined,
    });
  });
  onDoor((id) => openRoom(id)?.door());
  app.delete('/api/boards/:id/members/:uid', (c) => {
    const { id, w } = need(c, 'owner');
    if (rankOn(c.req.param('uid'), id) === 4 && (!w.user || rankOn(w.user.id, id) !== 4)) throw new Fail('manages');
    setHost(id, c.req.param('uid'), null);
    run('DELETE FROM members WHERE board_id=? AND user_id=?', id, c.req.param('uid'));
    recheckBoard(id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/owner', async (c) => {
    let { id, w } = chief(c);
    if (isDemo(w.user)) throw new Fail('demo_link', 403);
    if (spaceOf(id)) throw new Fail('space_board');
    /* a board of a space has no person as its owner: there is "manage" instead */ const b = await body(
      c,
      z.object({ id: z.string().max(80) }),
    );
    ({ id, w } = chief(c));
    if (isDemo(w.user)) throw new Fail('demo_link', 403);
    if (spaceOf(id)) throw new Fail('space_board');
    if (!one('SELECT 1 FROM members WHERE board_id=? AND user_id=?', id, b.id)) throw new Fail('not_member');
    /* whether others may bring their own AI is for the new owner to say */
    run('UPDATE boards SET owner_id=?, agents=0 WHERE id=?', b.id, id);
    run('DELETE FROM members WHERE board_id=? AND user_id=?', id, b.id);
    run(
      "INSERT INTO members(board_id,user_id,role) VALUES(?,?,'edit') ON CONFLICT DO UPDATE SET role='edit'",
      id,
      w.id,
    );
    run('DELETE FROM hosts WHERE board_id=?', id);
    /* the new owner chooses their own co-hosts */ recheckBoard(id);
    return c.json({ ok: true });
  });
  // The name of the board for somebody who holds its link and has not come in yet
  app.post('/api/boards/:id/peek', async (c) => {
    const id = c.req.param('id');
    const k = 'enter:' + ip(c);
    if (spent(k, 30, 600e3) || limited('peek:' + ip(c), 1000, 600e3)) throw new Fail('slow_down', 429);
    const b = await body(c, z.object({ key: z.string().max(100) }));
    if (!one('SELECT 1 FROM links WHERE board_id=? AND token=?', id, b.key) || !boardExists(id)) {
      limited(k, 30, 600e3);
      throw new Fail('bad_link', 403);
    }
    if (passOf(id) && !knownHere(c, id)) return c.json({ title: '', pass: true });
    return c.json({ title: one('SELECT title FROM boards WHERE id=?', id)!.title });
  });
  app.post('/api/boards/:id/enter', async (c) => {
    const id = c.req.param('id');
    const k = 'enter:' + ip(c);
    if (spent(k, 30, 600e3) || limited('guest:' + ip(c), 1000, 600e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({ key: z.string().max(100), name: Name, password: z.string().max(200).optional() }),
    );
    const l = one('SELECT id FROM links WHERE board_id=? AND token=?', id, b.key);
    if (!l || !boardExists(id)) {
      limited(k, 30, 600e3);
      throw new Fail('bad_link', 403);
    }
    if (resting(id)) throw new Fail('demo_rest', 403);
    if (packed(id, who(c, id)?.id ?? '')) throw new Fail('demo_people', 403);
    const h = passOf(id);
    if (h && !knownHere(c, id)) {
      const p = b.password?.trim();
      if (!p) throw new Fail('link_pass', 403);
      /* A try counts before it is checked, so many at once do not slip through; a right one is taken back. */ const mine = `pass:${id}:${ip(c)}`,
        whole = 'pass:' + id;
      if (limited(mine, 60, 600e3) || limited(whole, 600, 600e3)) throw new Fail('slow_down', 429);
      if (!(await checkPass(p, h))) throw new Fail('bad_link_pass', 403);
      forgive(mine);
      forgive(whole);
    }
    if (!boardExists(id) || !one('SELECT 1 FROM links WHERE id=? AND board_id=? AND token=?', l.id, id, b.key))
      throw new Fail('bad_link', 403);
    if (resting(id)) throw new Fail('demo_rest', 403);
    if (passOf(id) !== h && !knownHere(c, id)) throw new Fail('link_pass', 403);
    if (packed(id, who(c, id)?.id ?? '')) throw new Fail('demo_people', 403);
    const r = enterGuest(c, id, l.id, b.name);
    if (r === 'out') throw new Fail('shown_out', 403);
    return c.json({ ok: true, wait: r === 'wait' });
  });

  // files
  app.post('/api/boards/:id/files', async (c) => {
    let { id, w } = need(c, 'edit');
    const most = isDemo(w.user) ? Math.min(env.maxUpload, 5 * 1024 * 1024) : env.maxUpload;
    if (+(c.req.header('content-length') ?? 0) > most) throw new Fail('too_big', 413);
    const b = Buffer.from(await c.req.arrayBuffer());
    ({ id, w } = need(c, 'edit'));
    if (b.length > most) throw new Fail('too_big', 413);
    if (!fits(id, b.length)) throw new Fail('files_full', 413);
    const src = saveFile(b, id, (s) => adds(s, w.id));
    if (!src) throw new Fail('file_type');
    return c.json({ src });
  });
  // A link card asks once for the title and a picture of its page. Only public web addresses are fetched, see preview.ts
  app.post('/api/boards/:id/link', async (c) => {
    let { id, w } = need(c, 'edit');
    const b = await body(c, z.object({ url: z.string().max(2000) }));
    ({ id, w } = need(c, 'edit'));
    if (!webUrl(b.url)) throw new Fail('bad_link');
    if (limited('link:' + ip(c), 40, 60e3)) throw new Fail('slow_down', 429);
    // on a board of a demo visitor the card stays plain: pictures of strangers' pages should not land on this server
    if (
      one('SELECT 1 FROM boards b JOIN users o ON o.id=b.owner_id WHERE b.id=? AND o.email LIKE ?', id, '%' + DEMO_MAIL)
    )
      return c.json({ title: null, desc: null, src: null });
    const p = await linkPreview(b.url);
    need(c, 'edit');
    const src = p.image && fits(id, p.image.length) ? saveFile(p.image, id, (s) => adds(s, w.id)) : null;
    return c.json({ title: p.title ?? null, desc: p.desc ?? null, src: src && !src.endsWith('.pdf') ? src : null });
  });
  // Next to a PDF the browser that adds it leaves a picture of each page on show and the text of all pages. See `leaves`: not everybody who edits may
  app.post('/api/boards/:id/files/:file/page/:n', async (c) => {
    const n0 = need(c, 'edit'),
      { id } = n0;
    leaves(n0, c.req.param('file'));
    const f = filePath(`/f/${id}/${c.req.param('file')}`);
    const n = +c.req.param('n');
    if (!f?.endsWith('.pdf') || !existsSync(f) || !(Number.isInteger(n) && n > 0 && n < 5000))
      throw new Fail('gone', 404);
    const b = Buffer.from(await c.req.arrayBuffer());
    leaves(need(c, 'edit'), c.req.param('file'));
    if (b.length > 8e6 || b.subarray(0, 3).toString('hex') !== 'ffd8ff' || tooManyPixels(b))
      throw new Fail('file_type');
    const p = f.replace(/\.pdf$/, `.p${n}.jpg`);
    if (!existsSync(p)) {
      if (!fits(id, b.length)) throw new Fail('files_full', 413);
      writeFileSync(p, b);
    }
    return c.json({ ok: true });
  });
  // The browser that adds a picture, or first meets one without it, leaves a small copy for looking from afar
  app.post('/api/boards/:id/files/:file/small', async (c) => {
    const n0 = need(c, 'edit'),
      { id } = n0;
    leaves(n0, c.req.param('file'));
    const f = filePath(`/f/${id}/${c.req.param('file')}`);
    if (!f || /\.(gif|pdf)$|\.s\.\w+$/.test(f) || !existsSync(f)) throw new Fail('gone', 404);
    const b = Buffer.from(await c.req.arrayBuffer());
    leaves(need(c, 'edit'), c.req.param('file'));
    const jpg = f.endsWith('.jpg'),
      d = pixels(b);
    if (
      b.length > 1e6 ||
      !d ||
      Math.max(d.w, d.h) > 512 ||
      b.subarray(0, 3).toString('hex') !== (jpg ? 'ffd8ff' : '89504e')
    )
      throw new Fail('file_type');
    const s = f.replace(/\.\w+$/, jpg ? '.s.jpg' : '.s.png');
    if (!existsSync(s)) {
      if (!fits(id, b.length)) throw new Fail('files_full', 413);
      writeFileSync(s, b);
    }
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/files/:file/text', async (c) => {
    const n0 = need(c, 'edit'),
      { id } = n0;
    leaves(n0, c.req.param('file'));
    const f = textPath(`/f/${id}/${c.req.param('file')}`);
    if (!f || !existsSync(f.replace(/\.txt\.json$/, '.pdf'))) throw new Fail('gone', 404);
    if (+(c.req.header('content-length') ?? 0) > 12e6) throw new Fail('too_big', 413);
    const b = await body(c, z.object({ pages: z.array(z.string().max(200000)).max(5000) }));
    leaves(need(c, 'edit'), c.req.param('file'));
    if (!existsSync(f)) {
      const t = JSON.stringify(b.pages);
      if (!fits(id, Buffer.byteLength(t))) throw new Fail('files_full', 413);
      writeFileSync(f, t);
    }
    return c.json({ ok: true });
  });
  // Pasting from another board brings the files along, if the person may see that board
  app.post('/api/boards/:id/files/copy', async (c) => {
    let { id, w } = need(c, 'edit');
    const b = await body(c, z.object({ src: z.string().max(200) }));
    ({ id, w } = need(c, 'edit'));
    const from = b.src.split('/')[2] ?? '';
    const f = roleOf(who(c, from), from) && filePath(b.src);
    if (!f || !existsSync(f)) throw new Fail('gone', 404);
    if (!fits(id, copySize(b.src, id))) throw new Fail('files_full', 413);
    const had = existsSync(path.join(DATA, 'files', id, path.basename(f)));
    const src = copyFile(b.src, id);
    if (!src) throw new Fail('gone', 404);
    if (!had) adds(src, w.id);
    return c.json({ src });
  });
  app.get('/f/:id/:file', async (c) => {
    need(c, 'view');
    const f = filePath(c.req.path),
      there = !!f && existsSync(f);
    const p = there ? f : f && largeOf(f);
    if (!p) return c.notFound();
    return fileAnswer(c, p, {
      'Content-Type': mimeOf(p),
      'Cache-Control': there ? 'private, max-age=31536000, immutable' : 'private, max-age=60',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
  });

  // comments: written by the server, so people with a "comment" link never get write access to the board itself
  app.post('/api/boards/:id/comments', async (c) => {
    let { id, w, role } = need(c, 'comment');
    if (limited('com:' + w.id, 60, 60e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({
        thread: z.string().optional(),
        text: z.string().max(4000).optional(),
        el: z.string().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        resolve: z.boolean().optional(),
      }),
    );
    ({ id, w, role } = need(c, 'comment'));
    return c.json({ id: postComment(room(id), w, b, roleRank[role] >= roleRank.edit).id });
  });
  // moving a comment: whoever wrote it, or anyone who may edit. On an element it belongs to the element, elsewhere it is a thread of its own
  app.patch('/api/boards/:id/comments/:tid', async (c) => {
    let { id, w, role } = need(c, 'comment');
    if (limited('com:' + w.id, 60, 60e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({
        x: z.number().min(-1e7).max(1e7),
        y: z.number().min(-1e7).max(1e7),
        el: z.string().max(80).optional(),
      }),
    );
    ({ id, w, role } = need(c, 'comment'));
    const r = room(id);
    const t = readThread(r.doc, c.req.param('tid'));
    if (!t) throw new Fail('gone', 404);
    if (roleRank[role] < roleRank.edit && (t.msgs[0].uid !== w.id || t.msgs[0].agent)) throw new Fail('role', 403);
    const v = r.view(roleRank[role] >= roleRank.edit);
    const e = b.el ? v.els.get(b.el) : undefined;
    if (b.el && !e) throw new Fail('gone', 404);
    r.doc.transact(() => threadsMap(r.doc).set(t.id, { ...t, ...pinTo(b, e, v.get) }), 'server');
    return c.json({ ok: true });
  });
  app.delete('/api/boards/:id/comments/:tid', (c) => {
    const { id, w, role } = need(c, 'comment');
    const r = room(id);
    const t = readThread(r.doc, c.req.param('tid'));
    if (t && role !== 'owner' && (t.msgs[0]?.uid !== w.id || t.msgs[0].agent)) throw new Fail('role', 403);
    if (t) r.doc.transact(() => threadsMap(r.doc).delete(t.id), 'server');
    return c.json({ ok: true });
  });

  const own = (c: Context) => {
    const { id, w, role } = need(c, 'comment');
    const r = room(id);
    const t = readThread(r.doc, c.req.param('tid')!);
    const m = t?.msgs.find((x) => x.id === c.req.param('mid'));
    if (!t || !m) throw new Fail('gone', 404);
    return { r, t, m, mine: m.uid === w.id && !m.agent, owner: role === 'owner' };
  };
  app.patch('/api/boards/:id/comments/:tid/:mid', async (c) => {
    let { r, t, m, mine } = own(c);
    if (!mine) throw new Fail('role', 403);
    const b = await body(c, z.object({ text: z.string().trim().min(1).max(4000) }));
    ({ r, t, m, mine } = own(c));
    if (!mine) throw new Fail('role', 403);
    if (Buffer.byteLength(b.text) > Buffer.byteLength(m.text)) commentRoom(r, Buffer.byteLength(b.text));
    r.doc.transact(
      () =>
        threadsMap(r.doc).set(t.id, {
          ...t,
          msgs: t.msgs.map((x) => (x.id === m.id ? { ...x, text: b.text, edited: true } : x)),
        }),
      'server',
    );
    return c.json({ ok: true });
  });
  app.delete('/api/boards/:id/comments/:tid/:mid', (c) => {
    const { r, t, m, mine, owner } = own(c);
    if (!mine && !owner) throw new Fail('role', 403);
    const msgs = t.msgs.filter((x) => x.id !== m.id);
    r.doc.transact(
      () => (msgs.length ? threadsMap(r.doc).set(t.id, { ...t, msgs }) : threadsMap(r.doc).delete(t.id)),
      'server',
    );
    return c.json({ ok: true });
  });

  // dot voting: ballots stay on the server until the vote ends
  /** A finished vote stays in the history of the board, without the long list of what could be voted on. */
  const keepRound = (r: ReturnType<typeof room>, { only: _only, ...v }: Vote) => {
    const l = r.meta().votes ?? [];
    if (!l.some((x) => x.id === v.id)) metaMap(r.doc).set('votes', [...l, v].slice(-MAX_ROUNDS));
  };
  /* a browser writes the number of the vote into the board, so the board is always asked for too */ const tally = (
    b: string,
    v: string,
  ) =>
    one(
      'SELECT coalesce(sum(n),0) cast_n, count(DISTINCT voter) voters FROM votes WHERE board_id=? AND vote_id=? AND n>0',
      b,
      v,
    );
  app.post('/api/boards/:id/vote/start', async (c) => {
    let { id, w } = head(c);
    if (limited('vote:' + w.id, 120, 60e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({
        per: z.number().int().min(1).max(50),
        max: z.number().int().min(1).max(50).optional(),
        title: z.string().trim().max(120).optional(),
        only: z.array(z.string()).max(5000).optional(),
        notes: z.boolean().optional(),
        frame: z.string().optional(),
      }),
    );
    ({ id, w } = head(c));
    const r = room(id);
    const els = r.els();
    const only = b.only?.filter((x) => els.has(x));
    if (b.only && !only!.length) throw new Fail('gone');
    const v: Vote = {
      id: newId(),
      on: true,
      per: b.per,
      by: w.name,
      host: w.id,
      at: Date.now(),
      ...(b.notes && !only ? { notes: true } : {}),
      voters: 0,
      cast: 0,
      ...(b.max ? { max: b.max } : {}),
      ...(b.title ? { title: b.title } : {}),
      ...(only ? { only } : {}),
      ...(b.frame ? { frame: b.frame } : {}),
    };
    r.doc.transact(() => {
      const last = r.meta().vote;
      if (last && !last.on) keepRound(r, last);
      metaMap(r.doc).delete('show');
      metaMap(r.doc).set('vote', v);
    }, 'server');
    return c.json({ ok: true });
  });
  app.get('/api/boards/:id/vote', (c) => {
    const { id, w } = need(c, 'view');
    const v = room(id).meta().vote;
    return c.json(
      v
        ? Object.fromEntries(
            all('SELECT el,n FROM votes WHERE board_id=? AND vote_id=? AND voter=? AND n>0', id, v.id, w.id).map(
              (r) => [r.el, r.n],
            ),
          )
        : {},
    );
  });
  app.post('/api/boards/:id/vote', async (c) => {
    let { id, w } = need(c, 'comment');
    const b = await body(c, z.object({ el: z.string(), n: z.number().int().min(0).max(50) }));
    ({ id, w } = need(c, 'comment'));
    const r = room(id);
    const v = r.meta().vote;
    // the same rules as in the browser (shared/vote.ts): not what is covered or lies under a cover, not outside the frame of the step, and votes on what is gone are free again
    const mine = all<{ el: string; n: number }>(
      'SELECT el,n FROM votes WHERE board_id=? AND vote_id=? AND voter=?',
      id,
      v?.id ?? '',
      w.id,
    ).map((x) => [x.el, x.n] as const);
    const d = ballot(v, r.els(), b.el, b.n, mine);
    if ('no' in d) throw new Fail(d.no);
    if (!v) throw new Fail('closed');
    run(
      'INSERT INTO votes(board_id,vote_id,voter,el,n) VALUES(?,?,?,?,?) ON CONFLICT DO UPDATE SET n=excluded.n WHERE board_id=excluded.board_id',
      id,
      v.id,
      w.id,
      b.el,
      b.n,
    );
    const t = tally(id, v.id);
    r.doc.transact(() => metaMap(r.doc).set('vote', { ...v, voters: t.voters, cast: t.cast_n }), 'server');
    return c.json({ left: d.left });
  });
  // reactions on notes: written by the server for the same reason as comments
  app.post('/api/boards/:id/react', async (c) => {
    let { id, w } = need(c, 'comment');
    if (limited('rx:' + w.id, 120, 60e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({ el: z.string(), r: z.enum(NOTE_REACTIONS as [string, ...string[]]), on: z.boolean() }),
    );
    ({ id, w } = need(c, 'comment'));
    const r = room(id);
    const v = r.view(false);
    const e = v.els.get(b.el);
    const pv = v.meta.priv?.id;
    if (!e || e.t !== 'sticky' || (pv && e.pv === pv && e.uid !== w.id)) throw new Fail('gone', 404);
    const rest = (r.els().get(b.el)?.rx ?? []).filter((x) => x.e !== b.r || x.u !== w.id);
    const rx = b.on ? [...rest, { e: b.r, u: w.id, n: w.name }] : rest;
    r.doc.transact(() => patchEl(r.doc, b.el, { rx: rx.length ? rx : undefined }), 'server');
    return c.json({ ok: true });
  });
  // raised hands: everyone on the board may raise and lower their own, who leads may lower any (`who`, or '*' for all)
  app.post('/api/boards/:id/hand', async (c) => {
    let { id, w, role } = need(c, 'view');
    if (limited('hand:' + w.id, 60, 60e3)) throw new Fail('slow_down', 429);
    const b = await body(c, z.object({ up: z.boolean(), who: z.string().max(80).optional() }));
    ({ id, w, role } = need(c, 'view'));
    const own = !b.who || b.who === w.id;
    if (!own && (b.up || !leads(role)))
      throw new Fail(!b.up && roleRank[role] >= roleRank.edit ? 'leads' : 'role', 403);
    const r = room(id);
    const old = (r.meta().hands ?? []).filter((h) => Date.now() - h.at < 12 * 3600e3);
    if (b.up && old.some((h) => h.u === w.id)) return c.json({ ok: true });
    const l = b.up
      ? [...old, { u: w.id, n: w.name, at: Date.now() }].slice(0, 500)
      : b.who === '*'
        ? []
        : old.filter((h) => h.u !== (b.who ?? w.id));
    r.doc.transact(() => (l.length ? metaMap(r.doc).set('hands', l) : metaMap(r.doc).delete('hands')), 'server');
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/vote/stop', (c) => {
    const { id } = head(c);
    const r = room(id);
    const v = r.meta().vote;
    if (!v?.on) return c.json({ ok: true });
    const t = tally(id, v.id);
    const results = Object.fromEntries(
      all('SELECT el,sum(n) n FROM votes WHERE board_id=? AND vote_id=? GROUP BY el HAVING sum(n)>0', id, v.id).map(
        (x) => [x.el, x.n],
      ),
    );
    const end: Vote = { ...v, on: false, voters: t.voters, cast: t.cast_n, results };
    r.doc.transact(() => {
      metaMap(r.doc).set('vote', end);
      keepRound(r, end);
    }, 'server');
    return c.json({ ok: true });
  });

  // questions: answers and the right options stay on the server until the result is shown, and nobody learns who answered what (ask.ts)
  const asks = (c: Context, r: Role, per = 60) => {
    const x = r === 'owner' ? head(c) : need(c, r);
    if (per && limited(`ask:${x.id}:${x.w.id}`, per, 60e3)) throw new Fail('slow_down', 429);
    return { ...x, el: c.req.param('el') ?? '', r: room(x.id) };
  };
  app.get('/api/boards/:id/ask', (c) => {
    const { id, w } = need(c, 'view');
    return c.json({ mine: mine(room(id), w.id) });
  });
  app.get('/api/boards/:id/ask/:el/right', (c) => {
    const { r, el, w, role } = asks(c, 'owner', 120);
    return c.json(marksFor(r, el, w.id, role));
  });
  app.post('/api/boards/:id/ask/:el/right', async (c) => {
    let { r, el, w, role } = asks(c, 'owner');
    const b = await body(c, z.object({ right: z.array(z.string().max(500)).max(ASK_MAX_OPTS) }));
    ({ r, el, w, role } = asks(c, 'owner', 0));
    return c.json({ right: setMarks(r, el, b.right, w.id, role) });
  });
  app.post('/api/boards/:id/ask/marks', async (c) => {
    let { id, w, role } = asks(c, 'owner');
    const b = await body(
      c,
      z.object({
        from: z.string().max(80).optional(),
        pairs: z.array(z.tuple([z.string().max(80), z.string().max(80)])).max(2000),
      }),
    );
    ({ id, w, role } = asks(c, 'owner', 0));
    const from = b.from ?? id;
    const there = from === id ? role : roleOf(who(c, from), from);
    if (!there || roleRank[there] < roleRank.edit) throw new Fail('role', 403);
    const els = room(id).els();
    copyMarks(
      from,
      id,
      b.pairs.filter(([, to]) => {
        const e = els.get(to);
        return !e || (e.t === 'ask' && !e.st);
      }),
      from === id ? w.id : who(c, from)!.id,
      there,
    );
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/ask/:el/start', (c) => {
    const { r, el, w } = asks(c, 'owner');
    startAsk(r, el, w.id);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/ask/:el/show', (c) => {
    const { r, el, w, role } = asks(c, 'owner');
    showAsk(r, el, w.id, role);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/ask/:el/again', async (c) => {
    let { r, el, w, role } = asks(c, 'owner');
    const b = await body(c, z.object({ open: z.boolean().optional() }));
    ({ r, el, w, role } = asks(c, 'owner', 0));
    againAsk(r, el, w.id, role, b.open !== false);
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/ask/:el/answer', async (c) => {
    let { r, el, w } = asks(c, 'comment', 90);
    const b = await body(
      c,
      z.object({ value: z.union([z.number().int().min(0).max(8), z.array(z.string().max(200)).max(3)]) }),
    );
    ({ r, el, w } = asks(c, 'comment', 0));
    return c.json({ mine: answerAsk(r, el, w.id, b.value) });
  });

  // history
  app.get('/api/boards/:id/history', (c) => {
    const { id } = need(c, 'edit');
    return c.json(
      all('SELECT id,at,label,by_name "by",auto,count FROM snapshots WHERE board_id=? ORDER BY at DESC LIMIT 200', id),
    );
  });
  app.post('/api/boards/:id/history', async (c) => {
    let { id, w } = need(c, 'edit');
    const b = await body(c, z.object({ label: z.string().trim().max(120).optional() }));
    ({ id, w } = need(c, 'edit'));
    if (limited('snap:' + id, 10, 60e3)) throw new Fail('slow_down', 429);
    if (one('SELECT count(*) n FROM snapshots WHERE board_id=? AND auto=0', id)!.n >= 200)
      throw new Fail('history_full');
    // the new version counts too: the last one before the limit must not go far over it
    if (!spare() || !room(id).snapshot(b.label || null, w.name, false, (n) => keeps(id, n)))
      throw new Fail('history_full');
    return c.json({ ok: true });
  });
  app.post('/api/boards/:id/history/:sid', (c) => {
    const { id, w } = head(c);
    // going back packs and unpacks the whole board, and leaves a copy of what was there
    if (limited('restore:' + w.id, 10, 60e3)) throw new Fail('slow_down', 429);
    if (!room(id).restore(c.req.param('sid'), w.name, true)) throw new Fail('gone', 404);
    return c.json({ ok: true });
  });

  // export
  // the picture for a choice that is not saved yet: what=now, auto, all, or a part of the board as x,y,width
  app.get('/api/boards/:id/face', async (c) => {
    const { id, w: me } = head(c);
    if (limited('face:' + me.id, 120, 60e3)) throw new Fail('slow_down', 429);
    const w = c.req.query('what') ?? 'now',
      n = w.split(',').map(Number);
    const cut = n.length === 3 ? FACE.safeParse({ x: n[0], y: n[1], w: n[2], h: n[2] / 1.6 }) : null;
    if (cut ? !cut.success : !['now', 'auto', 'all'].includes(w)) throw new Fail('bad_request', 400);
    const r = await tryFace(
      id,
      cut?.success ? cut.data : w === 'auto' ? undefined : (w as 'now' | 'all'),
      c.req.query('night') === '1',
    );
    if (!r) return c.body(null, 204);
    const b = r.box;
    return c.body(r.png as any, 200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'no-store',
      'X-HandyBoard-Box': [b.x, b.y, b.w, b.h].join(),
      'X-HandyBoard-Face': r.face === 'all' ? 'all' : r.face ? 'own' : 'auto',
    });
  });
  app.get('/api/boards/:id/thumb', async (c) => {
    const { id, w } = need(c, 'view');
    const u = one('SELECT updated FROM boards WHERE id=?', id).updated;
    const night = c.req.query('night') === '1';
    const tag = `"${u}${night ? 'n' : ''}"`;
    if (c.req.header('if-none-match') === tag)
      return c.body(null, 304, { ETag: tag, 'Cache-Control': 'private, no-cache' });
    // enough for a long list that refreshes itself; a picture that is already drawn costs little, one that is not waits in the line of this person
    if (limited('thumb:' + w.id, 600, 60e3)) throw new Fail('slow_down', 429);
    const png = await (drawn(id, u, night)
      ? thumb(id, u, night)
      : (preview(w.id, () => thumb(id, u, night)) ??
        (() => {
          throw new Fail('slow_down', 429);
        })()));
    return png
      ? c.body(png as any, 200, { 'Content-Type': 'image/png', ETag: tag, 'Cache-Control': 'private, no-cache' })
      : c.body(null, 204);
  });
  // Hidden elements stay out of pictures; only editors get them in the text and JSON exports
  app.get('/api/boards/:id/export/:fmt', async (c) => {
    const { id, role, w } = need(c, 'view');
    if (limited('export:' + w.id, 40, 60e3)) throw new Fail('slow_down', 429);
    const f0 = c.req.param('fmt');
    const { els, get, meta, threads, hidden } = room(id).view(
      roleRank[role] >= roleRank.edit && (f0 === 'json' || f0 === 'md'),
    );
    const list = [...els.values()];
    const f = c.req.param('fmt');
    const n =
      (meta.title || 'board')
        .replace(/[^\p{L}\p{N} _.-]/gu, '')
        .trim()
        .slice(0, 80) || 'board';
    const dl = (e: string, t: string) => ({
      'Content-Type': t,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(n + '.' + e)}`,
    });
    if (f === 'md')
      return c.body(
        outline(meta, els, get, { ids: false, threads, hidden }),
        200,
        dl('md', 'text/markdown; charset=utf-8'),
      );
    if (f === 'json') {
      const j = boardJson(
        id,
        meta.title,
        list,
        undefined,
        roleRank[role] >= roleRank.edit ? allMarks(id, els, w.id, role) : {},
      );
      return c.body(j.text, 200, {
        ...dl('handyboard.json', 'application/json'),
        'X-HandyBoard-Left': String(j.left),
        'X-HandyBoard-Private': String(meta.priv ? list.filter((e) => e.pv === meta.priv!.id).length : 0),
      });
    }
    if (f === 'svg') {
      // the whole file is made in one go and held until it is sent: fewer of them, and the pictures inside have a budget
      if (limited('svg:' + w.id, 6, 60e3)) throw new Fail('slow_down', 429);
      return c.body(
        svgOf(id, list, get, undefined, undefined, undefined, undefined, undefined, SVG_BYTES).svg,
        200,
        dl('svg', 'image/svg+xml'),
      );
    }
    if (f === 'png' && list.length > 10000) throw new Fail('png_big', 413);
    if (f === 'png')
      return c.body(
        (await pngOf(id, list, get, { max: 6000, scale: 2, wait: 15 })) as any,
        200,
        dl('png', 'image/png'),
      );
    throw new Fail('format', 404);
  });
}
