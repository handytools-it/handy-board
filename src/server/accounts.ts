// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Accounts: who may have one, how people prove who they are, and what an administrator decides for the whole server. The rules and the reasons are in docs/ACCOUNTS.md. */
import { version } from '../../package.json';
import type { Context, Hono } from 'hono';
import * as z from 'zod';
import { all, one, run, tx } from './db';
import { env } from './env';
import {
  DEMO_MAIL,
  SPACE_MAIL,
  isSpace,
  DUMMY,
  FRESH,
  checkPass,
  doorKey,
  drop,
  endSession,
  hashPass,
  held,
  hold,
  forgive,
  ip,
  isDemo,
  endSessions,
  isLocal,
  keep,
  limited,
  newDoor,
  originOf,
  peek,
  proved,
  resetPath,
  same,
  seal,
  secretToken,
  sessionOf,
  setSetting,
  setting,
  sha,
  signInHidden,
  signupOpen,
  spent,
  startSession,
  take,
  unseal,
  who,
  type User,
} from './auth';
import { Fail, boss, body, fresh, may, sent, user, Name, Email, Pass } from './http';
import { recheckAll } from './rooms';
import { createBoard, removeDemo, dropUser } from './boards';
import { awake } from './awake';
import { langL } from './langs';
import { PERMS, READY, can, ownerId, permsOf, roleExists, rolesMade, type Perm } from './rbac';
import { inSpace, spaceRoom, takeOut } from './spaces';
import { canMail, letter, send } from './mail';
import { previewsOn } from './preview';
import { newId } from '../shared/types';
import { newCodes, newSecret, otpUri, stepOf, tidyCode } from './totp';
import { ALGS, checkNew, checkUse } from './webauthn';
import { PROVIDERS, authUrl, redeem, type Provider } from './oidc';

export function welcome(uid: string, lang?: string) {
  import('../shared/welcome')
    .then((m) => createBoard(uid, langL(lang)('Zacznij tutaj', 'Start here'), { els: m.welcome(langL(lang)) }))
    .catch((e) => console.error('welcome', e));
}
/** Makes an account. The password is hashed first, because that takes time; the checks and the writing then happen in one go, so two requests at the same moment cannot both use one invitation or both become the owner of the server. `gate` is the last check and may refuse by throwing; it can name spaces the account joins in the same step (a space that is gone by now is skipped). */
export async function addUser(
  b: { name: string; email: string; password?: string },
  o: { owner?: boolean; demo?: boolean; gate?: () => string[] | void } = {},
) {
  const pass = b.password ? await hashPass(b.password) : '';
  if (
    one('SELECT 1 FROM users WHERE email=?', b.email) ||
    b.email.endsWith(SPACE_MAIL) ||
    (!o.demo && (b.email.endsWith(DEMO_MAIL) || b.email === 'local@localhost'))
  )
    throw new Fail('email_taken');
  return tx(() => {
    const spaces = o.gate?.() ?? [];
    const id = newId() + newId(),
      now = Date.now();
    run(
      'INSERT INTO users(id,email,name,pass,admin,owner,created) VALUES(?,?,?,?,?,?,?)',
      id,
      b.email,
      b.name,
      pass,
      o.owner ? 1 : 0,
      o.owner ? 1 : 0,
      now,
    );
    if (!o.demo)
      for (const sp of spaces)
        if (spaceRoom(sp))
          run(
            'INSERT OR IGNORE INTO space_members(space_id,user_id,lead,since) SELECT id,?,0,? FROM spaces WHERE id=?',
            id,
            now,
            sp,
          );
    return id;
  });
}
/** Hands the server over: from now on `to` owns it. The person who owned it keeps `stay`, a role, or nothing, and leaves the spaces they only stepped into. */
export function passOn(to: string, stay: string | null) {
  tx(() => {
    for (const x of all<{ space_id: string; user_id: string }>(
      'SELECT space_id,user_id FROM space_members WHERE support=1',
    ))
      takeOut(x.space_id, x.user_id);
    run('UPDATE users SET owner=0,admin=0,role=? WHERE owner=1', stay);
    run('UPDATE users SET owner=1,admin=1,role=NULL WHERE id=?', to);
  });
}
const STEP = 'kb_step',
  OIDC = 'kb_oidc',
  DOOR = 'kb_in';
/** May this browser see the sign-in page? With hidden sign-in only for a while after it opened the secret address. */
const inside = (c: Context) => !signInHidden() || same(held(c, DOOR) ?? '', doorKey());
/** The hidden address of the sign-in page, for people who have an account. */
const doorOf = (c: Context) => (signInHidden() ? `${originOf(c)}/in#${doorKey()}` : undefined);
/** Word for word what any address that does not exist answers. */
const nothing = (c: Context) => c.json({ error: 'not_found' }, 404);
const provider = (id: string): Provider | null =>
  id === 'google' && !env.local && PROVIDERS.google && setting(id) !== 'off' ? PROVIDERS.google : null;
