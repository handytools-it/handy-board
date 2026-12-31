// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Lists to choose from, in our own look: `Select` takes the place of the browser's <select>, `PeoplePick` finds people by name or e-mail address. */
import {
  Children,
  Fragment,
  isValidElement,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Mail, X } from 'lucide-react';
import { api } from './api';
import { L } from './i18n';
import { tint } from './tint';
import { above, canPop, initials } from './ui';

export const Face = ({ id, name }: { id: string; name: string }) => (
  <i className="ic face" style={{ background: tint(id) }} aria-hidden="true">
    {initials(name)}
  </i>
);

/** A list that lies above everything, also above the edges of a window. It follows its field and turns upwards when there is no room below.
 *  A browser without popovers gets the same list put into the window its field is in (or into the page), so that nothing covers or cuts it. */
function Float({
  at,
  children,
  ...p
}: {
  at: RefObject<HTMLElement | null>;
  children: ReactNode;
  id: string;
  role?: string;
  'aria-label'?: string;
}) {
  const r = useRef<HTMLDivElement>(null);
  const [s, set] = useState<CSSProperties>({ visibility: 'hidden' });
  const lay = () => {
    const a = at.current?.getBoundingClientRect(),
      d = r.current;
    if (!a || !d) return;
    const below = innerHeight - a.bottom - 12,
      above = a.top - 12,
      up = below < Math.min(d.scrollHeight + 2, 220) && above > below;
    const width = Math.min(Math.max(a.width, 220), innerWidth - 16);
    set({
      left: Math.max(8, Math.min(a.left, innerWidth - 8 - width)),
      width,
      maxHeight: Math.min(320, up ? above : below),
      ...(up ? { bottom: innerHeight - a.top + 4, top: 'auto' } : { top: a.bottom + 4, bottom: 'auto' }),
    });
  };
  useLayoutEffect(() => {
    try {
      r.current?.showPopover?.();
    } catch {
      /* it is shown already */
    }
    lay();
    const f = (e: Event) => {
      if (e.target !== r.current) lay();
    };
    addEventListener('scroll', f, true);
    addEventListener('resize', f);
    return () => {
      removeEventListener('scroll', f, true);
      removeEventListener('resize', f);
    };
  }, []);
  useLayoutEffect(lay, [children]);
  // the field keeps the focus, and a click here does not count as one on the label the field is in
  const pop = canPop();
  const list = (
    <div
      ref={r}
      popover={pop ? 'manual' : undefined}
      className="float"
      style={s}
      {...p}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
  return pop ? list : createPortal(list, above(at.current));
}
/** Escape closes only the list, not the window it is in. */
function useShut(open: boolean, box: RefObject<HTMLElement | null>, shut: () => void) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        shut();
      }
    };
    const p = (e: Event) => {
      // the list itself may lie elsewhere on the page (see Float)
      if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.float')) shut();
    };
    document.addEventListener('keydown', k, true);
    document.addEventListener('pointerdown', p, true);
    return () => {
      document.removeEventListener('keydown', k, true);
      document.removeEventListener('pointerdown', p, true);
    };
  }, [open]);
}

interface Opt {
  value: string;
  text: string;
  group?: string;
  disabled?: boolean;
  lang?: string;
}
const textOf = (n: ReactNode): string =>
  Children.toArray(n)
    .map((x) => (isValidElement(x) ? textOf((x.props as any).children) : String(x)))
    .join('');
const optsOf = (n: ReactNode, group?: string): Opt[] =>
  Children.toArray(n).flatMap((x): Opt[] => {
    if (!isValidElement(x)) return [];
    const p = x.props as any;
    if (x.type === 'option') {
      const text = textOf(p.children);
      return [{ value: String(p.value ?? text), text, group, disabled: p.disabled, lang: p.lang }];
    }
    return x.type === 'optgroup' || x.type === Fragment ? optsOf(p.children, p.label ?? group) : [];
  });
