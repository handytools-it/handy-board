// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ALargeSmall,
  ArrowDownAZ,
  Scaling,
  BringToFront,
  SendToBack,
  Maximize2,
  Undo,
  Vote,
  RectangleHorizontal,
  Square,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Pause,
  Play,
  Presentation,
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Bold,
  ClipboardCopy,
  Columns3,
  Copy,
  Scissors,
  Grid2x2,
  Group,
  Italic,
  Link2,
  Lock,
  LockOpen,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Rows3,
  Trash2,
  Ungroup,
} from 'lucide-react';
import type { Engine } from './engine';
import { type El, FILLS, FRAME_SIZES, INKS, SHAPES, fillHex, inkHex, type Cap } from '../../shared/types';
import { textBox } from '../../shared/draw';
import { customOf, say } from '../../shared/custom';
import { ShapeIcon, Swatches } from './Rail';
import { ASK_FITS, askStep } from './Ask';
import { ASK_MIN_W } from '../../shared/ask';
import { L } from '../i18n';
import { askRaw, ask, Pop, toast, useBoard } from '../ui';
import { shade, vivid } from '../../shared/night';
import { night } from '../look';

/** A colour as it shows on this screen: by night only notes stay colourful. */
const seen = (c: string, as: 'note' | 'paper' | 'ink') =>
  night() && !(as === 'note' && vivid(c)) ? shade(c, undefined, as === 'ink') : c;
import { copyFromMenu } from './clip';

