// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { memo, useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Blocks,
  CircleHelp,
  EyeOff,
  FileText,
  Frame as FrameIcon,
  Image,
  Pen,
  Shapes,
  Smile,
  SquareCheck,
  StickyNote,
  Table,
  Type,
  X,
} from 'lucide-react';
import type { Engine } from './engine';
import { type El, fillHex } from '../../shared/types';
import { customOf, inWords, say } from '../../shared/custom';
import { sections } from '../../shared/outline';
import { docPlain, docTitle } from '../../shared/doc';
import { L } from '../i18n';

const KIND: Record<string, [() => string, any]> = {
  sticky: [() => L('Karteczka', 'Note'), StickyNote],
  shape: [() => L('Kształt', 'Shape'), Shapes],
  text: [() => L('Tekst', 'Text'), Type],
  card: [() => L('Karta zadania', 'Task card'), SquareCheck],
  table: [() => L('Tabela', 'Table'), Table],
  image: [() => L('Obraz', 'Image'), Image],
  pdf: [() => L('Dokument PDF', 'PDF document'), FileText],
  stamp: [() => L('Naklejka', 'Sticker'), Smile],
  doc: [() => L('Dokument', 'Document'), FileText],
  link: [() => L('Odnośnik', 'Link'), FileText],
  custom: [() => L('Element z wtyczki', 'Plugin element'), Blocks],
  draw: [() => L('Rysunek', 'Drawing'), Pen],
  frame: [() => L('Ramka', 'Frame'), FrameIcon],
  ask: [() => L('Pytanie', 'Question'), CircleHelp],
  line: [() => L('Łącznik', 'Connector'), Pen],
};
const nameOf = (e: El) => (e.t === 'custom' && say(customOf(e.ct)?.name)) || KIND[e.t][0]();
export const words = (E: Engine, e: El) =>
  (E.covered(e)
    ? L('(zakryte)', '(covered)')
    : E.masked(e)
      ? L('(ktoś jeszcze pisze prywatnie)', '(somebody is still writing in private)')
      : e.t === 'table'
        ? (e.cells ?? []).flat().filter(Boolean).join(', ')
        : e.t === 'custom'
          ? [e.text, inWords(e)].filter(Boolean).join('; ')
          : e.t === 'doc'
            ? docPlain(e.text ?? '')
            : e.t === 'ask'
              ? [
                  e.text,
                  ...(e.opts ?? []),
                  e.st === 'on'
                    ? L('otwarte', 'open')
                    : e.st === 'done'
                      ? L('jest wynik', 'result shown')
                      : L('jeszcze nieotwarte', 'not open yet'),
                ]
                  .filter(Boolean)
                  .join(', ')
              : (e.text ?? '')
  )
    .replace(/\s+/g, ' ')
    .trim();
/** A short name of an element: its text, or what it is. */
export const titleOf = (E: Engine, e: El) => {
  const t = e.t === 'doc' && !E.covered(e) && !E.masked(e) ? docTitle(e.text ?? '') : words(E, e);
  return t ? (t.length > 60 ? t.slice(0, 58).trimEnd() + '…' : t) : nameOf(e);
};
export const iconOf = (e: El) => KIND[e.t][1];
/** One element in a sentence, for screen readers. */
export function describe(E: Engine): string {
  const l = E.selected();
  if (!l.length) return '';
  if (l.length === 1 && l[0].loose) return L('Linia', 'Line');
  if (l.length > 1) return L(`Zaznaczone elementy: ${l.length}`, `${l.length} elements selected`);
  const e = l[0];
  const f = E.order.find(
    (x) =>
      x.t === 'frame' &&
      x.id !== e.id &&
      e.t !== 'line' &&
      e.x + e.w / 2 > x.x &&
      e.x + e.w / 2 < x.x + x.w &&
      e.y + e.h / 2 > x.y &&
      e.y + e.h / 2 < x.y + x.h,
  );
  return `${nameOf(e)}: ${words(E, e).slice(0, 300) || L('bez tekstu', 'no text')}${f?.text ? L(`. Ramka: ${f.text}`, `. Frame: ${f.text}`) : ''}${e.lock ? L('. Zablokowane', '. Locked') : ''}`;
}
/** The board for the list: it does not follow every step of a hand that drags something, which on a board of thousands would make the dragging slow.
 *  While that goes on the list waits, and otherwise it is brought up to date a few times a second at most. */
