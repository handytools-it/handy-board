// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Hono } from 'hono';
import * as z from 'zod';
import { all, one, run } from './db';
import { agentsOff, limited, secretToken, sha, userRole, who } from './auth';
import { newId, type Msg, type Thread } from '../shared/types';
import { onRecheck, openRoom, room } from './rooms';
import type { Actor } from './tools';
import { seen } from './awake';
import { agentsFull } from './agents';

/**
 * A person writes to their own agent on the board, the way one writes to somebody in a chat. The agent is a program the person started
 * (Claude Code or another one). It joins by calling wait_for_message and gets the message as the answer, so an agent that waits costs nothing.
 * The talk belongs to one person and one board. Nobody else on the board sees it and nobody else can give this agent orders.
 */
export interface Said {
  id: string;
  by: 'me' | 'agent';
  name: string;
  text: string;
  at: number;
  taken: number | null;
  sel?: string[];
}
interface Seat {
  board: string;
  user: string;
  token: string;
  name: string;
  since: number;
  seen: number;
  wake: ((why: 'message' | 'end' | 'other' | 'cut') => void) | null;
  busy: boolean;
  doing: string;
  stop: boolean;
  ended: boolean;
  call?: string | number;
  gone?: NodeJS.Timeout;
}
const seats = new Map<string, Seat>();
const at = (board: string, user: string) => `${board}|${user}`;
/** How long one call may wait before it comes back with nothing. Programs of agents cut off calls that take very long. */
const WAIT = +(process.env.AGENT_WAIT_MS || 10 * 60e3),
  BACK = 90e3,
  LOST = 45 * 60e3;

// only where somebody has the board open: a board that is gone, or that nobody looks at, is not loaded for this
const tell = (s: { board: string; user: string }) => {
  const r = openRoom(s.board);
  if (r) for (const c of r.conns) if (c.who === s.user) r.json({ t: 'talk' }, c);
};
const drop = (s: Seat) => {
  clearTimeout(s.gone);
  if (seats.get(at(s.board, s.user)) === s) seats.delete(at(s.board, s.user));
  openRoom(s.board)?.unbot(s.name);
  tell(s);
};
const leaveIn = (s: Seat, ms: number) => {
  clearTimeout(s.gone);
  s.gone = setTimeout(() => drop(s), ms);
  s.gone.unref();
};
// an agent that thinks for a while must not vanish from the list of people
setInterval(() => {
  for (const s of seats.values()) openRoom(s.board)?.bot(s.name, { doing: s.busy ? 'working' : 'waiting' });
}, 12e3).unref();

const next = (board: string, user: string) =>
  all(
    'SELECT * FROM talk WHERE board_id=? AND user_id=? AND by=? AND taken IS NULL ORDER BY at, rowid',
    board,
    user,
    'me',
  );
const add = (
  board: string,
  user: string,
  by: Said['by'],
  name: string,
  text: string,
  sel: string[] = [],
  how?: string,
) => {
  const id = newId();
  run(
    'INSERT INTO talk(id,board_id,user_id,by,name,text,how,sel,at) VALUES(?,?,?,?,?,?,?,?,?)',
    id,
    board,
    user,
    by,
    name,
    text,
    how ?? null,
    JSON.stringify(sel),
    Date.now(),
  );
  run(
    'DELETE FROM talk WHERE board_id=? AND user_id=? AND rowid NOT IN (SELECT rowid FROM talk WHERE board_id=? AND user_id=? ORDER BY rowid DESC LIMIT 300)',
    board,
    user,
    board,
    user,
  );
  return id;
};

/** An invited agent says its own name. Agents connected by hand keep the name the person gave them. */
export function callMe(a: Actor, name: string) {
  const n = name.replace(/[\p{C}()<>]/gu, '').trim();
  const t = one('SELECT t.kind,u.name FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.id=?', a.tokenId!);
  if (!n || t?.kind !== 'invite') return a.name;
  run('UPDATE tokens SET name=? WHERE id=?', n, a.tokenId!);
  return `${n} (${t.name.split(' ')[0]})`;
}
export const OVER =
  'The user ended this session on the board. Say goodbye in one sentence and do not call wait_for_message again.';
