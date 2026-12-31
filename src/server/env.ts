// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';

const e = process.env;
/** Local mode: the same server as an app on somebody's own computer. No account to set up, only this computer can reach it until the owner shares it. */
export const LOCAL = e.HANDYBOARD_LOCAL === '1' || process.argv.includes('--local');
/** Where the boards of the local app live. */
const home = () => {
  const h = os.homedir();
  const [dir, name] =
    process.platform === 'win32'
      ? [e.APPDATA || path.join(h, 'AppData/Roaming'), 'Handy Board']
      : process.platform === 'darwin'
        ? [path.join(h, 'Library/Application Support'), 'Handy Board']
        : [e.XDG_DATA_HOME || path.join(h, '.local/share'), 'handy-board'];
  return path.join(dir, name);
};
export const DATA = path.resolve(e.DATA_DIR || (LOCAL ? home() : './data'));
mkdirSync(path.join(DATA, 'files'), { recursive: true });

/** Secrets come from the environment or are created once and kept next to the database. */
function secret(name: string, bytes: number) {
  if (e[name]) return e[name]!;
  const f = path.join(DATA, '.' + name.toLowerCase());
  if (!existsSync(f)) writeFileSync(f, randomBytes(bytes).toString('base64url'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}
const web = (v?: string) => (/^https?:\/\/\S+$/i.test((v ?? '').trim()) ? v!.trim() : '');
const operator =
  e.OPERATOR_NAME?.trim() && e.OPERATOR_CONTACT?.trim()
    ? {
        name: e.OPERATOR_NAME.trim().slice(0, 120),
        contact: e.OPERATOR_CONTACT.trim().slice(0, 200),
        info: web(e.OPERATOR_INFO_URL) || undefined,
        terms: web(e.OPERATOR_TERMS_URL) || undefined,
      }
    : null;
const num = (v: string | undefined, or: number, min: number, max: number) => {
  const n = Math.round(+(v || or));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : or;
};
const mail =
  e.SMTP_HOST?.trim() && e.MAIL_FROM?.trim()
    ? {
        host: e.SMTP_HOST.trim(),
        port: +(e.SMTP_PORT || 465),
        user: e.SMTP_USER?.trim() || '',
        pass: e.SMTP_PASS || '',
        from: e.MAIL_FROM.trim(),
      }
    : null;
export const env = {
  port: +(e.PORT || 3030),
  host: e.HOST || (LOCAL ? '127.0.0.1' : '0.0.0.0'),
  local: LOCAL,
  base: (e.BASE_URL || '').replace(/\/+$/, ''),
  name: e.APP_NAME || 'Handy Board',
  signup: e.ALLOW_SIGNUP === 'true',
  /** Where people find the source code of this version. Whoever changes the program and runs it for others points this at their own copy (AGPL, section 13). */
  source: web(e.SOURCE_URL),
  /** SOURCE_URL=off, only for the time before the first publication: /about says that the code is not out yet. */
  soon: e.SOURCE_URL === 'off',
  /** Who runs this server. A public demo should have it: visitors ought to know who holds their data and where to write. */
  operator,
  /** Where a demo sends people who want more: how to install the program themselves, and the demo that runs in the browser alone. */
  install: web(e.INSTALL_URL),
  tryUrl: web(e.TRY_URL),
  /** the website this server belongs to; people get a way back to it */ site: LOCAL ? '' : web(e.SITE_URL),
  /** Demo: a button on the sign-in page gives a visitor a throwaway account of their own. */
  /** The mailbox this server sends from. The demo by e-mail and invitations use it. */
  mail,
  /** DEMO=on: one click opens a demo account. DEMO=mail: a visitor confirms an e-mail address, visits are short and there is a queue, see demo.ts. */
  demoMail: !LOCAL && e.DEMO === 'mail' && !!mail && !!operator,
  demoSeats: num(e.DEMO_SEATS, 40, 1, 500),
  demoMinutes: num(e.DEMO_MINUTES, 60, 5, 1440),
  demoWeek: num(e.DEMO_VISITS_A_WEEK, 3, 1, 50),
  demoPeople: num(e.DEMO_PEOPLE, 20, 2, 1000),
  demoAgents: num(e.DEMO_AGENTS, 2, 0, 50),
  demo: (e.DEMO === 'on' || (e.DEMO === 'mail' && !!mail && !!operator)) && !LOCAL,
  demoDays: Math.max(1, Math.min(90, +(e.DEMO_DAYS || 7))),
  trustProxy: e.TRUST_PROXY === 'true',
  maxUpload: +(e.MAX_UPLOAD_MB || 50) * 1024 * 1024,
  /** The most one board may hold: its live content, and its pictures and PDF files together. Boards of demo accounts get much less, see boards.ts and rooms.ts. */
  maxBoard: +(e.MAX_BOARD_MB || 10) * 1024 * 1024,
  maxFiles: +(e.MAX_BOARD_FILES_MB || 500) * 1024 * 1024,
  appSecret: secret('APP_SECRET', 32),
  setupToken: secret('SETUP_TOKEN', 18),
};
