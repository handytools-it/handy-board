// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What the program asks a server for, answered in this tab for the demo in the browser. The addresses, fields and rules are those of server/api.ts, so the rest of the program does not know the difference. A space holds boards of this browser and nobody else: other people need accounts. What needs a real server (accounts, links for guests, AI, agents, link previews) is simply not here: such an address answers "gone". */
import { version } from '../../../package.json';
import { byName, L, lang, sayIn, type Say } from '../i18n';
import { type LangFile, lookUp } from '../../shared/lang';
import { metaMap, patchEl, readThread, readThreads, threadsMap } from '../../shared/ops';
import { cleanEl, MAX_ROUNDS } from '../../shared/valid';
import { type El, type Step, type Thread, type Vote, NOTE_REACTIONS, newId } from '../../shared/types';
import { type Box, pinAt, pinTo } from '../../shared/geometry';
import { outline } from '../../shared/outline';
import { boardSvg, visualBounds } from '../../shared/svg';
import { faceOf, sheet } from '../../shared/face';
import { stepsOf, TEMPLATES } from '../../shared/templates';
import { askResult, bare, cleanAnswer, cleanMarks, kindOf as askKind, ready, rightOf } from '../../shared/ask';
import { hiddenIds } from '../../shared/layout';
import { normalize } from '../../shared/draw';
import { BASE, type Answer } from './patch';
import { closeRoom, firstDoc, onTrouble, room, Room, type Row, type Snap } from './room';
import { pngOf } from './picture';
import { welcome } from '../../shared/welcome';
import { ballot } from '../../shared/vote';
import * as store from './store';

class Fail extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
const ok = (json: unknown = { ok: true }): Answer => ({ status: 200, json });
const full = () =>
  L(
    'W tej przeglądarce nie ma już miejsca na więcej. Usuń tablicę, której nie potrzebujesz, albo pobierz tablice jako pliki i zacznij od nowa.',
    'This browser has no room for more. Delete a board you do not need, or download your boards as files and start again.',
  );
/** One file may weigh this much, and all files of one board this much. The browser has its own limit on top. */
const MAX_FILE = 20 * 1024 * 1024,
  MAX_FILES = 150 * 1024 * 1024;
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
};
type File = { d: ArrayBuffer; t: string };

// Who works in this tab. The first tab is person 1; a tab opened with "Open a second tab" is the next person, so two tabs show how two people work together.
const person = (() => {
  try {
    const q = new URLSearchParams(location.search).get('p');
    if (q && /^[2-9]$/.test(q)) {
      sessionStorage.setItem('kb-try-p', q);
      history.replaceState(null, '', location.pathname + location.hash);
    }
    return +(sessionStorage.getItem('kb-try-p') ?? 1) || 1;
  } catch {
    return 1;
  }
})();
const nameAt = () => (person === 1 ? localStorage : sessionStorage);
const me = () => {
  let n: string | null = null;
  try {
    n = nameAt().getItem('kb-try-name');
  } catch {
    /* private mode */
  }
  return { id: 'p' + person, name: n || `${L('Osoba', 'Person')} ${person}` };
};
/** The address for one more person on this board. */
export const nextTab = (id: string) => {
  let n = 2;
  try {
    n = Math.min(9, +(localStorage.getItem('kb-try-n') ?? 1) + 1);
    localStorage.setItem('kb-try-n', String(n));
  } catch {
    /* private mode */
  }
  return `${BASE}?p=${n}#/b/${id}`;
};

const bytesOf = async (b: unknown) =>
  new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b instanceof ArrayBuffer ? b : new ArrayBuffer(0));
const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
/** The kind of a file is read from its first bytes, never from a name. */
const kindOf = (b: Uint8Array) =>
  b[0] === 0x89 && text(b, 1, 4) === 'PNG'
    ? 'png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? 'jpg'
      : text(b, 0, 4) === 'GIF8'
        ? 'gif'
        : text(b, 0, 4) === 'RIFF' && text(b, 8, 12) === 'WEBP'
          ? 'webp'
          : text(b, 0, 1024).includes('%PDF-')
            ? 'pdf'
            : null;
const hex = async (b: Uint8Array) => {
  try {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 40);
  } catch {
    return (newId() + newId() + newId() + newId())
      .replace(/[^a-z0-9]/gi, 'a')
      .slice(0, 40)
      .padEnd(40, '0');
  }
};
const NAME = /^[\w-]{8,64}(?:\.p\d{1,4})?(?:\.s)?\.(?:png|jpg|gif|webp|pdf)$/;
const weight = async (board: string) => (await store.get<number>('kv', 'files/' + board)) ?? 0;
async function keep(board: string, name: string, b: Uint8Array, type: string) {
  const k = `${board}/${name}`;
  if (await store.get<File>('files', k)) return;
  const w = await weight(board);
  if (w + b.length > MAX_FILES) throw new Fail('files_full', 413);
  await store.put('files', k, { d: b.slice().buffer as ArrayBuffer, t: type } satisfies File);
  await store.put('kv', 'files/' + board, w + b.length);
}
async function saveFile(board: string, b: Uint8Array): Promise<string | null> {
  const ext = kindOf(b);
  if (!ext) return null;
  const name = `${await hex(b)}.${ext}`;
  await keep(board, name, b, MIME[ext]);
  return `/f/${board}/${name}`;
}
/** A file with its page pictures and small copy goes over to another board. */
async function copyFile(src: string, board: string): Promise<string | null> {
  const m = src.match(/^\/f\/([\w-]+)\/([\w.-]+)$/);
  if (!m || !NAME.test(m[2]) || !(await store.get('files', `${m[1]}/${m[2]}`))) return null;
  if (m[1] === board) return src;
  const stem = m[2].slice(0, m[2].indexOf('.') + 1);
  const size = (await store.all<File>('files', `${m[1]}/${stem}`)).reduce((n, f) => n + f.d.byteLength, 0),
    w = await weight(board);
  if (w + size > MAX_FILES) throw new Fail('files_full', 413);
  await store.copy('files', `${m[1]}/${stem}`, `${board}/${stem}`);
  await store.put('kv', 'files/' + board, w + size);
  return `/f/${board}/${m[2]}`;
}
const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
/** Like the server, which reads what it can: text that is not base64 gives an empty file, which is then no picture, instead of stopping the whole import. */
const unb64 = (s: string) => {
  let t = '';
  try {
    t = atob(s.replace(/\s+/g, ''));
  } catch {
    /* not base64 */
  }
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return b;
};

