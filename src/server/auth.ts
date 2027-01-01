// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  hkdfSync,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { all, one, run } from './db';
import { banned, doorOn, isHost } from './door';
import { mayAgents, rankOn, ROLES } from './access';
import { can } from './rbac';
import { asleep } from './awake';
import { env } from './env';
import type { Role } from '../shared/types';
import { newId } from '../shared/types';

const kdf = promisify(scrypt) as (p: string, s: Buffer, l: number, o: object) => Promise<Buffer>;
const OPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export async function hashPass(p: string) {
  const s = randomBytes(16);
  return `${s.toString('base64url')}.${(await kdf(p.normalize('NFKC'), s, 32, OPT)).toString('base64url')}`;
}
export async function checkPass(p: string, h: string) {
  const [s, k] = h.split('.');
  const a = await kdf(p.normalize('NFKC'), Buffer.from(s, 'base64url'), 32, OPT);
  return timingSafeEqual(a, Buffer.from(k, 'base64url'));
}
export const DUMMY = await hashPass(randomBytes(9).toString('hex'));
export const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
export const secretToken = (n = 32) => randomBytes(n).toString('base64url');
export const same = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

const encKey = Buffer.from(hkdfSync('sha256', env.appSecret, 'handy-board', 'provider-keys', 32));
export function seal(s: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey, iv);
  const d = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64url');
}
export function unseal(s: string) {
  const b = Buffer.from(s, 'base64url');
  const c = createDecipheriv('aes-256-gcm', encKey, b.subarray(0, 12));
  c.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString('utf8');
}

export interface User {
  id: string;
  email: string;
  name: string;
  owner: number;
  role: string | null;
}
/** Demo accounts carry an address nobody can own or sign in with. */
export const DEMO_MAIL = '@demo.invalid';
export const isDemo = (u?: { email: string } | null) => !!u && u.email.endsWith(DEMO_MAIL);
/** A space owns boards through a row of its own in `users`. That row is not a person: it has no password, and nothing may ever sign in as it. */
export const SPACE_MAIL = '@space.invalid';
export const isSpace = (u?: { email: string } | null) => !!u && u.email.endsWith(SPACE_MAIL);
/** The one account of the local app. Its owner comes in with a one-time code from the app itself, so there is nothing to guard with a second step. */
export const isLocal = (u?: { email: string } | null) => env.local && u?.email === 'local@localhost';
/** Who is asking: a signed-in user, or a guest let in by a board link. */
export interface Who {
  id: string;
  name: string;
  user?: User;
  guest?: { board: string; link: string; id: string; name: string; as: string | null; wait: boolean };
}

const COOKIE = 'kb_session',
  GUEST = 'kb_guest_';
/** The local app: a request made on the owner's own computer, by its loopback name, and not passed on by a tunnel or a proxy. Tunnel programs sit on this computer too, so the address alone says nothing: they are told apart by the name that was asked for and by what they add to a request. */
const PASSED = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip', 'forwarded'];
export const LOOP = /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/;
/** Doors for the tunnels this app starts itself. Whoever comes through one is a guest, whatever the request says about itself, so not even the service that runs the tunnel can pass for the owner. */
export const gates = new Set<number>();
export const nearBy = (from: string | undefined, header: (n: string) => string | undefined, door?: number) =>
  !gates.has(door ?? 0) &&
  LOOP.test(from ?? '') &&
  /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(header('host') ?? '') &&
  !PASSED.some((h) => header(h));
export const near = (c: Context) =>
  nearBy(
    (c.env as any)?.incoming?.socket?.remoteAddress,
    (n) => c.req.header(n),
    (c.env as any)?.incoming?.socket?.localPort,
  );