/** Used like <select>, with <option> and <optgroup> inside. */
export function Select({
  value,
  onChange,
  children,
  disabled,
  title,
  className,
  'aria-label': label,
}: {
  value: string | number;
  onChange: (e: { target: { value: string } }) => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
  'aria-label'?: string;
}) {
  const l = optsOf(children),
    v = String(value),
    now = l.findIndex((o) => o.value === v),
    cur = l[now] ?? l[0];
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLSpanElement>(null),
    btn = useRef<HTMLButtonElement>(null),
    typed = useRef({ s: '', t: 0 });
  const id = useId();
  const shut = () => setOpen(false);
  useShut(open, box, shut);
  const show = () => {
    setAt(Math.max(0, now));
    setOpen(true);
  };
  const take = (i: number) => {
    const o = l[i];
    if (!o || o.disabled) return;
    setOpen(false);
    if (o.value !== v) onChange({ target: { value: o.value } });
  };
  useEffect(() => {
    if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);
  const move = (from: number, by: number) => {
    for (let i = from + by; i >= 0 && i < l.length; i += by) if (!l[i]!.disabled) return setAt(i);
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) {
        e.preventDefault();
        show();
      } else if (k.length !== 1) return;
    } else if (k === 'ArrowDown') {
      e.preventDefault();
      move(at, 1);
      return;
    } else if (k === 'ArrowUp') {
      e.preventDefault();
      move(at, -1);
      return;
    } else if (k === 'Home') {
      e.preventDefault();
      move(-1, 1);
      return;
    } else if (k === 'End') {
      e.preventDefault();
      move(l.length, -1);
      return;
    } else if (k === 'Enter' || (k === ' ' && !typed.current.s)) {
      e.preventDefault();
      take(at);
      return;
    } else if (k === 'Tab') {
      shut();
      return;
    }
    if (k.length === 1 && k !== ' ') {
      const t = typed.current,
        n = performance.now();
      t.s = n - t.t > 800 ? k : t.s + k;
      t.t = n;
      const i = l.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(t.s.toLowerCase()));
      if (i >= 0) {
        if (open) setAt(i);
        else take(i);
      }
      window.setTimeout(() => {
        if (performance.now() - t.t >= 790) t.s = '';
      }, 800);
    }
  };
  return (
    <span className={'sel' + (className ? ' ' + className : '')} ref={box}>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${at}` : undefined}
        aria-label={label ? `${label}: ${cur?.text ?? ''}` : undefined}
        data-value={cur?.value}
        title={title}
        disabled={disabled}
        className={cur?.value === '' ? 'unset' : ''}
        onClick={() => (open ? shut() : show())}
        onKeyDown={key}
        onBlur={shut}
      >
        <span lang={cur?.lang}>{cur?.text}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <Float at={btn} id={id} role="listbox" aria-label={label ?? L('Lista', 'List')}>
          {l.map((o, i) => (
            <Fragment key={i}>
              {o.group && o.group !== l[i - 1]?.group && (
                <div className="fh" role="presentation">
                  {o.group}
                </div>
              )}
              <div
                id={`${id}-${i}`}
                role="option"
                data-value={o.value}
                aria-selected={i === now}
                aria-disabled={o.disabled || undefined}
                lang={o.lang}
                className={'fo' + (i === at ? ' hot' : '') + (o.value === '' ? ' unset' : '')}
                onPointerMove={() => i !== at && setAt(i)}
                onClick={() => take(i)}
              >
                <span>{o.text}</span>
                {i === now && <Check size={16} aria-hidden="true" />}
              </div>
            </Fragment>
          ))}
        </Float>
      )}
    </span>
  );
}

/** Somebody picked: found by name (`id`), or a typed address. `bad` when the server knows no such account. */
export interface Who {
  id?: string;
  name: string;
  email?: string;
  via?: string;
  bad?: boolean;
}
const isMail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const keyOf = (w: Who) => w.id ?? w.email ?? w.name;
const same = (a: Who, b: Who) => (!!a.id && a.id === b.id) || (!!a.email && a.email === b.email);
/** What the server wants to know: addresses, and ids of people whose address is not shown here. */
export const whoBody = (l: Who[]) => ({
  emails: l.filter((w) => w.email).map((w) => w.email!),
  ids: l.filter((w) => !w.email).map((w) => w.id!),
});
/** Marks the typed addresses that have no account, and keeps only them. */
export const badOnes = (missing: string[]): Who[] => missing.map((email) => ({ name: email, email, bad: true }));
/** A field that finds people while you type. `from` gives a fixed list to choose from; without it the server suggests people this person already knows (server/people.ts). */
export function PeoplePick({
  value,
  onChange,
  one,
  from,
  not,
  skip = [],
  me,
  label,
  placeholder,
  autoFocus,
  invite,
  onText,
}: {
  value: Who[];
  onChange: (l: Who[]) => void;
  one?: boolean;
  from?: Who[];
  /** the space whose people are left out */ not?: string;
  skip?: string[];
  me?: string;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** told whether a whole address waits in the field; it is taken when the field is left, so a button beside it works at once */ onText?: (
    ready: boolean,
  ) => void;
  /** offered when an address has no account */ invite?: { text: string; run: (email: string) => void };
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const [r, setR] = useState<{ q: string; people: Who[]; mail?: boolean; in?: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null),
    inp = useRef<HTMLInputElement>(null);
  const id = useId();
  const shut = () => setOpen(false);
  useShut(open, box, shut);
  const w = q.trim().toLowerCase();
  useEffect(() => {
    if (!open || from) return;
    let live = true;
    const t = setTimeout(
      () =>
        api(`/people?q=${encodeURIComponent(w)}${not ? '&not=' + encodeURIComponent(not) : ''}`)
          .then((x) => live && setR({ ...x, q: w }))
          .catch(() => live && setR({ q: w, people: [] })),
      r ? 130 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, w, not]);
  useEffect(() => onText?.(!from && isMail(w)), [w]);
  const pool = from ? from.filter((x) => `${x.name} ${x.email ?? ''}`.toLowerCase().includes(w)) : (r?.people ?? []);
  const seen = pool.filter((x) => !skip.includes(x.id!) && !value.some((v) => same(v, x))).slice(0, 8);
  const fresh = !!from || r?.q === w;
  const typed: Who | null =
    !from && isMail(w) && r?.q === w && r.mail && !r.in && !value.some((v) => v.email === w)
      ? { name: w, email: w }
      : null;
  const rows = typed ? [...seen, typed] : seen;
  const add = (l: Who[]) => {
    const n = [...value];
    for (const x of l) if (!n.some((v) => same(v, x))) n.push(x);
    onChange(one ? n.slice(-1) : n);
    setQ('');
    setAt(-1);
    setOpen(false);
  };
  const many = (s: string) => {
    const l = s
      .split(/[\s,;<>]+/)
      .map((x) => x.toLowerCase())
      .filter(isMail);
    if (l.length) add(l.map((m) => ({ name: m, email: m })));
    return l.length > 0;
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setAt(Math.min(at + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAt(Math.max(w ? 0 : -1, at - 1));
    } else if (e.key === 'Enter' || ((e.key === ',' || e.key === ';') && isMail(w))) {
      if (!w && !rows[at]) return;
      /* the form is sent */ e.preventDefault();
      if (e.key === 'Enter' && open && fresh && rows[at]) add([rows[at]!]);
      else if (!from) many(q);
    } else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
    else if (e.key === 'Tab') shut();
  };
  const note = !fresh
    ? ''
    : !from && isMail(w) && r?.in
      ? L('Ta osoba już tu jest.', 'This person is already here.')
      : !from && isMail(w) && r?.mail === false
        ? L('Nikt nie ma tu konta z tym adresem.', 'Nobody has an account here with this address.')
        : rows.length || (isMail(w) && value.some((v) => v.email === w))
          ? ''
          : w
            ? from
              ? L('Nie ma takiej osoby.', 'There is no such person.')
              : L(
                  'Nie znaleziono. Wpisz cały adres e-mail tej osoby.',
                  'Not found. Type the whole e-mail address of this person.',
                )
            : '';
  const list = open && fresh && rows.length > 0;
  return (
    <div
      className={'pp' + (one ? ' one' : '')}
      ref={box}
      onClick={(e) => {
        if (e.target === box.current) inp.current?.focus();
      }}
    >
      {value.map((v) => (
        <span key={keyOf(v)} className={'pc' + (v.bad ? ' bad' : '')}>
          {v.bad || !v.id ? (
            <i className="ic" aria-hidden="true">
              <Mail size={13} />
            </i>
          ) : (
            <Face id={v.id} name={v.name} />
          )}
          <span>
            {v.name}
            {v.id && v.id === me && L(' (Ty)', ' (you)')}
          </span>
          <button
            type="button"
            aria-label={L('Usuń: ', 'Remove: ') + v.name}
            onClick={() => {
              onChange(value.filter((x) => x !== v));
              inp.current?.focus();
            }}
          >
            <X size={14} />
          </button>
        </span>
      ))}
      {!(one && value.length > 0) && (
        <input
          ref={inp}
          autoFocus={autoFocus}
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={list}
          aria-controls={list ? id : undefined}
          aria-activedescendant={list && at >= 0 ? `${id}-${at}` : undefined}
          value={q}
          placeholder={value.length ? '' : (placeholder ?? L('Imię albo e-mail', 'Name or e-mail'))}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => {
            shut();
            if (!from && isMail(w)) many(w);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(e.target.value.trim() ? 0 : -1);
            setOpen(true);
          }}
          onPaste={(e) => {
            const s = e.clipboardData.getData('text');
            if (!from && !one && !q && /[\s,;]/.test(s.trim()) && many(s)) e.preventDefault();
          }}
          onKeyDown={key}
        />
      )}
      {list && (
        <Float at={box} id={id} role="listbox" aria-label={label}>
          {rows.map((x, i) => (
            <div
              key={keyOf(x)}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              className={'fo' + (i === at ? ' hot' : '')}
              onPointerMove={() => i !== at && setAt(i)}
              onClick={() => add([x])}
            >
              {x.id ? (
                <Face id={x.id} name={x.name} />
              ) : (
                <i className="ic" aria-hidden="true">
                  <Mail size={16} />
                </i>
              )}
              <span>
                <b>
                  {x.name}
                  {x.id && x.id === me && L(' (Ty)', ' (you)')}
                </b>
                <small>
                  {!x.id
                    ? L('Ma tu konto', 'Has an account here')
                    : (x.email ??
                      (x.via
                        ? L('Z przestrzeni ', 'From the space ') + x.via
                        : L('Ze wspólnej tablicy', 'From a board you share')))}
                </small>
              </span>
            </div>
          ))}
        </Float>
      )}
      {open && !list && note && (
        <Float at={box} id={id}>
          <div className="fn" role="status">
            <p>{note}</p>
            {r?.mail === false && isMail(w) && invite && (
              <button
                type="button"
                className="btn quiet"
                onClick={() => {
                  invite.run(w);
                  setQ('');
                  shut();
                }}
              >
                {invite.text}
              </button>
            )}
          </div>
        </Float>
      )}
    </div>
  );
}
