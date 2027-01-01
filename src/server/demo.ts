// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Context, Hono } from 'hono';
import { performance } from 'node:perf_hooks';
import { createHmac, hkdfSync } from 'node:crypto';
import * as z from 'zod';
import { all, one, run } from './db';
import { env } from './env';
import { DEMO_MAIL, ip, isDemo, limited, secretToken, sessionOf, sha, startSession, who } from './auth';
import { addUser, welcome } from './accounts';
import { asleep, awake, busy, seen } from './awake';
import { spare } from './boards';
import { body, Email, Fail } from './http';
import { langL } from './langs';
import { letter, send } from './mail';
import { recheckAll } from './rooms';
import { newId } from '../shared/types';

/**
 * The demo that opens by e-mail (DEMO=mail). A visitor confirms an address with a link, then has one visit a day and a few in a week. Only so many visits
 * run at once; the others wait in a queue and get a letter when a place is free. When nobody waits, visits get longer by themselves.
 * The address is kept as plain text only while a letter may still have to go to it. What stays for counting visits is a keyed hash.
 */
const MIN = 60e3,
  DAY = 864e5,
  WEEK = 7 * DAY,
  LINK = 30 * MIN,
  AGAIN = 20 * 3600e3,
  STAY = 24 * 3600e3,
  STEP = 15 * MIN;
const key32 = Buffer.from(hkdfSync('sha256', env.appSecret, 'handy-board', 'demo-mail-2', 32)); // 2: keys counted the older way could stand for two mailboxes, so none of them opens anything now
/** One mailbox is one person: a tag after a plus and dots in Gmail do not make a new one. Only where the mail company says that such addresses are one mailbox: elsewhere they may belong to two people, and one would open the boards of the other. */
const TAGS = new Set([
  'gmail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
]);
export function mailKey(mail: string) {
  let [name, host] = mail.trim().toLowerCase().split('@');
  if (host === 'googlemail.com') host = 'gmail.com';
  if (TAGS.has(host)) name = name.replace(/\+.*$/, '');
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return createHmac('sha256', key32).update(`${name}@${host}`).digest('base64url');
}

interface Visit {
  id: string;
  key: string;
  user_id: string | null;
  start: number;
  ends: number;
  last: number;
  over: number | null;
  why: string | null;
}
interface Waits {
  key: string;
  mail: string;
  lang: string;
  since: number;
  place: number;
  hash: string;
  hash2: string | null;
  held: number | null;
  asked: number | null;
  missed: number;
}
const running = () => all<Visit>('SELECT * FROM demo_visits WHERE over IS NULL ORDER BY ends');
const waits = () => all<Waits>('SELECT * FROM demo_queue ORDER BY place, rowid');
const link = (t: string) => `${env.base || `http://localhost:${env.port}`}/demo#${t}`;

/** The server has too much to do, or no room on the disk: nobody new comes in until it gets better. */
let tired = false,
  load = performance.eventLoopUtilization();
const measure = () => {
  const now = performance.eventLoopUtilization();
  const u = performance.eventLoopUtilization(now, load).utilization;
  load = now;
  tired = u > 0.85 || process.memoryUsage().rss > 1.1e9 || !spare(100e6);
};
const free = () => (tired ? 0 : env.demoSeats - running().length - waits().filter((q) => q.held).length);

/** When this address may come next, or null when it may come now. */
function notBefore(key: string): { at: number; why: 'day' | 'week' } | null {
  const l = all<Visit>('SELECT * FROM demo_visits WHERE key=? AND start>? ORDER BY start DESC', key, Date.now() - WEEK);
  if (!l.length) return null;
  const week = l.length >= env.demoWeek ? l[env.demoWeek - 1].start + WEEK : 0,
    day = l[0].start + AGAIN;
  const at = Math.max(week, day);
  return at > Date.now() ? { at, why: week >= day ? 'week' : 'day' } : null;
}