const rows = async () => (await store.all<Row>('boards')).sort((a, b) => b.updated - a.updated);
async function createBoard(
  title: string,
  els: El[],
  id = newId() + newId(),
  space?: string,
  now = Date.now(),
  steps: Step[] = [],
): Promise<string> {
  await store.put(
    'docs',
    `${id}/0`,
    firstDoc(
      title,
      els.map((e) => bare({ ...e, rx: undefined })),
      steps,
    ),
  );
  await store.put('boards', id, { id, title, created: now, updated: now, ...(space ? { space } : {}) } satisfies Row);
  return id;
}
const purge = async (id: string) => {
  await closeRoom(id);
  await store.drop(id);
  await store.del('kv', 'files/' + id);
};
/** A board file can carry its pictures: `files` maps a name to base64, and an element points at one with src "file:name". */
async function boardFromFile(
  j: { els?: unknown; files?: unknown },
  title: string,
  space?: string,
): Promise<string | null> {
  const raw = Array.isArray(j.els) ? j.els.slice(0, 20000) : [],
    pack = j.files && typeof j.files === 'object' ? (j.files as Record<string, unknown>) : {},
    id = newId() + newId(),
    put = new Map<string, string | null>(),
    els: El[] = [];
  try {
    for (const e of raw as any[]) {
      let x = e;
      if (e && typeof e === 'object' && typeof e.src === 'string') {
        let src: string | undefined;
        if (e.src.startsWith('file:')) {
          const k = e.src.slice(5);
          if (!put.has(k)) {
            const d = pack[k];
            put.set(k, typeof d === 'string' && d.length < 70e6 ? await saveFile(id, unb64(d)) : null);
          }
          src = put.get(k) ?? undefined;
        } else if (e.src.startsWith('/f/')) src = (await copyFile(e.src, id)) ?? undefined;
        else src = e.src;
        x = { ...e, src };
      }
      const c = cleanEl(x);
      if (c) els.push(c);
    }
    if (raw.length && !els.length) {
      await store.drop(id);
      return null;
    }
    const marks = (j as { askRight?: unknown }).askRight;
    if (marks && typeof marks === 'object')
      for (const e of els) {
        const m =
          e.t === 'ask' && Object.hasOwn(marks, e.id) ? cleanMarks((marks as Record<string, unknown>)[e.id]) : [];
        if (m.length) await store.put('votes', markKey(id, e.id), m);
      }
    return await createBoard(title, els, id, space);
  } catch (e) {
    await store.drop(id);
    await store.del('kv', 'files/' + id);
    throw e;
  }
}
/** The first visit finds a board that shows what there is to try, once in every language of the program, so a visitor can open the one they read best. Their own language comes first. One tab makes the boards, even when two open at the same moment. */
const TONGUES = ['pl', 'en', 'de', 'es', 'fr', 'pt-BR'];
const first = async () => {
  const make = async () => {
    if (await store.get('kv', 'made')) return;
    await store.put('kv', 'made', version);
    const now = Date.now(),
      order = [lang, ...['en', ...TONGUES].filter((x, i, l) => x !== lang && l.indexOf(x) === i)];
    const tell = await Promise.all(order.map(sayIn));
    for (let i = order.length - 1; i >= 0; i--) {
      const T = tell[i];
      if (T)
        await createBoard(
          T('Witaj w Handy Board', 'Welcome to Handy Board'),
          welcome(T, true),
          undefined,
          undefined,
          now - i,
        );
    }
  };
  await (navigator.locks ? navigator.locks.request('hb-try-first', make) : make());
};
let cleared = false;
/** Trash is emptied after 30 days, as on a server. */
const sweep = async () => {
  if (cleared) return;
  cleared = true;
  for (const b of await rows()) if (b.deleted && Date.now() - b.deleted > 30 * 86400e3) await purge(b.id);
};