/** The cookie of an account. In the local app it counts only on the owner's own computer: over the local network or a tunnel nobody is the owner, whatever they send. */
const account = (c: Context) => (env.local && !near(c) ? undefined : getCookie(c, COOKIE));
/** The same for a connection that is not a web request yet (the live board). */
export const cookiesOf = (req: {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string; localPort?: number };
}) => {
  const ck = parseCookies(String(req.headers.cookie ?? ''));
  return env.local &&
    !nearBy(
      req.socket.remoteAddress,
      (n) => {
        const v = req.headers[n];
        return Array.isArray(v) ? v[0] : v;
      },
      req.socket.localPort,
    )
    ? (n: string) => (n === COOKIE ? undefined : ck(n))
    : ck;
};
const opts = (days: number) => ({
  httpOnly: true,
  sameSite: 'Lax' as const,
  secure: env.base.startsWith('https:'),
  path: '/',
  maxAge: days * 86400,
});
export function startSession(c: Context, userId: string) {
  if (one('SELECT 1 FROM spaces WHERE id=?', userId)) throw new Error('a space cannot sign in');
  const t = secretToken();
  run(
    'INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)',
    sha(t),
    userId,
    Date.now() + 60 * 864e5,
    Date.now(),
  );
  setCookie(c, COOKIE, t, opts(60));
}
/** How long a proof of identity (signing in, or confirming again) lets a person change what guards the account. */
export const FRESH = 10 * 60e3;
/** The session behind this request: whose it is and when the person last proved who they are. */
export const sessionOf = (c: Context) => {
  const t = getCookie(c, COOKIE);
  return t
    ? one<{ hash: string; user_id: string; fresh: number | null }>(
        'SELECT hash,user_id,fresh FROM sessions WHERE hash=? AND user_id IS NOT NULL AND expires>?',
        sha(t),
        Date.now(),
      )
    : undefined;
};
export const proved = (c: Context) => {
  const s = sessionOf(c);
  if (s) run('UPDATE sessions SET fresh=? WHERE hash=?', Date.now(), s.hash);
};

/** Things that wait for the next step of signing in: a second step, a passkey challenge, the way back from Google. Kept in memory under the hash of a random name; each is taken once and goes stale within minutes. A restart forgets them, and the person starts again. */
const waiting = new Map<string, { kind: string; data: any; until: number }>();
export function keep(kind: string, data: unknown, ms = 300e3) {
  const now = Date.now();
  if (waiting.size > 5000) for (const [k, w] of waiting) if (w.until < now) waiting.delete(k);
  if (waiting.size > 20000) for (const k of [...waiting.keys()].slice(0, 5000)) waiting.delete(k);
  const t = secretToken(24);
  waiting.set(sha(t), { kind, data, until: now + ms });
  return t;
}
export function peek<T = any>(kind: string, t?: string): T | undefined {
  const w = t ? waiting.get(sha(t)) : undefined;
  return w && w.kind === kind && w.until > Date.now() ? (w.data as T) : undefined;
}
export function take<T = any>(kind: string, t?: string): T | undefined {
  const d = peek<T>(kind, t);
  if (t) waiting.delete(sha(t));
  return d;
}
/** A short-lived cookie that ties a waiting step to this browser. */
export const hold = (c: Context, name: string, t: string, minutes = 10) =>
  setCookie(c, name, t, { ...opts(0), maxAge: minutes * 60 });
export const held = (c: Context, name: string) => getCookie(c, name);
export const drop = (c: Context, name: string) => deleteCookie(c, name, { path: '/' });

