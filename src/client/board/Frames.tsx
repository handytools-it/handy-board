// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Frame as FrameIcon,
  Lock,
  LockOpen,
  Pencil,
  Presentation,
  SkipForward,
  X,
} from 'lucide-react';
import type { Engine } from './engine';
import type { El } from '../../shared/types';
import { picturesOf, renderBox } from './paint';
import { allPictures } from './pics';
import { overlaps } from '../../shared/geometry';
import { L } from '../i18n';
import { ask, toast, useBoard, useNight } from '../ui';

function Thumb({ E, f }: { E: Engine; f: El }) {
  const dark = useNight();
  const r = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let t = 0;
    const draw = () => {
      t = 0;
      const e = E.els.get(f.id);
      if (!e || !r.current) return;
      const k = Math.min(208 / e.w, 130 / e.h) * Math.min(2, devicePixelRatio || 1);
      r.current.replaceChildren(renderBox(E, { x: e.x, y: e.y, w: e.w, h: e.h }, k, true));
    };
    draw();
    const again = setTimeout(draw, 700);
    allPictures(
      E.order.filter((e) => e.src && overlaps(e, f)).flatMap((e) => picturesOf(e, E.get)),
      'small',
    ).then(draw);
    const off = E.on(['els'], () => {
      if (!t) t = window.setTimeout(draw, 900);
    });
    return () => {
      off();
      clearTimeout(t);
      clearTimeout(again);
    };
  }, [E, f.id, f.w, f.h, f.hid, dark]);
  return <div className="fth" ref={r} />;
}
/** Frames as a list of slides: go to one, change the order, leave one out, cover it, present. */
export function FramesPanel({ E, onClose }: { E: Engine; onClose: () => void }) {
  useBoard(E, 'els', 'ui');
  const l = E.frames();
  const edit = E.can('edit');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState(-1);
  let n = 0;
  return (
    <>
      <header>
        <h2>{L('Ramki', 'Frames')}</h2>
        <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
          <X size={19} />
        </button>
      </header>
      <div className="fbar">
        <button className="btn" disabled={!E.slides().length} onClick={() => E.slide(0)}>
          <Presentation size={17} />
          {E.leads() ? L('Prezentuj', 'Present') : L('Pokaz slajdów u mnie', 'Slides on my screen')}
        </button>
        {edit && (
          <button
            className="btn quiet"
            onClick={() => {
              E.setTool('frame');
              if (innerWidth < 700) onClose();
            }}
          >
            <FrameIcon size={17} />
            {L('Dodaj ramkę', 'Add a frame')}
          </button>
        )}
      </div>
      <div className="list frames">
        {l.map((f, i) => {
          const out = f.skip || f.hid;
          const no = out ? null : ++n;
          const lock = E.kept(f),
            still = lock
              ? f.lock === 'owner'
                ? L('Zablokował właściciel', 'Locked by the owner')
                : L('Zakryte, zmienia tylko prowadzący', 'Covered, changed only by who leads')
              : f.lock
                ? L('Odblokuj', 'Unlock')
                : L('Zablokuj', 'Lock');
          return (
            <div
              key={f.id}
              className={'fr' + (out ? ' out' : '') + (over === i && drag !== f.id ? ' over' : '')}
              draggable={edit}
              onDragStart={(e) => {
                setDrag(f.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (drag) {
                  e.preventDefault();
                  setOver(i);
                }
              }}
              onDragEnd={() => {
                setDrag(null);
                setOver(-1);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) E.reorder(drag, i);
                setDrag(null);
                setOver(-1);
              }}
            >
              <button
                className="go2"
                onClick={() => {
                  E.zoomTo({ x: f.x, y: f.y - 30, w: f.w, h: f.h + 30 });
                  if (innerWidth < 700) onClose();
                }}
                aria-label={L('Pokaż: ', 'Show: ') + f.text}
              >
                <Thumb E={E} f={f} />
              </button>
              <div>
                <b>
                  {no !== null && <i>{no}</i>}
                  {f.text || L('Ramka', 'Frame')}
                </b>
                {out && (
                  <small>
                    {f.hid ? L('Zakryta', 'Covered') : L('Pomijana w prezentacji', 'Left out of the presentation')}
                  </small>
                )}
                <div className="row">
                  {edit && (
                    <>
                      <button
                        className="ib"
                        disabled={i === 0}
                        onClick={() => E.reorder(f.id, i - 1)}
                        aria-label={L('Wcześniej', 'Earlier')}
                      >
                        <ArrowUp size={16} />
                      </button>
                      <button
                        className="ib"
                        disabled={i === l.length - 1}
                        onClick={() => E.reorder(f.id, i + 1)}
                        aria-label={L('Później', 'Later')}
                      >
                        <ArrowDown size={16} />
                      </button>
                      <button
                        className="ib"
                        disabled={lock}
                        onClick={async () => {
                          const t = await ask(L('Nazwa ramki', 'Frame name'), f.text, { ok: L('Zapisz', 'Save') });
                          if (t) E.frame([f.id], { text: t });
                        }}
                        aria-label={L('Zmień nazwę', 'Rename')}
                      >
                        <Pencil size={15} />
                      </button>
                      {E.leads() && (
                        <button
                          className={'ib' + (f.hid ? ' on' : '')}
                          disabled={lock}
                          title={f.hid ? L('Odsłoń', 'Reveal') : L('Zakryj', 'Cover')}
                          aria-label={f.hid ? L('Odsłoń', 'Reveal') : L('Zakryj', 'Cover')}
                          onClick={() => (f.hid ? E.reveal([f.id]) : E.frame([f.id], { hid: true }))}
                        >
                          {f.hid ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      )}
                      <button
                        className={'ib' + (f.skip ? ' on' : '')}
                        disabled={lock || f.hid}
                        title={L('Pomiń w prezentacji', 'Leave out of the presentation')}
                        aria-label={L('Pomiń w prezentacji', 'Leave out of the presentation')}
                        aria-pressed={!!f.skip}
                        onClick={() => E.frame([f.id], { skip: f.skip ? undefined : true })}
                      >
                        <SkipForward size={16} />
                      </button>
                      <button
                        className={'ib' + (f.lock ? ' on' : '')}
                        disabled={lock}
                        title={still}
                        aria-label={still}
                        onClick={() => E.patch([f.id], { lock: f.lock ? undefined : true })}
                      >
                        {f.lock ? <Lock size={15} /> : <LockOpen size={15} />}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {!l.length && (
          <p className="hint">
            {L(
              'Ramka zbiera elementy w jedną całość. W prezentacji każda ramka to jeden slajd.',
              'A frame keeps things together. In a presentation every frame is one slide.',
            )}
          </p>
        )}
      </div>
    </>
  );
}
export { toast };
