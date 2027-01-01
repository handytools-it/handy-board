// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Hono } from 'hono';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, createReadStream, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { version } from '../../package.json';
import { all, one, run } from './db';
import { DATA } from './env';
import {
  gates,
  hashPass,
  limited,
  LOOP,
  near,
  nearBy,
  same,
  setSetting,
  setting,
  sha,
  startSession,
  who,
} from './auth';
import { createBoard } from './boards';
import { sent } from './http';
import { glance, guestsNow, tellAll } from './rooms';
import { boardJson } from './render';
import { ZipFile } from './zip';
import { move, moveNews, noMove } from './move';
import { cancel, connect, domain, domainArgs, domainJob, forget, hostOf, replace, wipeCert } from './domain';
import { leash } from './leash';
import { readThreads } from '../shared/ops';
import { keeper } from './wake';
import { held } from './held';
import { allMarks } from './ask';
import { langL } from './langs';
import { newId } from '../shared/types';
import { privateAddr } from '../shared/roles';

/** Local mode. The board runs on somebody's own computer and nobody else can reach it. The owner can open it to the local network, or to the internet through a tunnel, and invite people with the usual board links. */
const token = randomBytes(24).toString('base64url');
const LOCK = path.join(DATA, 'local.json');
/** Where ssh remembers the tunnel service it has met. ssh reads this name between quotes, so a folder with a quote or a line break in its name cannot hold it. */
const KNOWN = path.join(/["\r\n]/.test(DATA) ? os.tmpdir() : DATA, 'tunnel_hosts');
/** The owner's own browser on this computer: asked for by its loopback name and not passed on by a tunnel or a proxy. */
export const here = near;
export const lanAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (a) => a && a.family === 'IPv4' && !a.internal && privateAddr(a.address) && !a.address.startsWith('169.254.'),
    )
    .map((a) => a!.address);

/** What this program answers when asked whether it is the one: it follows from the secret of the start, and does not give the secret away. */
const idOf = (t: string) => sha('ping:' + t).slice(0, 20);
/** What the running program wrote down about itself, read back by a second start. The address made from it goes to the system to be opened (on Windows through `cmd`), so only a plain port and the letters a token is made of are taken. */
export const lockOf = (text: string): { port: number; token: string } | null => {
  try {
    const l = JSON.parse(text);
    return Number.isInteger(l?.port) &&
      l.port > 0 &&
      l.port < 65536 &&
      typeof l.token === 'string' &&
      /^[\w-]{16,100}$/.test(l.token)
      ? { port: l.port, token: l.token }
      : null;
  } catch {
    return null;
  }
};
/** If the app already runs for this data folder (another program may sit on that port by now, so it has to answer with the right word), gives its address, so a second start only opens the browser. */
export async function running(): Promise<string | null> {
  try {
    const l = lockOf(readFileSync(LOCK, 'utf8'));
    if (!l) return null;
    const r: any = await (
      await fetch(`http://127.0.0.1:${l.port}/api/local/ping`, { signal: AbortSignal.timeout(1500) })
    ).json();
    if (r?.id === idOf(l.token)) return `http://127.0.0.1:${l.port}/local#${l.token}`;
  } catch {
    /* not running */
  }
  return null;
}
export function openBrowser(url: string) {
  if (process.platform === 'win32' && !/^https?:/.test(url)) {
    try {
      spawn('explorer.exe', [url], { stdio: 'ignore', detached: true })
        .on('error', () => {})
        .unref();
    } catch {
      /* nothing to open it with */
    }
    return;
  }
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args as string[], {
      stdio: 'ignore',
      detached: true,
      windowsVerbatimArguments: process.platform === 'win32',
    })
      .on('error', () => {})
      .unref();
  } catch {
    /* the address is printed as well */
  }
}
/** Makes the one account of this installation and its first board. Nobody ever types its password: the owner comes in with the link that the app opens. */
export async function prepare(port: number): Promise<string> {
  if (process.platform !== 'win32')
    try {
      chmodSync(DATA, 0o700);
    } catch {
      /* a folder on a disk that has no such rights */
    }
  for (const f of readdirSync(DATA))
    if (/^backup-[\w-]+\.zip\.tmp$/.test(f)) rmSync(path.join(DATA, f), { force: true });
  if (!one('SELECT 1 FROM users')) {
    const id = newId() + newId();
    const lang = /^pl/i.test(process.env.LANG || process.env.LC_ALL || Intl.DateTimeFormat().resolvedOptions().locale)
      ? 'pl'
      : 'en';
    run(
      'INSERT INTO users(id,email,name,pass,admin,owner,created) VALUES(?,?,?,?,1,?,?)',
      id,
      'local@localhost',
      langL(lang)('Ja', 'Me'),
      await hashPass(randomBytes(24).toString('base64url')),
      1,
      Date.now(),
    );
    const m = await import('../shared/welcome');
    createBoard(id, langL(lang)('Zacznij tutaj', 'Start here'), { els: m.welcome(langL(lang)) });
  }
  writeFileSync(LOCK, JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 });
  return `http://127.0.0.1:${port}/local#${token}`;
}