const tally = async (board: string, vote: string) => {
  const l = await store.keys('votes', `${board}/${vote}/`),
    n = await store.all<number>('votes', `${board}/${vote}/`);
  const voters = new Set<string>();
  let cast = 0;
  const results: Record<string, number> = {};
  l.forEach((k, i) => {
    if (n[i] <= 0) return;
    const [, , w, el] = k.split('/');
    voters.add(w);
    cast += n[i];
    results[el] = (results[el] ?? 0) + n[i];
  });
  return { voters: voters.size, cast, results };
};
const keepRound = (r: Room, { only: _only, ...v }: Vote) => {
  const l = r.meta().votes ?? [];
  if (!l.some((x) => x.id === v.id)) metaMap(r.doc).set('votes', [...l, v].slice(-MAX_ROUNDS));
};
function postComment(
  r: Room,
  i: { thread?: string; text?: string; el?: string; x?: number; y?: number; resolve?: boolean },
): Thread {
  const by = me(),
    txt = typeof i.text === 'string' ? i.text.trim().slice(0, 4000) : '',
    msg = txt ? { id: newId(), by: by.name, uid: by.id, at: Date.now(), text: txt } : null;
  let t: Thread | undefined;
  if (i.thread) {
    t = readThread(r.doc, i.thread);
    if (!t) throw new Fail('gone', 404);
    t = { ...t, msgs: msg ? [...t.msgs, msg] : t.msgs, done: i.resolve ?? (msg ? false : t.done) };
  } else {
    if (!msg) throw new Fail('bad_request');
    const { els, get } = r.view();
    const e = i.el ? els.get(i.el) : undefined;
    const p = { x: +(i.x ?? 0) || 0, y: +(i.y ?? 0) || 0 };
    const pins = readThreads(r.doc)
      .filter((x) => !x.done)
      .map((x) => pinAt(x, get));
    while (e && pins.some((q) => Math.abs(q.x - p.x) < 24 && Math.abs(q.y - p.y) < 24)) p.x -= 36;
    t = { id: newId(), ...pinTo(p, e, get), msgs: [msg] };
  }
  r.doc.transact(() => threadsMap(r.doc).set(t!.id, t!), 'server');
  return t;
}
/** The picture of a board for the list, or of a chosen part. Drawn by the same code that paints the board on the screen. */
async function face(id: string, what: Box | 'all' | 'now' | undefined, dark: boolean) {
  const { els, get, meta } = (await Room.look(id)).view(false);
  const l = meta.priv ? [] : [...els.values()];
  if (!l.length) return null;
  const f = what === 'now' ? meta.face : what,
    box = f && f !== 'all' ? f : faceOf(f, l, get);
  const png = await pngOf(l, get, { box: box ?? undefined, max: 640, scale: box ? 4 : undefined, dark });
  return png && { png, box: box ?? sheet(visualBounds(l, get)!), face: f };
}
/** The right options of a question and the answers to it lie beside the ballots, out of the board. */
const markKey = (board: string, el: string) => `${board}/right:${el}`,
  ansKey = (board: string, el: string) => `${board}/ask:${el}/`;
const download = (name: string, body: Blob): Answer => ({
  status: 200,
  body,
  headers: { 'X-File': encodeURIComponent(name) },
});

type Ask = { p: Record<string, string>; q: URLSearchParams; b: any };
const routes: [string, RegExp, (a: Ask) => Promise<Answer> | Answer][] = [];
const on = (method: string, path: string, h: (a: Ask) => Promise<Answer> | Answer) =>
  routes.push([method, new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h]);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null;

on('GET', '/me', async () => {
  await sweep();
  await first();
  return ok({
    app: 'Handy Board',
    setup: false,
    signup: false,
    local: true,
    try: true,
    soon: !!import.meta.env.VITE_TRY_SOON || undefined,
    mem: store.state.mem,
    newer: store.state.newer,
    version,
    site: import.meta.env.VITE_TRY_SITE ? new URL(import.meta.env.VITE_TRY_SITE, location.href).href : undefined,
    user: { ...me(), email: 'local@localhost', owner: true, can: [] },
  });
});
on('POST', '/account', ({ b }) => {
  const n = str(b?.name, 60);
  if (!n) throw new Fail('bad_name');
  try {
    nameAt().setItem('kb-try-name', n);
  } catch {
    /* private mode */
  }
  return ok();
});
on('GET', '/lang', () =>
  ok([
    { code: 'pl', name: 'Polski' },
    { code: 'en', name: 'English' },
    { code: 'de', name: 'Deutsch' },
    { code: 'es', name: 'Español' },
    { code: 'fr', name: 'Français' },
    { code: 'pt-BR', name: 'Português (Brasil)' },
  ]),
);
on('GET', '/boards', async () =>
  ok(
    (await rows())
      .filter((b) => !b.deleted)
      .map((b) => ({
        id: b.id,
        title: b.title,
        updated: b.updated,
        role: 'owner',
        mine: !b.space,
        space: b.space ?? null,
        lead: true,
      })),
  ),
);
on('GET', '/trash', async () =>
  ok((await rows()).filter((b) => b.deleted).map((b) => ({ id: b.id, title: b.title, deleted: b.deleted }))),
);
on('POST', '/boards', async ({ b }) => {
  const at = b?.space ? (await spaceAt(b.space)).id : undefined;
  if (Array.isArray(b?.els) && b.els.length) {
    const id = await boardFromFile(b, str(b.title, 200) || L('Nowa tablica', 'New board'), at);
    if (!id) throw new Fail('bad_file');
    return ok({ id });
  }
  const t = TEMPLATES.find((x) => x.id === b?.template);
  const say = (await sayIn(str(b?.lang, 20) || lang)) ?? L;
  const els = t?.make(say) ?? [];
  return ok({
    id: await createBoard(
      str(b?.title, 200) || (t ? say(t.pl, t.en) : L('Nowa tablica', 'New board')),
      els,
      undefined,
      at,
      undefined,
      stepsOf(t, els),
    ),
  });
});
const row = async (id: string) => {
  const b = await store.get<Row>('boards', id);
  if (!b) throw new Fail('no_access', 404);
  return b;
};
on('GET', '/boards/:id', async ({ p }) => {
  const b = await row(p.id);
  if (b.deleted) throw new Fail('no_access', 404);
  return ok({ id: b.id, title: b.title, role: 'owner', me: { ...me(), guest: false }, custom: [] });
});
on('PATCH', '/boards/:id', async ({ p, b }) => {
  const r = await room(p.id),
    t = str(b?.title, 200),
    f = b?.face;
  r.doc.transact(() => {
    const m = metaMap(r.doc);
    if (t) m.set('title', t);
    if (f === null) m.delete('face');
    else if (f === 'all' || (f && typeof f === 'object')) m.set('face', f);
  }, 'server');
  await r.save();
  return ok();
});
on('DELETE', '/boards/:id', async ({ p }) => {
  const b = await row(p.id);
  await closeRoom(p.id);
  await store.put('boards', p.id, { ...b, deleted: Date.now() });
  return ok();
});
on('POST', '/boards/:id/untrash', async ({ p }) => {
  const { deleted: _d, ...b } = await row(p.id);
  await store.put('boards', p.id, b);
  return ok();
});
on('POST', '/boards/:id/copy', async ({ p, b }) => {
  const from = await Room.look(p.id),
    id = newId() + newId(),
    els: El[] = [];
  for (const e of from.els().values())
    els.push(e.src ? { ...e, src: (e.src.startsWith(`/f/${p.id}/`) && (await copyFile(e.src, id))) || undefined } : e);
  for (const e of els) {
    const m = e.t === 'ask' ? await store.get('votes', markKey(p.id, e.id)) : undefined;
    if (m) await store.put('votes', markKey(id, e.id), m);
  }
  return ok({
    id: await createBoard(
      str(b?.title, 200) || L('Nowa tablica', 'New board'),
      els,
      id,
      b?.space ? (await spaceAt(b.space)).id : undefined,
    ),
  });
});