async function begin(c: Context, key: string, lang: string) {
  const id = newId(),
    now = Date.now();
  run(
    'INSERT INTO demo_visits(id,key,start,ends,last) VALUES(?,?,?,?,?)',
    id,
    key,
    now,
    now + env.demoMinutes * MIN,
    now,
  );
  run('DELETE FROM demo_queue WHERE key=?', key);
  run('DELETE FROM demo_links WHERE key=?', key);
  try {
    let u = one<{ user_id: string }>('SELECT user_id FROM demo_people WHERE key=?', key)?.user_id;
    if (!u) {
      u = await addUser(
        {
          name: langL(lang)('Gość demo', 'Demo guest'),
          email: `demo-${(newId() + newId()).toLowerCase()}${DEMO_MAIL}`,
          password: secretToken(24),
        },
        { demo: true },
      );
      run('INSERT INTO demo_people(key,user_id) VALUES(?,?)', key, u);
      awake.add(u);
      welcome(u, lang);
    }
    run('UPDATE demo_visits SET user_id=? WHERE id=?', u, id);
    awake.add(u);
    busy.set(u, Date.now());
    startSession(c, u);
  } catch (e) {
    run('DELETE FROM demo_visits WHERE id=?', id);
    throw e;
  }
}
function finish(v: Visit, why: 'time' | 'idle' | 'left') {
  run('UPDATE demo_visits SET over=?,why=? WHERE id=?', Date.now(), why, v.id);
  if (v.user_id) {
    awake.delete(v.user_id);
    busy.delete(v.user_id);
  }
}

/** Where somebody in the queue stands, and roughly how long it may take: places open at the latest when the visits that run now end. */
function standing(q: Waits) {
  if (q.held) return { state: 'ready' as const, until: q.held, now: Date.now() };
  const ahead = waits().filter((x) => !x.held && x.key !== q.key && x.place < q.place).length,
    l = running().map((v) => v.ends);
  const round = Math.floor(ahead / Math.max(1, env.demoSeats)),
    at = (l[ahead % env.demoSeats] ?? l.at(-1) ?? Date.now() + STEP) + round * env.demoMinutes * MIN;
  return { state: 'queue' as const, ahead, minutes: Math.max(1, Math.round((at - Date.now()) / MIN)), now: Date.now() };
}

