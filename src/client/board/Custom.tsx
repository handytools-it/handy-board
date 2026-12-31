// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import type { Engine } from './engine';
import { type El, FILLS } from '../../shared/types';
import {
  type Custom,
  type Field,
  type Value,
  customList,
  customOf,
  dataOf,
  fits,
  say,
  starting,
  toData,
} from '../../shared/custom';
import { prims } from '../../shared/draw';
import { nightPrim } from '../../shared/night';
import { FAMILY } from '../../shared/text';
import { L } from '../i18n';
import { Dialog, useNight } from '../ui';
import { Swatches } from './Rail';
import { Select } from '../Pick';

/** A small picture of a plugin's element, painted by the same description as on the board. */
export function Look({ d, w = 96, h = 56 }: { d: Custom; w?: number; h?: number }) {
  const e = { id: '', t: 'custom', x: 0, y: 0, z: 0, text: say(d.name), ...starting(d) } as El;
  const dark = useNight();
  return (
    <svg width={w} height={h} viewBox={`-4 -4 ${d.w + 8} ${d.h + 8}`} aria-hidden="true">
      {prims(e, () => undefined)
        .map((p) => (dark ? nightPrim(p) : p))
        .map((p, i) =>
          p.k === 'p' ? (
            <path
              key={i}
              d={p.d}
              fill={p.f ?? 'none'}
              stroke={p.s}
              strokeWidth={p.sw}
              strokeDasharray={p.da?.join(' ')}
            />
          ) : p.k === 't' ? (
            <text
              key={i}
              x={p.x}
              y={p.y}
              fontSize={p.fs}
              fontFamily={FAMILY[p.fo]}
              fontWeight={p.b ? 700 : 400}
              fill={p.c}
              textAnchor={p.a}
            >
              {p.s}
            </text>
          ) : null,
        )}
    </svg>
  );
}
/** The elements added by plugins, next to the rail. A click on one, then a click on the board. */
export function CustomPick({ E, set }: { E: Engine; set: (id: string) => void }) {
  return (
    <div className="customs">
      {customList().map((d) => (
        <button
          key={d.id}
          className={E.opt.custom === d.id ? 'on' : ''}
          aria-pressed={E.opt.custom === d.id}
          title={say(d.about) || say(d.name)}
          onClick={() => set(d.id)}
        >
          <Look d={d} />
          <span>
            {d.icon ? d.icon + ' ' : ''}
            {say(d.name)}
          </span>
        </button>
      ))}
    </div>
  );
}

const start = (f: Field, v: Value | undefined): string | boolean =>
  f.type === 'check' ? v === true : Array.isArray(v) ? v.join(', ') : v === undefined ? '' : String(v);