// spaces: a way to keep boards in order. The rules are those of server/spaces.ts for a lead who is alone in the space
type Space = { id: string; name: string };
const spaces = async () => (await store.get<Space[]>('kv', 'spaces')) ?? [],
  keepSpaces = (l: Space[]) => store.put('kv', 'spaces', l);
const spaceAt = async (id: unknown) => {
  const s = (await spaces()).find((x) => x.id === id);
  if (!s) throw new Fail('no_space', 404);
  return s;
};
const nameFor = async (v: unknown, not = '') => {
  const n = str(v, 60),
    l = await spaces();
  if (!n) throw new Fail('bad_space');
  if (l.some((x) => x.id !== not && x.name.toLowerCase() === n.toLowerCase())) throw new Fail('space_name', 409);
  if (!not && l.length >= 20) throw new Fail('too_many_spaces');
  return n;
};
const lying = async (id: string) => (await rows()).filter((b) => b.space === id),
  putIn = async (b: Row, space?: string) => {
    const { space: _s, ...x } = b;
    await store.put('boards', b.id, space ? { ...x, space } : x);
  };
on('GET', '/spaces', async () => {
  const l = await rows();
  return ok(
    (await spaces())
      .map((s) => ({
        ...s,
        lead: true,
        member: true,
        people: 1,
        boards: l.filter((b) => b.space === s.id && !b.deleted).length,
      }))
      .sort((a, b) => byName.compare(a.name, b.name)),
  );
});
on('POST', '/spaces', async ({ b }) => {
  const s = { id: newId() + newId(), name: await nameFor(b?.name) };
  await keepSpaces([...(await spaces()), s]);
  return ok({ id: s.id, missing: [] });
});
on('GET', '/spaces/:id', async ({ p }) => {
  const s = await spaceAt(p.id);
  return ok({
    ...s,
    member: true,
    lead: true,
    canManage: true,
    support: false,
    boards: (await lying(s.id)).filter((b) => !b.deleted).length,
    people: [{ ...me(), lead: true }],
  });
});
on('PATCH', '/spaces/:id', async ({ p, b }) => {
  const s = await spaceAt(p.id),
    name = await nameFor(b?.name, s.id);
  await keepSpaces((await spaces()).map((x) => (x.id === s.id ? { ...x, name } : x)));
  return ok();
});
on('DELETE', '/spaces/:id', async ({ p }) => {
  const s = await spaceAt(p.id),
    l = await lying(s.id);
  if (l.some((b) => !b.deleted)) throw new Fail('has_boards', 409);
  for (const b of l) await purge(b.id);
  await keepSpaces((await spaces()).filter((x) => x.id !== s.id));
  return ok();
});
on('POST', '/spaces/:id/close', async ({ p, b }) => {
  const s = await spaceAt(p.id);
  let to: string | undefined;
  if (b?.to === 'space') {
    to = (await spaceAt(b.id)).id;
    if (to === s.id) throw new Fail('no_space', 404);
  } else if (b?.to === 'new') {
    const n = { id: newId() + newId(), name: await nameFor(b.name, s.id) };
    await keepSpaces([...(await spaces()), n]);
    to = n.id;
  }
  const l = await lying(s.id);
  for (const x of l) await putIn(x, to);
  await keepSpaces((await spaces()).filter((x) => x.id !== s.id));
  return ok({ boards: l.length, space: to ?? null });
});
on('POST', '/boards/:id/space', async ({ p, b }) => {
  const x = await row(p.id);
  await putIn(x, b?.space ? (await spaceAt(b.space)).id : undefined);
  return ok();
});

