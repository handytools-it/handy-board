// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { night, onLook } from './look';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import type { Engine } from './board/engine';
import { L } from './i18n';

/** Colour of the bare board when it is dark, null by day. Re-renders when that changes. */
export const useNight = () => useSyncExternalStore(onLook, night);
/** Re-renders a component when one of the named parts of the board changes, also when that happened just before it appeared. */
export function useBoard(E: Engine, ...ch: Parameters<Engine['on']>[0]) {
  const key = ch.join();
  return useSyncExternalStore(
    useCallback((f) => E.on(key.split(',') as typeof ch, f), [E, key]),
    () => ch.reduce((n, c) => n + E.ver[c], 0),
  );
}

/** Whether the browser can lift a list or a bubble above everything, also above an open window (the Popover API, in browsers since 2024). Without it they are put inside the window on top, see `above`. */
export const canPop = () =>
  typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
/** Where a list or a bubble belonging to `el` has to be put when the browser has no popovers: the open window `el` is in, so that the window does not cover it, or the page. */
export const above = (el: Element | null | undefined): Element => el?.closest('dialog[open]') ?? document.body;

const CAN_FOCUS =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
/** For a window of our own that is not a <dialog>: Tab stays in it, and when it closes the keyboard goes back to where it was (or to `back`, when that place is gone).
 *  `whole` is for a window that covers the board: keys pressed outside it never reach the board underneath, they bring the keyboard back into the window, and Escape closes it from anywhere. */
export function useHold(
  box: RefObject<HTMLElement | null>,
  o: { whole?: boolean; shut?: () => void; back?: () => HTMLElement | null | undefined } = {},
) {
  const now = useRef(o);
  now.current = o;
  const was = useRef<HTMLElement | null>(null);
  // before any effect moves the focus into the window
  useLayoutEffect(() => {
    was.current = document.activeElement as HTMLElement | null;
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const d = box.current,
        a = document.activeElement as HTMLElement | null;
      if (!d || document.querySelector('dialog[open]')) return; /* a window opened on top keeps the keyboard itself */
      if (!d.contains(a)) {
        if (!now.current.whole || a?.closest('.toasts')) return;
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          now.current.shut?.();
          return;
        }
        if (e.key !== 'Tab') return d.focus({ preventScroll: true });
      } else if (e.key !== 'Tab') return;
      const l = [...d.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter((x) => x.getClientRects().length);
      const i = a ? l.indexOf(a) : -1,
        to = e.shiftKey ? (i <= 0 ? l[l.length - 1] : null) : i < 0 || i === l.length - 1 ? l[0] : null;
      if (to || !l.length) {
        e.preventDefault();
        (to ?? d).focus();
      }
    };
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('keydown', k, true);
      const a = document.activeElement;
      if (a && a !== document.body) return; /* somebody already put the keyboard elsewhere */
      (was.current?.isConnected ? was.current : now.current.back?.())?.focus({ preventScroll: true });
    };
  }, []);
}

