// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import {
  ArrowUpRight,
  Blocks,
  ChartNoAxesColumn,
  CircleHelp,
  Cloud,
  ListChecks,
  ChevronsLeft,
  ChevronsRight,
  Eraser,
  FileText,
  Frame,
  Move,
  Highlighter,
  IdCard,
  LayoutTemplate,
  Link2,
  MousePointer2,
  Paperclip,
  Pencil,
  Plus,
  Settings as Gear,
  Shapes,
  Spline,
  Sticker,
  StickyNote,
  Table,
  Type,
  Workflow,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Engine, Tool } from './engine';
import type { Dlg } from './Board';
import { FILLS, INKS, SHAPES, type AskKind, type ShapeKind } from '../../shared/types';
import { prims } from '../../shared/draw';
import { shade, vivid } from '../../shared/night';
import { customList, customOf } from '../../shared/custom';
import { CustomPick } from './Custom';
import { L } from '../i18n';
import { Pop, ask, toast, useBoard, useNight } from '../ui';

export const NAMES: Record<string, [string, string]> = {
  yellow: ['żółty', 'yellow'],
  orange: ['pomarańczowy', 'orange'],
  coral: ['koralowy', 'coral'],
  pink: ['różowy', 'pink'],
  violet: ['fioletowy', 'violet'],
  blue: ['niebieski', 'blue'],
  teal: ['morski', 'teal'],
  green: ['zielony', 'green'],
  lime: ['limonkowy', 'lime'],
  gray: ['szary', 'gray'],
  white: ['biały', 'white'],
  ink: ['atramentowy', 'ink'],
  red: ['czerwony', 'red'],
  none: ['brak', 'none'],
};
/** `note`: colours of sticky notes, which stay colourful by night. The others are shown as they will look on the board. */
export function Swatches({
  of,
  value,
  onPick,
  none,
  note,
}: {
  note?: boolean;
  of: Record<string, string>;
  value?: string;
  onPick: (c: string) => void;
  none?: boolean;
}) {
  const dark = useNight();
  const l = [...Object.keys(of), ...(none ? ['none'] : [])];
  return (
    <div className="sw">
      {l.map((k) => (
        <button
          key={k}
          className={(value === k ? 'on ' : '') + (k === 'none' ? 'no' : '')}
          style={
            k === 'none'
              ? undefined
              : { background: dark && !(note && vivid(of[k])) ? shade(of[k], undefined, of === INKS) : of[k] }
          }
          title={L(...(NAMES[k] ?? [k, k]))}
          aria-label={L(...(NAMES[k] ?? [k, k]))}
          aria-pressed={value === k}
          onClick={() => onPick(k)}
        />
      ))}
    </div>
  );
}
export function ShapeIcon({ kind, size = 24 }: { kind: ShapeKind; size?: number }) {
  const p = prims(
    {
      id: '',
      t: 'shape',
      kind,
      x: 0,
      y: 0,
      w: 30,
      h: kind === 'diamond' || kind === 'star' ? 26 : 22,
      z: 0,
      sw: 2,
      stroke: 'ink',
      color: 'none',
    },
    () => undefined,
  );
  return (
    <svg width={size} height={size} viewBox="-2 -5 34 34">
      {p.map((q, i) => q.k === 'p' && <path key={i} d={q.d} fill="none" stroke="currentColor" strokeWidth={2.2} />)}
    </svg>
  );
}

/** The three kinds of a question, with the same pictures in the left bar and in the window where a question is written. */
export const ASK_KINDS = (): [AskKind, ReactNode, string][] => [
  ['choice', <ListChecks size={19} />, L('Wybór', 'Choice')],
  ['words', <Cloud size={19} />, L('Słowa', 'Words')],
  ['scale', <ChartNoAxesColumn size={19} />, L('Skala', 'Scale')],
];
/** Kinds of tools that share one button. The button remembers which of them was used last. */
const PENS: Tool[] = ['pen', 'marker', 'eraser'],
  INSERTS: Tool[] = ['table', 'doc', 'card', 'ask', 'stamp', 'custom'];