/** The tool wait_for_message. Gives the text for the agent. */
export async function waitFor(
  a: Actor,
  board: string,
  reply: string | undefined,
  signal?: AbortSignal,
): Promise<string> {
  const key = at(board, a.userId);
  let s = seats.get(key);
  const now = Date.now();
  if (s && s.token !== a.tokenId) {
    if (s.wake || (s.busy && now - s.seen < 5 * 60e3))
      return `Another agent (${s.name}) already talks with the user on this board. Tell your user that, and do not call wait_for_message again.`;
    drop(s);
    s = undefined;
  }
  if (!s)
    seats.set(
      key,
      (s = {
        board,
        user: a.userId,
        token: a.tokenId!,
        name: a.name,
        since: now,
        seen: now,
        wake: null,
        busy: false,
        doing: '',
        stop: false,
        ended: false,
      }),
    );
  if (s.name !== a.name) {
    room(board).unbot(s.name);
    s.name = a.name;
  }
  const seat = s;
  seat.wake?.('other');
  seat.wake = null;
  seat.call = a.call;
  clearTimeout(seat.gone);
  seat.busy = false;
  seat.stop = false;
  seat.doing = '';
  seat.seen = now;
  if (reply?.trim()) add(board, a.userId, 'agent', a.name, reply.trim().slice(0, 8000));
  if (seat.ended) {
    drop(seat);
    return OVER;
  }
  room(board).bot(a.name, { doing: 'waiting' });
  tell(seat);
  let why: string = next(board, a.userId).length ? 'message' : '';
  if (!why)
    why = await new Promise<string>((done) => {
      const end = (w: string) => {
        clearTimeout(t);
        clearInterval(look);
        signal?.removeEventListener('abort', cut);
        if (seat.wake === end) seat.wake = null;
        done(w);
      };
      const cut = () => end('cut');
      const t = setTimeout(() => end('time'), WAIT);
      // access may be taken away while the agent sits and waits
      const look = setInterval(() => {
        if (!userRole(a.userId, board) || !one('SELECT 1 FROM tokens WHERE id=?', a.tokenId!)) end('end');
      }, 10e3);
      seat.wake = end;
      if (signal?.aborted) cut();
      else signal?.addEventListener('abort', cut);
    });
  const token = one('SELECT expires FROM tokens WHERE id=?', a.tokenId!);
  if (!userRole(a.userId, board) || !token || (token.expires && token.expires <= Date.now())) why = 'end';
  if (why === 'other') return 'You called wait_for_message again elsewhere, so this call ends. Do nothing about it.';
  if (why === 'cut') {
    leaveIn(seat, 6e3);
    return '';
  }
  if (why === 'end') {
    drop(seat);
    return OVER;
  }
  if (why === 'time') {
    leaveIn(seat, BACK);
    return 'No message yet. Call wait_for_message again now, and write nothing to the user in between.';
  }
  const l = next(board, a.userId);
  for (const m of l) run('UPDATE talk SET taken=? WHERE id=?', Date.now(), m.id);
  seat.busy = true;
  seat.seen = Date.now();
  seat.since = Date.now();
  leaveIn(seat, LOST);
  room(board).bot(a.name, { doing: 'working' });
  tell(seat);
  return `Your user wrote to you in the board app (board ${board}):\n\n${said(l)}Do it on this board. The user looks at the board, not at your program, so do not ask or report anything there. When you finish or need to ask something, call wait_for_message with reply: a short answer in the language of the message, plain text without Markdown.`;
}
export function giveUp(token: string, call: unknown) {
  for (const s of seats.values())
    if (s.token === token && s.wake && s.call !== undefined && s.call === call) s.wake('cut');
}
/** Every other tool call of an agent passes here: the panel shows what it does, and Stop works between two steps. */
export function step(a: Actor, tool: string): string | null {
  if (!a.tokenId) return null;
  seen(a.userId);
  for (const s of seats.values())
    if (s.token === a.tokenId && s.busy) {
      s.seen = Date.now();
      leaveIn(s, LOST);
      if (s.stop)
        return 'The user pressed Stop. Change nothing more. Call wait_for_message now with a reply that says in one sentence what is already done.';
      if (s.doing !== tool) {
        s.doing = tool;
        tell(s);
      }
    }
  return null;
}