// ---- a way in from the internet without a server of one's own
/** cloudflared would otherwise pick up the person's own configuration, and its rules would answer instead of the board. */
const blank = () => {
  const f = path.join(DATA, 'tunnel.yml');
  try {
    statSync(f);
  } catch {
    writeFileSync(f, '');
  }
  return f;
};
/** `up` and `down` are what the program writes when the way in opens and when it is lost. Without them the address alone means that it is open. `asked` programs are never chosen by themselves. `mins`: the service closes the tunnel after so many minutes. */
interface Tool {
  name: string;
  cmd: string;
  args: (port: number) => string[];
  url: RegExp;
  up?: RegExp;
  down?: RegExp;
  asked?: boolean;
  mins?: number;
  /** the address is known before the program starts */ fixed?: () => string | null;
  env?: () => Record<string, string>;
}
/** Pinggy lets some computers in without a question and asks others for a password, which is empty (seen live on 31 December 2026, from another network). ssh takes the answer only from a program, so here is one that says nothing. */
const emptyWord = () => {
  const win = process.platform === 'win32',
    f = path.join(DATA, win ? 'tunnel_word.cmd' : 'tunnel_word');
  writeFileSync(f, win ? '@echo.\r\n' : '#!/bin/sh\necho\n', { mode: 0o700 });
  chmodSync(f, 0o700);
  return { SSH_ASKPASS: f, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: process.env.DISPLAY ?? ':0' };
};
const TOOLS: Tool[] = [
  {
    name: 'Cloudflare',
    cmd: 'cloudflared',
    args: (p) => [
      'tunnel',
      '--config',
      blank(),
      '--no-autoupdate',
      '--metrics',
      '127.0.0.1:0',
      '--url',
      `http://127.0.0.1:${p}`,
    ],
    url: /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/,
    up: /Registered tunnel connection/,
    down: /Retrying connection|Connection terminated|Unregistered tunnel connection|Lost connection|[Ff]ailed to (serve|dial)/,
  },
  {
    name: 'ngrok',
    cmd: 'ngrok',
    args: (p) => ['http', String(p), '--log', 'stdout', '--log-format', 'logfmt'],
    url: /https:\/\/[a-z0-9-]+\.ngrok[a-z0-9.-]*\.(?:app|dev|io)/,
  },
  // over ssh, which macOS and Windows have: nothing to install, no account. The keys of the person at this computer are not shown to the service. Read live on 30 December 2026: it also hands out an address at run.pinggy-free.link, which at least one Polish network blocks, so only the other one is taken
  {
    name: 'Pinggy',
    asked: true,
    mins: 60,
    cmd: 'ssh',
    env: emptyWord,
    args: (p) => [
      '-F',
      'none',
      '-T',
      '-p',
      '443',
      '-o',
      'NumberOfPasswordPrompts=1',
      '-o',
      'PreferredAuthentications=none,password',
      '-o',
      'PubkeyAuthentication=no',
      '-o',
      'IdentityAgent=none',
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      `UserKnownHostsFile="${KNOWN}"`,
      '-o',
      'ServerAliveInterval=30',
      '-o',
      'ExitOnForwardFailure=yes',
      `-R0:127.0.0.1:${p}`,
      'free.pinggy.io',
    ],
    url: /https:\/\/[a-z0-9-]+\.free\.pinggy\.net/,
  },
];
/** The owner's own domain at Cloudflare, connected by the app (domain.ts): the same program, a tunnel with a name, always the same address. */
const MINE: Tool = { ...TOOLS[0], name: 'own', args: (p) => domainArgs(p, blank()), url: /(?!)/, fixed: () => own() };
/** Does the app run the tunnel behind the owner's own address itself? */
const runs = () => {
  const d = domain();
  return !!d && own() === 'https://' + d.host;
};
export const tunnelUrl = (name: string, out: string) => TOOLS.find((t) => t.name === name)?.url.exec(out)?.[0] ?? null;
/** TUNNEL_PATH (for tests and unusual installations) names the only folders to look in. */
/** Where a program is, looked up afresh, so that one installed a moment ago is found without starting this app again. A program opened from the desktop does not get the folders of the terminal, so the usual places are tried as well, and the folder with the boards, where a person can simply put the file. */
const WIN = process.platform === 'win32',
  EXT = WIN ? ['.exe', '.cmd', '.bat'] : [''];