/** Switches of the whole server that an administrator changes without a restart. */
export const setting = (k: string) => one<{ value: string }>('SELECT value FROM settings WHERE key=?', k)?.value;
export const setSetting = (k: string, v: string) =>
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v);
/** May anyone create an account? ALLOW_SIGNUP is only the starting value: once an administrator has used the switch in Settings, the switch decides. */
export const signupOpen = () => (setting('signup') ?? (env.signup ? 'on' : 'off')) === 'on';
/** On a public demo the people with accounts sign in at an address that only they know, and nothing visitors see says that signing in exists. With DEMO=mail this is so from the start; an administrator can change it in Settings. */
export const signInHidden = () => env.demo && (setting('signin') ?? (env.demoMail ? 'hidden' : 'open')) === 'hidden';
export const newDoor = () => setSetting('door', secretToken(18));
/** The secret part of that address. It opens the sign-in page and nothing more: the password and the second step are still needed. */
export const doorKey = () => {
  run('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)', 'door', secretToken(18));
  return setting('door')!;
};
/** The address people use to reach this server. BASE_URL when it is set; otherwise what the request itself says, which is right on localhost and nowhere else. */
const fixed = (() => {
  try {
    return env.base ? new URL(env.base).origin : '';
  } catch {
    return '';
  }
})();
/** Does a request come from our own pages? The page names the address it was opened under. It has to be the one the request came to, or the public address of this server: some web servers in front of the board do not pass the first one on. */
export const ourPage = (origin: string, host?: string) => {
  try {
    const o = new URL(origin);
    if (fixed && o.origin === fixed) return true;
    /* the public address without its https is not ours */ return (
      o.host === host && !(fixed && o.host === new URL(fixed).host)
    );
  } catch {
    return false;
  }
};
export const originOf = (c: Context) => fixed || new URL(c.req.url).origin;
/** Somebody comes with a board link. A browser that was here before keeps its id, so coming back after a lost connection or a restart needs nobody's help. */
export function enterGuest(c: Context, board: string, link: string, name: string): 'in' | 'wait' | 'out' {
  const u = userBy(account(c)),
    t0 = getCookie(c, GUEST + board),
    g = t0
      ? one(
          'SELECT hash,guest_id,as_user,wait FROM sessions WHERE hash=? AND board_id=? AND expires>?',
          sha(t0),
          board,
          Date.now(),
        )
      : undefined;
  if (banned(board, u?.id, g?.guest_id, g?.as_user)) return 'out';
  if (g) {
    run(
      'UPDATE sessions SET link_id=?,guest_name=?,as_user=coalesce(?,as_user) WHERE hash=?',
      link,
      name,
      u?.id ?? null,
      g.hash,
    );
    return g.wait ? 'wait' : 'in';
  }
  const wait = doorOn(board) && !(u && onList(u.id, board));
  const t = secretToken();
  run(
    'INSERT INTO sessions(hash,guest_id,guest_name,board_id,link_id,expires,as_user,wait) VALUES(?,?,?,?,?,?,?,?)',
    sha(t),
    'g_' + newId(),
    name,
    board,
    link,
    Date.now() + (wait ? 1 : 30) * 864e5,
    u?.id ?? null,
    wait ? 1 : 0,
  );
  setCookie(c, GUEST + board, t, opts(30));
  return wait ? 'wait' : 'in';
}
/** The visit of a guest that this browser has on this board, let in or still waiting. */
export const guestRow = (c: Context, board: string) => {
  const t = getCookie(c, GUEST + board);
  return t
    ? one<{ hash: string; guest_id: string; as_user: string | null }>(
        'SELECT hash,guest_id,as_user FROM sessions WHERE hash=? AND board_id=? AND expires>?',
        sha(t),
        board,
        Date.now(),
      )
    : undefined;
};
/** The same visit goes on in this browser at another address of this program, see move.ts. */
export function adopt(c: Context, board: string, hash: string): boolean {
  const t = secretToken();
  const r = run(
    'INSERT INTO sessions(hash,guest_id,guest_name,board_id,link_id,expires,as_user,wait) SELECT ?,guest_id,guest_name,board_id,link_id,expires,as_user,wait FROM sessions WHERE hash=? AND board_id=? AND expires>?',
    sha(t),
    hash,
    board,
    Date.now(),
  );
  if (!r.changes) return false;
  setCookie(c, GUEST + board, t, opts(30));
  return true;
}
/** Somebody the board knows already: this browser came in before, or the person has the board on their own list. They are not asked for the password of the link. */
export function knownHere(c: Context, board: string) {
  const u = userBy(account(c)),
    t = getCookie(c, GUEST + board);
  return (
    !!(u && onList(u.id, board)) ||
    !!(t && one('SELECT 1 FROM sessions WHERE hash=? AND board_id=? AND expires>?', sha(t), board, Date.now()))
  );
}
/** A link that lets somebody set a new password, once, within a day. */
export function resetPath(userId: string) {
  if (one('SELECT 1 FROM spaces WHERE id=?', userId)) throw new Error('a space has no password');
  const t = secretToken(24);
  run('DELETE FROM resets WHERE user_id=?', userId);
  run('INSERT INTO resets(hash,user_id,expires) VALUES(?,?,?)', sha(t), userId, Date.now() + 864e5);
  return '/reset#' + t;
}
/** Ends what is open in the name of an account: its sessions, and the visits it made to boards with a guest link while signed in. Such a visit has no user_id, only as_user, and its own cookie, so without this it would go on for up to 30 days in a browser the person no longer trusts, after "sign out everywhere" or a new password.
 *  `keep`: the browser that asks keeps its session; it always keeps its own visits. Without `c` (a command on the server) everything ends. */
export function endSessions(uid: string, c?: Context, keep = true) {
  run('DELETE FROM sessions WHERE user_id=? AND hash<>?', uid, (c && keep && sessionOf(c)?.hash) || '');
  const own = new Set(
    Object.entries(c ? getCookie(c) : {})
      .filter(([k]) => k.startsWith(GUEST))
      .map(([, v]) => sha(v)),
  );
  for (const s of all<{ hash: string }>('SELECT hash FROM sessions WHERE as_user=? AND user_id IS NULL', uid))
    if (!own.has(s.hash)) run('DELETE FROM sessions WHERE hash=?', s.hash);
}
export function endSession(c: Context) {
  const t = getCookie(c, COOKIE);
  if (t) run('DELETE FROM sessions WHERE hash=?', sha(t));
  deleteCookie(c, COOKIE, { path: '/' });
}