// files
on('POST', '/boards/:id/files', async ({ p, b }) => {
  await row(p.id);
  const d = await bytesOf(b);
  if (d.length > MAX_FILE) throw new Fail('too_big', 413);
  const src = await saveFile(p.id, d);
  if (!src) throw new Fail('file_type');
  return ok({ src });
});
on('POST', '/boards/:id/files/copy', async ({ p, b }) => {
  const src = await copyFile(str(b?.src, 200), p.id);
  if (!src) throw new Fail('gone', 404);
  return ok({ src });
});
on('POST', '/boards/:id/files/:file/page/:n', async ({ p, b }) => {
  const n = +p.n,
    d = await bytesOf(b);
  if (
    !/^[\w-]{8,64}\.pdf$/.test(p.file) ||
    !(await store.get('files', `${p.id}/${p.file}`)) ||
    !(Number.isInteger(n) && n > 0 && n < 5000)
  )
    throw new Fail('gone', 404);
  if (d.length > 8e6 || kindOf(d) !== 'jpg') throw new Fail('file_type');
  await keep(p.id, p.file.replace(/\.pdf$/, `.p${n}.jpg`), d, MIME.jpg);
  return ok();
});
on('POST', '/boards/:id/files/:file/small', async ({ p, b }) => {
  const d = await bytesOf(b),
    k = kindOf(d);
  if (!NAME.test(p.file) || /\.(gif|pdf)$|\.s\.\w+$/.test(p.file) || !(await store.get('files', `${p.id}/${p.file}`)))
    throw new Fail('gone', 404);
  const jpg = p.file.endsWith('.jpg');
  if (d.length > 1e6 || k !== (jpg ? 'jpg' : 'png')) throw new Fail('file_type');
  await keep(p.id, p.file.replace(/\.\w+$/, jpg ? '.s.jpg' : '.s.png'), d, MIME[k]);
  return ok();
});
// the words of a PDF are kept by a server for agents; nobody reads them here
on('POST', '/boards/:id/files/:file/text', () => ok());
on('GET', '/f/:id/:file', async ({ p }) => {
  if (!NAME.test(p.file)) return { status: 404 };
  let f = await store.get<File>('files', `${p.id}/${p.file}`);
  const m = p.file.match(/^(.*)\.s\.(jpg|png)$/);
  if (!f && m)
    for (const x of m[2] === 'jpg' ? ['jpg'] : ['png', 'webp'])
      f ??= await store.get<File>('files', `${p.id}/${m[1]}.${x}`);
  return f ? { status: 200, body: new Blob([f.d], { type: f.t }) } : { status: 404 };
});
// a link card stays plain: fetching a page needs a server
on('POST', '/boards/:id/link', () => ok({ title: null, desc: null, src: null }));

// comments
on('POST', '/boards/:id/comments', async ({ p, b }) => ok({ id: postComment(await room(p.id), b ?? {}).id }));
on('PATCH', '/boards/:id/comments/:tid', async ({ p, b }) => {
  const r = await room(p.id),
    t = readThread(r.doc, p.tid);
  if (!t) throw new Fail('gone', 404);
  const x = +b?.x,
    y = +b?.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Fail('bad_request');
  const v = r.view(),
    e = b.el ? v.els.get(b.el) : undefined;
  if (b.el && !e) throw new Fail('gone', 404);
  r.doc.transact(() => threadsMap(r.doc).set(t.id, { ...t, ...pinTo({ x, y }, e, v.get) }), 'server');
  return ok();
});
on('DELETE', '/boards/:id/comments/:tid', async ({ p }) => {
  const r = await room(p.id),
    t = readThread(r.doc, p.tid);
  if (t) r.doc.transact(() => threadsMap(r.doc).delete(t.id), 'server');
  return ok();
});
const own = async (p: Record<string, string>) => {
  const r = await room(p.id),
    t = readThread(r.doc, p.tid),
    m = t?.msgs.find((x) => x.id === p.mid);
  if (!t || !m) throw new Fail('gone', 404);
  return { r, t, m, mine: m.uid === me().id && !m.agent };
};
on('PATCH', '/boards/:id/comments/:tid/:mid', async ({ p, b }) => {
  const { r, t, m, mine } = await own(p),
    txt = str(b?.text, 4000);
  if (!mine) throw new Fail('role', 403);
  if (!txt) throw new Fail('bad_request');
  r.doc.transact(
    () =>
      threadsMap(r.doc).set(t.id, {
        ...t,
        msgs: t.msgs.map((x) => (x.id === m.id ? { ...x, text: txt, edited: true } : x)),
      }),
    'server',
  );
  return ok();
});
on('DELETE', '/boards/:id/comments/:tid/:mid', async ({ p }) => {
  const { r, t, m } = await own(p),
    msgs = t.msgs.filter((x) => x.id !== m.id);
  r.doc.transact(
    () => (msgs.length ? threadsMap(r.doc).set(t.id, { ...t, msgs }) : threadsMap(r.doc).delete(t.id)),
    'server',
  );
  return ok();
});

