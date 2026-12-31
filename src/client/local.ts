// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';

/** The program on somebody's own computer: who can reach it now, as the server tells it (src/server/local.ts). Only the owner, on that computer, gets an answer. */
export interface Hosting {
  lan: string | null;
  lanOn: boolean;
  lanNew: boolean;
  tunnel: string | null;
  tunnelBy: string | null;
  tunnelOn: boolean;
  tunnelState: 'off' | 'starting' | 'ready' | 'reconnecting' | 'broken';
  tunnelError: string | null;
  /** the address has answered from the internet: only then is there a link to hand out */ tunnelSeen: boolean;
  tunnelNew: boolean;
  /** the tunnel made ready in the background, to take over from one that closes by itself */ follow: string | null;
  /** guests are being moved to this address; the old one works until then */ moved: { until: number | null } | null;
  /** when the service closes this tunnel by itself */ until: number | null;
  /** the service used when none is named */ next: string | null;
  /** opens together with the program */ auto: boolean;
  services: string[];
  own: string | null;
  /** the owner's address when the app runs the tunnel behind it */ domain: string | null;
  /** a permanent address being made */ joining: {
    host: string;
    step: 'asking' | 'making' | 'taken' | 'failed';
    url: string | null;
    error: string | null;
  } | null;
  tools: string[];
  addresses: string[];
  guests: number;
  awake: boolean;
  data: string;
  version: string;
  port: number;
  system: string;
  window: boolean;
}
let cur: Hosting | null | undefined,
  quick = 0,
  timer = 0,
  asking = false;
const subs = new Set<() => void>();
export const setHosting = (h: Hosting | null | undefined) => {
  cur = h;
  subs.forEach((f) => f());
};
const ask = async () => {
  if (asking) return;
  asking = true;
  try {
    setHosting(await api<Hosting>('/local'));
  } catch (e) {
    if ((e as { status?: number }).status) setHosting(null);
  } finally {
    asking = false;
  }
};
/** One loop for everything on the screen that shows it. Fast while a window about it is open or something is on its way, slow otherwise, and not at all for somebody who is not the owner. */
const loop = () => {
  clearTimeout(timer);
  if (!subs.size || cur === null) return;
  const busy = quick > 0 || cur?.tunnelState === 'starting' || cur?.tunnelState === 'reconnecting';
  timer = window.setTimeout(
    async () => {
      if (!document.hidden) await ask();
      loop();
    },
    busy ? 1500 : 6000,
  );
};
/** undefined: not known yet; null: this is not the owner's own program. `fast` asks often, for a window where the person waits for something. */
export function useHosting(on = true, fast = false): Hosting | null | undefined {
  useEffect(() => {
    if (!on || cur === null) return;
    if (fast) quick++;
    if (cur === undefined || fast) void ask().then(loop);
    else loop();
    return () => {
      if (fast) quick--;
    };
  }, [on, fast, cur === null]);
  return useSyncExternalStore(
    (f) => {
      if (!on) return () => {};
      subs.add(f);
      loop();
      return () => {
        subs.delete(f);
      };
    },
    () => (on ? cur : null),
  );
}
/** Told once the page knows who looks at it: only the owner of a program on their own computer ever asks about this. Everybody else never sends a request for it. */
export const ownerHere = (yes: boolean) => {
  if (!yes) setHosting(null);
  else if (cur === null) setHosting(undefined);
};
/** Changes who can come in and takes the new state at once. */
export const host = async (what: 'lan' | 'tunnel' | 'told' | 'own' | 'auto' | 'domain', body: object = {}) => {
  setHosting(await api<Hosting>('/local/' + what, { body }));
  loop();
};
/** The address guests get: the tunnel when it is on, else the address in the local network. Null: nobody but the owner can come in. */
export const guestBase = (h: Hosting | null | undefined) =>
  h?.tunnelOn && h.tunnel && h.tunnelSeen ? h.tunnel : h?.lanOn && h.lan ? h.lan : null;
export const hostMode = (h: Hosting | null | undefined): 'me' | 'lan' | 'net' =>
  h?.tunnelOn ? 'net' : h?.lanOn ? 'lan' : 'me';
/** Opens the folder with the boards in the file manager of the system. */
export const showFolder = () => api('/local/folder', { method: 'POST' });