/** Tools for whatever is selected. Shows only what applies to every selected element. */
export function ContextBar({ E, vote }: { E: Engine; vote: () => void }) {
  useBoard(E, 'ui', 'cam', 'els', 'aware');
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  const l = E.selected();
  useLayoutEffect(() => {
    const n = ref.current?.offsetWidth;
    if (n && Math.abs(n - w) > 2) setW(n);
  });
  if (
    !l.length ||
    E.g ||
    E.tool !== 'select' ||
    (!E.can('comment') && !(l.length === 1 && l[0].href && l[0].t !== 'link' && !E.covered(l[0]) && !E.masked(l[0])))
  )
    return null;
  const b = E.selBox()!;
  const s = E.toScreen({ x: b.x, y: b.y }),
    t = E.toScreen({ x: b.x + b.w, y: b.y + b.h });
  const phone = E.size.w < 700;
  const frame = l.length === 1 && l[0].t === 'frame';
  let y = s.y - (frame ? 92 : 74);
  if (y < 8) y = Math.min(E.size.h - 60, t.y + 34);
  if (y < 8 || (s.y < 8 && t.y > E.size.h - 80)) y = 12;
  const x = Math.max(8, Math.min(E.size.w - w - 8, (s.x + t.x) / 2 - w / 2));
  const pos = phone ? { left: 8, right: 8, bottom: 8 } : { left: x, top: y };
  const ids = l.map((e) => e.id);
  const all = (...ts: El['t'][]) => l.every((e) => ts.includes(e.t));
  const v = <K extends keyof El>(k: K) =>
    l.every((e) => JSON.stringify(e[k]) === JSON.stringify(l[0][k])) ? l[0][k] : undefined;
  const P = (p: Partial<El> | ((e: El) => Partial<El>)) => E.patch(ids, p);
  const lock = l.every((e) => E.fixed(e));
  const B = (icon: any, label: string, f: () => void, on = false) => (
    <button
      className={'ib' + (on ? ' on' : '')}
      title={label}
      aria-label={label}
      aria-pressed={on || undefined}
      onClick={f}
    >
      {icon}
    </button>
  );
  const cur0 = l[0];
  const typing = l.map((e) => E.busy(e.id)).find(Boolean);
  const comment = B(<MessageSquarePlus size={18} />, L('Skomentuj', 'Comment') + ' (C)', () => E.commentOn(l[0]));
  const read =
    cur0.t === 'pdf' &&
    l.length === 1 &&
    B(<FileText size={18} />, L('Otwórz dokument', 'Open the document'), () => E.edit(cur0.id));
  if (E.editing && E.els.get(E.editing.id)?.t === 'doc') return null;
  if (!E.can('edit'))
    return (
      <div className="ctx" ref={ref} style={pos}>
        {E.can('comment') && read}
        {E.can('comment') && comment}
        {l.length === 1 && l[0].href && !E.covered(l[0]) && !E.masked(l[0]) && (
          <a
            className="ib"
            href={l[0].href}
            target="_blank"
            rel="noopener noreferrer"
            title={L('Otwórz link', 'Open link')}
            aria-label={L('Otwórz link', 'Open link')}
          >
            <Link2 size={18} />
          </a>
        )}
      </div>
    );
  if (typing) return null; // the tag on its corner already says who is editing it
  if (lock) {
    const owner = l.some((e) => e.lock === 'owner'),
      kept = l.some((e) => E.kept(e));
    return (
      <div className="ctx" ref={ref} style={pos}>
        {read}
        {kept ? (
          <span className="said">
            {owner ? <Lock size={15} /> : <EyeOff size={15} />}
            {owner
              ? L('Zablokował właściciel', 'Locked by the owner')
              : L('Zakryte, zmienia tylko prowadzący', 'Covered, changed only by who leads')}
          </span>
        ) : (
          B(
            <>
              <Lock size={17} /> {L('Odblokuj', 'Unlock')}
            </>,
            L('Odblokuj', 'Unlock'),
            () => P({ lock: undefined }),
          )
        )}
        {comment}
      </div>
    );
  }
  if (l.every((e) => e.hid))
    return (
      <div className="ctx" ref={ref} style={pos}>
        {E.leads() && (
          <button className="btn" onClick={() => E.reveal(ids)}>
            <Eye size={17} />
            {L('Odsłoń', 'Reveal')}
          </button>
        )}
        {B(<Trash2 size={18} />, L('Usuń', 'Delete'), () => E.remove())}
      </div>
    );
  const texty = all('sticky', 'shape', 'text');
  const cur = l[0];
  const size = Math.round(cur.fs || textBox(cur).fs);
  const bump = (k: number) => P((e) => ({ fs: Math.max(6, Math.min(400, Math.round((e.fs || textBox(e).fs) * k))) }));
  const step =
    l.length === 1 && cur.t === 'ask' && Math.max(ASK_MIN_W, cur.w) * E.cam.z < ASK_FITS ? askStep(E, cur) : null;
  const links = l.length === 1 && cur.t === 'line';
  const Cp = ({ which }: { which: 'a0' | 'a1' }) => (
    <div className="seg">
      {(['none', 'triangle', 'arrow', 'dot', 'diamond', 'bar'] as Cap[]).map((c) => (
        <button
          key={c}
          className={(v(which) ?? 'none') === c ? 'on' : ''}
          onClick={() => P({ [which]: c })}
          aria-label={c}
        >
          {({ none: '—', triangle: '▶', arrow: '›', dot: '●', diamond: '◆', bar: '|' } as any)[c]}
        </button>
      ))}
    </div>
  );
  return (
    <div className="ctx" ref={ref} style={pos} onPointerDown={(e) => e.stopPropagation()}>
      {read}
      {cur.t === 'pdf' && l.length === 1 && !cur.solo && (cur.pages ?? 1) > 1 && (
        <>
          {B(<ChevronLeft size={18} />, L('Poprzednia strona', 'Previous page'), () => E.flip(cur.id, -1))}
          <span className="said num">
            {E.pageOf(cur)}/{cur.pages}
          </span>
          {B(<ChevronRight size={18} />, L('Następna strona', 'Next page'), () => E.flip(cur.id, 1))}
        </>
      )}
      {all('image') &&
        l.every((e) => /\.gif$/.test(e.src ?? '')) &&
        B(
          v('still') ? <Play size={18} /> : <Pause size={18} />,
          v('still') ? L('Odtwarzaj', 'Play') : L('Zatrzymaj', 'Pause'),
          () => P({ still: v('still') ? undefined : true }),
        )}
      {frame &&
        !cur.skip &&
        B(<Presentation size={18} />, L('Prezentuj od tej ramki', 'Present from this frame'), () =>
          E.slide(E.slides().findIndex((f) => f.id === cur.id)),
        )}
      {step && (
        <button className="btn act" onClick={step.run}>
          {step.icon}
          {step.name}
        </button>
      )}
      {l.length === 1 &&
        !['draw', 'image', 'stamp', 'pdf'].includes(cur.t) &&
        (cur.t !== 'ask' || E.leads()) &&
        B(<Pencil size={17} />, L('Edytuj', 'Edit') + ' (Enter)', () => E.edit(cur.id))}
      {all('sticky') &&
        (l.every((e) => E.isWide(e))
          ? B(<Square size={17} />, L('Zmień na kwadrat', 'Make it square'), () => E.noteShape(ids, false))
          : B(<RectangleHorizontal size={18} />, L('Zmień na prostokąt', 'Make it wide'), () =>
              E.noteShape(ids, true),
            ))}
      {all('sticky') && (
        <Pop up={phone} label={L('Rozmiar karteczki', 'Note size')} button={<Scaling size={18} />}>
          {() => (
            <div className="seg">
              {(['s', 'm', 'l'] as const).map((k) => (
                <button
                  key={k}
                  className={l.every((e) => E.sizeOf(e) === k) ? 'on' : ''}
                  onClick={() => E.noteSize(ids, k)}
                  aria-label={L('Rozmiar ', 'Size ') + k.toUpperCase()}
                >
                  {k.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </Pop>
      )}
      {all('custom') &&
        l.length === 1 &&
        customOf(cur.ct)?.buttons?.map((q) => (
          <button
            key={q.id}
            className="btn quiet act"
            onClick={() => {
              P({ act: { id: q.id, at: Date.now(), by: E.me.name } });
              toast(L('Przekazano do integracji.', 'Passed on to the integration.'));
            }}
          >
            {say(q.label)}
          </button>
        ))}
      {all('card', 'custom') && l.length === 1 && cur.href && (
        <a
          className="ib"
          href={cur.href}
          target="_blank"
          rel="noopener noreferrer"
          title={cur.ext ? L('Otwórz: ', 'Open: ') + cur.ext.k : L('Otwórz odnośnik', 'Open link')}
          aria-label={cur.ext ? L('Otwórz: ', 'Open: ') + cur.ext.k : L('Otwórz odnośnik', 'Open link')}
        >
          <Link2 size={18} />
        </a>
      )}
      {all('doc') &&
        l.length === 1 &&
        B(<Maximize2 size={17} />, L('Pisz na dużym ekranie', 'Write on a big screen'), () => {
          E.edit(cur.id);
          if (E.editing) {
            E.docBig = true;
            E.emit('ui');
          }
        })}
      {all('sticky', 'shape', 'frame', 'card', 'table', 'text') && (
        <Pop
          up={phone}
          label={L('Kolor', 'Colour')}
          button={
            <span
              className="cdot"
              style={{
                background:
                  fillHex(v('color') as string, cur.t === 'sticky' ? 'yellow' : 'white') === 'none'
                    ? undefined
                    : seen(
                        fillHex(v('color') as string, cur.t === 'sticky' ? 'yellow' : 'white'),
                        cur.t === 'sticky' ? 'note' : 'paper',
                      ),
              }}
            />
          }
        >
          {() => (
            <Swatches
              note={cur.t === 'sticky'}
              of={FILLS}
              none={!all('sticky', 'frame', 'card', 'table')}
              value={v('color') as string}
              onPick={(color) => P({ color })}
            />
          )}
        </Pop>
      )}
      {all('shape') && (
        <>
          <Pop
            up={phone}
            label={L('Kształt', 'Shape')}
            button={<ShapeIcon kind={(v('kind') as any) ?? 'round'} size={22} />}
          >
            {(c) => (
              <div className="shapes">
                {SHAPES.map((k) => (
                  <button
                    key={k}
                    className={v('kind') === k ? 'on' : ''}
                    onClick={() => {
                      P({ kind: k });
                      c();
                    }}
                    aria-label={k}
                  >
                    <ShapeIcon kind={k} />
                  </button>
                ))}
              </div>
            )}
          </Pop>
        </>
      )}
      {all('shape', 'line', 'draw') && (
        <Pop
          up={phone}
          label={L('Linia', 'Line')}
          button={
            <span
              className="cdot ring"
              style={{
                borderColor:
                  inkHex(v('stroke') as string) === 'none' ? '#ccc' : seen(inkHex(v('stroke') as string), 'ink'),
              }}
            />
          }
        >
          {() => (
            <>
              <Swatches
                of={INKS}
                none={all('shape')}
                value={v('stroke') as string}
                onPick={(stroke) => P({ stroke })}
              />
              <div className="seg">
                {[1, 2, 4, 8].map((n) => (
                  <button key={n} className={v('sw') === n ? 'on' : ''} onClick={() => P({ sw: n })}>
                    {n}
                  </button>
                ))}
              </div>
              <div className="seg">
                {(
                  [
                    ['solid', '━━'],
                    ['dashed', '╍╍'],
                    ['dotted', '┈┈'],
                  ] as const
                ).map(([d, s2]) => (
                  <button
                    key={d}
                    className={(v('dash') ?? 'solid') === d ? 'on' : ''}
                    onClick={() => P({ dash: d })}
                    aria-label={d}
                  >
                    {s2}
                  </button>
                ))}
              </div>
              {all('line') && (
                <>
                  <div className="seg">
                    {(
                      [
                        ['elbow', L('Łamana', 'Elbow')],
                        ['curve', L('Krzywa', 'Curve')],
                        ['straight', L('Prosta', 'Straight')],
                      ] as const
                    ).map(([k, n]) => (
                      <button key={k} className={v('ls') === k ? 'on' : ''} onClick={() => P({ ls: k })}>
                        {n}
                      </button>
                    ))}
                  </div>
                  {l.some((e) => e.way) && (
                    <button className="mi" onClick={() => P({ way: undefined })}>
                      <Undo size={17} />
                      {L('Usuń zagięcia', 'Remove the bends')}
                    </button>
                  )}
                  <div className="mh">{L('Początek', 'Start')}</div>
                  <Cp which="a0" />
                  <div className="mh">{L('Koniec', 'End')}</div>
                  <Cp which="a1" />
                </>
              )}
            </>
          )}
        </Pop>
      )}
      {texty && (
        <>
          <Pop up={phone} label={L('Wygląd tekstu', 'Text style')} button={<ALargeSmall size={21} />}>
            {() => (
              <>
                <div className="seg">
                  <button onClick={() => bump(1 / 1.25)} aria-label={L('Mniejszy tekst', 'Smaller text')}>
                    A−
                  </button>
                  <output className="fs" aria-label={L('Rozmiar tekstu', 'Text size')}>
                    {size}
                  </output>
                  <button onClick={() => bump(1.25)} aria-label={L('Większy tekst', 'Larger text')}>
                    A+
                  </button>
                  {!all('text') && (
                    <button className={!v('fs') ? 'on' : ''} onClick={() => P({ fs: undefined })}>
                      {L('Dopasuj', 'Fit')}
                    </button>
                  )}
                </div>
                <div className="seg">
                  <button
                    className={(v('font') ?? 'sans') === 'sans' ? 'on' : ''}
                    onClick={() => P({ font: undefined })}
                  >
                    {L('Druk', 'Print')}
                  </button>
                  <button className={'hand' + (v('font') === 'hand' ? ' on' : '')} onClick={() => P({ font: 'hand' })}>
                    {L('Pismo', 'Hand')}
                  </button>
                  <button className={'mono' + (v('font') === 'mono' ? ' on' : '')} onClick={() => P({ font: 'mono' })}>
                    {L('Kod', 'Code')}
                  </button>
                </div>
                <div className="seg">
                  <button
                    className={v('bold') ? 'on' : ''}
                    onClick={() => P({ bold: v('bold') ? undefined : true })}
                    aria-label={L('Pogrubienie', 'Bold')}
                  >
                    <Bold size={16} />
                  </button>
                  <button
                    className={v('italic') ? 'on' : ''}
                    onClick={() => P({ italic: v('italic') ? undefined : true })}
                    aria-label={L('Kursywa', 'Italic')}
                  >
                    <Italic size={16} />
                  </button>
                  {(
                    [
                      ['left', AlignLeft, L('Tekst do lewej', 'Text to the left')],
                      ['center', AlignCenter, L('Tekst na środku', 'Text in the middle')],
                      ['right', AlignRight, L('Tekst do prawej', 'Text to the right')],
                    ] as const
                  ).map(([a, I, n]) => (
                    <button
                      key={a}
                      className={v('align') === a ? 'on' : ''}
                      onClick={() => P({ align: a })}
                      aria-label={n}
                    >
                      <I size={16} />
                    </button>
                  ))}
                </div>
                <Swatches of={INKS} value={v('tc') as string} onPick={(tc) => P({ tc })} />
              </>
            )}
          </Pop>
        </>
      )}
      {all('table') && l.length === 1 && (
        <Pop up={phone} label={L('Wiersze i kolumny', 'Rows and columns')} button={<Plus size={18} />}>
          {() => {
            const c = cur.cells ?? [['']];
            const n = Math.max(...c.map((r) => r.length));
            const here = E.editing?.id === cur.id && !!E.editing.cell;
            const I = (icon: any, name: string, m: 'row+' | 'row-' | 'col+' | 'col-' | 'fit') => (
              <button className="mi" onMouseDown={(q) => q.preventDefault()} onClick={() => E.tableEdit(cur.id, m)}>
                {icon}
                {name}
              </button>
            );
            return (
              <>
                {I(
                  <Rows3 size={17} />,
                  here ? L('Dodaj wiersz poniżej', 'Add row below') : L('Dodaj wiersz', 'Add row'),
                  'row+',
                )}
                {I(
                  <Columns3 size={17} />,
                  here ? L('Dodaj kolumnę obok', 'Add column beside') : L('Dodaj kolumnę', 'Add column'),
                  'col+',
                )}
                {c.length > 1 &&
                  I(
                    <Rows3 size={17} />,
                    here ? L('Usuń ten wiersz', 'Remove this row') : L('Usuń ostatni wiersz', 'Remove last row'),
                    'row-',
                  )}
                {n > 1 &&
                  I(
                    <Columns3 size={17} />,
                    here
                      ? L('Usuń tę kolumnę', 'Remove this column')
                      : L('Usuń ostatnią kolumnę', 'Remove last column'),
                    'col-',
                  )}
                {I(<Maximize2 size={17} />, L('Dopasuj do zawartości', 'Fit to contents'), 'fit')}
                <button className="mi" onClick={() => P({ head: cur.head === false })}>
                  {cur.head === false ? L('Włącz nagłówek', 'Use a header row') : L('Wyłącz nagłówek', 'No header row')}
                </button>
              </>
            );
          }}
        </Pop>
      )}
      {l.length > 1 && !all('line') && (
        <Pop up={phone} label={L('Ułóż', 'Arrange')} button={<Grid2x2 size={18} />}>
          {() => (
            <>
              <div className="seg">
                {(
                  [
                    ['l', AlignStartVertical, L('Do lewej', 'Align left')],
                    ['c', AlignCenterVertical, L('Do środka w poziomie', 'Align centre')],
                    ['r', AlignEndVertical, L('Do prawej', 'Align right')],
                    ['t', AlignStartHorizontal, L('Do góry', 'Align top')],
                    ['m', AlignCenterHorizontal, L('Do środka w pionie', 'Align middle')],
                    ['b', AlignEndHorizontal, L('Do dołu', 'Align bottom')],
                  ] as const
                ).map(([k, I, n]) => (
                  <button key={k} onClick={() => E.alignTo(k)} title={n} aria-label={n}>
                    <I size={17} />
                  </button>
                ))}
              </div>
              {(
                [
                  ['az', ArrowDownAZ, L('Alfabetycznie i 1, 2, 3…', 'By name and 1, 2, 3…')],
                  ['grid', Grid2x2, L('W siatkę', 'As a grid')],
                  ['row', Columns3, L('W rząd', 'In a row')],
                  ['col', Rows3, L('W kolumnę', 'In a column')],
                  ['dh', AlignHorizontalSpaceAround, L('Równe odstępy w poziomie', 'Even horizontal gaps')],
                  ['dv', AlignVerticalSpaceAround, L('Równe odstępy w pionie', 'Even vertical gaps')],
                ] as const
              ).map(([k, I, n]) => (
                <button key={k} className="mi" onClick={() => E.alignTo(k)}>
                  <I size={17} />
                  {n}
                </button>
              ))}
            </>
          )}
        </Pop>
      )}
      {l.length > 1 &&
        (v('g')
          ? B(<Ungroup size={18} />, L('Rozgrupuj', 'Ungroup'), () => E.ungroup())
          : B(<Group size={18} />, L('Zgrupuj', 'Group') + ' (Ctrl+G)', () => E.group()))}
      {comment}
      {!phone && (
        <>
          {B(<Copy size={18} />, L('Powiel', 'Duplicate') + ' (Ctrl+D)', () => E.duplicate())}
          {B(<ClipboardCopy size={18} />, L('Kopiuj', 'Copy') + ' (Ctrl+C)', () => copyFromMenu(E))}
          {B(<Lock size={18} />, L('Zablokuj', 'Lock'), () => P({ lock: true }))}
          {E.leads() &&
            B(
              <EyeOff size={18} />,
              frame ? L('Zakryj ramkę', 'Cover the frame') : L('Zakryj treść', 'Cover the content'),
              () => {
                E.hide(ids);
                E.select([]);
              },
            )}
        </>
      )}
      {B(<Trash2 size={18} />, L('Usuń', 'Delete') + ' (Del)', () => E.remove())}
      <Pop up={phone} label={L('Więcej', 'More')} button={<MoreHorizontal size={18} />}>
        {(c) => {
          const I = (icon: any, n: string, f: () => void) => (
            <button
              className="mi"
              onClick={() => {
                c();
                f();
              }}
            >
              {icon}
              {n}
            </button>
          );
          return (
            <>
              {I(<Copy size={17} />, L('Powiel', 'Duplicate') + ' (Ctrl+D)', () => E.duplicate())}
              {I(<ClipboardCopy size={17} />, L('Kopiuj', 'Copy') + ' (Ctrl+C)', () => copyFromMenu(E))}
              {I(<Scissors size={17} />, L('Wytnij', 'Cut') + ' (Ctrl+X)', () => copyFromMenu(E, true))}
              {l.length > 1 &&
                !E.meta.vote?.on &&
                E.leads() &&
                I(<Vote size={17} />, L('Głosuj na zaznaczone…', 'Vote on the selected…'), vote)}
              {I(<BringToFront size={17} />, L('Na wierzch', 'Bring to front') + ' ( ] )', () => E.setZ(true))}
              {I(<SendToBack size={17} />, L('Pod spód', 'Send to back') + ' ( [ )', () => E.setZ(false))}
              {E.leads() &&
                I(
                  <EyeOff size={17} />,
                  frame ? L('Zakryj ramkę', 'Cover the frame') : L('Zakryj treść', 'Cover the content'),
                  () => {
                    E.hide(ids);
                    E.select([]);
                  },
                )}
              {I(<Lock size={17} />, L('Zablokuj', 'Lock'), () => P({ lock: true }))}
              {E.role === 'owner' &&
                I(<Lock size={17} />, L('Zablokuj, odblokują tylko prowadzący', 'Lock, only hosts can unlock'), () =>
                  P({ lock: 'owner' }),
                )}
              {frame &&
                I(<Lock size={17} />, L('Zablokuj z zawartością', 'Lock with contents'), () =>
                  E.patch(
                    E.withKids([cur.id]).map((e) => e.id),
                    { lock: true },
                  ),
                )}
              {l.length === 1 &&
                I(
                  <Link2 size={17} />,
                  cur.href ? L('Zmień odnośnik…', 'Change link…') : L('Dodaj odnośnik…', 'Add a link…'),
                  async () => {
                    const u = await askRaw(L('Adres odnośnika', 'Link address'), cur.href ?? 'https://', {
                      text: L('Zostaw puste, żeby usunąć odnośnik.', 'Leave it empty to remove the link.'),
                      ok: L('Zapisz', 'Save'),
                      mode: 'url',
                    });
                    if (u === null) return;
                    if (!u.trim() || u.trim() === 'https://') return P({ href: undefined });
                    if (!/^https?:\/\//i.test(u))
                      return toast(L('Odnośnik musi zaczynać się od https://', 'The link has to start with https://'));
                    P({ href: u.trim() });
                  },
                )}
              {l.length === 1 && cur.href && (
                <a className="mi" href={cur.href} target="_blank" rel="noopener noreferrer">
                  <Link2 size={17} />
                  {L('Otwórz odnośnik', 'Open link')}
                </a>
              )}
              {frame && (
                <>
                  <div className="mh">{L('Rozmiar', 'Size')}</div>
                  <div className="mrow">
                    {Object.entries(FRAME_SIZES).map(([k, [w, h]]) => (
                      <button
                        key={k}
                        onClick={() => {
                          c();
                          P({ w, h });
                        }}
                      >
                        {k === 'phone' ? L('Telefon', 'Phone') : k}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {frame &&
                I(<LockOpen size={17} />, L('Zaznacz zawartość', 'Select contents'), () =>
                  E.select(
                    E.withKids([cur.id])
                      .map((e) => e.id)
                      .filter((i) => i !== cur.id),
                  ),
                )}
              {cur.by && l.length === 1 && (
                <div className="mh">
                  {L('Autor: ', 'By: ')}
                  {cur.by}
                </div>
              )}
            </>
          );
        }}
      </Pop>
    </div>
  );
}
export { ask };