// dot voting: the ballots stay out of the document until the vote ends
on('POST', '/boards/:id/vote/start', async ({ p, b }) => {
  const r = await room(p.id),
    w = me(),
    per = int(b?.per, 1, 50),
    max = int(b?.max, 1, 50),
    title = str(b?.title, 120);
  if (!per) throw new Fail('bad_request');
  const els = r.els(),
    only = Array.isArray(b.only)
      ? (b.only as unknown[]).filter((x): x is string => typeof x === 'string' && els.has(x)).slice(0, 5000)
      : undefined;
  if (b.only && !only!.length) throw new Fail('gone');
  const v: Vote = {
    id: newId(),
    on: true,
    per,
    by: w.name,
    host: w.id,
    at: Date.now(),
    ...(b.notes && !only ? { notes: true } : {}),
    voters: 0,
    cast: 0,
    ...(max ? { max } : {}),
    ...(title ? { title } : {}),
    ...(only ? { only } : {}),
    ...(typeof b.frame === 'string' ? { frame: b.frame } : {}),
  };
  r.doc.transact(() => {
    const last = r.meta().vote;
    if (last && !last.on) keepRound(r, last);
    metaMap(r.doc).delete('show');
    metaMap(r.doc).set('vote', v);
  }, 'server');
  return ok();
});
on('GET', '/boards/:id/vote', async ({ p }) => {
  const v = (await room(p.id)).meta().vote;
  if (!v) return ok({});
  const pre = `${p.id}/${v.id}/${me().id}/`,
    l = await store.keys('votes', pre),
    n = await store.all<number>('votes', pre);
  return ok(Object.fromEntries(l.map((k, i) => [k.slice(pre.length), n[i]] as const).filter(([, x]) => x > 0)));
});
on('POST', '/boards/:id/vote', async ({ p, b }) => {
  const r = await room(p.id),
    v = r.meta().vote,
    n = int(b?.n, 0, 50),
    id = str(b?.el, 80);
  if (!v?.on) throw new Fail('closed');
  if (n === null) throw new Fail('bad_request');
  const pre = `${p.id}/${v.id}/${me().id}/`,
    l = await store.keys('votes', pre),
    was = await store.all<number>('votes', pre),
    d = ballot(
      v,
      r.els(),
      id,
      n,
      l.map((k, i) => [k.slice(pre.length), was[i]] as const),
    );
  if ('no' in d) throw new Fail(d.no);
  await store.put('votes', pre + id, n);
  const t = await tally(p.id, v.id);
  r.doc.transact(() => metaMap(r.doc).set('vote', { ...v, voters: t.voters, cast: t.cast }), 'server');
  return ok({ left: d.left });
});
on('POST', '/boards/:id/vote/stop', async ({ p }) => {
  const r = await room(p.id),
    v = r.meta().vote;
  if (!v?.on) return ok();
  const t = await tally(p.id, v.id),
    end: Vote = { ...v, on: false, ...t };
  r.doc.transact(() => {
    metaMap(r.doc).set('vote', end);
    keepRound(r, end);
  }, 'server');
  return ok();
});
// questions, by the rules of server/ask.ts: the answers and the right options stay out of the board until the result is shown
const asked = async (p: Record<string, string>) => {
  const r = await room(p.id),
    e = r.els().get(p.el);
  if (!e || e.t !== 'ask') throw new Fail('gone', 404);
  return { r, e };
};
const state = (r: Room, e: El, patch: Partial<El>) =>
  r.doc.transact(() => patchEl(r.doc, e.id, { ...patch, h: normalize({ ...e, ...patch } as El).h }), 'server');
