// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import { Plus, RotateCcw, Shuffle, UserPlus, X } from 'lucide-react';
import type { Engine } from './engine';
import { contrastInk, type Wheel } from '../../shared/types';
import { fair, MAX_NAMES, shuffle, spin, spinning, turned, withPeople } from '../../shared/wheel';
import { metaMap } from '../../shared/ops';
import { FAMILY, textW } from '../../shared/text';
import { L } from '../i18n';
import { Mark, toast, useBoard } from '../ui';

// stronger than the colours of notes, so the wheel stands out from the board
const PAINT = ['#FFD24A', '#2F9E8F', '#F4805F', '#5B78E5', '#F7A63C', '#8E6FD8', '#7CBF5A', '#E8689A'];
/** Neighbours always differ, also where the last slice meets the first one. */
const tint = (i: number, n: number) => PAINT[i === n - 1 && n > 1 && i % PAINT.length === 0 ? 3 : i % PAINT.length];
const none: Wheel = { names: [] };
const put = (E: Engine, w: Wheel) => E.cont(() => metaMap(E.doc).set('wheel', w));
/** People looking at the board now, me first. Agents do not take part, and somebody with two tabs counts once. */
const here = (E: Engine) => {
  const m = new Map<string, string>([[E.me.id, E.me.name]]);
  for (const p of E.peers()) if (!p.agent && !m.has(p.uid ?? String(p.id))) m.set(p.uid ?? String(p.id), p.name);
  return [...m.values()];
};
/** Opens the wheel for everybody. The first time it starts with the people who are here. */
export function openWheel(E: Engine) {
  const w = E.meta.wheel;
  put(E, w ? { ...w, on: true } : { on: true, names: shuffle(withPeople(none, here(E))) });
}

const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
};
const cut = (s: string, w: number, fs: number) => {
  if (textW(s, fs, 'sans', true) <= w) return s;
  let r = s;
  while (r && textW(r + '…', fs, 'sans', true) > w) r = r.slice(0, -1);
  return r.trimEnd() + '…';
};
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const R = 90;

/** The wheel itself. With more than 60 people the names on it could not be read, so it turns without them and the winner is written on the note. The pointer is a pencil on the right, so the name it shows can be read straight, from left to right. */
function Disc({ E, w, won }: { E: Engine; w: Wheel; won: number | null }) {
  const g = useRef<SVGGElement>(null),
    pen = useRef<SVGGElement>(null);
  const n = w.names.length,
    step = 360 / Math.max(1, n),
    fs = Math.max(4.2, Math.min(12, 400 / Math.max(1, n)));
  useEffect(() => {
    let raf = 0,
      last = turned(w, E.now());
    const still = calm();
    const f = () => {
      const now = E.now(),
        deg = still && w.spin ? w.spin.to : turned(w, now),
        go = spinning(w, now) && !still;
      g.current?.setAttribute('transform', `rotate(${(deg + 90).toFixed(2)})`);
      // the edge of every slice pushes the pencil a little, the faster the more
      const past = (((deg % step) + step) % step) / step,
        push = go ? Math.min(1, (deg - last) / 3) * Math.max(0, 1 - past * 2.2) * 13 : 0;
      last = deg;
      pen.current?.setAttribute('transform', `rotate(${push.toFixed(2)} 124 0)`);
      if (go) raf = requestAnimationFrame(f);
    };
    f();
    return () => cancelAnimationFrame(raf);
  });
  return (
    <svg
      className="disc"
      viewBox="-104 -104 234 208"
      role="img"
      aria-label={L('Koło: ', 'Wheel: ') + w.names.join(', ')}
    >
      <defs>
        <radialGradient id="wh-light">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".62" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".14" />
        </radialGradient>
      </defs>
      <circle r={102} fill="var(--mat)" />
      {Array.from({ length: 72 }, (_, i) => (
        <path
          key={i}
          d={`M${at(i * 5, 100)}L${at(i * 5, i % 6 ? 97 : 94.5)}`}
          stroke="var(--onmat)"
          strokeOpacity={i % 6 ? 0.4 : 0.85}
          strokeWidth={0.8}
        />
      ))}
      <circle r={R} fill="#fff" />
      <g ref={g}>
        {n < 2 ? (
          <circle r={R} fill={n ? PAINT[0] : 'var(--soft)'} />
        ) : (
          w.names.map((_, i) => (
            <path
              key={i}
              d={`M0 0L${at(i * step, R)}A${R} ${R} 0 ${step > 180 ? 1 : 0} 1 ${at((i + 1) * step, R)}Z`}
              fill={tint(i, n)}
              opacity={won === null || won === i ? 1 : 0.32}
            />
          ))
        )}
        {n <= 60 &&
          w.names.map((s, i) => {
            const f = Math.min(fs, Math.max(6, (fs * 56) / Math.max(1, textW(s, fs, 'sans', true))));
            return (
              <text
                key={i}
                transform={`rotate(${n === 1 ? -90 : (i + 0.5) * step - 90})`}
                x={R - 7}
                dy={f * 0.34}
                textAnchor="end"
                fontSize={f}
                fontWeight={700}
                fontFamily={FAMILY.sans + ', sans-serif'}
                fill={contrastInk(tint(i, n))}
                opacity={won === null || won === i ? 1 : 0.5}
              >
                {cut(s, 57, f)}
              </text>
            );
          })}
      </g>
      <circle r={R} fill="url(#wh-light)" pointerEvents="none" />
      <g ref={pen}>
        <path d="M84 0L100 -7.5H126V7.5H100Z" fill="#000" opacity=".18" transform="translate(0 2.5)" />
        <path d="M100 -7.5H126V7.5H100Z" fill="#F07A24" />
        <path d="M100 -2.5H126V2.5H100Z" fill="#FF9A4D" />
        <path d="M84 0L100 -7.5V7.5Z" fill="#F6DDB8" />
        <path d="M84 0L89.6 -2.6V2.6Z" fill="#16231F" />
      </g>
    </svg>
  );
}