/** Fields of a plugin's element. The form is made from the plugin's description. */
export function CustomDialog({ E }: { E: Engine }) {
  const id = E.cardOpen!;
  const e = E.els.get(id);
  const d = customOf(e?.ct);
  const [text, setText] = useState(e?.text ?? '');
  const [color, setColor] = useState(e?.color);
  const [f, setF] = useState<Record<string, string | boolean>>(() => {
    const v = e ? dataOf(e) : {};
    return Object.fromEntries((d?.fields ?? []).map((x) => [x.id, start(x, v[x.id])]));
  });
  const was = useRef({ text, color, f });
  const [err, setErr] = useState<Record<string, string>>({});
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus(), []);
  if (!e) return null;
  if (!d)
    return (
      <Dialog title={L('Nieznany element', 'Unknown element')} onClose={() => E.closeCard()}>
        <p>
          {L(
            `Wtyczka z elementem „${e.ct}” nie jest zainstalowana na tym serwerze. Treść elementu jest bezpieczna.`,
            `The plugin with the element "${e.ct}" is not installed on this server. The content of the element is safe.`,
          )}
        </p>
      </Dialog>
    );
  const why = (x: Field) =>
    (
      ({
        number:
          L('Wpisz liczbę', 'Enter a number') +
          (x.min !== undefined && x.max !== undefined
            ? L(` od ${x.min} do ${x.max}.`, ` from ${x.min} to ${x.max}.`)
            : x.min !== undefined
              ? L(`, najmniej ${x.min}.`, `, ${x.min} or more.`)
              : x.max !== undefined
                ? L(`, najwyżej ${x.max}.`, `, ${x.max} or less.`)
                : '.'),
        link: L(
          'Adres musi zaczynać się od https:// albo http://',
          'The address has to start with https:// or http://',
        ),
      }) as Record<string, string>
    )[x.type] ?? L('Sprawdź tę wartość.', 'Check this value.');
  // only what was changed here is written, so nothing another person did meanwhile gets lost
  const store = (): boolean => {
    const p: any = {};
    const bad: Record<string, string> = {};
    if (text !== was.current.text) p.text = text.trim();
    if (color !== was.current.color) p.color = color;
    for (const x of d.fields) {
      if (f[x.id] === was.current.f[x.id]) continue;
      const raw = f[x.id];
      const r = fits(x, x.type === 'tags' ? String(raw).split(',') : typeof raw === 'string' ? raw.trim() : raw);
      if ('err' in r) bad[x.id] = why(x);
      else Object.assign(p, toData({ [x.id]: r.v }));
    }
    if (Object.keys(p).length) E.patch([id], p);
    setErr(bad);
    return !Object.keys(bad).length;
  };
  E.saveCard = store;
  const save = () => {
    if (store()) E.closeCard();
  };
  const set = (k: string, v: string | boolean) => {
    E.typing();
    setF({ ...f, [k]: v });
  };
  const input = (x: Field) => {
    const v = f[x.id];
    const c = { value: String(v), onChange: (q: { target: { value: string } }) => set(x.id, q.target.value) };
    return x.type === 'long' ? (
      <textarea rows={4} {...c} />
    ) : x.type === 'select' ? (
      <Select {...c}>
        <option value="">—</option>
        {x.options!.map((o) => (
          <option key={o.id} value={o.id}>
            {say(o.label)}
          </option>
        ))}
      </Select>
    ) : (
      <input
        type={x.type === 'date' ? 'date' : x.type === 'link' ? 'url' : 'text'}
        inputMode={x.type === 'number' ? 'decimal' : undefined}
        {...c}
      />
    );
  };
  return (
    <Dialog title={`${d.icon ? d.icon + ' ' : ''}${say(d.name)}`} onClose={save}>
      <form
        className="form"
        noValidate
        onSubmit={(x) => {
          x.preventDefault();
          save();
        }}
      >
        <label>
          {say(d.title) || L('Tytuł', 'Title')}
          <textarea
            ref={first}
            rows={2}
            value={text}
            onChange={(q) => {
              E.typing();
              setText(q.target.value);
            }}
            onKeyDown={(k) => {
              if (k.key === 'Enter' && !k.shiftKey) {
                k.preventDefault();
                save();
              }
            }}
          />
        </label>
        {d.fields.map((x) =>
          x.type === 'check' ? (
            <label key={x.id} className="switch">
              <input type="checkbox" checked={f[x.id] === true} onChange={(q) => set(x.id, q.target.checked)} />
              <span>{say(x.label)}</span>
            </label>
          ) : (
            <label key={x.id}>
              {say(x.label)}
              {x.unit ? ` (${x.unit})` : ''}
              {x.type === 'tags' ? L(', po przecinku', ', comma separated') : ''}
              {input(x)}
              {err[x.id] && <span className="err">{err[x.id]}</span>}
            </label>
          ),
        )}
        {d.color && <Swatches of={FILLS} value={color} onPick={setColor} />}
        <footer>
          {Object.keys(err).length > 0 && (
            <button type="button" className="btn quiet" onClick={() => E.closeCard()}>
              {L('Zamknij bez tych zmian', 'Close without these changes')}
            </button>
          )}
          <button className="btn">{L('Zapisz', 'Save')}</button>
        </footer>
      </form>
    </Dialog>
  );
}