const forget = async (board: string, el: string) => {
  for (const k of await store.keys('votes', ansKey(board, el))) await store.del('votes', k);
};
on('GET', '/boards/:id/ask', async ({ p }) => {
  const r = await room(p.id),
    mine: Record<string, unknown> = {};
  for (const e of r.els().values()) {
    const v =
      e.t === 'ask' && e.st === 'on' ? cleanAnswer(e, await store.get('votes', ansKey(p.id, e.id) + me().id)) : null;
    if (v !== null) mine[e.id] = v;
  }
  return ok({ mine });
});
on('GET', '/boards/:id/ask/:el/right', async ({ p }) => {
  await asked(p);
  return ok({ right: cleanMarks(await store.get('votes', markKey(p.id, p.el))) });
});
on('POST', '/boards/:id/ask/:el/right', async ({ p, b }) => {
  const { e } = await asked(p);
  if (e.st) throw new Fail('ask_open', 409);
  const m = askKind(e) === 'choice' ? cleanMarks(b?.right) : [];
  if (m.length) await store.put('votes', markKey(p.id, p.el), m);
  else await store.del('votes', markKey(p.id, p.el));
  return ok({ right: m });
});
on('POST', '/boards/:id/ask/marks', async ({ p, b }) => {
  const from = str(b?.from, 80) || p.id;
  for (const x of Array.isArray(b?.pairs) ? b.pairs.slice(0, 2000) : []) {
    const to = markKey(p.id, str(x?.[1], 80)),
      m = cleanMarks(await store.get('votes', markKey(from, str(x?.[0], 80))));
    if (m.length && !(await store.get('votes', to))) await store.put('votes', to, m);
  }
  return ok();
});
on('POST', '/boards/:id/ask/:el/start', async ({ p }) => {
  const { r, e } = await asked(p);
  if (e.st) throw new Fail('ask_open', 409);
  if (!ready(e)) throw new Fail('ask_empty');
  await forget(p.id, e.id);
  state(r, e, { st: 'on', n: 0, host: me().id, res: undefined, right: undefined });
  return ok();
});
on('POST', '/boards/:id/ask/:el/show', async ({ p }) => {
  const { r, e } = await asked(p);
  if (e.st !== 'on') throw new Fail('ask_closed', 409);
  const l = await store.all('votes', ansKey(p.id, e.id)),
    right = rightOf(e, cleanMarks(await store.get('votes', markKey(p.id, e.id))));
  state(r, e, { st: 'done', n: l.length, res: askResult(e, l), right: right.length ? right : undefined });
  await forget(p.id, e.id);
  return ok();
});
on('POST', '/boards/:id/ask/:el/again', async ({ p, b }) => {
  const { r, e } = await asked(p),
    open = b?.open !== false;
  if (!e.st) throw new Fail('ask_closed', 409);
  if (open && !ready(e)) throw new Fail('ask_empty');
  await forget(p.id, e.id);
  state(
    r,
    e,
    open
      ? { st: 'on', n: 0, host: me().id, res: undefined, right: undefined }
      : { st: undefined, n: undefined, host: undefined, res: undefined, right: undefined },
  );
  return ok();
});
on('POST', '/boards/:id/ask/:el/answer', async ({ p, b }) => {
  const { r, e } = await asked(p),
    els = r.els();
  if (e.hid || hiddenIds(els.values(), (k) => els.get(k)).has(e.id)) throw new Fail('covered', 403);
  if (e.st !== 'on') throw new Fail('ask_closed', 409);
  const v = cleanAnswer(e, b?.value);
  if (v === null) throw new Fail('bad_request');
  await store.put('votes', ansKey(p.id, e.id) + me().id, v);
  const n = (await store.keys('votes', ansKey(p.id, e.id))).length;
  r.doc.transact(() => patchEl(r.doc, e.id, { n }), 'server');
  return ok({ mine: v });
});
on('POST', '/boards/:id/react', async ({ p, b }) => {
  const r = await room(p.id),
    w = me(),
    v = r.view(false),
    e = v.els.get(str(b?.el, 80)),
    pv = v.meta.priv?.id;
  if (!NOTE_REACTIONS.includes(b?.r) || !e || e.t !== 'sticky' || (pv && e.pv === pv && e.uid !== w.id))
    throw new Fail('gone', 404);
  const rest = (r.els().get(e.id)?.rx ?? []).filter((x) => x.e !== b.r || x.u !== w.id),
    rx = b.on ? [...rest, { e: b.r, u: w.id, n: w.name }] : rest;
  r.doc.transact(() => patchEl(r.doc, e.id, { rx: rx.length ? rx : undefined }), 'server');
  return ok();
});
on('POST', '/boards/:id/hand', async ({ p, b }) => {
  const r = await room(p.id),
    w = me(),
    old = (r.meta().hands ?? []).filter((h) => Date.now() - h.at < 12 * 3600e3);
  if (b?.up && old.some((h) => h.u === w.id)) return ok();
  const l = b?.up
    ? [...old, { u: w.id, n: w.name, at: Date.now() }].slice(0, 500)
    : b?.who === '*'
      ? []
      : old.filter((h) => h.u !== (b?.who ?? w.id));
  r.doc.transact(() => (l.length ? metaMap(r.doc).set('hands', l) : metaMap(r.doc).delete('hands')), 'server');
  return ok();
});

// history
on('GET', '/boards/:id/history', async ({ p }) =>
  ok(
    (await (await room(p.id)).snapshots())
      .slice(0, 200)
      .map((s: Snap) => ({ id: s.id, at: s.at, label: s.label, by: s.by, auto: s.auto ? 1 : 0, count: s.count })),
  ),
);
on('POST', '/boards/:id/history', async ({ p, b }) => {
  const r = await room(p.id);
  if (await r.saved()) throw new Fail('history_full');
  await r.snapshot(str(b?.label, 120) || null, me().name);
  return ok();
});
on('POST', '/boards/:id/history/:sid', async ({ p }) => {
  if (!(await (await room(p.id)).restore(p.sid, me().name))) throw new Fail('gone', 404);
  return ok();
});

