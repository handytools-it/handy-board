// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lightbulb, Search, X } from 'lucide-react';
import { Shortcuts } from '../board/Workshop';
import { search } from '../help/search';
import { helpFor, type Topic, type Who } from '../help/topics';
import { L } from '../i18n';
import { Rights } from './Rights';

/** [Label] stands out like the label it names, `Key` looks like a key. */
const rich = (s: string): ReactNode[] =>
  s
    .split(/(\[[^\]]+\]|`[^`]+`)/)
    .map((p, i) =>
      p[0] === '[' ? <b key={i}>{p.slice(1, -1)}</b> : p[0] === '`' ? <kbd key={i}>{p.slice(1, -1)}</kbd> : p,
    );

export function HelpBody({ who, title }: { who: Who; title?: boolean }) {
  const groups = useMemo(() => helpFor(L, who), [JSON.stringify(who)]);
  const [q, setQ] = useState('');
  const [id, setId] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    head = useRef<HTMLHeadingElement>(null);
  const flat = groups.flatMap((g) => g.topics);
  const found = useMemo(() => (q.trim() ? search(groups, q) : null), [groups, q]);
  const t = flat.find((x) => x.id === id);
  /* Coming back lands where the person was: the same place in the list, on the same topic. */
  const was = useRef<{ y: number; id: string } | null>(null);
  const box = () => top.current?.closest<HTMLElement>('.hp-in') ?? null;
  const scroller = () => {
    let e: HTMLElement | null = box();
    while (e && !(e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)))
      e = e.parentElement;
    return e;
  };
  const open = (x: string) => {
    if (!id) was.current = { y: scroller()?.scrollTop ?? 0, id: x };
    setId(x);
  };
  const back = () => setId(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (id) {
      scroller()?.scrollTo(0, 0);
      head.current?.focus({ preventScroll: true });
      return;
    }
    const w = was.current;
    if (!w) return;
    top.current?.querySelector<HTMLElement>(`[data-topic="${w.id}"]`)?.focus({ preventScroll: true });
    scroller()?.scrollTo(0, w.y);
  }, [id]);
  const H = title ? 'h4' : 'h3';
  const row = (x: Topic, group?: string) => (
    <li key={x.id}>
      <button data-topic={x.id} onClick={() => open(x.id)}>
        <span>
          {x.title}
          {group && <small>{group}</small>}
        </span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>
    </li>
  );
  if (t)
    return (
      <div className="hp-in" ref={top}>
        <button className="lk hp-back" onClick={back}>
          <ChevronLeft size={18} aria-hidden="true" />
          {found ? L('Wyniki szukania', 'Search results') : L('Wszystkie tematy', 'All topics')}
        </button>
        <article className="hp-topic">
          <h3 ref={head} tabIndex={-1}>
            {t.title}
          </h3>
          <p className="hp-lead">{rich(t.lead)}</p>
          {t.steps && (
            <ol>
              {t.steps.map((s) => (
                <li key={s}>
                  <span>{rich(s)}</span>
                </li>
              ))}
            </ol>
          )}
          {t.points && (
            <ul>
              {t.points.map((s) => (
                <li key={s}>{rich(s)}</li>
              ))}
            </ul>
          )}
          {t.keys && <Shortcuts />}
          {t.rights && (
            <Rights
              mine={who.role && who.role !== 'owner' ? ['view', 'comment', 'edit'].indexOf(who.role) + 1 : undefined}
            />
          )}
          {t.tip && (
            <p className="tipbox hp-tip">
              <Lightbulb size={18} aria-hidden="true" />
              <span>{rich(t.tip)}</span>
            </p>
          )}
          {!!t.see?.length && (
            <nav className="hp-see" aria-label={L('Zobacz też', 'See also')}>
              <h4>{L('Zobacz też', 'See also')}</h4>
              <ul>
                {t.see
                  .map((s) => flat.find((x) => x.id === s)!)
                  .map((x) => (
                    <li key={x.id}>
                      <button className="lk" onClick={() => open(x.id)}>
                        {x.title}
                      </button>
                    </li>
                  ))}
              </ul>
            </nav>
          )}
        </article>
      </div>
    );
  return (
    <div className="hp-in" ref={top}>
      {title && <h3>{L('Pomoc', 'Help')}</h3>}
      <div className="hp-find" role="search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={field}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={q}
          maxLength={80}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && found?.length) {
              e.preventDefault();
              open(found[0].id);
            } else if (e.key === 'Escape' && q) {
              e.preventDefault();
              setQ('');
            }
          }}
          placeholder={L('Co chcesz zrobić?', 'What do you want to do?')}
          aria-label={L('Szukaj w pomocy', 'Search the help')}
        />
        {q && (
          <button
            className="ib"
            onClick={() => {
              setQ('');
              field.current?.focus();
            }}
            title={L('Wyczyść', 'Clear')}
            aria-label={L('Wyczyść', 'Clear')}
          >
            <X size={17} />
          </button>
        )}
      </div>
      <p className="hp-count" role="status">
        {found &&
          (found.length
            ? L(`Znalezione tematy: ${found.length}`, `Topics found: ${found.length}`)
            : L('Nic nie pasuje. Spróbuj innego słowa.', 'Nothing fits. Try another word.'))}
      </p>
      {found ? (
        found.length > 0 && (
          <ul className="hp-list">{found.map((x) => row(x, groups.find((g) => g.topics.includes(x))!.title))}</ul>
        )
      ) : (
        <div className="hp-groups">
          {groups.map((g) => (
            <section key={g.id}>
              <H>{g.title}</H>
              <ul className="hp-list">{g.topics.map((x) => row(x))}</ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
