// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { leavingNow } from './leave';
import { within } from './within';
import { api } from './api';
import { memo } from './memo';
/** A board on somebody's own computer gets a better address while people work on it (src/server/move.ts). The page goes there by itself, in a quiet moment, and opens at the same place with the same settings. The address bar has to change too: with the old address in it, loading the page again an hour later would fail. */
export interface MoveNews {
  from: string;
  to: string;
  until: number | null;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What the browser remembers for one address only and what a guest would miss at the new one. */
const MINE = /^kb-(look|lang|name|cursors|quiet|yt|seen-[\w-]+)$/,
  camKey = (id: string) => 'kb-cam-' + id;
const settings = () => {
  const o: Record<string, string> = {};
  try {
    for (const k of memo.keys()) if (MINE.test(k)) o[k] = memo.get(k) ?? '';
  } catch {
    /* private mode */
  }
  return o;
};
let going = false,
  touched = 0;
if (typeof window !== 'undefined')
  for (const k of ['pointerdown', 'pointermove', 'keydown', 'wheel'])
    window.addEventListener(
      k,
      () => {
        touched = performance.now();
      },
      { capture: true, passive: true },
    );
const field = () => {
  const a = document.activeElement as HTMLElement | null;
  return (
    !!a &&
    (a.isContentEditable ||
      a.tagName === 'TEXTAREA' ||
      (a.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test((a as HTMLInputElement).type)))
  );
};
/** `busy`: something is under way that a new page would cut short. `last`: sends what is still here and says whether everything has gone. `cam`: what the person is looking at. */
export async function follow(
  id: string,
  n: MoveNews,
  o: { busy?: () => boolean; last?: () => Promise<boolean>; cam?: () => number[]; on?: () => boolean } = {},
) {
  if (going || location.host !== n.from) return;
  going = true;
  try {
    await sleep(Math.random() * 6000); // not everybody at once: each new page is half a megabyte through one computer's upload
    const on = () => o.on?.() !== false,
      end = n.until ? n.until - 120e3 : Infinity;
    while (on()) {
      // a hand that rests for two seconds and no field with text in it; close to the end only a drag still holds it back
      if (o.busy?.() || (Date.now() < end && (field() || performance.now() - touched < 2000))) {
        await sleep(400);
        continue;
      }
      try {
        await fetch(`https://${n.to}/api/local/ping`, {
          mode: 'no-cors',
          cache: 'no-store',
          signal: within(8000),
        }); // does this very browser reach the new address?
        if (o.last && !(await o.last())) {
          await sleep(400);
          continue;
        }
        if (o.busy?.()) continue;
        const { url } = await api<{ url: string }>(`/boards/${id}/move`, {
          body: { keep: { cam: o.cam?.(), set: settings() } },
        });
        if (!on()) return;
        if (new URL(url).host !== n.to) return;
        leavingNow();
        location.replace(url);
        await sleep(20e3);
      } catch {
        if ((n.until ?? 0) && Date.now() > n.until! + 60e3) return;
        await sleep(5000);
      }
    }
  } finally {
    going = false;
  }
}
/** At the new address. True: the page was loaded for the settings to count, and nothing more is to be done here. */
export async function arrive(id: string, ticket: string): Promise<boolean> {
  const { keep } = await api<{ keep: { cam?: unknown; set?: Record<string, unknown> } | null }>(
    `/boards/${id}/arrive`,
    { body: { ticket } },
  );
  history.replaceState(null, '', '/b/' + id);
  let fresh = false;
  try {
    sessionStorage.setItem('kb-moved', '1');
    if (Array.isArray(keep?.cam)) sessionStorage.setItem(camKey(id), JSON.stringify(keep.cam));
    for (const [k, v] of Object.entries(keep?.set ?? {}))
      if (MINE.test(k) && typeof v === 'string' && memo.get(k) !== v) {
        memo.set(k, v);
        if (k === 'kb-look' || k === 'kb-lang') fresh = true;
      }
  } catch {
    /* private mode */
  }
  if (fresh) {
    leavingNow();
    location.reload();
  }
  return fresh;
}
/** Where this person was looking before the move. Told once. */
export function camOf(id: string): [number, number, number] | null {
  try {
    const c = JSON.parse(sessionStorage.getItem(camKey(id)) ?? 'null');
    sessionStorage.removeItem(camKey(id));
    return Array.isArray(c) && c.length === 3 && c.every((x) => typeof x === 'number' && Number.isFinite(x))
      ? (c as [number, number, number])
      : null;
  } catch {
    return null;
  }
}