const userBy = (t?: string): User | undefined => {
  const u = t
    ? one<User>(
        'SELECT u.id,u.email,u.name,u.owner,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?',
        sha(t),
        Date.now(),
      )
    : undefined;
  return u && ((isDemo(u) && asleep(u.id)) || isSpace(u)) ? undefined : u;
};
/** The board belongs to a demo whose visit is over or has not begun. */
export const resting = (board: string) => {
  const b = one(
    'SELECT b.owner_id id FROM boards b JOIN users u ON u.id=b.owner_id WHERE b.id=? AND u.email LIKE ?',
    board,
    '%' + DEMO_MAIL,
  );
  return !!b && asleep(b.id);
};
/** A guest has signed in with an account in the same browser: from now on the board knows them by the account, also as a co-host, so there is one person to give a role to and to take it from. */
const signedIn = (board: string, hash: string, guest: string, uid: string) => {
  run('UPDATE sessions SET as_user=? WHERE hash=?', uid, hash);
  if (isHost(board, guest)) {
    run('UPDATE OR IGNORE hosts SET who=? WHERE board_id=? AND who=?', uid, board, guest);
    run('DELETE FROM hosts WHERE board_id=? AND who=?', board, guest);
  }
  try {
    becomes.fn?.(board, guest, uid);
  } catch (e) {
    console.error('signed in', e);
  }
};
/** Set once at start: the open board learns that a guest is an account now. */
export const becomes: { fn?: (board: string, guest: string, uid: string) => void } = {};
export function whoFrom(cookies: (n: string) => string | undefined, board?: string): Who | null {
  const u = userBy(cookies(COOKIE));
  const asUser: Who | null = u ? { id: u.id, name: u.name, user: u } : null;
  if (!board) return asUser;
  if (asUser && ownRole(asUser.user!, board)) return asUser;
  const g = cookies(GUEST + board);
  if (g) {
    const s = one(
      'SELECT guest_id,guest_name,link_id,as_user,wait FROM sessions WHERE hash=? AND board_id=? AND expires>?',
      sha(g),
      board,
      Date.now(),
    );
    if (s && u && !s.as_user) {
      signedIn(board, sha(g), s.guest_id, u.id);
      s.as_user = u.id;
    }
    if (s)
      return {
        id: u?.id ?? s.guest_id,
        name: u?.name ?? s.guest_name,
        user: u,
        guest: { board, link: s.link_id, id: s.guest_id, name: u?.name ?? s.guest_name, as: s.as_user, wait: !!s.wait },
      };
  }
  return asUser;
}
export const who = (c: Context, board?: string) => whoFrom((n) => (n === COOKIE ? account(c) : getCookie(c, n)), board);
export const parseCookies = (h = '') => {
  const m = new Map(
    h.split(/;\s*/).map((p) => {
      const i = p.indexOf('=');
      let v = p.slice(i + 1);
      try {
        v = decodeURIComponent(v);
      } catch {
        /* a cookie of some other program on this address; ours are always plain */
      }
      return [p.slice(0, i), v] as [string, string];
    }),
  );
  return (n: string) => m.get(n);
};

/** What an account may do on a board, for everything that acts in its name: agents, tokens, webhooks. The rule itself is in access.ts; a board of a demo that rests is closed before it. */
export function userRole(uid: string, board: string): Role | null {
  return resting(board) ? null : (ROLES[rankOn(uid, board, { tools: true })] ?? null);
}
/** The person has the board on their own list, whether or not their agents may work on it. */
const onList = (uid: string, board: string) => !resting(board) && rankOn(uid, board) > 0;
/** The person can open the board, and the owner keeps the agents of other people away from it. */
export const agentsOff = (uid: string, board: string) => onList(uid, board) && !mayAgents(uid, board);

/** Somebody who looks after the demo looks at a board of a visitor. They only look, and people on the board see them under this name. */
export const DEMO_HOST = 'Demo host / Prowadzący demo';
export const hosting = (u: User | undefined, board: string) =>
  !!u &&
  !isDemo(u) &&
  can(u, 'demo') &&
  !!one(
    'SELECT 1 FROM boards b JOIN users o ON o.id=b.owner_id WHERE b.id=? AND b.deleted IS NULL AND o.email LIKE ?',
    board,
    '%' + DEMO_MAIL,
  ) &&
  !rankOn(u.id, board);