const places = () =>
  process.env.TUNNEL_PATH !== undefined
    ? process.env.TUNNEL_PATH.split(path.delimiter).filter(Boolean)
    : [
        ...(process.env.PATH ?? '').split(path.delimiter),
        ...(WIN
          ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
              .filter(Boolean)
              .map((d) => path.join(d!, 'cloudflared'))
              .concat(
                process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')] : [],
              )
          : ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')]),
        DATA,
        path.join(DATA, 'tools'),
      ].filter(Boolean);
let seen = { at: 0, of: new Map<string, string | null>() };
export function find(cmd: string): string | null {
  if (Date.now() - seen.at > 2000) seen = { at: Date.now(), of: new Map() };
  if (seen.of.has(cmd)) return seen.of.get(cmd)!;
  let hit: string | null = null;
  look: for (const d of places())
    for (const e of EXT) {
      const f = path.join(d, cmd + e);
      try {
        const s = statSync(f);
        if (s.isFile() && (WIN || s.mode & 0o111)) {
          hit = f;
          break look;
        }
      } catch {
        /* not here */
      }
    }
  seen.of.set(cmd, hit);
  return hit;
}

type State = 'off' | 'starting' | 'ready' | 'reconnecting' | 'broken';
/** What is open now. `lanOn` and `tunOn` are what the owner asked for; the rest is how far it got. `was` keeps the address guests were given, to tell when it has changed. */
const S = {
  lanOn: false,
  lanUrl: null as string | null,
  lanWas: null as string | null,
  lanNew: false,
  tun: null as ChildProcess | null,
  tool: null as Tool | null,
  tunOn: false,
  tunUrl: null as string | null,
  tunWas: null as string | null,
  tunNew: false,
  tunState: 'off' as State,
  tunErr: null as string | null,
  tries: 0,
  again: undefined as NodeJS.Timeout | undefined,
  lost: 0,
  metrics: null as string | null,
  ownBad: 0,
  conn: false,
  seen: false,
  since: 0,
  asking: false,
  until: null as number | null,
  awake: false,
  holds: false,
  caf: null as ChildProcess | null,
};
const WAITS = [2e3, 5e3, 15e3, 30e3, 60e3, 60e3];
const up = () => {
  S.tunState = 'ready';
  S.tunErr = null;
  S.tries = 0;
  S.lost = 0;
  S.ownBad = 0;
};
const down = () => {
  S.conn = false;
  if (S.tunState === 'ready') {
    S.tunState = 'reconnecting';
    S.lost = Date.now();
  }
};
/** Where the address for guests is asked whether it leads here. TUNNEL_CHECK is for tests, which never go out to the internet: an address, or a file that holds one. */
const askAt = (url: string) => {
  const t = process.env.TUNNEL_CHECK;
  if (!t) return url;
  if (/^https?:/.test(t)) return t;
  try {
    return readFileSync(`${t}.${new URL(url).host}`, 'utf8').trim();
  } catch {
    /* one file for all */
  }
  try {
    return readFileSync(t, 'utf8').trim() || 'http://127.0.0.1:9';
  } catch {
    return 'http://127.0.0.1:9';
  }
};
/**
 * The tunnel program says it has a connection. That is not yet a way in: the address it was given can still lead nowhere (seen live on 30 December 2026: the program reported everything in order
 * and the address never answered). So the app asks the address itself, the way a guest would come, and says "ready" only when its own answer comes back.
 * The first question waits a few seconds, because a name asked for too early is remembered as missing for a minute by the computer's own resolver.
 */
/** Asks an address for guests whether it leads here, the way a guest would come. "hidden": it does, but it makes its guests look like the owner's own programs. */
async function ping(u: string): Promise<'ok' | 'hidden' | 'no'> {
  try {
    const r = await fetch(askAt(u) + '/api/local/ping', {
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
      headers: { 'X-Pinggy-No-Screen': '1', 'ngrok-skip-browser-warning': '1' },
    });
    const j = (await r.json()) as any;
    return r.ok && j.id === pingId ? (j.here === true ? 'hidden' : 'ok') : 'no';
  } catch {
    return 'no'; /* no such name yet, or no way through */
  }
}
/** An address that was pointed here a moment ago answers from some of Cloudflare's servers while others still lead to where it was before (seen live on 30 December 2026). It counts as ready after so many good answers in a row. */
let firm = 0;
const FIRM = 6;
const conn = () => {
  S.conn = true;
  if (S.seen) return up();
  if (!S.since) {
    S.since = Date.now();
    setTimeout(() => void see(), PATIENCE[0]).unref();
  }
};
async function see() {
  const u = S.tunUrl;
  if (!u || !S.tunOn || !S.tool || S.seen || S.asking) return;
  S.asking = true;
  const a = await ping(u),
    ok = a === 'ok',
    hid = a === 'hidden';
  S.asking = false;
  // a tunnel that makes its guests look like the owner's own programs is closed at once
  if (hid && S.tunUrl === u) {
    const p = S.tun;
    S.tun = null;
    S.tunUrl = null;
    S.until = null;
    S.conn = false;
    S.tunState = 'broken';
    S.tunErr = 'hidden';
    try {
      p?.kill();
    } catch {
      /* gone */
    }
    return;
  }
  if (S.tunUrl === u && S.tunOn && firm > 0) {
    firm = ok ? firm - 1 : FIRM;
    if (firm > 0) {
      setTimeout(() => void see(), process.env.TUNNEL_CHECK ? 100 : 1500).unref();
      return;
    }
  }
  if (ok && S.tunUrl === u && S.tunOn) {
    S.seen = true;
    if (S.conn) up();
  }
}
/** Why a tunnel program gave up, from what it wrote. */
const why = (out: string) =>
  /no such host|network is unreachable|i\/o timeout|dial tcp|connection refused|failed to request quick Tunnel|context deadline exceeded|Could not resolve/i.test(
    out,
  )
    ? 'offline'
    : /429|Too Many Requests|rate.?limit/i.test(out)
      ? 'busy'
      : 'failed';
/** The owner's own address (a tunnel with a name, a domain): this app does not start it, it only gives out links with it and checks that it leads here. */
const own = () => {
  const v = setting('local-own') ?? '';
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v) ? v : null;
};
const pingId = idOf(token);
/** Has the address for guests answered from the internet? Only then is it shown and handed out. */
const seenNow = () => (S.tool ? S.seen : S.tunState === 'ready' || S.tunState === 'reconnecting');
/** How long the first question waits, after how long the owner is told that the address is late, and after how long that something is wrong. Short in tests.
 * Cloudflare says itself that names of quick tunnels can come many minutes late (github.com/cloudflare/cloudflared/issues/1835, December 2026). Starting again would only give a new name and a new wait. */
const PATIENCE = process.env.TUNNEL_CHECK ? [300, 5e3, 12e3] : [4e3, 90e3, 40 * 60e3];

/** Where the tunnels started here lead: a door of their own, opened anew at every start on a free port. An old address, or a tunnel program that somehow stayed, leads nowhere. */
let door = 0;
export function gate(port: number) {
  door = port;
  gates.add(port);
}

