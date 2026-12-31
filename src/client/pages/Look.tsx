// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type CSSProperties, useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { asHex, CLASSIC, fromHsl, look, type LookId, onLook, type Own, setLook, toHsl } from '../look';
import { L } from '../i18n';
import { Page } from '../ui';

const NAMES: [keyof Own, string, string][] = [
  ['mat', L('Pasek narzędzi', 'Toolbar'), L('także góra strony z tablicami', 'also the top of the page with boards')],
  ['card', L('Tło', 'Background'), L('panele, okna i menu', 'panels, windows and menus')],
  ['fill', L('Przyciski', 'Buttons'), L('także linki i zaznaczenia', 'also links and selections')],
  ['ai', 'AI', L('przyciski i praca asystenta', 'buttons and work of the assistant')],
];
/** Three sliders and a field for the code of a colour. The page has its own picker, because the one of the system looks different everywhere. */
function Pick({ value, set }: { value: string; set: (c: string) => void }) {
  // The sliders keep their own numbers: grey has no hue, so reading it back from the colour would throw the slider to zero.
  const [v, setV] = useState(() => toHsl(value));
  const [code, setCode] = useState(value);
  useEffect(() => {
    if (fromHsl(...v) !== value) setV(toHsl(value));
    if (asHex(code) !== value) setCode(value);
  }, [value]);
  const slide = (i: number, n: number) => {
    const w = [...v] as [number, number, number];
    w[i] = n;
    setV(w);
    set(fromHsl(...w));
  };
  const [h, s, l] = v;
  const S: [string, number, string][] = [
    [L('Barwa', 'Hue'), 360, [0, 60, 120, 180, 240, 300, 360].map((x) => `hsl(${x} 85% 50%)`).join()],
    [L('Nasycenie', 'Saturation'), 100, `hsl(${h} 0% ${l}%), hsl(${h} 100% ${l}%)`],
    [L('Jasność', 'Lightness'), 100, `#000, hsl(${h} ${s}% 50%), #fff`],
  ];
  return (
    <div className="pals">
      {S.map(([n, max, bg], i) => (
        <label key={n}>
          {n}
          <input
            type="range"
            min={0}
            max={max}
            value={v[i]}
            style={{ background: `linear-gradient(to right, ${bg})` }}
            onChange={(e) => slide(i, +e.target.value)}
          />
        </label>
      ))}
      <label>
        {L('Kod koloru', 'Colour code')}
        <input
          value={code}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => {
            setCode(e.target.value);
            const c = asHex(e.target.value);
            if (c && e.target.value.replace('#', '').length === 6) set(c);
          }}
          onBlur={() => {
            const c = asHex(code);
            if (c) set(c);
            setCode(c ?? value);
          }}
        />
      </label>
    </div>
  );
}
const Small = ({ bar, bg, a, b }: { bar: string; bg: string; a: string; b: string }) => (
  <span className="lookp" style={{ background: bg } as CSSProperties} aria-hidden="true">
    <span style={{ background: bar }} />
    <span>
      <i style={{ background: a }} />
      <i style={{ background: b }} />
    </span>
  </span>
);

export function LookTab() {
  const [, again] = useState(0);
  useEffect(() => onLook(() => again((n) => n + 1)), []);
  const { id, own } = look();
  const [open, setOpen] = useState<keyof Own | null>(null);
  const o = own;
  const opts: [LookId, string, Own][] = [
    ['classic', L('Klasyczny', 'Classic'), CLASSIC],
    ['dark', L('Ciemny', 'Dark'), { mat: '#0f2f27', card: '#1c2623', fill: '#0f766e', ai: '#c24f05' }],
    ['own', L('Własne kolory', 'Your colours'), own],
  ];
  return (
    <Page
      title={L('Wygląd', 'Look')}
      lead={L(
        'Zmienia się tylko w tej przeglądarce. Inni widzą tablicę po swojemu.',
        'It changes only in this browser. Others see the board their own way.',
      )}
    >
      <div className="looks" role="radiogroup" aria-label={L('Wygląd', 'Look')}>
        {opts.map(([k, n, c]) => (
          <button
            key={k}
            role="radio"
            aria-checked={id === k}
            className={id === k ? 'on' : ''}
            onClick={() => setLook({ id: k, own })}
          >
            <Small bar={c.mat} bg={c.card} a={k === 'own' ? c.fill : '#ffdc2e'} b={c.ai} />
            {n}
          </button>
        ))}
      </div>
      {id === 'own' && (
        <>
          <div className="pal">
            {NAMES.map(([k, n, d]) => (
              <div key={k}>
                <button className="palr" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>
                  <span className="cdot" style={{ background: o[k] }} />
                  <span>
                    {n}
                    <small>{d}</small>
                  </span>
                  <code>{o[k]}</code>
                  <ChevronDown size={16} />
                </button>
                {open === k && (
                  <Pick value={o[k]} set={(c) => setLook({ id: 'own', own: { ...look().own, [k]: c } })} />
                )}
              </div>
            ))}
          </div>
          <p className="hint">
            {L(
              'Kolor napisów dobiera się sam, żeby zawsze dało się je przeczytać.',
              'The colour of the text adjusts by itself, so it can always be read.',
            )}
          </p>
          <button className="btn quiet" onClick={() => setLook({ id: 'own', own: { ...CLASSIC } })}>
            {L('Przywróć kolory klasyczne', 'Back to the classic colours')}
          </button>
        </>
      )}
      <p className="hint">
        {L(
          'Na ciemnym tle ciemnieje też tablica, a czarne linie i napisy robią się jasne. Pliki do druku i eksport zostają jasne.',
          'On a dark background the board gets dark too, and black lines and text turn light. Prints and exports stay light.',
        )}
      </p>
    </Page>
  );
}