let push: (t: { s: string; act?: { label: string; run: () => void } }) => void = () => {};
let wipe = () => {};
export const clearToasts = () => wipe();
export const toast = (s: string, act?: { label: string; run: () => void }) => push({ s, act });
export function Toasts() {
  const [l, set] = useState<{ id: number; s: string; act?: { label: string; run: () => void } }[]>([]);
  const n = useRef(0);
  const timers = useRef(new Map<number, number>());
  // a message goes away by itself; one with a button waits while somebody points at it or has the keyboard on it
  const go = (id: number, ms: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      window.setTimeout(() => {
        timers.current.delete(id);
        set((x) => x.filter((y) => y.id !== id));
      }, ms),
    );
  };
  const stay = (id: number) => clearTimeout(timers.current.get(id));
  useEffect(() => {
    wipe = () => set([]);
    push = (t) => {
      const id = ++n.current;
      set((x) => [...x.filter((y) => y.s !== t.s).slice(-2), { ...t, id }]);
      go(id, t.act ? 8000 : 4500);
    };
  }, []);
  return (
    <div className="toasts" role="status">
      {l.map((t) => (
        <div
          key={t.id}
          className="toast"
          onPointerEnter={t.act && (() => stay(t.id))}
          onPointerLeave={t.act && (() => go(t.id, 4000))}
          onFocus={t.act && (() => stay(t.id))}
          onBlur={t.act && (() => go(t.id, 4000))}
        >
          <span>{t.s}</span>
          {t.act && (
            <button
              onClick={() => {
                t.act!.run();
                set((x) => x.filter((y) => y.id !== t.id));
              }}
            >
              {t.act.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function Dialog({
  title,
  onClose,
  children,
  wide,
  cls,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  cls?: string;
}) {
  const r = useRef<HTMLDialogElement>(null);
  const name = useId();
  useEffect(() => {
    const d = r.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={r}
      aria-labelledby={name}
      className={'dlg' + (wide ? ' wide' : '') + (cls ? ' ' + cls : '')}
      onCancel={(e) => {
        e.preventDefault();
        if (e.target === r.current) onClose(); /* Escape in a window opened on top of this one closes only that one */
      }}
      onPointerDown={(e) => {
        if (e.target === r.current) onClose();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dlg-in">
        <header>
          <h2 id={name}>{title}</h2>
          <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Pop({
  button,
  children,
  label,
  className,
  up,
  left,
  disabled,
}: {
  left?: boolean;
  button: ReactNode;
  children: (close: () => void) => ReactNode;
  label: string;
  className?: string;
  up?: boolean;
  disabled?: boolean;
}) {
  const [o, set] = useState(false);
  const r = useRef<HTMLDivElement>(null);
  const b = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!o) return;
    const f = (e: Event) => {
      // a list of choices opened from here may lie elsewhere on the page (Pick.tsx)
      if (!r.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.float')) set(false);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        set(false);
      }
    };
    document.addEventListener('pointerdown', f, true);
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('pointerdown', f, true);
      document.removeEventListener('keydown', k, true);
    };
  }, [o]);
  useEffect(() => {
    const d = b.current;
    if (!o || !d) return;
    d.style.translate = '';
    const q = d.getBoundingClientRect();
    const dx = q.left < 8 ? 8 - q.left : q.right > innerWidth - 8 ? innerWidth - 8 - q.right : 0;
    const floor = Math.min(innerHeight, d.closest('.setpg')?.getBoundingClientRect().bottom ?? innerHeight) - 8,
      dy = q.top < 8 ? 8 - q.top : q.bottom > floor ? floor - q.bottom : 0;
    if (dx || dy) d.style.translate = `${dx}px ${dy}px`;
  });
  return (
    <div className="pop" ref={r}>
      <button
        className={(className ?? 'ib') + (o ? ' on' : '')}
        title={label}
        aria-label={label}
        aria-expanded={o}
        disabled={disabled}
        onClick={() => set(!o)}
      >
        {button}
      </button>
      {o && (
        <div ref={b} className={'pop-b' + (up ? ' up' : '') + (left ? ' left' : '')}>
          {children(() => set(false))}
        </div>
      )}
    </div>
  );
}
/** Names of buttons, shown at once in our own style. The browser's own `title` bubble comes late, so the text is taken over on the way. */
export function Tips() {
  const box = useRef<HTMLDivElement>(null);
  const [t, set] = useState<{ s: string; k: string; r: DOMRect; side: boolean; in: Element } | null>(null);
  useEffect(() => {
    let wait = 0,
      warm = 0,
      cur: Element | null = null;
    const hide = () => {
      clearTimeout(wait);
      if (cur) warm = performance.now();
      cur = null;
      set(null);
    };
    const over = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('[title], [data-tip]') ?? null;
      if (el === cur && !el?.getAttribute('title')) return;
      hide();
      if (!el) return;
      if (e.type === 'focusin' && !el.matches(':focus-visible')) return;
      const title = el.getAttribute('title');
      if (title) {
        el.setAttribute('data-tip', title);
        el.removeAttribute('title');
        if (!el.getAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', title);
      }
      const s = el.getAttribute('data-tip');
      if (!s) return;
      cur = el;
      wait = window.setTimeout(
        () => {
          if (!el.isConnected || cur !== el) return;
          const m = s.match(/^(.*?)(?: \(([^()]{1,14})\))?$/s)!;
          const side = !!el.closest('.rail') && innerWidth >= 700;
          if (side && el.closest('.board.wide') && !m[2]) return;
          set({ s: m[1], k: m[2] ?? '', r: el.getBoundingClientRect(), side, in: above(el) });
        },
        performance.now() - warm < 400 ? 0 : 160,
      );
    };
    const l: [string, (e: any) => void][] = [
      ['pointerover', over],
      ['focusin', over],
      ['pointerdown', hide],
      ['keydown', hide],
      ['wheel', hide],
    ];
    for (const [n, f] of l) document.addEventListener(n, f, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      clearTimeout(wait);
      for (const [n, f] of l) document.removeEventListener(n, f, { capture: true });
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);
  // a popover sits above everything, also above open dialogs
  useLayoutEffect(() => {
    const d = box.current;
    if (!d || !t) return;
    try {
      d.showPopover?.();
    } catch {
      /* already open */
    }
    const q = d.getBoundingClientRect(),
      r = t.r;
    let x = t.side ? r.right + 10 : r.left + r.width / 2 - q.width / 2,
      y = t.side ? r.top + r.height / 2 - q.height / 2 : r.bottom + 8;
    if (!t.side && y + q.height > innerHeight - 6) y = r.top - q.height - 8;
    d.style.left = Math.max(6, Math.min(innerWidth - q.width - 6, x)) + 'px';
    d.style.top = Math.max(6, y) + 'px';
  }, [t]);
  if (!t) return null;
  const tip = (
    <div key={t.s} ref={box} className="tip" popover={canPop() ? 'manual' : undefined} aria-hidden="true">
      {t.s}
      {t.k && <kbd>{t.k}</kbd>}
    </div>
  );
  return canPop() ? tip : createPortal(tip, t.in);
}
/** Questions and confirmations in our own window, never the browser's. One at a time; the next waits for the answer. */
interface Q {
  id: number;
  kind: 'ask' | 'sure' | 'copy';
  title: string;
  text?: string;
  value: string;
  ok?: string;
  danger?: boolean;
  mode?: 'text' | 'decimal' | 'numeric' | 'url';
  done: (v: string | null) => void;
}
let openQ: (q: Omit<Q, 'id'>) => void = (q) => q.done(null);
/** What the person typed, exactly, or null when they gave up. */
export const askRaw = (title: string, value = '', o: { text?: string; ok?: string; mode?: Q['mode'] } = {}) =>
  new Promise<string | null>((done) => openQ({ kind: 'ask', title, value, ...o, done }));
/** What the person typed, trimmed; null when empty or given up. */
export const ask = (title: string, value = '', o: { text?: string; ok?: string; mode?: Q['mode'] } = {}) =>
  askRaw(title, value, o).then((v) => v?.trim() || null);
/** One or two letters that stand for a person, on the board and in comments. */
export const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((x) => /[\p{L}\p{N}]/u.exec(x)?.[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';
/** A yes-or-no question. `danger` marks the button for things that cannot be taken back. */
export const sure = (text: string, o: { title?: string; ok?: string; danger?: boolean } = {}) =>
  new Promise<boolean>((done) =>
    openQ({
      kind: 'sure',
      title: o.title ?? text,
      text: o.title ? text : undefined,
      value: '',
      ok: o.ok,
      danger: o.danger,
      done: (v) => done(v !== null),
    }),
  );
export function Asks() {
  const [l, set] = useState<Q[]>([]);
  const n = useRef(0);
  useEffect(() => {
    openQ = (q) => set((x) => [...x, { ...q, id: ++n.current }]);
  }, []);
  const q = l[0];
  return q ? (
    <AskBox
      key={q.id}
      q={q}
      close={(v) => {
        set((x) => x.slice(1));
        q.done(v);
      }}
    />
  ) : null;
}
function AskBox({ q, close }: { q: Q; close: (v: string | null) => void }) {
  const [v, setV] = useState(q.value);
  const inp = useRef<HTMLInputElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (q.kind === 'sure') yes.current?.focus();
    else {
      inp.current?.focus();
      inp.current?.select();
    }
  }, []);
  return (
    <Dialog title={q.title} onClose={() => close(null)}>
      <form
        className="askf"
        onSubmit={(e) => {
          e.preventDefault();
          close(q.kind === 'sure' ? '1' : q.kind === 'copy' ? null : v);
        }}
      >
        {q.text && <p>{q.text}</p>}
        {q.kind !== 'sure' && (
          <input
            ref={inp}
            value={v}
            readOnly={q.kind === 'copy'}
            inputMode={q.mode}
            maxLength={2000}
            aria-label={q.title}
            onChange={(e) => setV(e.target.value)}
          />
        )}
        <div className="askb">
          {q.kind !== 'copy' && (
            <button type="button" className="btn quiet" onClick={() => close(null)}>
              {L('Anuluj', 'Cancel')}
            </button>
          )}
          <button ref={yes} className={'btn' + (q.danger ? ' danger' : '')}>
            {q.ok ?? (q.kind === 'copy' ? L('Gotowe', 'Done') : 'OK')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export const copyText = async (s: string) => {
  try {
    await navigator.clipboard.writeText(s);
    toast(L('Skopiowano.', 'Copied.'));
  } catch {
    openQ({
      kind: 'copy',
      title: L('Skopiuj', 'Copy'),
      text: L(
        'Przeglądarka nie pozwoliła skopiować. Zaznacz i skopiuj ręcznie.',
        'The browser did not allow copying. Select and copy it yourself.',
      ),
      value: s,
      done: () => {},
    });
  }
};
export function useForm(run: () => Promise<void>) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return {
    err,
    busy,
    setErr,
    submit: async (e?: { preventDefault(): void }) => {
      e?.preventDefault();
      setErr('');
      setBusy(true);
      try {
        await run();
      } catch (x) {
        setErr((x as Error).message);
      } finally {
        setBusy(false);
      }
    },
  };
}
/** The website this server belongs to (SITE_URL). Every page outside a board has a way back to it. */
const home = { url: '' };
export const setSite = (u?: string) => {
  home.url = u ?? '';
};
export const Back = ({ className = 'back' }: { className?: string }) =>
  home.url ? (
    <a className={className} href={home.url} title={L('Wróć na stronę ', 'Back to ') + new URL(home.url).host}>
      <ArrowLeft size={17} />
      <span>{new URL(home.url).host}</span>
    </a>
  ) : null;
/** The top of a page with one card: the sign of the app, and the way back. */
export const Head = ({ icon, children }: { icon?: ReactNode; children?: ReactNode }) => (
  <div className="ghead">
    {icon ?? <Mark size={44} />}
    <span className="sp" />
    {children}
    <Back />
  </div>
);
export const Mark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <path d="M4.5 3.500h23v16.700l-7.300 7.300H4.500z" fill="#FFDC2E" />
    <path d="M27.500 20.200h-7.300v7.300z" fill="#F2AE22" />
    <path
      d="M4.500 3.500h23v16.700l-7.300 7.300H4.500zM27.500 20.200h-7.300v7.300"
      fill="none"
      stroke="#0E2B20"
      strokeWidth="2.200"
      strokeLinejoin="round"
    />
    <path
      d="M9 21.800l.9-4.300 9.300-9.300 3.400 3.400-9.300 9.300z"
      fill="#38B0A8"
      stroke="#0E2B20"
      strokeWidth="2"
      strokeLinejoin="round"
    />
  </svg>
);
/** One page of the settings: what it is, who it concerns, then its parts. */
export const Page = ({ title, lead, children }: { title: string; lead: string; children: ReactNode }) => (
  <div className="tabb">
    <div className="pghd">
      <h3>{title}</h3>
      <p>{lead}</p>
    </div>
    {children}
  </div>
);
export const Part = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <section className="part">
    <h4>{title}</h4>
    {text && <p>{text}</p>}
    {children}
  </section>
);