/** The wheel over the board. Everybody sees it and the same spin; those who may edit also get the list. */
export function WheelBox({ E }: { E: Engine }) {
  useBoard(E, 'meta', 'aware', 'ui');
  const w = E.meta.wheel;
  const edit = E.leads();
  const [draft, setDraft] = useState<{ i: number; s: string } | null>(null);
  const [fresh, setFresh] = useState('');
  const [away, setAway] = useState<string | null>(null);
  const [, again] = useState(0);
  const id = w?.spin?.id ?? '';
  const live = useRef('');
  const field = useRef<HTMLInputElement>(null);
  // No list of dependencies on purpose, here and in Disc: when two changes of the board come right after each other, an effect tied to the spin was skipped and the winner never showed up.
  useEffect(() => {
    if (!spinning(E.meta.wheel, E.now())) return;
    live.current = E.meta.wheel!.spin!.id;
    const t = setTimeout(() => again((x) => x + 1), 80);
    return () => clearTimeout(t);
  });
  useEffect(() => {
    if (!w?.on) {
      setAway(null);
      setDraft(null);
      setFresh('');
    }
  }, [w?.on]);
  if (!w?.on || (away !== null && away === id)) return null;
  const busy = spinning(w, E.now()) && !calm(),
    won = !busy ? w.spin?.name : undefined;
  const n = w.names.length,
    out = w.out ?? [];
  // with "only once" the winner stays on the wheel until the next spin, so everybody can read who it was
  const next = w.drop && w.spin ? w.names.filter((_, i) => i !== w.spin!.win) : w.names;
  const left = next.length;
  const set = (c: Partial<Wheel>) => put(E, { ...w, ...c });
  const list = (names: string[], c: Partial<Wheel> = {}) =>
    set({ names: names.slice(0, MAX_NAMES), rest: ((turned(w, E.now()) % 360) + 360) % 360, spin: undefined, ...c });
  const lines = (s: string) =>
    s
      .split(/[\n\t;]+/)
      .map((x) => x.trim().slice(0, 60))
      .filter(Boolean);
  const add = (s: string) => {
    const l = lines(s);
    if (l.length) list([...w.names, ...l]);
    setFresh('');
  };
  const rename = (i: number, s: string) => {
    setDraft({ i, s });
    const t = s.trim().slice(0, 60);
    if (t && t !== w.names[i]) list(w.names.map((x, k) => (k === i ? t : x)));
  };
  const drop = (i: number) => {
    setDraft(null);
    list(w.names.filter((_, k) => k !== i));
  };
  const go = () => {
    if (!left || busy) return;
    setDraft(null);
    const v: Wheel = { ...w, names: next, out: next === w.names ? out : [...out, w.spin!.name] };
    put(E, { ...v, spin: spin(v, E.now(), E.me.name) });
  };
  const people = () => {
    const l = withPeople(w, here(E));
    const k = l.length - n;
    if (k) list(l);
    toast(
      k
        ? L(`Dodano osób: ${k}.`, `People added: ${k}.`)
        : L('Wszyscy z tablicy są już na liście.', 'Everyone on the board is already on the list.'),
    );
  };
  const close = () => (edit ? set({ on: false }) : setAway(id));
  const shut = edit ? L('Zamknij u wszystkich', 'Close for everyone') : L('Zamknij u mnie', 'Close for me');
  return (
    <section
      className={'wheelbox' + (edit ? ' ed' : '')}
      aria-label={L('Koło losowania', 'Picker wheel')}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      }}
    >
      <button className="ib shut" onClick={close} title={shut} aria-label={shut}>
        <X size={19} />
      </button>
      <div className="wh">
        <Disc E={E} w={w} won={won ? w.spin!.win : null} />
        {edit ? (
          <button className="hub" disabled={busy || !left} onClick={go}>
            {busy ? '…' : L('Zakręć', 'Spin')}
          </button>
        ) : (
          <span className="hub" aria-hidden="true">
            <Mark size={30} />
          </span>
        )}
        <div className="won" role="status">
          {busy ? (
            <span className="sr">{L('Losuję…', 'Spinning…')}</span>
          ) : won ? (
            <div className="drawn" key={id}>
              <small>{L('Wylosowano', 'Drawn')}</small>
              <b className={won.length > 16 ? 'long' : ''}>{won}</b>
            </div>
          ) : null}
        </div>
        {won && live.current === id && !calm() && (
          <div className="bits" key={'b' + id} aria-hidden="true">
            {Array.from({ length: 26 }, (_, i) => (
              <i
                key={i}
                style={
                  {
                    '--a': `${i * 137.5}deg`,
                    '--d': `${130 + ((i * 53) % 110)}px`,
                    '--w': `${(i % 5) * 35}ms`,
                    background: PAINT[i % PAINT.length],
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        )}
      </div>
      {edit && (
        <div className="wl">
          <h2>
            {L('Koło losowania', 'Picker wheel')}
            <span>{n}</span>
          </h2>
          <ul>
            {w.names.map((s, i) => (
              <li key={i} className={won && w.spin!.win === i ? 'hit' : ''}>
                <i style={{ background: tint(i, n) }} />
                <input
                  value={draft?.i === i ? draft.s : s}
                  readOnly={busy}
                  maxLength={60}
                  aria-label={L(`Pozycja ${i + 1}`, `Entry ${i + 1}`)}
                  onChange={(e) => rename(i, e.target.value)}
                  onBlur={() => {
                    if (draft?.i === i && !draft.s.trim()) drop(i);
                    setDraft(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') field.current?.focus();
                  }}
                />
                <button
                  className="ib"
                  disabled={busy}
                  title={L('Usuń', 'Remove')}
                  aria-label={L(`Usuń: ${s}`, `Remove: ${s}`)}
                  onClick={() => drop(i)}
                >
                  <X size={15} />
                </button>
              </li>
            ))}
            {!n && <li className="none">{L('Dodaj osoby albo tematy.', 'Add people or topics.')}</li>}
          </ul>
          <form
            className="add"
            onSubmit={(e) => {
              e.preventDefault();
              add(fresh);
            }}
          >
            <input
              ref={field}
              value={fresh}
              disabled={busy || n >= MAX_NAMES}
              maxLength={60}
              placeholder={L('Dopisz i wciśnij Enter', 'Type and press Enter')}
              aria-label={L('Dopisz do koła', 'Add to the wheel')}
              onChange={(e) => setFresh(e.target.value)}
              onPaste={(e) => {
                const t = e.clipboardData.getData('text/plain');
                if (lines(t).length > 1) {
                  e.preventDefault();
                  add(t);
                }
              }}
            />
            <button className="ib" disabled={!fresh.trim()} aria-label={L('Dodaj', 'Add')}>
              <Plus size={18} />
            </button>
          </form>
          <div className="two">
            <button
              className="btn quiet"
              disabled={busy}
              title={L('Dopisz osoby, które są teraz na tablicy', 'Add the people who are on the board now')}
              onClick={people}
            >
              <UserPlus size={17} />
              {L('Osoby z tablicy', 'People here')}
            </button>
            <button
              className="btn quiet"
              disabled={busy || n < 2}
              onClick={() => list(shuffle(w.names), { rest: fair(3600) / 10 })}
            >
              <Shuffle size={17} />
              {L('Przemieszaj', 'Shuffle')}
            </button>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={!!w.drop}
              disabled={busy}
              onChange={(e) => set({ drop: e.target.checked || undefined })}
            />
            <span>{L('Każdego losuj tylko raz', 'Draw everyone only once')}</span>
          </label>
          {out.length > 0 && (
            <div className="outs">
              <span>
                {out.map((s, i) => (
                  <s key={i}>{s}</s>
                ))}
              </span>
              <button
                className="lk"
                disabled={busy}
                onClick={() => list(shuffle([...w.names, ...out]), { out: undefined, rest: fair(3600) / 10 })}
              >
                <RotateCcw size={14} /> {L('Przywróć wylosowanych', 'Put them back')}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