/** These letters stay what they are: something a person asked for. No names of other tools, no invitations, nothing to follow. */
const foot = (lang: string, turn = false) => {
  const L = langL(lang);
  const o = env.operator!,
    info = o.info || `${env.base || `http://localhost:${env.port}`}/about`;
  return [
    turn
      ? L(
          'Ta wiadomość przyszła, bo ten adres czeka w kolejce do demo. Nie chcesz już wchodzić? Nic nie rób. Po drugiej takiej wiadomości bez odpowiedzi kolejka się dla Ciebie kończy, a adres znika z serwera.',
          'You got this message because this address is waiting in the queue for the demo. Do you no longer want to come in? Do nothing. After the second message like this with no answer, the queue ends for you and the address is gone from the server.',
        )
      : L(
          'Ta wiadomość przyszła, bo ktoś podał ten adres na stronie demo. Jeśli to nie Ty, zignoruj ją: bez kliknięcia nic się nie stanie, a adres zniknie z serwera najpóźniej po 30 minutach.',
          'You got this message because somebody entered this address on the demo page. If it was not you, ignore it: nothing happens without a click, and the address is gone from the server after 30 minutes at the latest.',
        ),
    L(
      `Nie wysyłamy reklam ani newslettera. Co dzieje się z danymi: ${info}. Kontakt: ${o.contact}.`,
      `We send no ads and no newsletter. What happens to your data: ${info}. Contact: ${o.contact}.`,
    ),
  ];
};
const limits = (lang: string): [string, string][] => {
  const L = langL(lang);
  return [
    [L('Czas jednej wizyty', 'Time of one visit'), `${env.demoMinutes} min`],
    [L('Wizyty', 'Visits'), L(`jedna dziennie, ${env.demoWeek} w tygodniu`, `one a day, ${env.demoWeek} a week`)],
    [L('Osoby na tablicy', 'People on a board'), L(`do ${env.demoPeople}`, `up to ${env.demoPeople}`)],
    [L('Agenci AI', 'AI agents'), L(`do ${env.demoAgents}`, `up to ${env.demoAgents}`)],
  ];
};
const confirmMail = (lang: string, t: string) => {
  const L = langL(lang);
  return {
    subject: L(`Twój link do demo ${env.name}`, `Your link to the ${env.name} demo`),
    ...letter({
      lang,
      title: L('Zacznij demo', 'Start the demo'),
      lead: L(
        'Kliknij przycisk, aby potwierdzić swój adres i wejść na własną tablicę.',
        'Click the button to confirm your address and open a board of your own.',
      ),
      body: [],
      button: { text: L('Otwórz demo', 'Open the demo'), url: link(t) },
      facts: limits(lang),
      under: L(
        'Link działa 30 minut. Jeśli przycisk nie działa, skopiuj ten adres do przeglądarki:',
        'The link works for 30 minutes. If the button does not work, copy this address into your browser:',
      ),
      foot: foot(lang),
    }),
  };
};
const turnMail = (lang: string, t: string, min: number) => {
  const L = langL(lang);
  return {
    subject: L(`Miejsce w demo ${env.name} czeka na Ciebie`, `Your place in the ${env.name} demo is ready`),
    ...letter({
      lang,
      title: L('Teraz Twoja kolej', 'It is your turn'),
      lead: L(
        `Zwolniło się miejsce. Trzymamy je dla Ciebie przez ${min} minut.`,
        `A place is free. We keep it for you for ${min} minutes.`,
      ),
      body: [
        L(
          'Gdy ktoś jeszcze czeka, po tym czasie miejsce dostanie następna osoba.',
          'If somebody else is waiting, the next person gets the place after that time.',
        ),
      ],
      button: { text: L('Wejdź teraz', 'Come in now'), url: link(t) },
      facts: limits(lang),
      under: L(
        'Jeśli przycisk nie działa, skopiuj ten adres do przeglądarki:',
        'If the button does not work, copy this address into your browser:',
      ),
      foot: foot(lang, true),
    }),
  };
};

/** Ends what is over, makes room, and calls the next people in. */
export function tick() {
  const now = Date.now();
  measure();
  run('DELETE FROM demo_links WHERE expires<?', now);
  run('DELETE FROM demo_visits WHERE over IS NOT NULL AND start<?', now - WEEK);
  run('DELETE FROM demo_queue WHERE since<?', now - STAY);
  let ended = false;
  let line = waits();
  const others = line.length > 0;
  for (const v of running()) {
    const last = Math.max(v.last, v.user_id ? (busy.get(v.user_id) ?? 0) : 0);
    if (last > v.last) run('UPDATE demo_visits SET last=? WHERE id=?', last, v.id);
    if (now - last > (others ? 15 : 30) * MIN) {
      finish(v, 'idle');
      ended = true;
      continue;
    }
    const most = v.start + 2 * env.demoMinutes * MIN;
    if (!others && !tired && v.ends - now < 6 * MIN && v.ends > now && v.ends < most) {
      run('UPDATE demo_visits SET ends=? WHERE id=?', Math.min(most, v.ends + STEP), v.id);
      continue;
    }
    if (now >= v.ends) {
      finish(v, 'time');
      ended = true;
    }
  }
  if (ended) recheckAll();
  // a place kept too long goes on only when somebody else wants it
  const called = line.filter((q) => q.held && q.held < now);
  let want = line.filter((q) => !q.held).length;
  for (const q of called) {
    if (want <= 0) break;
    want--;
    if (q.missed) run('DELETE FROM demo_queue WHERE key=?', q.key);
    else run('UPDATE demo_queue SET held=NULL,missed=1,place=? WHERE key=?', now, q.key);
  }
  let n = free();
  line = waits().filter((q) => !q.held);
  for (const q of line) {
    if (n <= 0) break;
    if (notBefore(q.key)) {
      run('DELETE FROM demo_queue WHERE key=?', q.key);
      continue;
    }
    n--;
    const t = secretToken(24),
      min = line.length > 10 ? 15 : 20;
    run('UPDATE demo_queue SET held=?,asked=?,hash2=? WHERE key=?', now + min * MIN, now, sha(t), q.key);
    send({ to: q.mail, ...turnMail(q.lang, t, min) }).catch(() => {});
  }
}

