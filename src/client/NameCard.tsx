// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Scan } from 'lucide-react';
import { api } from './api';
import { L } from './i18n';
import { Dialog, toast, useNight } from './ui';

type B = { x: number; y: number; w: number; h: number };
type Kind = 'auto' | 'all' | 'own';
/** The name of a board and its picture in the list, in one window. What is seen here is what the list will show. */
export function NameCard({
  id,
  title,
  view,
  onClose,
  onSaved,
}: {
  id: string;
  title: string;
  /** what is on the screen, when the board is open */ view?: () => B;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const night = useNight();
  const [t, setT] = useState(title);
  const [kind, setKind] = useState<Kind>('auto');
  const [box, setBox] = useState<B | null>(null);
  const [img, setImg] = useState<{ url: string; box: B } | null>(null);
  const [none, setNone] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const inp = useRef<HTMLInputElement>(null),
    pane = useRef<HTMLDivElement>(null),
    turn = useRef(0),
    later = useRef(0),
    drag = useRef<{ x: number; y: number; box: B } | null>(null),
    last = useRef('');
  const load = async (what: string) => {
    const n = ++turn.current;
    try {
      const r = await fetch(`/api/boards/${id}/face?what=${what}${night ? '&night=1' : ''}`);
      if (n !== turn.current) return;
      if (!r.ok) throw 0;
      if (r.status === 204) return setNone(true);
      const url = URL.createObjectURL(await r.blob());
      if (n !== turn.current) return URL.revokeObjectURL(url);
      const [x, y, w, h] = r.headers.get('X-HandyBoard-Box')!.split(',').map(Number);
      if (last.current) URL.revokeObjectURL(last.current);
      last.current = url;
      setImg({ url, box: { x, y, w, h } });
      if (what === 'now') setKind(r.headers.get('X-HandyBoard-Face') as Kind);
      setBox({ x, y, w, h });
    } catch {
      if (n === turn.current) toast(L('Nie udało się pokazać miniatury.', 'The picture could not be shown.'));
    }
  };
  useEffect(() => {
    inp.current?.focus();
    inp.current?.select();
    load('now');
    return () => {
      turn.current++;
      clearTimeout(later.current);
      if (last.current) URL.revokeObjectURL(last.current);
    };
  }, []);
  /** Moves the part that is shown at once, and asks for a sharp picture when the hand rests. */
  const cut = (b: B) => {
    const w = Math.round(Math.max(200, Math.min(200000, b.w))),
      h = w / 1.6;
    const q = { x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w, h };
    turn.current++;
    setKind('own');
    setTouched(true);
    setBox(q);
    clearTimeout(later.current);
    later.current = window.setTimeout(() => load(`${q.x},${q.y},${q.w}`), 160);
  };
  const zoom = (k: number) => {
    if (box)
      cut({ x: box.x + (box.w - box.w * k) / 2, y: box.y + (box.h - box.h * k) / 2, w: box.w * k, h: box.h * k });
  };
  const pick = (k: Kind) => {
    clearTimeout(later.current);
    setTouched(true);
    if (k === 'own') {
      if (box) cut(box);
      return;
    }
    setKind(k);
    load(k);
  };
  const save = async () => {
    const name = t.trim();
    if (!name || saving) return;
    setSaving(true);
    const body: any = {};
    if (name !== title) body.title = name;
    if (touched && !none) body.face = kind === 'auto' ? null : kind === 'all' ? 'all' : box;
    try {
      if (Object.keys(body).length) {
        await api('/boards/' + id, { method: 'PATCH', body });
        onSaved?.();
      }
      onClose();
    } catch (e) {
      setSaving(false);
      toast((e as Error).message);
    }
  };
  const seg = (k: Kind, s: string) => (
    <button type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => pick(k)}>
      {s}
    </button>
  );
  const say = {
    auto: L(
      'Od lewego górnego rogu tablicy, zawsze w podobnej skali.',
      'From the top left corner of the board, always at a similar scale.',
    ),
    all: L(
      'Cała tablica. Na dużej wszystko będzie bardzo małe.',
      'The whole board. On a large one everything will be very small.',
    ),
    own: L(
      'Przeciągnij obraz i przybliż go tak, jak ma wyglądać na liście.',
      'Drag the picture and bring it closer until it looks the way you want it in the list.',
    ),
  }[kind];
  const place =
    img && box
      ? {
          transform: `translate(${((img.box.x - box.x) / box.w) * 100}%, ${((img.box.y - box.y) / box.h) * 100}%) scale(${img.box.w / box.w})`,
        }
      : undefined;
  return (
    <Dialog title={L('Nazwa i miniatura', 'Name and picture')} onClose={onClose} cls="namec">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          {L('Nazwa tablicy', 'Board name')}
          <input ref={inp} value={t} maxLength={200} onChange={(e) => setT(e.target.value)} />
        </label>
        <div className="fld">
          <b>{L('Miniatura na liście tablic', 'Picture in the list of boards')}</b>
          {none ? (
            <small>
              {L(
                'Miniatura pojawi się, gdy coś będzie na tablicy. W czasie cichego pisania też jej nie ma.',
                'The picture appears once there is something on the board. There is none during silent writing either.',
              )}
            </small>
          ) : (
            <>
              <div className="seg wide">
                {seg('auto', L('Początek', 'Beginning'))}
                {seg('all', L('Całość', 'All of it'))}
                {seg('own', L('Własny fragment', 'My own part'))}
              </div>
              <div className="cutw">
                <div
                  ref={pane}
                  className="th cut"
                  tabIndex={0}
                  role="group"
                  aria-label={L(
                    'Miniatura. Strzałki przesuwają, plus i minus zmieniają wielkość.',
                    'Picture. Arrows move it, plus and minus change the size.',
                  )}
                  onPointerDown={(e) => {
                    if (!box || e.button) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { x: e.clientX, y: e.clientY, box };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d) return;
                    const dx = e.clientX - d.x,
                      dy = e.clientY - d.y;
                    if (kind !== 'own' && Math.hypot(dx, dy) < 4) return;
                    const k = d.box.w / pane.current!.clientWidth;
                    cut({ ...d.box, x: d.box.x - dx * k, y: d.box.y - dy * k });
                  }}
                  onPointerUp={() => {
                    drag.current = null;
                  }}
                  onPointerCancel={() => {
                    drag.current = null;
                  }}
                  onKeyDown={(e) => {
                    if (!box) return;
                    const m = (
                      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
                        string,
                        number[]
                      >
                    )[e.key];
                    if (m) {
                      e.preventDefault();
                      cut({ ...box, x: box.x + (m[0] * box.w) / 10, y: box.y + (m[1] * box.h) / 10 });
                    } else if (e.key === '+' || e.key === '=') zoom(1 / 1.25);
                    else if (e.key === '-') zoom(1.25);
                  }}
                >
                  {img ? <img src={img.url} alt="" draggable={false} style={place} /> : <i className="spin" />}
                </div>
                <div className="cutz">
                  <button
                    type="button"
                    className="ib"
                    onClick={() => zoom(1.25)}
                    title={L('Oddal', 'Zoom out')}
                    aria-label={L('Oddal', 'Zoom out')}
                  >
                    <Minus size={17} />
                  </button>
                  <button
                    type="button"
                    className="ib"
                    onClick={() => zoom(1 / 1.25)}
                    title={L('Przybliż', 'Zoom in')}
                    aria-label={L('Przybliż', 'Zoom in')}
                  >
                    <Plus size={17} />
                  </button>
                </div>
              </div>
              <small>{say}</small>
              {view && (
                <button
                  type="button"
                  className="btn quiet"
                  onClick={() => {
                    const v = view(),
                      w = Math.max(v.w, v.h * 1.6),
                      h = w / 1.6;
                    cut({ x: v.x + (v.w - w) / 2, y: v.y + (v.h - h) / 2, w, h });
                  }}
                >
                  <Scan size={17} />
                  {L('Weź to, co mam na ekranie', 'Take what is on my screen')}
                </button>
              )}
            </>
          )}
        </div>
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={!t.trim() || saving}>
            {L('Zapisz', 'Save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
