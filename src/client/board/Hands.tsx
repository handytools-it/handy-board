// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useState } from 'react';
import { ChevronDown, DoorOpen, Hand, X } from 'lucide-react';
import type { Engine } from './engine';
import { api } from '../api';
import { ago, L } from '../i18n';
import { toast, useBoard } from '../ui';

/** Raised hands, first come first. The server keeps the list; whoever left the board is not shown until they come back. */
export function queue(E: Engine) {
  const here = new Set(E.peers().map((p) => p.uid));
  return (E.meta.hands ?? []).filter((h) => h.u === E.me.id || here.has(h.u));
}
const send = (E: Engine, b: { up: boolean; who?: string }) =>
  api(`/boards/${E.id}/hand`, { body: b }).catch((e) => toast(e.message));

export function HandButton({ E, className = 'ib' }: { E: Engine; className?: string }) {
  useBoard(E, 'meta', 'aware');
  const l = queue(E),
    i = l.findIndex((h) => h.u === E.me.id),
    up = i >= 0;
  const name = up ? L('Opuść rękę', 'Lower your hand') : L('Podnieś rękę', 'Raise your hand');
  return (
    <button
      className={className + (up ? ' up' : '')}
      aria-pressed={up}
      title={
        up ? L(`Opuść rękę. Jesteś w kolejce: ${i + 1}`, `Lower your hand. Your place in the queue: ${i + 1}`) : name
      }
      aria-label={name}
      onClick={() => send(E, { up: !up })}
    >
      <Hand size={20} />
      {up && <sup>{i + 1}</sup>}
    </button>
  );
}
/** The queue on the right side of the board. It is there only when somebody waits. */
export function Hands({ E }: { E: Engine }) {
  useBoard(E, 'meta', 'aware');
  const [open, setOpen] = useState(() => innerWidth >= 700);
  const l = queue(E);
  if (!l.length) return null;
  const edit = E.leads();
  return (
    <section className={'hands' + (open ? ' open' : '')} aria-label={L('Podniesione ręce', 'Raised hands')}>
      <button className="hh" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Hand size={17} />
        <b>{L('Podniesione ręce', 'Raised hands')}</b>
        <span className="n">{l.length}</span>
        <ChevronDown size={16} />
      </button>
      <div className="sr" role="status">
        {L('Kolejka: ', 'Queue: ') + l.map((h) => h.n).join(', ')}
      </div>
      {open && (
        <>
          <ol>
            {l.map((h, i) => {
              const me = h.u === E.me.id;
              const c = E.peers().find((p) => p.uid === h.u)?.color;
              return (
                <li key={h.u} className={i === 0 ? 'next' : ''}>
                  <i style={{ background: c ?? 'var(--mat)' }}>{i + 1}</i>
                  <span>
                    <b>{h.n}</b>
                    <small>
                      {me ? L('Ty', 'You') + ' · ' : ''}
                      {i === 0 ? L('Teraz', 'Next') : ago(h.at)}
                    </small>
                  </span>
                  {(edit || me) && (
                    <button
                      className="ib"
                      onClick={() => send(E, me ? { up: false } : { up: false, who: h.u })}
                      title={L('Opuść rękę', 'Lower the hand')}
                      aria-label={L('Opuść rękę: ', 'Lower the hand: ') + h.n}
                    >
                      <X size={16} />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {edit && l.length > 1 && (
            <button className="lk" onClick={() => send(E, { up: false, who: '*' })}>
              {L('Opuść wszystkie', 'Lower all')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
/** People at the door, for the owner of the board. */
export function Door({ E }: { E: Engine }) {
  useBoard(E, 'ui');
  const l = E.net.door;
  if (E.role !== 'owner' || !l.length) return null;
  const act = (u: string, id: string) => api(`/boards/${E.id}/${u}`, { body: { id } }).catch((e) => toast(e.message));
  return (
    <section className="hands open door" aria-label={L('Czekają na wejście', 'Waiting to come in')}>
      <div className="hh">
        <DoorOpen size={17} />
        <b>{L('Czekają na wejście', 'Waiting to come in')}</b>
        <span className="n">{l.length}</span>
      </div>
      <div className="sr" role="status">
        {L('Czekają na wejście: ', 'Waiting to come in: ') + l.map((w) => w.name).join(', ')}
      </div>
      <ol>
        {l.map((w) => (
          <li key={w.id}>
            <span>
              <b>{w.name}</b>
              <small className={w.again ? 'warn' : ''}>
                {w.again ? L('Takie imię ma ktoś wyproszony', 'Same name as somebody you removed') : ago(w.at)}
              </small>
            </span>
            <button className="btn" onClick={() => act('admit', w.id)} aria-label={L('Wpuść: ', 'Let in: ') + w.name}>
              {L('Wpuść', 'Let in')}
            </button>
            <button
              className="ib"
              onClick={() => act('out', w.id)}
              title={L('Nie wpuszczaj', 'Do not let in')}
              aria-label={L('Nie wpuszczaj: ', 'Do not let in: ') + w.name}
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ol>
      {l.length > 1 && (
        <button className="lk" onClick={() => act('admit', '*')}>
          {L('Wpuść wszystkich', 'Let everybody in')}
        </button>
      )}
    </section>
  );
}