/** Everybody on a board hears that the new address is ready. */
function tellMove() {
  const n = moveNews();
  if (n) tellAll(n);
}
function startTunnel(port: number, t: Tool) {
  clearTimeout(S.again);
  const exe = find(t.cmd);
  if (!exe) {
    S.tunState = 'broken';
    S.tunErr = 'no_tool';
    return;
  }
  S.tool = t;
  S.metrics = null;
  if (S.tunState !== 'reconnecting') S.tunState = 'starting';
  const p = (S.tun = leash(
    spawn(exe, t.args(door || port), {
      env: { ...process.env, ...t.env?.() },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }),
  ));
  S.conn = false;
  const slow = setTimeout(() => {
    if (S.tun === p && !S.conn && S.tunState !== 'ready') {
      S.tunErr = 'timeout';
      p.kill();
    }
  }, 45e3);
  const f = t.fixed?.() ?? null;
  if (f) S.tunUrl = S.tunWas = f;
  attach(p, t, port, !!f);
  p.on('exit', () => clearTimeout(slow));
  if (t.mins && !heir) follow(port);
}
/** Listens to the tunnel program that carries the guests. `got`: its address is known already. */
function attach(p: ChildProcess, t: Tool, port: number, got: boolean) {
  let out = '';
  const read = (d: Buffer) => {
    if (S.tun !== p) return;
    const s = String(d);
    out = (out + s).slice(-20000);
    S.metrics ??= /metrics server on (127\.0\.0\.1:\d+)/.exec(out)?.[1] ?? null;
    if (!got) {
      const u = t.url.exec(out)?.[0];
      if (!u) return;
      got = true;
      if (S.tunWas && S.tunWas !== u) S.tunNew = true;
      if (S.tunUrl !== u) {
        S.seen = false;
        S.since = 0;
      }
      S.tunUrl = S.tunWas = u;
      /* the first tunnel may still be running after a move: its guests go where the new address leads */ if (
        move.from &&
        former
      ) {
        move.to = new URL(u).host;
        tellMove();
      }
      S.until = t.mins ? Date.now() + t.mins * 60e3 : null;
      if (!t.up) conn();
      else if (t.up.test(out)) conn();
      return;
    }
    if (t.up)
      for (const line of s.split('\n')) {
        if (t.up.test(line)) conn();
        else if (t.down?.test(line)) down();
      }
  };
  p.stdout!.on('data', read);
  p.stderr!.on('data', read);
  p.on('error', () => {
    /* exit follows, or the program could not be started at all */ if (S.tun === p && p.exitCode === null && !p.pid) {
      S.tun = null;
      S.tunErr = 'failed';
      again(port);
    }
  });
  p.on('exit', () => {
    if (S.tun !== p) return;
    S.tun = null;
    S.tunUrl = null;
    S.until = null;
    S.conn = false;
    S.seen = false;
    S.since = 0;
    if (!S.tunOn) return;
    S.tunErr = S.tunErr === 'timeout' ? 'timeout' : why(out);
    again(port);
  });
}
/** The program stopped while the owner still wants guests to come in: it is started again, a few times, with longer and longer breaks. The address is then a new one. */
function again(port: number) {
  if (S.tries >= WAITS.length) {
    S.tunState = 'broken';
    return;
  }
  S.tunState = S.tunWas ? 'reconnecting' : 'starting';
  S.again = setTimeout(() => {
    if (S.tunOn && S.tool) startTunnel(port, S.tool);
  }, WAITS[S.tries++]);
  S.again.unref();
}
/**
 * A tunnel that closes by itself after an hour is only a quick start. Behind it Cloudflare is made ready, which has no such limit but can need many minutes for its address. When that address answers, the guests are moved to it (move.ts), and the first tunnel is left to run out, so that old links lead to the new address for as long as they can.
 * Two tunnels one after another of the kind with a limit would not do: the warning page of the second would stop everybody.
 */
interface Heir {
  p: ChildProcess | null;
  url: string | null;
  conn: boolean;
  since: number;
  asking: boolean;
  tries: number;
  t?: NodeJS.Timeout;
  metrics: string | null;
}
let heir: Heir | null = null,
  former: ChildProcess | null = null;
const newHeir = (): Heir => ({ p: null, url: null, conn: false, since: 0, asking: false, tries: 0, metrics: null });
const HEIR = TOOLS[0];
function follow(port: number) {
  const exe = find(HEIR.cmd);
  if (!exe) return;
  const h = (heir ??= newHeir());
  if (h.p) return;
  const p = leash(spawn(exe, HEIR.args(door || port), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }));
  h.p = p;
  tend(h, p, port);
}
function tend(h: Heir, p: ChildProcess, port: number) {
  let out = '';
  const mine = () => heir === h && h.p === p;
  const read = (d: Buffer) => {
    if (!mine()) return;
    const s = String(d);
    out = (out + s).slice(-20000);
    h.metrics ??= /metrics server on (127\.0\.0\.1:\d+)/.exec(out)?.[1] ?? null;
    h.url ??= HEIR.url.exec(out)?.[0] ?? null;
    for (const l of s.split('\n')) {
      if (HEIR.up!.test(l)) h.conn = true;
      else if (HEIR.down!.test(l)) h.conn = false;
    }
    if (h.url && h.conn) h.since ||= Date.now();
  };
  const over = () => {
    if (!mine()) return;
    Object.assign(h, { p: null, url: null, conn: false, since: 0, metrics: null });
    if (h.tries < WAITS.length) {
      h.t = setTimeout(() => {
        if (heir === h) follow(port);
      }, WAITS[h.tries++]);
      h.t.unref();
    }
  };
  p.stdout!.on('data', read);
  p.stderr!.on('data', read);
  p.on('exit', over);
  p.on('error', over);
}
/** Asks the address of the tunnel in waiting. Its first answer moves everybody over. */
async function heirSee(port: number) {
  const h = heir;
  if (!h?.p || !h.url || !h.conn || h.asking || Date.now() - h.since < PATIENCE[0]) return;
  h.asking = true;
  const u = h.url,
    a = await ping(u);
  h.asking = false;
  if (heir !== h || h.url !== u || !h.p || !S.tunOn) return;
  if (a === 'ok') handOver(port, h);
  else if (a === 'hidden') dropHeir();
}
function dropHeir() {
  const h = heir;
  heir = null;
  if (h) {
    clearTimeout(h.t);
    try {
      h.p?.kill();
    } catch {
      /* gone */
    }
  }
}
function endFormer() {
  const p = former;
  former = null;
  noMove();
  try {
    p?.kill();
  } catch {
    /* gone */
  }
}
function handOver(port: number, h: Heir) {
  const was = S.tun,
    url = S.seen ? S.tunUrl : null,
    until = S.until;
  heir = null;
  clearTimeout(S.again);
  S.tool = HEIR;
  S.tun = h.p;
  S.tunNew = !!S.tunWas;
  S.tunUrl = S.tunWas = h.url;
  S.until = null;
  S.metrics = h.metrics;
  S.conn = S.seen = true;
  S.since = 0;
  up();
  attach(h.p!, HEIR, port, true);
  if (!was || !url) {
    try {
      was?.kill();
    } catch {
      /* gone */
    }
    return;
  }
  former = was;
  Object.assign(move, { from: new URL(url).host, to: new URL(h.url!).host, until });
  const end = () => {
    if (former === was) endFormer();
  };
  was.on('exit', end);
  setTimeout(end, Math.max(0, (until ?? Date.now()) - Date.now()) + 60e3).unref();
  tellMove();
}
function stopTunnel() {
  dropHeir();
  endFormer();
  clearTimeout(S.again);
  const p = S.tun;
  S.tun = null;
  S.tunOn = false;
  S.conn = false;
  S.seen = false;
  S.since = 0;
  S.tunUrl = S.tunWas = null;
  S.until = null;
  S.tunNew = false;
  S.tunState = 'off';
  S.tries = 0;
  S.lost = 0;
  S.metrics = null;
  try {
    p?.kill();
  } catch {
    /* gone */
  }
  drop(true);
}
/** Closing a way in means closing it for whoever is inside as well: a listener that only stops taking new connections would leave the guests on the board. */
const shut = (s: { close(): void }) => {
  try {
    s.close();
    (s as any).closeAllConnections?.();
  } catch {
    /* closed */
  }
};
/** The live connections of guests, by the way they came: over the local network, or passed on by a tunnel. */
const far = new Set<{ remoteAddress?: string; destroy(): void; once(e: string, f: () => void): void }>();
export function guestSocket(sock: any, header: (n: string) => string | undefined) {
  if (nearBy(sock.remoteAddress, header, sock.localPort)) return;
  far.add(sock);
  sock.once('close', () => far.delete(sock));
}
const drop = (tunnel: boolean) => {
  for (const s of [...far])
    if (LOOP.test(s.remoteAddress ?? '') === tunnel) {
      far.delete(s);
      s.destroy();
    }
};
/** Somebody who is not on this computer comes in only while the owner has that way open. A tunnel of the owner's own that keeps running, or anything else on this computer that passes requests on, does not get in after "Only me". */
export const closedTo = (from: string | undefined, header: (n: string) => string | undefined, door?: number) =>
  !nearBy(from, header, door) && (LOOP.test(from ?? '') ? !S.tunOn : !S.lanOn);