export function Rail({
  E,
  setDlg,
  wide,
  setWide,
}: {
  E: Engine;
  setDlg: (d: Dlg) => void;
  wide: boolean;
  setWide: (b: boolean) => void;
}) {
  useBoard(E, 'ui');
  const dark = useNight();
  const file = useRef<HTMLInputElement>(null),
    nav = useRef<HTMLElement>(null),
    box = useRef<HTMLDivElement>(null);
  const edit = E.can('edit');
  const o = E.opt;
  const [ins, setIns] = useState(false);
  const pen = useRef<Tool>('pen');
  if (PENS.includes(E.tool)) pen.current = E.tool;
  const A = (icon: ReactNode, label: string, run: () => void, key = '', on?: boolean) => (
    <button
      className={'rt' + (on ? ' on' : '')}
      onClick={run}
      title={label + (key ? ` (${key})` : '')}
      aria-label={label}
      aria-pressed={on}
    >
      {icon}
      {wide && <span>{label}</span>}
    </button>
  );
  const T = (t: Tool, icon: ReactNode, label: string, key?: string) =>
    A(icon, label, () => E.setTool(t), key, E.tool === t && !ins);
  const line = (loose: boolean) => {
    E.opt.loose = loose;
    E.setTool('line');
  };
  const set = (p: Partial<Engine['opt']>, t?: Tool) => {
    Object.assign(E.opt, p);
    if (t) E.setTool(t);
    else E.emit('ui');
  };
  const penIcon = (t: Tool, size = 20) =>
      t === 'marker' ? <Highlighter size={size} /> : t === 'eraser' ? <Eraser size={size} /> : <Pencil size={size} />,
    penName = (t: Tool) =>
      t === 'marker' ? L('Zakreślacz', 'Highlighter') : t === 'eraser' ? L('Gumka', 'Eraser') : L('Pisak', 'Pen');
  const addLink = async () => {
    const u = await ask(L('Adres strony albo filmu', 'Address of a page or a film'), 'https://', {
      text: L(
        'Strona pojawi się jako karta z podglądem. Film z YouTube można oglądać na tablicy. Adres możesz też po prostu wkleić na tablicę.',
        'The page appears as a card with a preview. A film from YouTube plays on the board. You can also just paste the address onto the board.',
      ),
      ok: L('Dodaj', 'Add'),
      mode: 'url',
    });
    if (u && !E.addLink(u)) toast(L('To nie wygląda na adres strony.', 'This does not look like a web address.'));
  };
  const plugged = () => {
    if (!customOf(E.opt.custom)) E.opt.custom = customList()[0].id;
    E.setTool('custom');
  };
  // the small window opens next to the button it belongs to
  useLayoutEffect(() => {
    const b = box.current,
      n = nav.current;
    if (!b || !n) return;
    const r = (n.querySelector('.rt.on') ?? n).getBoundingClientRect();
    b.style.setProperty('--at', Math.max(58, Math.min(r.top - 6, innerHeight - b.offsetHeight - 10)) + 'px');
  });
  useEffect(() => {
    if (!ins) return;
    const f = (e: Event) => {
      if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.rt.plus')) setIns(false);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIns(false);
      }
    };
    document.addEventListener('pointerdown', f, true);
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('pointerdown', f, true);
      document.removeEventListener('keydown', k, true);
    };
  }, [ins]);
  const kinds: [Tool | null, ReactNode, string, () => void, string?][] = [
    [null, <LayoutTemplate size={20} />, L('Szablon', 'Template'), () => setDlg('templates')],
    ['table', <Table size={20} />, L('Tabela', 'Table'), () => E.setTool('table')],
    ['doc', <FileText size={20} />, L('Dokument', 'Document'), () => E.setTool('doc'), 'D'],
    ['card', <IdCard size={20} />, L('Karta zadania', 'Task card'), () => E.setTool('card'), 'K'],
    ...(E.leads()
      ? [
          ['ask', <CircleHelp size={20} />, L('Pytanie', 'Question'), () => E.setTool('ask')] as [
            Tool,
            ReactNode,
            string,
            () => void,
          ],
        ]
      : []),
    [null, <Paperclip size={20} />, L('Obraz, GIF lub PDF', 'Image, GIF or PDF'), () => file.current?.click()],
    [null, <Link2 size={20} />, L('Odnośnik lub film', 'Link or film'), addLink],
    ['stamp', <Sticker size={20} />, L('Naklejka', 'Sticker'), () => E.setTool('stamp')],
    [
      null,
      <Workflow size={20} />,
      L('Diagram lub lista z tekstu', 'Diagram or list from text'),
      () => setDlg('mermaid'),
    ],
    ...(customList().length
      ? [
          ['custom', <Blocks size={20} />, L('Element z wtyczki', 'Element from a plugin'), plugged] as [
            Tool,
            ReactNode,
            string,
            () => void,
          ],
        ]
      : []),
  ];
  const now = !ins && INSERTS.includes(E.tool) ? kinds.find((k) => k[0] === E.tool) : undefined;
  return (
    <>
      <nav className="rail" ref={nav} aria-label={L('Narzędzia', 'Tools')}>
        {T('select', <MousePointer2 size={21} />, L('Zaznacz', 'Select'), 'V')}
        {T('hand', <Move size={21} />, L('Przesuwaj', 'Pan'), 'H')}
        {edit && (
          <>
            <i />
            {T(
              'sticky',
              <StickyNote
                size={22}
                fill={dark && !vivid(o.color) ? shade(FILLS[o.color] ?? FILLS.yellow) : FILLS[o.color]}
                color="#17463A"
                className="note"
              />,
              L('Karteczka', 'Sticky note'),
              'N',
            )}
            {T('text', <Type size={21} />, L('Tekst', 'Text'), 'T')}
            {T('shape', <Shapes size={21} />, L('Kształt', 'Shape'), 'S')}
            {A(
              o.loose ? <Spline size={21} /> : <ArrowUpRight size={21} />,
              L('Łącznik i linia', 'Connector and line'),
              () => line(!!o.loose),
              'L',
              E.tool === 'line' && !ins,
            )}
            {A(
              penIcon(pen.current),
              L('Pisak i gumka', 'Pen and eraser'),
              () => E.setTool(pen.current),
              'P',
              PENS.includes(E.tool) && !ins,
            )}
            {T('frame', <Frame size={21} />, L('Ramka', 'Frame'), 'F')}
          </>
        )}
        {edit && (
          <>
            <i />
            <button
              className={'rt plus' + (ins || now ? ' on' : '')}
              title={L('Wstaw', 'Insert')}
              aria-label={L('Wstaw', 'Insert')}
              aria-expanded={ins}
              onClick={() => {
                if (!ins) E.select([]);
                setIns(!ins);
              }}
            >
              {now ? now[1] : <Plus size={22} />}
              {wide && <span>{now ? now[2] : L('Wstaw', 'Insert')}</span>}
            </button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.pdf"
              multiple
              hidden
              onChange={(e) => {
                E.files([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
          </>
        )}
        <div className="foot">
          {!E.me.guest && A(<Gear size={20} />, L('Ustawienia', 'Settings'), () => setDlg('settings'))}
          <span className="hide-s">
            {A(
              wide ? <ChevronsLeft size={20} /> : <ChevronsRight size={20} />,
              wide ? L('Zwiń pasek', 'Hide names') : L('Pokaż nazwy', 'Show names'),
              () => setWide(!wide),
            )}
          </span>
        </div>
      </nav>
      {edit && ins && (
        <div className="opts ins" ref={box} role="region" aria-label={L('Wstaw', 'Insert')}>
          {kinds.map(([t, icon, name, run, key]) => (
            <button
              key={name}
              className={'mi' + (t && E.tool === t ? ' on' : '')}
              onClick={() => {
                setIns(false);
                run();
              }}
            >
              {icon}
              <span>{name}</span>
              {key && <kbd aria-hidden="true">{key}</kbd>}
            </button>
          ))}
        </div>
      )}
      {edit &&
        !ins &&
        ['sticky', 'shape', 'line', 'pen', 'marker', 'eraser', 'stamp', 'frame', 'custom', 'ask'].includes(E.tool) && (
          <div className="opts" ref={box} role="region" aria-label={L('Opcje narzędzia', 'Tool options')}>
            {PENS.includes(E.tool) && (
              <div className="seg icons">
                {PENS.map((t, i) => (
                  <button
                    key={t}
                    className={E.tool === t ? 'on' : ''}
                    aria-pressed={E.tool === t}
                    title={`${penName(t)} (${'PME'[i]})`}
                    aria-label={penName(t)}
                    onClick={() => E.setTool(t)}
                  >
                    {penIcon(t, 19)}
                    <small>{penName(t)}</small>
                  </button>
                ))}
              </div>
            )}
            {E.tool === 'line' && (
              <div className="seg icons">
                <button
                  className={!o.loose ? 'on' : ''}
                  aria-pressed={!o.loose}
                  title={L('Łącznik', 'Connector') + ' (L)'}
                  aria-label={L('Łącznik', 'Connector')}
                  onClick={() => line(false)}
                >
                  <ArrowUpRight size={19} />
                  <small>{L('Łącznik', 'Connector')}</small>
                </button>
                <button
                  className={o.loose ? 'on' : ''}
                  aria-pressed={!!o.loose}
                  title={L('Linia lub krzywa', 'Line or curve') + ' (R)'}
                  aria-label={L('Linia lub krzywa', 'Line or curve')}
                  onClick={() => line(true)}
                >
                  <Spline size={19} />
                  <small>{L('Linia', 'Line')}</small>
                </button>
              </div>
            )}
            {E.tool === 'ask' && (
              <>
                <div className="seg icons">
                  {ASK_KINDS().map(([k, icon, name]) => (
                    <button
                      key={k}
                      className={o.ask === k ? 'on' : ''}
                      aria-pressed={o.ask === k}
                      onClick={() => set({ ask: k })}
                    >
                      {icon}
                      <small>{name}</small>
                    </button>
                  ))}
                </div>
                <small>
                  {o.ask === 'choice'
                    ? L('Każda osoba wybiera jedną odpowiedź.', 'Each person picks one option.')
                    : o.ask === 'words'
                      ? L('Każda osoba wpisuje do trzech słów.', 'Each person writes up to three words.')
                      : L('Każda osoba wybiera liczbę od 1 do 5.', 'Each person picks a number from 1 to 5.')}{' '}
                  {L('Kliknij miejsce na tablicy.', 'Click a place on the board.')}
                </small>
              </>
            )}
            {E.tool === 'custom' && (
              <>
                <CustomPick E={E} set={(custom) => set({ custom })} />
                <small>
                  {L(
                    'Wybierz element i kliknij miejsce na tablicy.',
                    'Pick an element, then click a place on the board.',
                  )}
                </small>
              </>
            )}
            {E.tool === 'sticky' && (
              <>
                <Swatches note of={FILLS} value={o.color} onPick={(color) => set({ color })} />
                <div className="seg">
                  <button className={o.font !== 'hand' ? 'on' : ''} onClick={() => set({ font: 'sans' })}>
                    {L('Druk', 'Print')}
                  </button>
                  <button className={o.font === 'hand' ? 'on hand' : 'hand'} onClick={() => set({ font: 'hand' })}>
                    {L('Pismo', 'Hand')}
                  </button>
                </div>
                <div className="seg">
                  <button className={!o.wide ? 'on' : ''} aria-pressed={!o.wide} onClick={() => set({ wide: false })}>
                    {L('Kwadrat', 'Square')}
                  </button>
                  <button className={o.wide ? 'on' : ''} aria-pressed={!!o.wide} onClick={() => set({ wide: true })}>
                    {L('Prostokąt', 'Wide')}
                  </button>
                </div>
                <div className="seg">
                  {(['s', 'm', 'l'] as const).map((k) => (
                    <button
                      key={k}
                      className={o.size === k ? 'on' : ''}
                      aria-pressed={o.size === k}
                      onClick={() => set({ size: k })}
                    >
                      {k.toUpperCase()}
                    </button>
                  ))}
                </div>
              </>
            )}
            {E.tool === 'shape' && (
              <div className="shapes">
                {SHAPES.map((k) => (
                  <button key={k} className={o.kind === k ? 'on' : ''} onClick={() => set({ kind: k })} aria-label={k}>
                    <ShapeIcon kind={k} />
                  </button>
                ))}
              </div>
            )}
            {E.tool === 'frame' && (
              <div className="seg wrap">
                {(
                  [
                    ['free', L('Dowolna', 'Free')],
                    ['16:9', '16:9'],
                    ['4:3', '4:3'],
                    ['A4', 'A4'],
                    ['phone', L('Telefon', 'Phone')],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} className={o.fr === k ? 'on' : ''} onClick={() => set({ fr: k })}>
                    {l}
                  </button>
                ))}
              </div>
            )}
            {E.tool === 'line' && o.loose && (
              <>
                <div className="seg">
                  {(
                    [
                      ['curve', L('Krzywa', 'Curve')],
                      ['straight', L('Prosta', 'Straight')],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      className={(o.ls === 'straight' ? 'straight' : 'curve') === k ? 'on' : ''}
                      onClick={() => set({ ls: k })}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <Swatches of={INKS} value={o.stroke} onPick={(stroke) => set({ stroke })} />
                <div className="seg">
                  {[2, 4, 8].map((w) => (
                    <button
                      key={w}
                      className={o.sw === w ? 'on' : ''}
                      onClick={() => set({ sw: w })}
                      aria-label={`${w} px`}
                    >
                      <span className="dot" style={{ width: w + 2, height: w + 2 }} />
                    </button>
                  ))}
                </div>
                <small>
                  {L(
                    'Przeciągnij po tablicy. Potem złap kropkę na linii i pociągnij, żeby ją wygiąć.',
                    'Drag on the board. Then pull a dot on the line to bend it.',
                  )}
                </small>
              </>
            )}
            {E.tool === 'line' && !o.loose && (
              <div className="seg">
                {(
                  [
                    ['elbow', L('Łamana', 'Elbow')],
                    ['curve', L('Krzywa', 'Curve')],
                    ['straight', L('Prosta', 'Straight')],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} className={o.ls === k ? 'on' : ''} onClick={() => set({ ls: k })}>
                    {l}
                  </button>
                ))}
              </div>
            )}
            {(E.tool === 'pen' || E.tool === 'marker') && (
              <>
                <Swatches
                  of={INKS}
                  value={E.tool === 'pen' ? o.stroke : o.hl}
                  onPick={(c) => set(E.tool === 'pen' ? { stroke: c } : { hl: c })}
                />
                <div className="seg">
                  {[2, 4, 8].map((w) => (
                    <button
                      key={w}
                      className={o.sw === w ? 'on' : ''}
                      onClick={() => set({ sw: w })}
                      aria-label={`${w} px`}
                    >
                      <span className="dot" style={{ width: w + 2, height: w + 2 }} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {E.tool === 'stamp' && (
              <div className="stamps">
                {[
                  '👍',
                  '👎',
                  '❤️',
                  '🎉',
                  '🔥',
                  '✅',
                  '❌',
                  '⚠️',
                  '❓',
                  '💡',
                  '⭐',
                  '🚀',
                  '👀',
                  '🙏',
                  '😀',
                  '😕',
                  '🧊',
                  '🐢',
                ].map((s) => (
                  <button key={s} className={o.stamp === s ? 'on' : ''} onClick={() => set({ stamp: s })}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
    </>
  );
}
export { Pop };
