// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Standing agents: a role somebody puts on a board. It answers only when a person calls it by name in a comment. */
export interface AgentRole {
  id: string;
  pl: string;
  en: string;
  aboutPl: string;
  aboutEn: string;
  prompt: string;
}
export const ROLES: AgentRole[] = [
  {
    id: 'scribe',
    pl: 'skryba',
    en: 'scribe',
    aboutPl: 'Zapisuje ustalenia jako krótkie karteczki.',
    aboutEn: 'Writes down what was agreed as short notes.',
    prompt:
      'Your role on this board is the scribe. Write down what people agreed, decided or still have to do, as short notes next to the place they asked about. Use their words. Do not add ideas of your own and do not judge.',
  },
  {
    id: 'advocate',
    pl: 'adwokat',
    en: 'advocate',
    aboutPl: 'Adwokat diabła: pokazuje słabe punkty i ryzyka.',
    aboutEn: "Devil's advocate: shows weak points and risks.",
    prompt:
      "Your role on this board is the devil's advocate. Name the weakest points, the risks and the things nobody has checked, and ask the hard questions. Be specific and polite, at most five points. Do not change or delete people's notes; add your own.",
  },
  {
    id: 'tidy',
    pl: 'porządkowy',
    en: 'organizer',
    aboutPl: 'Grupuje podobne karteczki i nazywa grupy.',
    aboutEn: 'Groups similar notes and names the groups.',
    prompt:
      'Your role on this board is the organizer. Group similar notes and give every group a short, plain name. Keep every note and its text as it is.',
  },
];
export const roleById = (id: string) => ROLES.find((r) => r.id === id);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Which of the given roles a comment calls, e.g. "@skryba" or "@scribe". The name must stand alone: "@skrybaX" and "a@skryba.example" do not count. */
export function calledRole(text: string, ids: Iterable<string>): { role: AgentRole; en: boolean } | null {
  const have = new Set(ids);
  let best: { role: AgentRole; en: boolean; at: number } | null = null;
  const t = String(text).normalize('NFC');
  for (const role of ROLES) {
    if (!have.has(role.id)) continue;
    for (const en of [false, true]) {
      const m = new RegExp(
        `(?<![\\p{L}\\p{N}_.@])@${esc(en ? role.en : role.pl)}(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}])`,
        'iu',
      ).exec(t);
      if (m && (!best || m.index < best.at)) best = { role, en, at: m.index };
    }
  }
  return best && { role: best.role, en: best.en };
}

/** True for names that never mean a place on the public internet: this machine and the names home and company networks use. One list for everything the server fetches for somebody (webhooks, link previews). */
export const privateName = (host: string): boolean => {
  const h = String(host).trim().toLowerCase().replace(/\.$/, '');
  return h === 'localhost' || /\.(localhost|local|internal|intranet|lan|home|corp|test|home\.arpa)$/.test(h);
};
/** True for addresses that are not on the public internet: this machine, home and company networks, link-local, multicast. Anything unreadable counts as not public. */
export function privateAddr(ip: string): boolean {
  let s = String(ip)
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const z = s.indexOf('%');
  if (z >= 0) s = s.slice(0, z);
  const v4 = (p: number[]) => {
    const [a, b, c] = p;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  };
  const quad = (q: string): number[] | null => {
    const p = q.split('.');
    if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
    return p.map(Number);
  };
  if (!s.includes(':')) {
    const p = quad(s);
    return !p || v4(p);
  }
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const p = quad(tail[2]);
    if (!p) return true;
    s = tail[1] + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return true;
  const part = (h: string) => (h ? h.split(':') : []);
  const head = part(halves[0]),
    rest = halves.length === 2 ? part(halves[1]) : [];
  if ([...head, ...rest].some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return true;
  if (halves.length === 1 ? head.length !== 8 : head.length + rest.length > 7) return true;
  const g = [...head, ...Array(8 - head.length - rest.length).fill('0'), ...rest].map((x) => parseInt(x, 16));
  const inner = (i: number) => v4([g[i] >> 8, g[i] & 255, g[i + 1] >> 8, g[i + 1] & 255]);
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0 || g[5] === 0xffff))
    return (g[5] === 0 && g[6] === 0 && g[7] <= 1) || inner(6);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return inner(6);
  if (g[0] === 0x2002) return inner(1);
  if (
    g[0] === 0 ||
    g[0] === 0x64 ||
    (g[0] === 0x100 && !g[1] && !g[2] && !g[3]) ||
    (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8))
  )
    return true; // translated, discarded, tunnelled and example addresses
  return (
    (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00
  );
}