/** Listens on the addresses this computer has in the local network now. Called again when the network changes: another Wi-Fi gives another address. */
let lan: ReturnType<typeof held<{ close(): void }>> | undefined;
async function lanSync(port: number, listen: (host: string) => Promise<{ close(): void }>) {
  lan ??= held({ want: () => (S.lanOn ? lanAddresses() : []), open: listen, shut, changing: () => drop(false) });
  const was = lan.list();
  await lan.sync();
  const l = lan.list();
  if (l === was) return;
  const u = l[0] ? `http://${l[0].at}:${port}` : null;
  if (u && S.lanWas && S.lanWas !== u) S.lanNew = true;
  if (u) S.lanWas = u;
  S.lanUrl = u;
}
/** A workshop must not stop because the computer dozed off. The app with a window asks the system through its main process; without one, a small program of the system itself does it (wake.ts). A closed lid still puts a laptop to sleep. */
/** Is there a way in that works or may start working by itself? A tunnel that ended for good (no program for it, closed because it hid its guests, or given up after several tries) keeps nobody awake. An own address that does not answer is asked again, so it still counts. */
export const wanted = (s: Pick<typeof S, 'lanOn' | 'tunOn' | 'tunState' | 'tun' | 'tunErr'> = S) =>
  s.lanOn || (s.tunOn && !(s.tunState === 'broken' && !s.tun && s.tunErr !== 'own'));
function awake(on: boolean) {
  if (on === S.awake) return;
  S.awake = on;
  const up = (process as any).parentPort;
  if (up) {
    up.postMessage(on ? 'awake' : 'rest');
    S.holds = on;
    return;
  }
  if (!on) {
    S.caf?.kill();
    S.caf = null;
    S.holds = false;
    return;
  }
  const k = keeper(process.platform, process.pid, find);
  if (!k) return;
  try {
    const c = (S.caf = spawn(k.cmd, k.args, { stdio: 'ignore', windowsHide: true }));
    S.holds = true;
    c.on('error', () => {
      if (S.caf === c) {
        S.caf = null;
        S.holds = false;
      }
    });
    c.on('exit', () => {
      if (S.caf === c) {
        S.caf = null;
        S.holds = false;
      }
    });
  } catch {
    S.holds = false;
  }
}
export function stopSharing() {
  void cancel(null);
  stopTunnel();
  S.lanOn = false;
  lan?.close();
  S.lanUrl = null;
  drop(false);
  awake(false);
  try {
    if (JSON.parse(readFileSync(LOCK, 'utf8')).pid === process.pid) rmSync(LOCK);
  } catch {
    /* no file */
  }
}