// pictures and files to take away
on('GET', '/boards/:id/face', async ({ p, q }) => {
  const w = q.get('what') ?? 'now',
    n = w.split(',').map(Number),
    cut =
      n.length === 3 && n.every(Number.isFinite) && n[2] >= 200 && n[2] <= 200000
        ? { x: n[0], y: n[1], w: n[2], h: n[2] / 1.6 }
        : null;
  if (!cut && !['now', 'auto', 'all'].includes(w)) throw new Fail('bad_request');
  const r = await face(p.id, cut ?? (w === 'auto' ? undefined : (w as 'now' | 'all')), q.get('night') === '1');
  if (!r) return { status: 204 };
  const b = r.box;
  return {
    status: 200,
    body: r.png,
    headers: {
      'X-HandyBoard-Box': [b.x, b.y, b.w, b.h].join(),
      'X-HandyBoard-Face': r.face === 'all' ? 'all' : r.face ? 'own' : 'auto',
    },
  };
});
on('GET', '/boards/:id/thumb', async ({ p, q }) => {
  const b = await row(p.id),
    dark = q.get('night') === '1',
    k = `${p.id}/${dark ? 'n' : 'd'}`,
    had = await store.get<{ at: number; d: ArrayBuffer }>('thumbs', k);
  if (had?.at === b.updated) return { status: 200, body: new Blob([had.d], { type: 'image/png' }) };
  const r = await face(p.id, 'now', dark);
  if (!r) return { status: 204 };
  await store.put('thumbs', k, { at: b.updated, d: await r.png.arrayBuffer() }).catch(() => {});
  return { status: 200, body: r.png };
});
on('GET', '/boards/:id/export/:fmt', async ({ p }) => {
  const f = p.fmt,
    { els, get, meta, threads, hidden } = (await Room.look(p.id)).view(f === 'json' || f === 'md'),
    list = [...els.values()],
    n =
      (meta.title || 'board')
        .replace(/[^\p{L}\p{N} _.-]/gu, '')
        .trim()
        .slice(0, 80) || 'board';
  if (f === 'md')
    return download(
      n + '.md',
      new Blob([outline(meta, els, get, { ids: false, threads, hidden })], { type: 'text/markdown; charset=utf-8' }),
    );
  if (f === 'json') {
    const files: Record<string, string> = {};
    let size = 0;
    const out: El[] = [];
    for (const e of list) {
      const m = e.src?.match(/^\/f\/([\w-]+)\/([\w.-]+)$/),
        d = m && m[1] === p.id ? await store.get<File>('files', `${m[1]}/${m[2]}`) : undefined;
      if (!m || !d || (!(m[2] in files) && size + d.d.byteLength > 40e6)) {
        out.push(e);
        continue;
      }
      if (!(m[2] in files)) {
        size += d.d.byteLength;
        files[m[2]] = b64(new Uint8Array(d.d));
      }
      out.push({ ...e, src: 'file:' + m[2] });
    }
    const askRight: Record<string, string[]> = {};
    for (const e of list) {
      const m = e.t === 'ask' ? cleanMarks(await store.get('votes', markKey(p.id, e.id))) : [];
      if (m.length) askRight[e.id] = m;
    }
    return download(
      n + '.handyboard.json',
      new Blob(
        [
          JSON.stringify(
            {
              format: 'handy-board',
              version: 1,
              title: meta.title,
              els: out.map(bare),
              ...(size ? { files } : {}),
              ...(Object.keys(askRight).length ? { askRight } : {}),
            },
            null,
            1,
          ),
        ],
        { type: 'application/json' },
      ),
    );
  }
  if (f === 'svg') {
    // pictures go into the file itself; which ones are needed is known only after a first pass
    const want = new Set<string>(),
      have = new Map<string, string>();
    boardSvg(list, get, {
      img: (s) => {
        want.add(s);
        return null;
      },
    });
    let left = 80e6;
    for (const s of want) {
      const m = s.match(/^\/f\/([\w-]+)\/([\w.-]+)$/),
        d =
          m && m[1] === p.id && !m[2].endsWith('.pdf') ? await store.get<File>('files', `${m[1]}/${m[2]}`) : undefined;
      if (d && d.d.byteLength <= left) {
        left -= d.d.byteLength;
        have.set(s, `data:${d.t};base64,${b64(new Uint8Array(d.d))}`);
      }
    }
    return download(
      n + '.svg',
      new Blob([boardSvg(list, get, { img: (s) => have.get(s) ?? null }).svg], { type: 'image/svg+xml' }),
    );
  }
  if (f === 'png') {
    if (list.length > 10000) throw new Fail('png_big', 413);
    const png = await pngOf(list, get, { max: 6000, scale: 2 });
    if (!png) throw new Fail('gone', 404);
    return download(n + '.png', png);
  }
  throw new Fail('format', 404);
});
// nobody else is here: lists of other people, AI models and tokens are empty
for (const path of ['/providers', '/tokens', '/people', '/plugins', '/hooks']) on('GET', path, () => ok([]));

/** Answers one request. Whatever goes wrong becomes an answer with an error, as from a server. */
export async function handle(method: string, path: string, q: URLSearchParams, b: unknown): Promise<Answer> {
  for (const [m, re, h] of routes) {
    const x = m === method && path.match(re);
    if (!x) continue;
    try {
      return await h({ p: x.groups ?? {}, q, b });
    } catch (e) {
      if (e instanceof Fail) return { status: e.status, json: { error: e.code } };
      if (e instanceof store.Full) return { status: 413, json: { error: full() } };
      if ((e as Error)?.message === 'gone') return { status: 404, json: { error: 'no_access' } };
      console.error(method, path, e);
      return { status: 500, json: { error: 'server' } };
    }
  }
  return { status: 404, json: { error: 'gone' } };
}
/** Everything this browser holds of the demo goes, in every tab. */
export async function wipeAll() {
  for (const b of await rows()) await closeRoom(b.id);
  await store.wipe();
  try {
    const c = new BroadcastChannel('hb-try');
    c.postMessage('wiped');
    c.close();
  } catch {
    /* an old browser */
  }
}
try {
  const c = new BroadcastChannel('hb-try');
  c.onmessage = (e) => {
    if (e.data === 'wiped') {
      location.hash = '/gone';
      location.reload();
    }
  };
} catch {
  /* an old browser */
}
export { onTrouble, full, lang };