function useCalmBoard(E: Engine) {
  const sub = useMemo(() => {
    let n = 0,
      t = 0,
      last = 0;
    return {
      on: (f: () => void) => {
        const go = () => {
          t = 0;
          if (E.g) return void (t = window.setTimeout(go, 150));
          last = performance.now();
          n++;
          f();
        };
        const off = E.on(['els', 'ui', 'meta'], () => {
          if (!t) t = window.setTimeout(go, E.g ? 150 : Math.max(0, 120 - (performance.now() - last)));
        });
        return () => {
          off();
          clearTimeout(t);
          t = 0;
        };
      },
      ver: () => n,
    };
  }, [E]);
  return useSyncExternalStore(sub.on, sub.ver);
}
/** One row. It is drawn again only when what it says changes. */
const Row = memo(function Row({
  e,
  kind,
  text,
  on,
  hid,
  go,
}: {
  e: El;
  kind: string;
  text: string;
  on: boolean;
  hid: boolean;
  go: (e: El) => void;
}) {
  const Icon = KIND[e.t][1];
  return (
    <li>
      <button className={on ? 'on' : ''} aria-current={on || undefined} onClick={() => go(e)}>
        <Icon size={16} fill={e.t === 'sticky' ? fillHex(e.color, 'yellow') : 'none'} aria-label={kind} />
        <span>{text || <i>{kind}</i>}</span>
        {hid && <EyeOff size={14} />}
      </button>
    </li>
  );
});
/** The whole board as a list, in reading order. Works with a keyboard and a screen reader, and is handy on a phone. */
export function ListPanel({ E, onClose }: { E: Engine; onClose: () => void }) {
  const ver = useCalmBoard(E);
  const [q, setQ] = useState('');
  const k = q.trim().toLowerCase();
  let left = 1500,
    cut = 0;
  const go = (e: El) => {
    e = E.els.get(e.id) ?? e;
    if (E.tool !== 'select') E.setTool('select');
    if (E.sel.has(e.id) && E.sel.size === 1 && e.t !== 'frame' && E.can('edit') && !E.fixed(e)) {
      E.edit(e.id);
    } else {
      E.select([e.id]);
      E.fitSel();
    }
    if (innerWidth < 700) onClose();
  };
  const goNow = useRef(go);
  goNow.current = go;
  const pick = useCallback((e: El) => goNow.current(e), []);
  const move = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    ev.stopPropagation();
    const b = [...ev.currentTarget.querySelectorAll('button')];
    b[
      Math.max(
        0,
        Math.min(
          b.length - 1,
          b.indexOf(document.activeElement as HTMLButtonElement) + (ev.key === 'ArrowDown' ? 1 : -1),
        ),
      )
    ]?.focus();
  };
  // the order of the board is a new list after every change, so the same one means that nothing moved
  const all = useMemo(() => sections(E.order, E.get), [E.order]);
  void ver;
  const parts = all
    .map((s) => ({
      ...s,
      items: k
        ? s.items.filter(
            (e) =>
              words(E, e).toLowerCase().includes(k) ||
              (!E.masked(e) &&
                !E.covered(e) &&
                [e.desc, e.who, ...(e.tags ?? [])].some((x) => x?.toLowerCase().includes(k))),
          )
        : s.items,
    }))
    .filter((s) => !k || s.items.length || (s.frame?.text ?? '').toLowerCase().includes(k));
  return (
    <>
      <header>
        <h2>{L('Lista elementów', 'List of elements')}</h2>
        <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
          <X size={19} />
        </button>
      </header>
      <div className="fbar">
        <input
          autoFocus={innerWidth > 700}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={L('Filtruj', 'Filter')}
          aria-label={L('Filtruj listę', 'Filter the list')}
        />
      </div>
      <div className="list ol" onKeyDown={move}>
        {parts.map((s) => {
          const show = s.items.slice(0, Math.max(0, left));
          left -= show.length;
          cut += s.items.length - show.length;
          return (
            <section key={s.frame?.id ?? 'loose'} style={{ marginLeft: Math.min(4, s.depth) * 12 }}>
              {s.frame ? (
                <h3>
                  <button className={E.sel.has(s.frame.id) ? 'on' : ''} onClick={() => go(s.frame!)}>
                    <FrameIcon size={16} />
                    <span>{s.frame.text || L('Ramka', 'Frame')}</span>
                    {s.frame.hid && <EyeOff size={14} />}
                  </button>
                </h3>
              ) : (
                parts.length > 1 && <h3 className="loose">{L('Poza ramkami', 'Outside frames')}</h3>
              )}
              <ul>
                {show.map((e) => (
                  <Row
                    key={e.id}
                    e={e}
                    kind={nameOf(e)}
                    text={words(E, e)}
                    on={E.sel.has(e.id)}
                    hid={!!e.hid || E.hidden.has(e.id)}
                    go={pick}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        {cut > 0 && (
          <p className="hint">
            {L(`Jeszcze ${cut}. Zawęź listę filtrem.`, `${cut} more. Narrow the list with the filter.`)}
          </p>
        )}
        {!parts.length && (
          <p className="hint">
            {k ? L('Nic nie pasuje.', 'Nothing matches.') : L('Tablica jest pusta.', 'The board is empty.')}
          </p>
        )}
      </div>
    </>
  );
}
