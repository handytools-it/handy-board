// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Where the demo in the browser keeps everything: one IndexedDB database of this browser. Nothing here goes anywhere else.
 *  A key always starts with the id of its board and a slash, so one board is found and removed as a range. Values are plain data: bytes, never a Blob, because some private windows refuse those.
 *  When the browser gives no database (some private windows, storage switched off), everything stays in the memory of the tab and the page says so. */
export const DB = 'handy-board-try';
const VERSION = 1;
/** boards: one row per board; docs: the board itself as Yjs updates, one row per saved batch; files: pictures and PDFs with what belongs to them; snaps: versions; votes: ballots; thumbs: pictures for the list; kv: the rest. */
const STORES = ['boards', 'docs', 'files', 'snaps', 'votes', 'thumbs', 'kv'] as const;
export type Store = (typeof STORES)[number];
/** The browser has no room left, or does not let this page keep more. */
export class Full extends Error {
  constructor() {
    super('full');
  }
}
/** `mem`: nothing can be kept, the boards live as long as the tab. `newer`: the data was written by a newer version of the program than this one. */
export const state: { mem: boolean; newer: boolean } = { mem: false, newer: false };

const memory = new Map<Store, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
let db: Promise<IDBDatabase | null> | undefined;
const open = () =>
  (db ??= new Promise<IDBDatabase | null>((ok) => {
    const none = () => {
      state.mem = true;
      ok(null);
    };
    try {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => {
        for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
      };
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => {
          d.close();
          location.reload();
        };
        ok(d);
      };
      r.onerror = () => {
        if (r.error?.name === 'VersionError') state.newer = true;
        none();
      };
      r.onblocked = none;
    } catch {
      none();
    }
  }));
const failed = (e: unknown) =>
  e && (e as DOMException).name === 'QuotaExceededError' ? new Full() : e instanceof Error ? e : new Error('storage');
/** One transaction. `f` gets the stores and may only use them at once, never after waiting for something else. */
async function tx<T>(
  names: Store[],
  write: boolean,
  f: (s: Record<string, IDBObjectStore>) => IDBRequest<T> | void,
  mem: () => T,
): Promise<T> {
  const d = await open();
  if (!d) return mem();
  return new Promise<T>((ok, no) => {
    let t: IDBTransaction;
    try {
      t = d.transaction(names, write ? 'readwrite' : 'readonly');
    } catch (e) {
      return no(failed(e));
    }
    let r: IDBRequest<T> | void;
    try {
      r = f(Object.fromEntries(names.map((n) => [n, t.objectStore(n)])));
    } catch (e) {
      return no(failed(e));
    }
    t.oncomplete = () => ok(r ? r.result : (undefined as T));
    t.onabort = t.onerror = () => no(failed(t.error));
  });
}
const range = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');
const inMem = (s: Store, prefix: string) =>
  [...memory.get(s)!].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1));

export const get = <T>(s: Store, k: string) =>
  tx<T | undefined>(
    [s],
    false,
    (o) => o[s].get(k),
    () => memory.get(s)!.get(k) as T | undefined,
  );
export const put = (s: Store, k: string, v: unknown) =>
  tx<void>(
    [s],
    true,
    (o) => {
      o[s].put(v, k);
    },
    () => {
      memory.get(s)!.set(k, v);
    },
  );
export const del = (s: Store, k: string) =>
  tx<void>(
    [s],
    true,
    (o) => {
      o[s].delete(k);
    },
    () => {
      memory.get(s)!.delete(k);
    },
  );
export const all = <T>(s: Store, prefix = '') =>
  tx<T[]>(
    [s],
    false,
    (o) => o[s].getAll(range(prefix)),
    () => inMem(s, prefix).map(([, v]) => v as T),
  );
export const keys = (s: Store, prefix = '') =>
  tx<string[]>(
    [s],
    false,
    (o) => o[s].getAllKeys(range(prefix)) as IDBRequest<string[]>,
    () => inMem(s, prefix).map(([k]) => k),
  );
/** Everything of one board, in every store. */
export const drop = (board: string) =>
  tx<void>(
    [...STORES],
    true,
    (o) => {
      for (const s of STORES) if (s !== 'kv') o[s].delete(s === 'boards' ? board : range(board + '/'));
    },
    () => {
      for (const s of STORES)
        for (const k of [...memory.get(s)!.keys()])
          if (s === 'boards' ? k === board : s !== 'kv' && k.startsWith(board + '/')) memory.get(s)!.delete(k);
    },
  );
/** Many small rows become one, in one step, so a second tab that writes at the same moment loses nothing. */
export const pack = <T>(s: Store, prefix: string, to: string, merge: (l: T[]) => T) =>
  tx<void>(
    [s],
    true,
    (o) => {
      const r = o[s].getAll(range(prefix));
      r.onsuccess = () => {
        if (r.result.length < 2) return;
        o[s].delete(range(prefix));
        o[s].put(merge(r.result), to);
      };
    },
    () => {
      const l = inMem(s, prefix);
      if (l.length < 2) return;
      for (const [k] of l) memory.get(s)!.delete(k);
      memory.get(s)!.set(to, merge(l.map(([, v]) => v as T)));
    },
  );
/** Copies rows whose key starts with `from` under `to`. */
export const copy = (s: Store, from: string, to: string) =>
  tx<void>(
    [s],
    true,
    (o) => {
      const r = o[s].openCursor(range(from));
      r.onsuccess = () => {
        const c = r.result;
        if (!c) return;
        o[s].put(c.value, to + String(c.key).slice(from.length));
        c.continue();
      };
    },
    () => {
      for (const [k, v] of inMem(s, from)) memory.get(s)!.set(to + k.slice(from.length), v);
    },
  );
/** Removes the database and what the program keeps in this browser under its own names. Other things of this website stay. */
export async function wipe() {
  const d = await open();
  d?.close();
  db = undefined;
  for (const m of memory.values()) m.clear();
  await new Promise<void>((ok) => {
    try {
      const r = indexedDB.deleteDatabase(DB);
      r.onsuccess = r.onerror = r.onblocked = () => ok();
    } catch {
      ok();
    }
  });
  for (const st of [localStorage, sessionStorage])
    try {
      for (const k of Object.keys(st)) if (k.startsWith('kb-')) st.removeItem(k);
    } catch {
      /* private mode */
    }
}