const rpOf = (c: Context) => new URL(originOf(c)).hostname;
/** An invitation is used up by deleting it. Whoever deletes it first has it, together with the spaces it names. Null: there was no such invitation. */
const claim = (token: string): string[] | null => {
  const r = token
    ? all<{ spaces: string | null }>(
        'DELETE FROM invites WHERE hash=? AND expires>? RETURNING spaces',
        sha(token),
        Date.now(),
      )[0]
    : undefined;
  return r ? spaceList(r.spaces) : null;
};
const spaceList = (json: string | null): string[] => {
  try {
    const l = JSON.parse(json ?? '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
};
/** Spaces come only from an invitation. Open registration alone never puts anybody into one. */
const mayJoin = (invite: string): string[] => {
  if (!one('SELECT 1 FROM users')) throw new Fail('invite', 403);
  const sp = claim(invite);
  if (!sp && !signupOpen()) throw new Fail('invite', 403);
  return sp ?? [];
};
/** The first step is done (password, link for a new password, or Google). With a second step switched on, the person is not in yet. */
const second = (c: Context, uid: string) => {
  if (!one('SELECT 1 FROM users WHERE id=? AND totp IS NOT NULL', uid)) {
    startSession(c, uid);
    return false;
  }
  hold(c, STEP, keep('second', { uid, tries: 0 }), 5);
  return true;
};
/** A code from the authenticator app, each only once, or one of the recovery codes, which is then gone. */
const useCode = (uid: string, code: string) => {
  const u = one('SELECT totp,totp_last FROM users WHERE id=?', uid);
  if (!u?.totp) return false;
  if (/^\s*\d{3}\s?\d{3}\s*$/.test(code)) {
    const s = stepOf(unseal(u.totp), code, u.totp_last);
    return s !== null && run('UPDATE users SET totp_last=? WHERE id=? AND totp_last<?', s, uid, s).changes === 1;
  }
  const k = tidyCode(code);
  return k.length === 10 && run('DELETE FROM recovery WHERE user_id=? AND hash=?', uid, sha(k)).changes === 1;
};
const freshCodes = (uid: string) => {
  const l = newCodes();
  run('DELETE FROM recovery WHERE user_id=?', uid);
  for (const k of l) run('INSERT INTO recovery(user_id,hash) VALUES(?,?)', uid, sha(tidyCode(k)));
  return l;
};
/** Accounts that have nothing to guard: a demo account goes away by itself, and the local app lets its owner in without a password. */
const real = (u: User) => {
  if (isDemo(u) || isLocal(u)) throw new Fail('demo', 403);
  return u;
};
/** How many ways into the account would be left. Nobody may remove the last one. */
const ways = (uid: string) =>
  (one('SELECT pass FROM users WHERE id=?', uid)?.pass ? 1 : 0) +
  one('SELECT count(*) n FROM passkeys WHERE user_id=?', uid).n +
  one('SELECT count(*) n FROM identities WHERE user_id=?', uid).n;
const Signed = z.object({
  id: z.string().max(1400),
  clientDataJSON: z.string().max(4000),
  authenticatorData: z.string().max(4000),
  signature: z.string().max(4000),
});
/** Checks a signature made with a passkey against a challenge this server gave out, once. Gives back the passkey. */
function passkeyOf(c: Context, kind: string, r: z.infer<typeof Signed>) {
  let ch = '';
  try {
    ch = String(JSON.parse(Buffer.from(r.clientDataJSON, 'base64url').toString('utf8')).challenge);
  } catch {
    /* refused below */
  }
  const w = take<{ uid?: string }>(kind, ch);
  const k = one('SELECT id,user_id,jwk,counter FROM passkeys WHERE id=?', r.id);
  if (!w || !k || (w.uid && w.uid !== k.user_id)) return null;
  try {
    const n = checkUse(
      r,
      { jwk: JSON.parse(k.jwk), counter: k.counter },
      { challenge: ch, origin: originOf(c), rpId: rpOf(c) },
    );
    if (
      run('UPDATE passkeys SET counter=?,used=? WHERE id=? AND counter=?', n, Date.now(), k.id, k.counter).changes !== 1
    )
      return null;
  } catch {
    return null;
  }
  return k as { id: string; user_id: string };
}

function inviteMail(lang: string | undefined, by: string, url: string, spaces: string[] = []) {
  const L = langL(lang);
  const who_ = by.replace(/\s+/g, ' ').trim();
  return {
    subject: L(`${who_} zaprasza Cię do ${env.name}`, `${who_} invites you to ${env.name}`),
    ...letter({
      lang: lang ?? 'en',
      title: L('Masz zaproszenie', 'You are invited'),
      lead: L(
        `${who_} zaprasza Cię do ${env.name}, wspólnej tablicy na karteczki, rysunki i warsztaty.`,
        `${who_} invites you to ${env.name}, a shared whiteboard for notes, drawings and workshops.`,
      ),
      body: [
        L(
          'Kliknij przycisk i załóż konto. Wystarczy imię, e-mail i hasło.',
          'Click the button and create an account. A name, an e-mail address and a password are enough.',
        ),
        ...(spaces.length
          ? [
              L(
                `Od razu zobaczysz tablice z przestrzeni: ${spaces.join(', ')}.`,
                `You will see the boards of these spaces at once: ${spaces.join(', ')}.`,
              ),
            ]
          : []),
      ],
      button: { text: L('Załóż konto', 'Create an account'), url },
      under: L(
        'Link działa 7 dni i tylko raz. Jeśli przycisk nie działa, skopiuj ten adres do przeglądarki:',
        'The link works for 7 days and only once. If the button does not work, copy this address into your browser:',
      ),
      foot: [
        L(
          'Nie znasz tej osoby? Zignoruj tę wiadomość, konto samo nie powstanie. Twój adres zniknie z listy zaproszeń po około 7 dniach.',
          'You do not know this person? Ignore this letter, no account is made by itself. Your address leaves the list of invitations after about 7 days.',
        ),
        ...(env.operator
          ? [
              L(
                `Tablicę prowadzi: ${env.operator.name}. Kontakt: ${env.operator.contact}`,
                `This board is run by: ${env.operator.name}. Contact: ${env.operator.contact}`,
              ),
            ]
          : []),
      ],
    }),
  };
}

/** `demo`: what the demo adds to the answer of "who am I". It is handed in by whoever mounts both, because the demo itself needs this file to make its accounts. */
export function mountAccounts(app: Hono, demo: { facts: () => unknown; over: (c: Context) => unknown }) {
  // Whatever ends a session or an account also ends its open boards, not only the next request
  for (const p of [
    '/api/account',
    '/api/logout',
    '/api/reset',
    '/api/totp/on',
    '/api/users/*',
    '/api/roles/*',
    '/api/demo-accounts',
    '/api/demo-accounts/*',
  ])
    app.use(p, async (c, next) => {
      await next();
      if (c.req.method !== 'GET' && c.res.ok) recheckAll();
    });
  // The local app belongs to one person. Everybody else is a guest with a link to one board, so there is nothing here that makes accounts or signs in to them
  if (env.local)
    for (const p of [
      '/api/register',
      '/api/login',
      '/api/login/*',
      '/api/reset',
      '/api/passkey/*',
      '/api/users',
      '/api/users/*',
      '/api/invites',
      '/api/invites/*',
      '/api/signin',
    ])
      app.all(p, () => {
        throw new Fail('local', 403);
      });
  // With hidden sign-in these addresses answer as if they did not exist. A second step that has begun, also after a link for a new password, may be finished
  app.use('/api/login/*', async (c, next) =>
    inside(c) || (c.req.path !== '/api/login' && peek('second', held(c, STEP))) ? next() : nothing(c),
  );
  app.use('/api/passkey/*', async (c, next) => (inside(c) ? next() : nothing(c)));
  app.use('/api/setup', async (c, next) => (inside(c) || !one('SELECT 1 FROM users') ? next() : nothing(c)));
  app.post('/api/in', async (c) => {
    if (!signInHidden()) return nothing(c);
    const k = 'door:' + ip(c);
    if (spent(k, 20, 600e3)) return nothing(c);
    const b = await body(c, z.object({ key: z.string().max(200) })).catch(() => ({ key: '' }));
    if (!same(b.key, doorKey())) {
      limited(k, 20, 600e3);
      return nothing(c);
    }
    hold(c, DOOR, b.key, 15);
    return c.json({ ok: true });
  });
  app.get('/api/me', (c) => {
    const u = who(c)?.user,
      open = inside(c);
    return c.json({
      app: env.name,
      setup: !env.local && !one('SELECT 1 FROM users'),
      signin: (!env.local && !signInHidden()) || undefined,
      inside: (open && signInHidden()) || undefined,
      signup: open && signupOpen(),
      local: env.local,
      previews: previewsOn() || undefined,
      demo: env.demo,
      demoDays: env.demo ? env.demoDays : undefined,
      demoMail: demo.facts(),
      ways:
        env.demo && (env.install || env.tryUrl)
          ? { install: env.install || undefined, browser: env.tryUrl || undefined }
          : undefined,
      over: demo.over(c),
      version,
      source: env.source || undefined,
      soon: env.soon || undefined,
      operator: env.operator ?? undefined,
      site: env.site || undefined,
      mail: (!!u && can(u, 'invite') && canMail()) || undefined,
      second: (!u && !!peek('second', held(c, STEP))) || undefined,
      passkey: (!u && open && !!one('SELECT 1 FROM passkeys')) || undefined,
      google: (open && !!provider('google')) || undefined,
      user: u
        ? {
            id: u.id,
            name: u.name,
            email: u.email,
            owner: !!u.owner,
            can: permsOf(u),
            demo: isDemo(u) || undefined,
            days: isDemo(u) ? env.demoDays : undefined,
          }
        : null,
    });
  });
  const Reg = z.object({
    name: Name,
    email: Email,
    password: Pass,
    token: z.string().max(200).default(''),
    lang: z.string().optional(),
  });
  app.post('/api/setup', async (c) => {
    if (limited('setup:' + ip(c), 10, 600e3)) throw new Fail('slow_down', 429);
    const b = await body(c, Reg);
    if (one('SELECT 1 FROM users')) throw new Fail('done');
    if (!same(b.token, env.setupToken)) throw new Fail('bad_token', 403);
    const id = await addUser(b, {
      owner: true,
      gate: () => {
        if (one('SELECT 1 FROM users')) throw new Fail('done');
      },
    });
    welcome(id, b.lang);
    startSession(c, id);
    return c.json({ ok: true });
  });
  app.post('/api/register', async (c) => {
    if (limited('reg:' + ip(c), 10, 600e3)) {
      if (!inside(c)) return nothing(c);
      throw new Fail('slow_down', 429);
    }
    const raw = await sent(c, false);
    if (
      !inside(c) &&
      !one('SELECT 1 FROM invites WHERE hash=? AND expires>?', sha(String(raw?.token ?? '')), Date.now())
    )
      return nothing(c);
    const b = await body(c, Reg);
    if (
      !(inside(c) && signupOpen()) &&
      !one('SELECT 1 FROM invites WHERE hash=? AND expires>?', sha(b.token), Date.now())
    )
      throw new Fail('invite', 403);
    const id = await addUser(b, { gate: () => mayJoin(b.token) });
    startSession(c, id);
    return c.json({ ok: true, door: doorOf(c) });
  });
  app.post('/api/login', async (c) => {
    const b = await body(c, z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(200) }));
    const k = [
      ['login:' + ip(c), 40],
      ['login:' + ip(c) + b.email, 10],
      ['login:' + b.email, 60],
    ] as const;
    if (k.some(([n, m]) => spent(n, m, 600e3))) throw new Fail('slow_down', 429);
    k.forEach(([n, m]) => limited(n, m, 600e3)); // counted before the slow check, so a burst of tries cannot slip by together
    const u = one('SELECT id,pass FROM users WHERE email=?', b.email);
    const ok = await checkPass(b.password, u?.pass || DUMMY);
    if (!u || !u.pass || !ok || one('SELECT pass FROM users WHERE id=?', u.id)?.pass !== u.pass)
      throw new Fail('bad_login', 401);
    if (!inside(c)) return nothing(c);
    k.forEach(([n]) => forgive(n));
    return c.json(second(c, u.id) ? { second: true } : { ok: true });
  });
  app.post('/api/login/second', async (c) => {
    const b = await body(c, z.object({ code: z.string().max(40) }));
    /* nothing below waits, so tries cannot overtake the count */ const t = held(c, STEP),
      w = peek<{ uid: string; tries: number }>('second', t);
    if (!w) throw new Fail('step_gone', 401);
    const k = 'second:' + w.uid;
    if (spent(k, 10, 600e3)) throw new Fail('slow_down', 429);
    if (!useCode(w.uid, b.code)) {
      limited(k, 10, 600e3);
      if (++w.tries >= 5) {
        take('second', t);
        drop(c, STEP);
      }
      throw new Fail('bad_code', 401);
    }
    take('second', t);
    drop(c, STEP);
    startSession(c, w.uid);
    return c.json({ ok: true, codes: one('SELECT count(*) n FROM recovery WHERE user_id=?', w.uid).n });
  });
  app.post('/api/login/cancel', (c) => {
    take('second', held(c, STEP));
    drop(c, STEP);
    return c.json({ ok: true });
  });
  app.post('/api/logout', (c) => {
    endSession(c);
    return c.json({ ok: true });
  });
  app.post('/api/account', async (c) => {
    let u = user(c);
    const b = await body(
      c,
      z.object({ name: Name.optional(), old: z.string().max(200).optional(), password: Pass.optional() }),
    );
    u = user(c);
    if (b.name) run('UPDATE users SET name=? WHERE id=?', b.name, u.id);
    if (b.password) {
      real(u);
      if (limited('pw:' + u.id, 8, 600e3)) throw new Fail('slow_down', 429);
      const { pass: had, totp } = one('SELECT pass,totp FROM users WHERE id=?', u.id);
      if (totp) fresh(c, u);
      /* the new session counts as proof, so with a second step the password alone is not enough */ if (had) {
        if (!(await checkPass(b.old ?? '', had))) throw new Fail('bad_login', 403);
      } else fresh(c, u);
      const hash = await hashPass(b.password);
      u = real(user(c));
      const current = one('SELECT pass,totp FROM users WHERE id=?', u.id);
      if (current.pass !== had || current.totp !== totp) throw new Fail('bad_login', 403);
      if (totp || !had) fresh(c, u);
      run('UPDATE users SET pass=? WHERE id=?', hash, u.id);
      endSessions(u.id, c, false);
      startSession(c, u.id);
    }
    return c.json({ ok: true });
  });
  app.post('/api/reset', async (c) => {
    const b = await body(c, z.object({ token: z.string().max(100), password: Pass }));
    const k = 'reset:' + ip(c);
    if (spent(k, 20, 600e3)) throw new Fail('slow_down', 429);
    const r = one('SELECT user_id FROM resets WHERE hash=? AND expires>?', sha(b.token), Date.now());
    if (!r) {
      limited(k, 20, 600e3);
      throw new Fail('bad_reset', 403);
    }
    const h = await hashPass(b.password);
    if (!run('DELETE FROM resets WHERE hash=? AND expires>?', sha(b.token), Date.now()).changes)
      throw new Fail('bad_reset', 403);
    run('UPDATE users SET pass=? WHERE id=?', h, r.user_id);
    endSessions(r.user_id, c, false);
    run('DELETE FROM tokens WHERE user_id=?', r.user_id);
    /* whoever got in before may have made a key for an agent */ return c.json(
      second(c, r.user_id) ? { second: true } : { ok: true },
    );
  });

  // ---- what guards my account
  app.get('/api/security', (c) => {
    const u = user(c);
    const s = sessionOf(c);
    const host = rpOf(c);
    const row = one('SELECT pass,totp FROM users WHERE id=?', u.id);
    return c.json({
      plain: isDemo(u) || isLocal(u),
      door: isDemo(u) || isLocal(u) ? undefined : doorOf(c),
      password: !!row.pass,
      second: !!row.totp,
      codes: one('SELECT count(*) n FROM recovery WHERE user_id=?', u.id).n,
      fresh: isLocal(u) || (!!s?.fresh && Date.now() - s.fresh < FRESH - 30e3),
      host,
      passkeys: all('SELECT id,name,rp,created,used FROM passkeys WHERE user_id=? ORDER BY created', u.id).map((p) => ({
        id: p.id,
        name: p.name,
        created: p.created,
        used: p.used,
        here: p.rp === host,
        host: p.rp,
      })),
      identities: all('SELECT provider,email FROM identities WHERE user_id=? ORDER BY created', u.id),
      google: !!provider('google'),
    });
  });
  app.post('/api/confirm/options', (c) => {
    const u = user(c);
    if (limited('opt:' + u.id, 60, 600e3)) throw new Fail('slow_down', 429);
    return c.json({
      challenge: keep('pk-proof', { uid: u.id }),
      rpId: rpOf(c),
      allow: all('SELECT id FROM passkeys WHERE user_id=? AND rp=?', u.id, rpOf(c)).map((p) => p.id),
    });
  });
  app.post('/api/confirm', async (c) => {
    let u = real(user(c));
    const b = await body(
      c,
      z.object({
        password: z.string().max(200).optional(),
        code: z.string().max(40).optional(),
        passkey: Signed.optional(),
      }),
    );
    u = real(user(c));
    const k = 'proof:' + u.id;
    if (spent(k, 10, 600e3)) throw new Fail('slow_down', 429);
    limited(k, 10, 600e3);
    const row = one('SELECT pass,totp FROM users WHERE id=?', u.id);
    let ok = false;
    if (b.passkey) ok = passkeyOf(c, 'pk-proof', b.passkey)?.user_id === u.id;
    else {
      ok = row.pass ? await checkPass(b.password ?? '', row.pass) : !!row.totp;
      u = real(user(c));
      const current = one('SELECT pass,totp FROM users WHERE id=?', u.id);
      if (current.pass !== row.pass || current.totp !== row.totp) ok = false;
      if (ok && row.totp) ok = useCode(u.id, b.code ?? '');
    }
    if (!ok) throw new Fail(b.passkey ? 'bad_passkey' : row.totp && b.code ? 'bad_proof' : 'bad_login', 403);
    forgive(k);
    proved(c);
    return c.json({ ok: true });
  });
  app.post('/api/totp/start', (c) => {
    const u = real(user(c));
    fresh(c, u);
    if (limited('opt:' + u.id, 60, 600e3)) throw new Fail('slow_down', 429);
    if (one('SELECT 1 FROM users WHERE id=? AND totp IS NOT NULL', u.id)) throw new Fail('done');
    const secret = newSecret();
    return c.json({ t: keep('totp', { uid: u.id, secret }, 900e3), secret, uri: otpUri(secret, u.email, env.name) });
  });
  app.post('/api/totp/on', async (c) => {
    let u = real(user(c));
    const b = await body(c, z.object({ t: z.string().max(100), code: z.string().max(40) }));
    u = real(user(c));
    const w = peek<{ uid: string; secret: string }>('totp', b.t);
    if (!w || w.uid !== u.id) throw new Fail('step_gone');
    if (limited('totp:' + u.id, 20, 600e3)) throw new Fail('slow_down', 429);
    const s = stepOf(w.secret, b.code);
    if (s === null) throw new Fail('bad_code');
    take('totp', b.t);
    if (run('UPDATE users SET totp=?,totp_last=? WHERE id=? AND totp IS NULL', seal(w.secret), s, u.id).changes !== 1)
      throw new Fail('done');
    // whatever was opened with the password alone ends: other sessions, and visits made with a link in the name of this account in other browsers
    endSessions(u.id, c);
    return c.json({ codes: freshCodes(u.id) });
  });
  app.post('/api/totp/off', (c) => {
    const u = user(c);
    fresh(c, u);
    run('UPDATE users SET totp=NULL,totp_last=0 WHERE id=?', u.id);
    run('DELETE FROM recovery WHERE user_id=?', u.id);
    return c.json({ ok: true });
  });
  app.post('/api/totp/codes', (c) => {
    const u = user(c);
    fresh(c, u);
    if (!one('SELECT 1 FROM users WHERE id=? AND totp IS NOT NULL', u.id)) throw new Fail('gone', 404);
    return c.json({ codes: freshCodes(u.id) });
  });

  // ---- passkeys
  app.post('/api/passkeys/options', (c) => {
    const u = real(user(c));
    fresh(c, u);
    if (limited('opt:' + u.id, 60, 600e3)) throw new Fail('slow_down', 429);
    const had = all('SELECT id FROM passkeys WHERE user_id=?', u.id);
    if (had.length >= 20) throw new Fail('too_many_keys');
    return c.json({
      challenge: keep('pk-new', { uid: u.id }),
      rp: { id: rpOf(c), name: env.name },
      user: { id: Buffer.from(u.id).toString('base64url'), name: u.email, displayName: u.name },
      algs: ALGS,
      exclude: had.map((p) => p.id),
    });
  });
  app.post('/api/passkeys', async (c) => {
    let u = real(user(c));
    const b = await body(
      c,
      z.object({
        name: z.string().trim().max(60).default(''),
        clientDataJSON: z.string().max(4000),
        attestationObject: z.string().max(60000),
      }),
    );
    u = real(user(c));
    let ch = '';
    try {
      ch = String(JSON.parse(Buffer.from(b.clientDataJSON, 'base64url').toString('utf8')).challenge);
    } catch {
      /* refused below */
    }
    if (take<{ uid: string }>('pk-new', ch)?.uid !== u.id) throw new Fail('bad_passkey');
    let k;
    try {
      k = checkNew(b, { challenge: ch, origin: originOf(c), rpId: rpOf(c) });
    } catch {
      throw new Fail('bad_passkey');
    }
    if (one('SELECT 1 FROM passkeys WHERE id=?', k.id)) throw new Fail('bad_passkey');
    run(
      'INSERT INTO passkeys(id,user_id,jwk,counter,name,rp,created) VALUES(?,?,?,?,?,?,?)',
      k.id,
      u.id,
      JSON.stringify(k.jwk),
      k.counter,
      b.name || 'Passkey',
      rpOf(c),
      Date.now(),
    );
    return c.json({ ok: true });
  });
  app.delete('/api/passkeys/:id', (c) => {
    const u = user(c);
    fresh(c, u);
    const id = c.req.param('id');
    if (!one('SELECT 1 FROM passkeys WHERE id=? AND user_id=?', id, u.id)) throw new Fail('gone', 404);
    if (ways(u.id) < 2) throw new Fail('last_way');
    run('DELETE FROM passkeys WHERE id=? AND user_id=?', id, u.id);
    return c.json({ ok: true });
  });
  // Signing in with a passkey needs no e-mail address, so the server never says whether an account exists
  app.post('/api/passkey/options', (c) => {
    if (limited('pk:' + ip(c), 120, 600e3)) throw new Fail('slow_down', 429);
    return c.json({ challenge: keep('pk-in', {}), rpId: rpOf(c) });
  });
  app.post('/api/passkey/login', async (c) => {
    const b = await body(c, Signed);
    const k = 'pkbad:' + ip(c);
    if (spent(k, 30, 600e3)) throw new Fail('slow_down', 429);
    const p = passkeyOf(c, 'pk-in', b);
    if (!p) {
      limited(k, 30, 600e3);
      throw new Fail('bad_passkey', 401);
    }
    take('second', held(c, STEP));
    drop(c, STEP);
    startSession(c, p.user_id);
    return c.json({ ok: true });
  });

  // ---- Google
  const back = (c: Context, code: string) => {
    drop(c, OIDC);
    return c.redirect('/?oidc=' + code, 303);
  };
  app.post('/api/oidc/:p/start', async (c) => {
    const p = provider(c.req.param('p'));
    if (!p) throw new Fail('gone', 404);
    if (limited('oidc:' + ip(c), 40, 600e3)) throw new Fail('slow_down', 429);
    const b = await body(
      c,
      z.object({ mode: z.enum(['in', 'link', 'proof']).default('in'), invite: z.string().max(200).default('') }),
    );
    let uid: string | undefined;
    if (b.mode !== 'in') {
      const u = real(user(c));
      uid = u.id;
      const has = one('SELECT 1 FROM identities WHERE provider=? AND user_id=?', p.id, u.id);
      if (b.mode === 'link') {
        fresh(c, u);
        if (has) throw new Fail('done');
      } else if (!has || one("SELECT 1 FROM users WHERE id=? AND (pass<>'' OR totp IS NOT NULL)", u.id))
        throw new Fail('gone', 404);
    }
    if (
      b.mode === 'in' &&
      !inside(c) &&
      !one('SELECT 1 FROM invites WHERE hash=? AND expires>?', sha(b.invite), Date.now())
    )
      return nothing(c);
    const mine = secretToken(24),
      nonce = secretToken(24),
      verifier = secretToken(48);
    const state = keep(
      'oidc',
      {
        p: p.id,
        mode: b.mode,
        uid,
        invite: b.invite,
        nonce,
        verifier,
        bind: sha(mine),
        redirect: `${originOf(c)}/api/oidc/${p.id}/callback`,
      },
      600e3,
    );
    hold(c, OIDC, mine, 10);
    return c.json({
      url: authUrl(p, {
        redirect: `${originOf(c)}/api/oidc/${p.id}/callback`,
        state,
        nonce,
        verifier,
        again: b.mode === 'proof',
      }),
    });
  });
  app.get('/api/oidc/:p/callback', async (c) => {
    const id = c.req.param('p'),
      p = provider(id);
    const w = take<any>('oidc', c.req.query('state'));
    const mine = held(c, OIDC);
    if (!p || !w || w.p !== id || !mine || sha(mine) !== w.bind) return back(c, 'failed');
    const code = c.req.query('code');
    if (c.req.query('error') || !code) return back(c, 'cancelled');
    let who_: Awaited<ReturnType<typeof redeem>>;
    try {
      who_ = await redeem(p, { code, redirect: w.redirect, verifier: w.verifier, nonce: w.nonce });
    } catch (e) {
      console.error('sign-in with', p.name, 'failed:', (e as Error).message);
      return back(c, 'failed');
    }
    const known = one('SELECT user_id FROM identities WHERE provider=? AND sub=?', p.id, who_.sub);
    const me = who(c)?.user;
    if (w.mode === 'link') {
      if (!me || me.id !== w.uid) return back(c, 'failed');
      if (known) return back(c, known.user_id === me.id ? 'linked' : 'elsewhere');
      if (one('SELECT 1 FROM identities WHERE provider=? AND user_id=?', p.id, me.id)) return back(c, 'failed');
      run(
        'INSERT INTO identities(provider,sub,user_id,email,created) VALUES(?,?,?,?,?)',
        p.id,
        who_.sub,
        me.id,
        who_.email ?? null,
        Date.now(),
      );
      return back(c, 'linked');
    }
    if (w.mode === 'proof') {
      if (
        !me ||
        me.id !== w.uid ||
        known?.user_id !== me.id ||
        who_.authTime === undefined ||
        Date.now() / 1000 - who_.authTime > 600
      )
        return back(c, 'failed');
      proved(c);
      return back(c, 'proved');
    }
    if (known) {
      second(c, known.user_id);
      return back(c, 'in');
    }
    // A new person. The e-mail address alone never opens an account that is already there: that account has to connect Google itself, in Settings
    if (!who_.email) return back(c, 'no_email');
    const name = (who_.name || who_.email.split('@')[0]).trim().slice(0, 60) || 'Me';
    try {
      const uid = await addUser({ name, email: who_.email }, { gate: () => mayJoin(w.invite) });
      run(
        'INSERT INTO identities(provider,sub,user_id,email,created) VALUES(?,?,?,?,?)',
        p.id,
        who_.sub,
        uid,
        who_.email,
        Date.now(),
      );
      startSession(c, uid);
    } catch (e) {
      if (e instanceof Fail) return back(c, e.code === 'email_taken' ? 'email_taken' : 'invite');
      throw e;
    }
    return back(c, 'in');
  });
  app.delete('/api/identities/:p', (c) => {
    const u = user(c);
    fresh(c, u);
    const p = c.req.param('p');
    if (!one('SELECT 1 FROM identities WHERE provider=? AND user_id=?', p, u.id)) throw new Fail('gone', 404);
    if (ways(u.id) < 2) throw new Fail('last_way');
    run('DELETE FROM identities WHERE provider=? AND user_id=?', p, u.id);
    return c.json({ ok: true });
  });

  // ---- looking after the server: people, roles, invitations, how people register and sign in. Nothing here opens anybody's boards, apart from those of the demo
  /** Somebody else's account, for a person with this permission. The owner of the server is out of reach for everybody, and people with a role are out of reach for everybody but the owner. */
  const other = (c: Context, p: Perm) => {
    const u = may(c, p);
    fresh(c, u);
    const x = one<{ id: string; email: string; owner: number; role: string | null }>(
      'SELECT id,email,owner,role FROM users WHERE id=?',
      c.req.param('id')!,
    );
    if (!x || isSpace(x) || (p === 'help' && isDemo(x)))
      throw new Fail(
        'gone',
        404,
      ); /* a new password for a demo account would be a way into a stranger's boards that they do not see */
    if (x.id !== u.id && x.owner) throw new Fail('owner_safe', 403);
    if (x.id !== u.id && x.role && !u.owner) throw new Fail('higher', 403);
    return { u, x };
  };
  app.get('/api/users', (c) => {
    const u = may(c, 'help', 'remove', 'spaces');
    const names = new Map(rolesMade().map((r) => [r.id, r.name]));
    /* who is in which space is for those who look after spaces, as on the list of invitations */ const sp = can(
      u,
      'spaces',
    );
    return c.json(
      all(
        "SELECT u.id,u.name,u.email,u.owner,u.role,u.created,(SELECT count(*) FROM boards b WHERE b.owner_id=u.id AND b.deleted IS NULL) boards,u.pass<>'' password,u.totp IS NOT NULL second,(SELECT count(*) FROM passkeys p WHERE p.user_id=u.id) passkeys,(SELECT group_concat(provider) FROM identities i WHERE i.user_id=u.id) outside,(SELECT group_concat(x.name, ', ') FROM space_members sm JOIN users x ON x.id=sm.space_id WHERE sm.user_id=u.id) spaces FROM users u WHERE u.email NOT LIKE ? AND u.email NOT LIKE ? ORDER BY u.created",
        '%' + DEMO_MAIL,
        '%' + SPACE_MAIL,
      ).map((x) => ({ ...x, owner: !!x.owner, roleName: names.get(x.role), spaces: sp ? x.spaces : undefined })),
    );
  });
  // Demo accounts have a list of their own. Their boards belong to strangers: somebody who looks after the demo may look at them, and visitors are told so before they begin (docs/DEMO.md). They are deleted and never pass to anybody
  app.get('/api/demo-accounts', (c) => {
    may(c, 'demo');
    return c.json({
      seats: env.demoMail ? env.demoSeats : undefined,
      queue: env.demoMail ? one('SELECT count(*) n FROM demo_queue')!.n : undefined,
      days: env.demoDays,
      list: all(
        'SELECT u.id,u.created,(SELECT count(*) FROM boards b WHERE b.owner_id=u.id AND b.deleted IS NULL) boards FROM users u WHERE u.email LIKE ? ORDER BY u.created DESC',
        '%' + DEMO_MAIL,
      ).map((u) => ({ ...u, here: awake.has(u.id) })),
    });
  });
  app.get('/api/demo-accounts/:id/boards', (c) => {
    may(c, 'demo');
    return c.json(
      all(
        'SELECT b.id,b.title,b.updated FROM boards b JOIN users u ON u.id=b.owner_id WHERE u.id=? AND u.email LIKE ? AND b.deleted IS NULL ORDER BY b.updated DESC',
        c.req.param('id'),
        '%' + DEMO_MAIL,
      ),
    );
  });
  app.delete('/api/demo-accounts', (c) => {
    const u = may(c, 'demo');
    fresh(c, u);
    const l = all<{ id: string }>('SELECT id FROM users WHERE email LIKE ?', '%' + DEMO_MAIL).filter(
      (x) => !awake.has(x.id),
    );
    for (const x of l) removeDemo(x.id);
    return c.json({ removed: l.length });
  });
  app.delete('/api/demo-accounts/:id', (c) => {
    const { x } = other(c, 'demo');
    if (!isDemo(x)) throw new Fail('gone', 404);
    removeDemo(x.id);
    return c.json({ ok: true });
  });
  // Boards of a deleted account pass to the owner of the server, never to a helper: deleting somebody must not be a way to read their boards
  app.delete('/api/users/:id', (c) => {
    const { u, x } = other(c, 'remove');
    if (x.id === u.id || x.owner) throw new Fail('self');
    if (isDemo(x)) {
      removeDemo(x.id);
      return c.json({ ok: true });
    }
    const to = ownerId()!;
    tx(() => {
      for (const b of all('SELECT id FROM boards WHERE owner_id=?', x.id)) {
        run('UPDATE boards SET owner_id=? WHERE id=?', to, b.id);
        run('DELETE FROM members WHERE board_id=? AND user_id=?', b.id, to);
        run('DELETE FROM banned WHERE board_id=? AND who=?', b.id, to);
        run('DELETE FROM hosts WHERE board_id=?', b.id);
      }
      dropUser(x.id);
    });
    /* the boards stay open: everybody else keeps working, and recheckAll sends the deleted person away */ return c.json(
      { ok: true },
    );
  });
  app.post('/api/users/:id/reset', (c) => {
    const { x } = other(c, 'help');
    return c.json({ path: resetPath(x.id) });
  });
  app.post('/api/users/:id/second-off', (c) => {
    const { x } = other(c, 'help');
    run('UPDATE users SET totp=NULL,totp_last=0 WHERE id=?', x.id);
    run('DELETE FROM recovery WHERE user_id=?', x.id);
    return c.json({ ok: true });
  });
  app.post('/api/users/:id/signout', (c) => {
    const { u, x } = other(c, 'help');
    endSessions(x.id, x.id === u.id ? c : undefined);
    return c.json({ ok: true });
  });

  // Roles. Only the owner of the server makes and gives them, so nobody can hand themselves or a friend more than they have
  /** Another account that may hold power on this server: a real person, not a demo visitor. */
  const target = (c: Context, u: User) => {
    const x = one<{ id: string; email: string; pass: string }>(
      'SELECT id,email,pass FROM users WHERE id=?',
      c.req.param('id')!,
    );
    if (!x || isSpace(x)) throw new Fail('gone', 404);
    if (x.id === u.id) throw new Fail('self');
    if (isDemo(x) || x.email === 'local@localhost') throw new Fail('demo', 403);
    return x;
  };
  app.post('/api/users/:id/role', async (c) => {
    const b = await body(c, z.object({ role: z.string().max(80).nullable() }));
    const u = boss(c);
    fresh(c, u);
    const x = target(c, u);
    if (b.role && !roleExists(b.role)) throw new Fail('gone', 404);
    run('UPDATE users SET role=? WHERE id=?', b.role, x.id);
    return c.json({ ok: true });
  });
  // Handing over cannot be taken back by the one who does it, so the address is typed once more. The new owner has to be able to sign in by themselves, whatever happens to Google
  app.post('/api/users/:id/owner', async (c) => {
    const b = await body(c, z.object({ email: Email, stay: z.boolean() }));
    const u = boss(c);
    fresh(c, u);
    const x = target(c, u);
    if (b.email !== x.email) throw new Fail('not_same');
    if (!x.pass && !one('SELECT 1 FROM passkeys WHERE user_id=?', x.id)) throw new Fail('no_way_in');
    passOn(x.id, b.stay ? 'admin' : null);
    return c.json({ ok: true });
  });
  const RoleIn = z.object({ name: Name, perms: z.array(z.enum(PERMS)).min(1).max(PERMS.length) });
  const roleName = (name: string, but = '') => {
    if (rolesMade().some((r) => r.id !== but && r.name.toLocaleLowerCase() === name.toLocaleLowerCase()))
      throw new Fail('role_name', 409);
  };
  app.get('/api/roles', (c) => {
    boss(c);
    const n = new Map(
      all<{ role: string; n: number }>('SELECT role,count(*) n FROM users WHERE role IS NOT NULL GROUP BY role').map(
        (x) => [x.role, x.n],
      ),
    );
    return c.json([
      ...Object.entries(READY).map(([id, perms]) => ({ id, ready: true, perms, people: n.get(id) ?? 0 })),
      ...rolesMade().map((r) => ({ ...r, people: n.get(r.id) ?? 0 })),
    ]);
  });
  app.post('/api/roles', async (c) => {
    const b = await body(c, RoleIn);
    const u = boss(c);
    fresh(c, u);
    if (rolesMade().length >= 30) throw new Fail('too_many');
    roleName(b.name);
    const id = newId() + newId();
    run('INSERT INTO roles(id,name,perms,created) VALUES(?,?,?,?)', id, b.name, JSON.stringify(b.perms), Date.now());
    return c.json({ id });
  });
  app.patch('/api/roles/:id', async (c) => {
    const b = await body(c, RoleIn);
    const u = boss(c);
    fresh(c, u);
    const id = c.req.param('id');
    roleName(b.name, id);
    if (run('UPDATE roles SET name=?,perms=? WHERE id=?', b.name, JSON.stringify(b.perms), id).changes !== 1)
      throw new Fail('gone', 404);
    return c.json({ ok: true });
  });
  app.delete('/api/roles/:id', (c) => {
    const u = boss(c);
    fresh(c, u);
    const id = c.req.param('id');
    if (Object.hasOwn(READY, id)) throw new Fail('gone', 404);
    tx(() => {
      run('UPDATE users SET role=NULL WHERE role=?', id);
      run('DELETE FROM roles WHERE id=?', id);
    });
    return c.json({ ok: true });
  });

  const spaceName = (id: string) =>
    one<{ name: string }>('SELECT u.name FROM spaces s JOIN users u ON u.id=s.id WHERE s.id=?', id)?.name;
  app.get('/api/invites', (c) => {
    const u = may(c, 'invite'),
      every = can(u, 'spaces');
    return c.json(
      all(
        'SELECT i.rowid id,i.created,i.expires,i.mail,i.tail,i.spaces,i.label,u.name by FROM invites i LEFT JOIN users u ON u.id=i.created_by WHERE i.expires>? ORDER BY i.expires',
        Date.now(),
      ).map((i) => ({
        ...i,
        spaces: spaceList(i.spaces).flatMap((x) => (every || inSpace(u.id, x) ? (spaceName(x) ?? []) : [])),
      })),
    );
  });
  // One link for one person, always. Several at once are several links; with addresses the server sends each person their own
  app.post('/api/invites', async (c) => {
    const b = await body(
      c,
      z.object({
        count: z.number().int().min(1).max(20).default(1),
        names: z.array(Name).min(1).max(20).optional(),
        mail: z.array(Email).min(1).max(20).optional(),
        lang: z.string().max(20).optional(),
        spaces: z.array(z.string().max(80)).max(20).optional(),
      }),
    );
    const u = may(c, 'invite');
    const sp = env.local ? [] : [...new Set(b.spaces ?? [])];
    /* an invitation must not open a space that the person could not add anybody to */ if (
      !can(u, 'spaces') &&
      sp.some((x) => !inSpace(u.id, x)?.lead)
    )
      throw new Fail('no_space', 404);
    const names = sp.map(spaceName);
    if (names.some((n) => !n)) throw new Fail('no_space', 404);
    const to = b.mail ? [...new Set(b.mail)] : null;
    const n = to?.length ?? b.names?.length ?? b.count;
    if ((one('SELECT count(*) n FROM invites WHERE expires>?', Date.now())?.n ?? 0) + n > 200)
      throw new Fail('too_many_invites');
    const o = originOf(c);
    const make = (mail: string | null, label: string | null = null) => {
      const current = may(c, 'invite');
      if (!can(current, 'spaces') && sp.some((x) => !inSpace(current.id, x)?.lead)) throw new Fail('no_space', 404);
      if (names.some((n, i) => !n || !spaceName(sp[i]))) throw new Fail('no_space', 404);
      if ((one('SELECT count(*) n FROM invites WHERE expires>?', Date.now())?.n ?? 0) >= 200)
        throw new Fail('too_many_invites');
      const t = secretToken(18);
      run(
        'INSERT INTO invites(hash,created_by,expires,created,mail,tail,spaces,label) VALUES(?,?,?,?,?,?,?,?)',
        sha(t),
        u.id,
        Date.now() + 7 * 864e5,
        Date.now(),
        mail,
        t.slice(-4),
        sp.length ? JSON.stringify(sp) : null,
        label,
      );
      return t;
    };
    if (!to) {
      const paths = Array.from({ length: n }, (_, i) => '/join#' + make(null, b.names?.[i] ?? null));
      return c.json({ path: paths[0], paths });
    }
    if (!canMail()) throw new Fail('no_mail');
    const sent: string[] = [],
      failed: string[] = [],
      had: string[] = [];
    for (const m of to) {
      if (one('SELECT 1 FROM users WHERE email=?', m)) {
        had.push(m);
        continue;
      }
      if (limited('invite-mail', 100, 3600e3)) {
        failed.push(m);
        continue;
      }
      let t = '';
      try {
        t = make(m);
        await send({ to: m, ...inviteMail(b.lang, u.name, `${o}/join#${t}`, names as string[]) });
        may(c, 'invite');
        run('DELETE FROM invites WHERE mail=? AND hash<>?', m, sha(t));
        /* only the newest letter to one address works */ sent.push(m);
      } catch {
        if (t) run('DELETE FROM invites WHERE hash=?', sha(t));
        failed.push(m);
      }
    }
    return c.json({ sent, failed, had });
  });
  /** The name only helps to find the link on the list. The person who gets the link does not see it. */
  app.patch('/api/invites/:id', async (c) => {
    may(c, 'invite');
    const b = await body(c, z.object({ name: Name }));
    may(c, 'invite');
    run('UPDATE invites SET label=? WHERE rowid=?', b.name, +c.req.param('id') || 0);
    return c.json({ ok: true });
  });
  app.delete('/api/invites/:id', (c) => {
    may(c, 'invite');
    run('DELETE FROM invites WHERE rowid=?', +c.req.param('id') || 0);
    return c.json({ ok: true });
  });
  const how = (c: Context) => {
    const o = originOf(c);
    const one_ = (id: 'google') => ({
      set: !!PROVIDERS[id],
      on: !!PROVIDERS[id] && setting(id) !== 'off',
      back: `${o}/api/oidc/${id}/callback`,
    });
    return {
      signup: signupOpen(),
      address: o,
      fixed: !!env.base,
      hidden: env.demo ? signInHidden() : undefined,
      door: doorOf(c),
      mail: canMail(),
      google: one_('google'),
      passkeys: one('SELECT count(*) n FROM passkeys').n,
      stale: one('SELECT count(*) n FROM passkeys WHERE rp<>?', new URL(o).hostname).n,
    };
  };
  app.get('/api/signin', (c) => {
    may(c, 'signin');
    return c.json(how(c));
  });
  app.post('/api/signin', async (c) => {
    const b = await body(
      c,
      z.object({
        signup: z.boolean().optional(),
        google: z.boolean().optional(),
        hidden: z.boolean().optional(),
        door: z.literal('new').optional(),
      }),
    );
    const u = may(c, 'signin');
    fresh(c, u);
    if (
      b.google === false &&
      !one(
        "SELECT 1 FROM users u WHERE u.owner=1 AND (u.pass<>'' OR EXISTS(SELECT 1 FROM passkeys p WHERE p.user_id=u.id))",
      )
    )
      throw new Fail('owner_google', 409);
    if (b.hidden !== undefined) setSetting('signin', b.hidden ? 'hidden' : 'open');
    if (b.door) newDoor();
    for (const k of ['signup', 'google'] as const) if (b[k] !== undefined) setSetting(k, b[k] ? 'on' : 'off');
    return c.json(how(c));
  });
}