/** Only on this computer: agents and the question whether to let them in, access tokens, the HTTP API. Whoever comes over the local network or through a tunnel gets the boards they have a link to, and nothing else. Mounted before everything it guards. */
/** A web page from elsewhere, open in the owner's browser. Programs say nothing about where they come from. */
const strange = (o?: string) => {
  if (!o) return false;
  try {
    const u = new URL(o);
    return u.protocol === 'http:'
      ? !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
      : /^https?:$/.test(u.protocol) || o === 'null';
  } catch {
    return true;
  }
};
const ONLY_HERE = /^\/(mcp$|oauth\/|\.well-known\/oauth-|api\/v1(\/|$)|api\/oauth\/|api\/tokens(\/|$)|connect$)/;
export function guardLocal(app: Hono) {
  app.use('*', async (c, next) => {
    if (
      closedTo(
        (c.env as any)?.incoming?.socket?.remoteAddress,
        (n) => c.req.header(n),
        (c.env as any)?.incoming?.socket?.localPort,
      )
    ) {
      if (c.req.path.startsWith('/api/')) return c.json({ error: 'closed' }, 403);
      const L = langL((c.req.header('accept-language') ?? '').slice(0, 2).toLowerCase() || 'en');
      return c.text(
        L(
          'Tablice na tym komputerze są teraz zamknięte dla gości. Poproś osobę, która Cię zaprosiła, żeby je otworzyła.',
          'The boards on this computer are closed to guests right now. Ask the person who invited you to open them.',
        ),
        403,
      );
    }
    if (ONLY_HERE.test(c.req.path) && !near(c))
      return c.json(
        {
          error: 'this_computer_only',
          error_description:
            'Agents and other programs connect to these boards only on the computer the boards are on.',
        },
        403,
      );
    if (ONLY_HERE.test(c.req.path) && strange(c.req.header('origin'))) return c.json({ error: 'no_access' }, 403);
    await next();
  });
}