/** A comment with @agent goes to the agent that sits on the board, but only when its own person wrote it. Comments of others wait in list_requests. */
export function mentioned(board: string, t: Thread, m: Msg): boolean {
  const s = m.uid ? seats.get(at(board, m.uid)) : undefined;
  if (
    !s ||
    !(/@(agent|ai)\b/i.test(m.text) || m.text.toLowerCase().includes('@' + s.name.replace(/ \(.*$/, '').toLowerCase()))
  )
    return false;
  add(board, m.uid!, 'me', m.by, m.text, [`thread:${t.id}`, ...(t.el ? [t.el] : [])]);
  s.wake?.('message');
  tell(s);
  return true;
}
const said = (l: any[]) => {
  const all_ = [...new Set(l.flatMap((m) => JSON.parse(m.sel || '[]') as string[]))],
    sel = all_.filter((x) => !x.startsWith('thread:')),
    th = all_.filter((x) => x.startsWith('thread:')).map((x) => x.slice(7));
  return `${l.map((m) => m.how || m.text).join('\n\n')}\n\n${th.length ? `Written as a comment on the board, thread ${th.join(', ')}. When it is done, answer in that thread with the comment tool.\n` : ''}${sel.length ? `Selected on the board when they wrote this: ${sel.map((x) => `{${x}}`).join(' ')}. Words like "this" or "these" mean the selection.\n` : ''}`;
};
/** What the person wrote during the work goes along with the result of the step, so a correction does not wait for the end of the task. */
export function heard(a: Actor): string {
  if (!a.tokenId) return '';
  for (const s of seats.values())
    if (s.token === a.tokenId && s.busy && !s.stop) {
      const l = next(s.board, s.user);
      if (!l.length) continue;
      for (const m of l) run('UPDATE talk SET taken=? WHERE id=?', Date.now(), m.id);
      tell(s);
      return `\n\n---\nYour user has just written this in your private chat, while you work. Take it into account from now on:\n${said(l)}`;
    }
  return '';
}

export function mountTalk(app: Hono) {
  // access taken away: the agent of that person leaves the board at once, also while it works
  onRecheck((board) => {
    for (const s of [...seats.values()])
      if ((!board || s.board === board) && !userRole(s.user, s.board)) {
        if (s.wake) s.wake('end');
        else drop(s);
      }
  });
  const me = (c: any) => {
    const u = who(c)?.user;
    const b = c.req.param('id');
    return !u
      ? { no: c.json({ error: 'login' }, 401) }
      : !userRole(u.id, b)
        ? { no: c.json({ error: agentsOff(u.id, b) ? 'agents_off' : 'no_access' }, 403) }
        : { u, b, s: seats.get(at(b, u.id)) };
  };
  app.get('/api/boards/:id/talk', (c) => {
    const m = me(c);
    if (m.no) return m.no;
    const s = m.s;
    return c.json({
      agent: s
        ? {
            name: s.name,
            s: s.busy ? (s.stop ? 'stop' : 'work') : 'wait',
            doing: s.doing,
            since: s.since,
            seen: s.seen,
          }
        : null,
      now: Date.now(),
      msgs: all(
        'SELECT id,by,name,text,at,taken,sel FROM talk WHERE board_id=? AND user_id=? ORDER BY rowid DESC LIMIT 100',
        m.b,
        m.u!.id,
      )
        .reverse()
        .map((x: any) => ({ ...x, sel: JSON.parse(x.sel || '[]') })),
    });
  });
  app.post('/api/boards/:id/talk', async (c) => {
    let m = me(c);
    if (m.no) return m.no;
    if (limited('talk:' + m.u!.id, 30, 60e3)) return c.json({ error: 'slow_down' }, 429);
    const b = z
      .object({
        text: z.string().trim().min(1).max(8000),
        how: z.string().max(8000).optional(),
        sel: z.array(z.string().max(60)).max(200).default([]),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    m = me(c);
    if (m.no) return m.no;
    if (!b.success) return c.json({ error: 'bad_input' }, 400);
    if (next(m.b!, m.u!.id).length >= 20) return c.json({ error: 'slow_down' }, 429);
    const id = add(m.b!, m.u!.id, 'me', m.u!.name, b.data.text, b.data.sel, b.data.how);
    m.s?.wake?.('message');
    tell({ board: m.b!, user: m.u!.id });
    return c.json({ id });
  });
  app.delete('/api/boards/:id/talk', (c) => {
    const m = me(c);
    if (m.no) return m.no;
    run('DELETE FROM talk WHERE board_id=? AND user_id=?', m.b, m.u!.id);
    tell({ board: m.b!, user: m.u!.id });
    return c.json({ ok: true });
  });
  /** Messages written before Stop and not read yet get taken = -1: they must not start the work again. */
  app.post('/api/boards/:id/talk/stop', (c) => {
    const m = me(c);
    if (m.no) return m.no;
    if (m.s?.busy) {
      m.s.stop = true;
      run('UPDATE talk SET taken=-1 WHERE board_id=? AND user_id=? AND by=? AND taken IS NULL', m.b, m.u!.id, 'me');
      tell(m.s);
    }
    return c.json({ ok: true });
  });
  /** The agent leaves the board. An agent that came with an invitation cannot come back with it. */
  app.post('/api/boards/:id/talk/end', (c) => {
    const m = me(c);
    if (m.no) return m.no;
    const s = m.s;
    if (s) {
      if (s.wake) s.wake('end');
      else {
        s.ended = s.stop = true;
        tell(s);
      }
      run("DELETE FROM tokens WHERE id=? AND kind='invite'", s.token);
      if (!one('SELECT 1 FROM tokens WHERE id=?', s.token)) drop(s);
    }
    run("DELETE FROM tokens WHERE user_id=? AND board_id=? AND kind='invite' AND used IS NULL", m.u!.id, m.b);
    return c.json({ ok: true });
  });
  /** A key for one agent, one board and one day. It goes into the command the person starts the agent with. */
  app.post('/api/boards/:id/talk/invite', async (c) => {
    let m = me(c);
    if (m.no) return m.no;
    if (limited('invite:' + m.u!.id, 20, 600e3)) return c.json({ error: 'slow_down' }, 429);
    const b = z
      .object({
        name: z.string().trim().max(60).default(''),
        level: z.enum(['read', 'propose', 'write']).default('write'),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    m = me(c);
    if (m.no) return m.no;
    if (!b.success) return c.json({ error: 'bad_input' }, 400);
    run(
      "DELETE FROM tokens WHERE user_id=? AND kind='invite' AND ((board_id=? AND used IS NULL) OR expires<?)",
      m.u!.id,
      m.b,
      Date.now(),
    );
    if (agentsFull(m.u!)) return c.json({ error: 'demo_agents' }, 403);
    if (one("SELECT count(*) n FROM tokens WHERE user_id=? AND kind='invite'", m.u!.id)!.n >= 50)
      return c.json({ error: 'many_tokens' }, 400);
    const t = 'kbb_' + secretToken(30);
    run(
      'INSERT INTO tokens(id,kind,user_id,name,hash,level,board_id,created,expires) VALUES(?,?,?,?,?,?,?,?,?)',
      newId(),
      'invite',
      m.u!.id,
      b.data.name || 'Agent',
      sha(t),
      b.data.level,
      m.b,
      Date.now(),
      Date.now() + 864e5,
    );
    return c.json({ token: t });
  });
}