/** The same for the person themself in a browser. Here also counts that the owner of the server stepped into a space, and that somebody looks after the demo. */
export function ownRole(u: User, board: string): Role | null {
  return (resting(board) ? null : ROLES[rankOn(u.id, board)]) ?? (hosting(u, board) ? 'view' : null);
}
/** Why somebody with a link is not let in: shown out by the host, or still at the door. */
export const stopped = (w: Who | null, board: string): 'shown_out' | 'waiting' | null =>
  !w
    ? null
    : banned(board, w.user?.id, w.guest?.id, w.guest?.as)
      ? 'shown_out'
      : w.guest?.board === board && w.guest.wait
        ? 'waiting'
        : null;
export function roleOf(w: Who | null, board: string): Role | null {
  if (!w) return null;
  const r = w.user ? ownRole(w.user, board) : null;
  if (r) return r !== 'owner' && !hosting(w.user, board) && isHost(board, w.user!.id) ? 'owner' : r;
  if (
    w.guest?.board === board &&
    !stopped(w, board) &&
    one('SELECT 1 FROM boards WHERE id=? AND deleted IS NULL', board) &&
    !resting(board)
  ) {
    const l = one('SELECT role FROM links WHERE id=? AND board_id=?', w.guest.link, board)?.role ?? null;
    /* not the account of somebody who has signed out */ return l && isHost(board, w.user?.id, w.guest.id)
      ? 'owner'
      : l;
  }
  return null;
}

const buckets = new Map<string, { n: number; t: number; until: number }>();
/** Simple fixed-window limiter. Enough for one server; a restart clears it. */
export function limited(key: string, max: number, ms: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.t > ms) {
    if (buckets.size > 20000) tidy(now);
    buckets.set(key, { n: 1, t: now, until: now + ms });
    return false;
  }
  return ++b.n > max;
}
/** These protect one account, one board or the whole server, whatever address a request comes from. A flood of made-up addresses must not wipe them. */
const GUARD = /^(second|totp|pw|pass|demo-all|demo-to|demo-day|invite-mail|local-enter)\b|^login:.*@/;
/** Forgets old entries first, so nobody can wipe a fresh one by flooding the list. */
const tidy = (now: number) => {
  for (const [k, b] of buckets) if (now > b.until) buckets.delete(k);
  if (buckets.size > 20000) {
    let n = 0;
    for (const k of buckets.keys()) {
      if (n >= 5000) break;
      if (GUARD.test(k) && buckets.size < 200000) continue;
      buckets.delete(k);
      n++;
    }
  }
};
/* Counters that have run out go away on time, also on a quiet server: the privacy texts promise it. */
setInterval(() => tidy(Date.now()), 10 * 60e3).unref();
/** Takes one try back: it turned out to be right. */
export function forgive(key: string) {
  const b = buckets.get(key);
  if (b && b.n > 0) b.n--;
}
/** Looks without counting. Used where only failures count, so a whole company behind one address can come in at once. */
export function spent(key: string, max: number, ms: number) {
  const b = buckets.get(key);
  return !!b && Date.now() - b.t <= ms && b.n >= max;
}
/** Said once: a tunnel passes guests on without their addresses. */
let unnamed = false;
export function ip(c: Context): string {
  const f = env.trustProxy ? c.req.header('x-forwarded-for')?.split(',').pop()?.trim() : undefined,
    from = (c.env as any)?.incoming?.socket?.remoteAddress;
  // The local app: guests of a tunnel all come from this computer's own address. They are counted by the address the tunnel reports, and never together with the owner's own programs, so a guest cannot use up what the owner's agent may do.
  // The last address in X-Forwarded-For is the one the tunnel wrote itself: Cloudflare, ngrok and Pinggy put the visitor at the end. Everything before it a guest can make up, and so can they every other header when the tunnel is not Cloudflare's. That is why CF-Connecting-IP counts only when there is no such list: taken first, it would let a guest of another tunnel choose a new counter for every try.
  if (env.local && !f && LOOP.test(from ?? '') && !near(c)) {
    const told = (
      c.req.header('x-forwarded-for')?.split(',').pop() ||
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-real-ip') ||
      ''
    )
      .trim()
      .slice(0, 60);
    if (!told && !unnamed) {
      unnamed = true;
      console.warn(
        'Guests come through a tunnel that does not say where they come from (no X-Forwarded-For). They are counted together, so one of them can use up the tries of all. See docs/DESKTOP.md.',
      );
    }
    return 'far:' + told;
  }
  return f || from || 'local';
}