export function mountLocal(
  app: Hono,
  port: () => number,
  listen: (host: string) => Promise<{ close(): void }>,
  quit: () => void,
) {
  app.post('/api/local/enter', async (c) => {
    if (limited('local-enter', 20, 60e3) || !here(c)) return c.json({ error: 'no_access' }, 403);
    const b = await sent(c, false);
    const u = one('SELECT id FROM users ORDER BY created LIMIT 1');
    if (!u || typeof b.token !== 'string' || !same(b.token, token)) return c.json({ error: 'bad_link' }, 403);
    startSession(c, u.id);
    return c.json({ ok: true });
  });
  /** The warning pages of Pinggy and ngrok load the same address again after the click, which does nothing when the address has a part after "#". Links through them carry the key as ?k= and are turned into the usual ones here. */
  app.get('/b/:id', async (c, next) => {
    const k = c.req.query('k');
    if (!k || !/^[\w-]{1,100}$/.test(k) || !/^[\w-]{1,64}$/.test(c.req.param('id'))) return next();
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    return c.redirect(`/b/${c.req.param('id')}#k=${k}`, 302);
  });
  wipeCert();
  const owner = (c: any) => !!who(c)?.user?.owner && here(c);
  const no = (c: any) => c.json({ error: 'no_access' }, 403);
  /** The service the owner chose last, if it can still be used here; else the first one that is installed and does not have to be asked for. */
  const next = () =>
    TOOLS.find((t) => t.name === setting('local-tool') && find(t.cmd)) ?? TOOLS.find((t) => !t.asked && find(t.cmd));
  const open = (name?: string) => {
    // Cloudflare was asked first and its address is still on its way: it goes on waiting in the background instead of starting over
    let late: Heir | null = null;
    if (name && TOOLS.find((x) => x.name === name)?.mins && S.tool === HEIR && S.tun && S.tunUrl && !S.seen) {
      late = { ...newHeir(), p: S.tun, url: S.tunUrl, conn: S.conn, since: S.since || Date.now(), metrics: S.metrics };
      S.tun = null;
    }
    stopTunnel();
    if (late) {
      heir = late;
      tend(late, late.p!, port());
    }
    S.tunErr = null;
    S.tool = null;
    S.tunOn = true;
    const o = own(),
      t = name ? TOOLS.find((x) => x.name === name) : o ? (runs() ? MINE : null) : next();
    if (t) {
      if (name) setSetting('local-tool', name);
      startTunnel(port(), t);
    } else if (o && !name) {
      S.tunUrl = S.tunWas = o;
      S.tunState = 'starting';
      void ownCheck();
    } else {
      S.tunState = 'broken';
      S.tunErr = 'no_tool';
    }
  };
  const state = () => ({
    until: S.until,
    follow: heir?.p && S.tunOn ? HEIR.name : null,
    moved: move.from ? { until: move.until } : null,
    next: next()?.name ?? null,
    auto: setting('local-auto') === '1',
    services: TOOLS.filter((t) => t.name === 'Cloudflare' || find(t.cmd)).map((t) => t.name),
    lan: S.lanUrl,
    lanOn: S.lanOn,
    lanNew: S.lanNew,
    tunnel: S.tunUrl,
    tunnelBy: S.tunOn ? (own() && !S.tool ? 'own' : (S.tool?.name ?? null)) : null,
    tunnelOn: S.tunOn,
    tunnelState: S.tunState,
    tunnelError: S.tunErr,
    tunnelSeen: seenNow(),
    tunnelNew: S.tunNew && seenNow(),
    own: own(),
    domain: runs() ? domain()!.host : null,
    joining: domainJob(),
    tools: TOOLS.filter((t) => !t.asked && find(t.cmd)).map((t) => t.name),
    addresses: lanAddresses(),
    guests: guestsNow(),
    awake: S.awake && S.holds,
    data: DATA,
    version,
    port: port(),
    system: process.platform,
    window: !!(process as any).parentPort,
  });
  app.get('/api/local', (c) => (owner(c) ? c.json(state()) : no(c)));
  /** Whoever asks through the owner's own address learns only whether it leads to this very program. */
  app.get('/api/local/ping', (c) => c.json(near(c) ? { id: pingId, here: true } : { id: pingId }));
  app.post('/api/local/lan', async (c) => {
    if (!owner(c)) return no(c);
    const b = await sent(c, false);
    if (!owner(c)) return no(c);
    S.lanOn = !!b.on;
    if (!S.lanOn) {
      S.lanWas = null;
      S.lanNew = false;
    }
    await lanSync(port(), listen);
    upkeep();
    if (S.lanOn && !S.lanUrl) {
      S.lanOn = false;
      upkeep();
      return c.json({ error: 'no_network' }, 400);
    }
    return c.json(state());
  });
  app.post('/api/local/tunnel', async (c) => {
    if (!owner(c)) return no(c);
    const b = await sent(c, false);
    if (!owner(c)) return no(c);
    if (b.on) open(typeof b.tool === 'string' && b.tool ? b.tool : undefined);
    else {
      stopTunnel();
      S.tunErr = null;
      S.tool = null;
    }
    upkeep();
    return c.json(state());
  });
  /** The owner wants the way in to be ready before it is needed: the tunnel opens together with the program. Off until the owner says so. */
  app.post('/api/local/auto', async (c) => {
    if (!owner(c)) return no(c);
    const b = await sent(c, false);
    if (!owner(c)) return no(c);
    setSetting('local-auto', b.on === true ? '1' : '');
    return c.json(state());
  });
  if (setting('local-auto') === '1')
    setTimeout(() => {
      if (!S.tunOn && !S.lanOn) {
        open();
        upkeep();
      }
    }, 800).unref();
  /** The guests were told the new address: the note about it can go. */
  app.post('/api/local/told', (c) => {
    if (!owner(c)) return no(c);
    S.lanNew = S.tunNew = false;
    return c.json(state());
  });
  app.post('/api/local/own', async (c) => {
    if (!owner(c)) return no(c);
    const b = await sent(c, false);
    if (!owner(c)) return no(c);
    const v = String(b.url ?? '')
      .trim()
      .replace(/\/+$/, '');
    if (v && !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v)) return c.json({ error: 'bad_address' }, 400);
    if (S.tunOn) {
      stopTunnel();
      upkeep();
    }
    setSetting('local-own', v);
    if (domain() && !runs()) forget();
    return c.json(state());
  });
  /** A permanent address in the owner's own domain: `start` with an address, `replace` after the owner agreed to change where it leads, `cancel`, and `forget`. The work goes on in the background and shows in the state as `joining`. */
  app.post('/api/local/domain', async (c) => {
    if (!owner(c)) return no(c);
    const b = await sent(c, false),
      exe = find(HEIR.cmd);
    if (!owner(c)) return no(c);
    if (b.do === 'cancel') {
      await cancel(exe);
      return c.json(state());
    }
    if (b.do === 'forget') {
      if (runs()) {
        if (S.tunOn) {
          stopTunnel();
          S.tool = null;
          upkeep();
        }
        setSetting('local-own', '');
      }
      forget();
      return c.json(state());
    }
    if (!exe) return c.json({ error: 'no_tool' }, 400);
    const ready = () => {
      firm = FIRM;
      setSetting('local-own', 'https://' + domain()!.host);
      open();
      upkeep();
    };
    if (b.do === 'replace') void replace(exe, ready);
    else {
      const h = hostOf(String(b.host ?? ''));
      if (!h) return c.json({ error: 'bad_address' }, 400);
      void connect(h, exe, ready);
    }
    await new Promise((r) => setTimeout(r, 400));
    return c.json(state());
  });
  app.post('/api/local/folder', (c) => {
    if (!owner(c)) return no(c);
    const up = (process as any).parentPort;
    if (up) up.postMessage('folder');
    else if (!process.argv.includes('--no-open')) openBrowser(DATA);
    return c.json({ ok: true, path: DATA });
  });
  /** Every board as a file of its own, in one .zip. Each of them can be read back with "Import file", here or in any other Handy Board. */
  app.get('/api/local/backup', (c) => {
    if (!owner(c)) return no(c);
    if (limited('local-backup', 6, 60e3)) return c.json({ error: 'slow_down' }, 429);
    // every copy has a file of its own: two asked for at once do not write into each other
    const f = path.join(DATA, `backup-${process.pid}-${randomBytes(6).toString('hex')}.zip.tmp`),
      z = new ZipFile(f),
      names = new Set<string>(),
      notes: string[] = [];
    let n = 0;
    try {
      n = pack(z, names, notes);
      z.end();
    } catch (e) {
      z.drop();
      rmSync(f, { force: true });
      throw e;
    }
    const body = createReadStream(f);
    body.on('close', () => rmSync(f, { force: true }));
    return new Response(Readable.toWeb(body) as any, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(statSync(f).size),
        'Content-Disposition': `attachment; filename="handy-board-${new Date().toISOString().slice(0, 10)}.zip"`,
        'Cache-Control': 'no-store',
        'X-HandyBoard-Boards': String(n),
        'X-HandyBoard-Left': String(notes.length),
      },
    });
  });
  /** The file of a board with more in it: comments and the plan of the workshop. Only this copy of the owner's own boards has them; a file that people download from a board does not, since comments are other people's words. Put in as text, so a file of 150 MB is not read and written once more. */
  const withMore = (j: { text: string; left: number }, more: Record<string, unknown>) => {
    const add = Object.entries(more).filter(([, v]) => (Array.isArray(v) ? v.length : v !== undefined));
    if (!add.length || !j.text.endsWith('\n}')) return j;
    return {
      ...j,
      text:
        j.text.slice(0, -2) + add.map(([k, v]) => `,\n ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join('') + '\n}',
    };
  };
  /** Writes every board into the .zip, one at a time. A board that nobody has open is read and let go again, so the copy of many boards holds one of them in memory. */
  const pack = (z: ZipFile, names: Set<string>, notes: string[]) => {
    let n = 0;
    for (const b of all<{ id: string; title: string }>(
      'SELECT id,title FROM boards WHERE deleted IS NULL ORDER BY updated DESC',
    )) {
      /* the owner's own complete copy: also what is being written in private right now */ const j = glance(
        b.id,
        (r) => {
          const seen = r.els();
          return withMore(boardJson(b.id, b.title, [...seen.values()], 150e6, allMarks(b.id, seen, '', 'owner')), {
            comments: readThreads(r.doc),
            plan: r.meta().plan?.steps.length ? { steps: r.meta().plan!.steps } : undefined,
          });
        },
      );
      const base =
        (b.title || 'board')
          .replace(/[^\p{L}\p{N} _.-]/gu, '')
          .trim()
          .slice(0, 80) || 'board';
      let name = base;
      for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base} (${k})`;
      names.add(name.toLowerCase());
      if (!z.add(name + '.handyboard.json', Buffer.from(j.text))) {
        notes.push(`${b.title}: left out, the file would be too large / pominięta, plik byłby za duży`);
        continue;
      }
      n++;
      if (j.left)
        notes.push(
          `${b.title}: ${j.left} picture(s) or PDF file(s) left out, together they were too large / bez ${j.left} obrazków lub plików PDF, razem były za duże`,
        );
    }
    z.add(
      'READ ME.txt',
      Buffer.from(
        `Handy Board ${version}, ${new Date().toISOString().slice(0, 10)}\n\nBoards in this copy: ${n}. Each .handyboard.json file is one board with its pictures.\nTo get a board back, choose "Import file" on the list of boards and pick this .zip, or one of the files in it. It works in any Handy Board.\nComments and the plan of a workshop come back too; the names in comments then say "(import)", because the program cannot know who wrote them.\nBoards in the trash, saved versions, votes, settings and connected agents are not in this copy. For a complete copy, close the program and copy the whole folder with boards.\n\nTablice w tej kopii: ${n}. Każdy plik .handyboard.json to jedna tablica z obrazkami.\nŻeby odzyskać tablicę, wybierz „Wczytaj plik” na liście tablic i wskaż ten plik .zip albo jeden z plików w środku. Działa w każdym Handy Board.\nWracają też komentarze i plan warsztatu; przy imionach w komentarzach jest wtedy „(import)”, bo program nie może wiedzieć, kto je napisał.\nTablic z kosza, zapisanych wersji, głosów, ustawień i podłączonych agentów w tej kopii nie ma. Pełna kopia: zamknij program i skopiuj cały folder z tablicami.\n${notes.length ? '\n' + notes.join('\n') + '\n' : ''}`,
      ),
    );
    return n;
  };
  app.post('/api/local/quit', (c) => {
    if (!owner(c)) return no(c);
    setTimeout(quit, 150);
    return c.json({ ok: true });
  });

  /** Does the owner's own address lead to this program? Asked from here, the way a guest would come. */
  /** A tunnel that passes requests on as if they were made on this computer (its own name in Host, no word about where they come from) would make every guest look like the owner's own program. The question that comes back shows it, and the owner is told not to use it. */
  const ownCheck = async () => {
    const o = own();
    if (!S.tunOn || S.tool || !o) return;
    let ok = false,
      hid = false;
    try {
      const r = await fetch(askAt(o) + '/api/local/ping', { signal: AbortSignal.timeout(8000), redirect: 'error' });
      const j = (await r.json()) as any;
      ok = r.ok && j.id === pingId;
      hid = ok && j.here === true;
    } catch {
      /* not reachable */
    }
    if (!S.tunOn || S.tool) return;
    if (hid) {
      S.tunState = 'broken';
      S.tunErr = 'hidden';
    } else if (ok) up();
    else if (S.tunState === 'ready') down();
    else if (++S.ownBad >= 3 && S.tunState === 'starting') {
      S.tunState = 'broken';
      S.tunErr = 'own';
    }
  };
  /** Looks every few seconds at what was promised to the guests: after sleep, on another network or when the tunnel has lost its connection, it puts things right or says what is wrong. Only while something is shared: a program that shares nothing has nothing to look after and lets the processor sleep. */
  let last = Date.now(),
    turn = 0,
    tick: ReturnType<typeof setInterval> | null = null;
  function upkeep() {
    awake(wanted());
    const need = S.lanOn || S.tunOn;
    if (need && !tick) {
      last = Date.now();
      tick = setInterval(look, 5000);
      tick.unref();
    } else if (!need && tick) {
      clearInterval(tick);
      tick = null;
    }
  }
  const look = async () => {
    const now = Date.now(),
      woke = now - last > 30e3;
    last = now;
    turn++;
    awake(wanted());
    if (S.lanOn) await lanSync(port(), listen).catch(() => {});
    if (S.tunOn && S.tool?.mins) {
      if (!heir && find(HEIR.cmd)) follow(port());
      void heirSee(port());
    }
    if (S.tunOn && !S.tool && (woke || turn % 3 === 0)) void ownCheck();
    if (S.tunOn && S.tun && S.metrics && S.tunUrl) {
      const p = S.tun;
      try {
        const r = (await (
          await fetch(`http://${S.metrics}/ready`, { signal: AbortSignal.timeout(2500) })
        ).json()) as any;
        if (S.tun === p) (r.readyConnections > 0 ? conn : down)();
      } catch {
        /* the program is busy or going down: its exit is handled elsewhere */
      }
    }
    // the program has a connection, but its address has not answered: asked again, and after a minute and a half the owner is told to wait and not to start over, so that nobody sends a link that leads nowhere. The asking goes on, and the first answer makes it ready
    if (S.tunOn && S.tun && S.tool && S.tunUrl && S.conn && !S.seen) {
      const late = now - S.since;
      if (late > PATIENCE[2] && S.tunState !== 'broken') {
        S.tunState = 'broken';
        S.tunErr = 'unseen';
      } else if (late > PATIENCE[1] && S.tunState === 'starting') S.tunErr = 'late';
      if (S.tunState !== 'broken' || turn % 3 === 0) void see();
    }
    // the program is alive but has had no connection for two minutes: a fresh start, with a new address, is better than waiting
    if (S.tunOn && S.tun && S.tunState === 'reconnecting' && S.lost && now - S.lost > 120e3) {
      S.lost = 0;
      S.tun.kill();
    }
  };
}