/** Shown to a browser whose visit is over: why it ended and when the person may come again. */
export function overOf(c: Context) {
  if (!env.demoMail) return undefined;
  const s = sessionOf(c);
  if (!s || !asleep(s.user_id)) return undefined;
  const v = one<Visit>('SELECT * FROM demo_visits WHERE user_id=? ORDER BY start DESC LIMIT 1', s.user_id);
  return { why: v?.why ?? 'time', at: (v && notBefore(v.key)?.at) ?? null };
}
export const demoFacts = () =>
  env.demoMail
    ? { minutes: env.demoMinutes, week: env.demoWeek, people: env.demoPeople, agents: env.demoAgents }
    : undefined;

export function mountDemo(app: Hono) {
  if (!env.demoMail) return;
  // visits that ran when the server stopped go on; the stop does not count as doing nothing
  for (const v of running())
    if (v.user_id) {
      awake.add(v.user_id);
      run('UPDATE demo_visits SET last=? WHERE id=?', Math.max(v.last, Date.now() - 5 * MIN), v.id);
    } else run('DELETE FROM demo_visits WHERE id=?', v.id);
  setInterval(
    () => {
      try {
        tick();
      } catch (e) {
        console.error('demo', e);
      }
    },
    +(process.env.DEMO_TICK_MS || 10e3),
  ).unref();
  const Token = z.object({ token: z.string().min(10).max(100) });
  const mine = (c: Context) => {
    const u = who(c)?.user;
    if (!u || !isDemo(u)) throw new Fail('login', 401);
    const v = one<Visit>('SELECT * FROM demo_visits WHERE user_id=? AND over IS NULL', u.id);
    if (!v) throw new Fail('login', 401);
    return { u, v };
  };
  const find = (c: Context, token: string) => {
    if (limited('demo-look:' + ip(c), 300, 600e3)) throw new Fail('slow_down', 429);
    const h = sha(token);
    const l = one<{ key: string; mail: string; lang: string }>(
      'SELECT key,mail,lang FROM demo_links WHERE hash=? AND expires>?',
      h,
      Date.now(),
    );
    return { l, q: one<Waits>('SELECT * FROM demo_queue WHERE hash=? OR hash2=?', h, h) };
  };
  let turn: Promise<unknown> = Promise.resolve();
  const alone = <T>(f: () => Promise<T>): Promise<T> => {
    const p = turn.then(f, f);
    turn = p.catch(() => {});
    return p;
  };

  /** How busy the demo is, for the page that leads to it: three numbers, nothing about anybody. Whoever comes while others wait has to wait too, so then no place counts as free. */
  app.get('/api/demo/places', (c) => {
    const l = waits();
    return c.json({ seats: env.demoSeats, free: l.some((q) => !q.held) ? 0 : Math.max(0, free()), queue: l.length });
  });
  app.post('/api/demo/mail', async (c) => {
    const b = await body(c, z.object({ email: Email, lang: z.string().max(8).default('en') }));
    if (!one('SELECT 1 FROM users')) throw new Fail('gone', 404);
    if (limited('demo-mail:' + ip(c), 12, 3600e3)) throw new Fail('slow_down', 429);
    const key = mailKey(b.email);
    // the same answer whether a letter went out or not: a stranger must not learn anything about an address, nor fill a mailbox
    if (limited('demo-to:' + key, 4, 3600e3) || limited('demo-day:' + key, 10, DAY)) return c.json({ ok: true });
    if (limited('demo-all', 120, 3600e3)) throw new Fail('demo_busy', 429);
    const t = secretToken(24);
    run(
      'INSERT INTO demo_links(hash,key,mail,lang,expires) VALUES(?,?,?,?,?)',
      sha(t),
      key,
      b.email,
      b.lang,
      Date.now() + LINK,
    );
    try {
      await send({ to: b.email, ...confirmMail(b.lang, t) });
    } catch {
      run('DELETE FROM demo_links WHERE hash=?', sha(t));
      throw new Fail('mail_failed', 502);
    }
    return c.json({ ok: true });
  });
  /** Opening the link only looks. Programs that check letters open links too, and must not use anything up. */
  app.post('/api/demo/look', async (c) => {
    const { l, q } = find(c, (await body(c, Token)).token);
    if (q) return c.json(standing(q));
    if (!l) return c.json({ state: 'old' });
    return c.json({ state: 'link' });
  });
  app.post('/api/demo/start', async (c) => {
    const { token } = await body(c, Token);
    return alone(async () => {
      const { l, q } = find(c, token);
      const p = q ?? l;
      if (!p) return c.json({ state: 'old' });
      const now = one<Visit>('SELECT * FROM demo_visits WHERE key=? AND over IS NULL', p.key);
      if (now?.user_id) {
        startSession(c, now.user_id);
        run('DELETE FROM demo_links WHERE key=?', p.key);
        return c.json({ state: 'in' });
      }
      const nb = notBefore(p.key);
      if (nb) {
        run('DELETE FROM demo_links WHERE key=?', p.key);
        run('DELETE FROM demo_queue WHERE key=?', p.key);
        return c.json({ state: 'spent', ...nb });
      }
      const at = one<Waits>('SELECT * FROM demo_queue WHERE key=?', p.key);
      if (at?.held || (!waits().some((x) => !x.held && x.key !== p.key) && free() > 0)) {
        await begin(c, p.key, p.lang);
        return c.json({ state: 'in' });
      }
      if (!at) {
        if (waits().length >= 500) throw new Fail('demo_busy', 429);
        run(
          'INSERT INTO demo_queue(key,mail,lang,since,place,hash) VALUES(?,?,?,?,?,?)',
          p.key,
          p.mail,
          p.lang,
          Date.now(),
          Date.now(),
          sha(token),
        );
      } else if (!q) run('UPDATE demo_queue SET hash=? WHERE key=?', sha(token), p.key);
      run('DELETE FROM demo_links WHERE key=?', p.key);
      return c.json(standing(one<Waits>('SELECT * FROM demo_queue WHERE key=?', p.key)!));
    });
  });
  app.post('/api/demo/leave', async (c) => {
    const { q } = find(c, (await body(c, Token)).token);
    if (q) run('DELETE FROM demo_queue WHERE key=?', q.key);
    return c.json({ ok: true });
  });
  /** The browser of the visitor asks from time to time how much is left, and says whether the person did anything since. */
  app.post('/api/demo/visit', async (c) => {
    let { u, v } = mine(c);
    const b = await body(c, z.object({ active: z.boolean().default(false) }));
    ({ u, v } = mine(c));
    if (b.active) seen(u.id);
    const line = waits().length;
    return c.json({
      now: Date.now(),
      ends: v.ends,
      idle: Math.max(v.last, busy.get(u.id) ?? 0) + (line ? 15 : 30) * MIN,
      waiting: line,
    });
  });
  app.post('/api/demo/end', (c) => {
    finish(mine(c).v, 'left');
    recheckAll();
    return c.json({ ok: true });
  });
}
