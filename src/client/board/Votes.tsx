// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Eye, Hash, Minus, Plus, Trash2, Trophy, Users, X } from 'lucide-react';
import type { Engine } from './engine';
import { FILLS, isNote, type Shown, type Vote } from '../../shared/types';
import { metaMap } from '../../shared/ops';
import { ago, L, lang, plural } from '../i18n';
import { Dialog, sure, toast, useBoard } from '../ui';
import { words } from './List';

const stop = (E: Engine) => E.stopVote().catch((e) => toast(e.message));
const total = (v: Vote) => Object.values(v.results ?? {}).reduce((a, b) => a + b, 0);
const nameOf = (v: Vote) => v.title || L('Głosowanie', 'Vote');
const votes = (n: number) => plural(n, 'głos', 'głosy', 'głosów', 'vote', 'votes');
const people = (n: number) => plural(n, 'osoba', 'osoby', 'osób', 'person', 'people');

/** While a vote runs: how many votes are left, always in sight. Everything else is in the side panel. */
/** `open` is left out while the voting panel is already on screen: the button to it would do nothing. */
export function VoteBar({ E, open }: { E: Engine; open?: () => void }) {
  useBoard(E, 'meta', 'ui', 'aware');
  const v = E.meta.vote;
  if (!v?.on) return null;
  const left = E.votesLeft();
  const can = E.can('comment');
  return (
    <div className="vbar">
      <div>
        <b>{nameOf(v)}</b>{' '}
        {can
          ? left > 0
            ? L(`Zostało Ci: ${left}. Klikaj plus przy elementach.`, `You have ${left} left. Use the plus on elements.`)
            : L('Wszystkie głosy oddane.', 'All your votes are in.')
          : ''}
        <small>
          {L('Głosowało: ', 'Voted: ')}
          {people(v.voters ?? 0)}
        </small>
      </div>
      <div className="bact">
        {E.tool !== 'vote' && can && (
          <button className="btn quiet" onClick={() => E.setTool('vote')}>
            {L('Głosuj', 'Vote')}
          </button>
        )}
        {open && (
          <button className="btn quiet hide-s" onClick={open}>
            {L('Szczegóły', 'Details')}
          </button>
        )}
        {open && E.leads() && (
          <button className="btn" onClick={() => stop(E)}>
            {L('Zakończ głosowanie', 'End the vote')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Everything about voting in one place: a new vote, the running one, results and earlier votes. */
export function VotePanel({ E, onClose }: { E: Engine; onClose: () => void }) {
  useBoard(E, 'meta', 'ui', 'els');
  const v = E.meta.vote;
  const edit = E.leads();
  const [fresh, setFresh] = useState(false);
  const old = E.rounds();
  const cur = old.find((x) => x.id === E.round);
  useEffect(
    () => () => {
      E.round = null;
      E.emit('meta');
    },
    [E],
  );
  const show = (id: string | null) => {
    E.round = id;
    E.emit('meta');
  };
  const history = old.length > 0 && (
    <>
      <h3>{L('Zakończone głosowania', 'Past votes')}</h3>
      <div className="rounds">
        {old.map((x) => (
          <button
            key={x.id}
            className="li"
            onClick={() => {
              setFresh(false);
              show(x.id);
            }}
          >
            <b>{nameOf(x)}</b>
            <time>{ago(x.at)}</time>
            <p>
              {votes(total(x))}, {people(x.voters ?? 0)}
            </p>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </>
  );
  return (
    <>
      <header>
        {(cur || fresh) && (
          <button
            className="ib"
            onClick={() => {
              setFresh(false);
              show(null);
            }}
            aria-label={L('Wróć', 'Back')}
            title={L('Wróć', 'Back')}
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <h2>{cur ? nameOf(cur) : L('Głosowanie', 'Voting')}</h2>
        <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
          <X size={19} />
        </button>
      </header>
      <div className="list vpan">
        {cur ? (
          <Results E={E} v={cur} back={() => show(null)} onClose={onClose} />
        ) : v?.on ? (
          <>
            <Running E={E} v={v} />
            {history}
          </>
        ) : (
          <>
            {edit ? (
              <Start E={E} />
            ) : (
              !old.length && (
                <p className="hint">{L('Nie było tu jeszcze głosowania.', 'There has been no vote here yet.')}</p>
              )
            )}
            {history}
          </>
        )}
      </div>
    </>
  );
}

function Running({ E, v }: { E: Engine; v: Vote }) {
  useBoard(E, 'meta', 'els', 'aware');
  const mine = Object.entries(E.myVotes).filter(([, n]) => n > 0);
  const can = E.can('comment');
  return (
    <section>
      <h3>{nameOf(v)}</h3>
      <p>
        {L(`Każda osoba ma ${votes(v.per)}.`, `Everyone has ${votes(v.per)}.`)}{' '}
        {v.max === 1
          ? L('Najwyżej jeden na element.', 'At most one per element.')
          : v.max
            ? L(`Najwyżej ${v.max} na element.`, `At most ${v.max} per element.`)
            : L('Na jeden element można dać kilka.', 'One element can get several.')}
      </p>
      <p>
        {L('Głosowało: ', 'Voted: ')}
        <b>{people(v.voters ?? 0)}</b>. {L('Oddano: ', 'Cast: ')}
        <b>{votes(v.cast ?? 0)}</b>.
      </p>
      {can && (
        <>
          <h3>
            {L('Twoje głosy', 'Your votes')} ({v.per - E.votesLeft()}/{v.per})
          </h3>
          {mine.length ? (
            <ul className="plain">
              {mine.map(([id, n]) => {
                const e = E.els.get(id);
                return (
                  <li key={id}>
                    <button className="lk" onClick={() => E.focus(id)}>
                      {(e && words(E, e).slice(0, 80)) || L('element bez tekstu', 'element without text')}
                    </button>
                    <b>{n}</b>
                    <button
                      className="ib"
                      onClick={() => E.cast(id, -1)}
                      aria-label={L('Zdejmij głos', 'Take a vote back')}
                      title={L('Zdejmij głos', 'Take a vote back')}
                    >
                      <Minus size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="hint">
              {L(
                'Kliknij plus przy elemencie na tablicy, żeby oddać głos.',
                'Click the plus on an element to vote for it.',
              )}
            </p>
          )}
        </>
      )}
      {E.leads() ? (
        <button className="btn" onClick={() => stop(E)}>
          {L('Zakończ głosowanie', 'End the vote')}
        </button>
      ) : (
        <p className="hint">
          {L('Głosowanie zakończy osoba, która prowadzi tablicę.', 'Somebody who leads the board will end the vote.')}
        </p>
      )}
    </section>
  );
}

const wordsOf = (E: Engine, id: string) => {
  const e = E.els.get(id);
  return e
    ? E.covered(e)
      ? L('zakryty element', 'covered element')
      : words(E, e).slice(0, 140) || L('element bez tekstu', 'element without text')
    : L('usunięty element', 'deleted element');
};
const ranked = (v: Vote) => Object.entries(v.results ?? {}).sort((a, b) => b[1] - a[1]);

function Results({ E, v, back, onClose }: { E: Engine; v: Vote; back: () => void; onClose: () => void }) {
  const [ask, setAsk] = useState<'me' | 'all' | null>(null);
  const rows = ranked(v);
  const top = rows[0]?.[1] ?? 1;
  const edit = E.leads();
  const live = E.meta.vote?.id === v.id;
  const s = E.meta.show?.id === v.id ? E.meta.show : undefined;
  const mine = E.look?.id === v.id && E.look.how === 'board';
  const pick = (how: Shown['how']) => {
    E.showVote(v.id, how, ask === 'all');
    setAsk(null);
    if (innerWidth < 700) onClose();
    if (how === 'board') E.toVoted(v);
  };
  return (
    <section>
      <p className="hint">
        {new Date(v.at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}. {votes(total(v))},{' '}
        {people(v.voters ?? 0)}.
      </p>
      {rows.length > 0 && (
        <div className="row">
          <button className="btn quiet" onClick={() => setAsk('me')}>
            <Eye size={17} />
            {L('Pokaż u mnie', 'Show to me')}
          </button>
          {edit && (
            <button className="btn" onClick={() => setAsk('all')}>
              <Users size={17} />
              {L('Pokaż u wszystkich', 'Show to everyone')}
            </button>
          )}
        </div>
      )}
      {s && (
        <div className="shown">
          <span>
            {s.how === 'board'
              ? L('Wszyscy widzą liczby na tablicy.', 'Everyone sees the numbers on the board.')
              : L('Wszyscy widzą okienko z wynikami.', 'Everyone sees the window with results.')}
          </span>
          {edit && (
            <button className="btn quiet" onClick={() => E.unshow(true)}>
              {L('Schowaj u wszystkich', 'Hide for everyone')}
            </button>
          )}
        </div>
      )}
      {mine && (
        <div className="shown">
          <span>{L('Liczby na tablicy widzisz tylko Ty.', 'Only you see the numbers on the board.')}</span>
          <button className="btn quiet" onClick={() => E.unshow(false)}>
            {L('Schowaj u mnie', 'Hide for me')}
          </button>
        </div>
      )}
      <ol className="res">
        {rows.map(([id, n]) => (
          <li key={id}>
            <button disabled={!E.els.has(id)} className={E.sel.has(id) ? 'on' : ''} onClick={() => E.focus(id)}>
              <span>{wordsOf(E, id)}</span>
              <b>{n}</b>
              <i style={{ width: (100 * n) / top + '%' }} />
            </button>
          </li>
        ))}
      </ol>
      {!rows.length && <p className="hint">{L('Nikt nie zagłosował.', 'Nobody voted.')}</p>}
      {edit && (
        <div className="row">
          <button
            className="btn quiet"
            onClick={async () => {
              if (
                !(await sure(L('Wyników nie da się potem odzyskać.', 'The results cannot be brought back.'), {
                  title: L('Usunąć to głosowanie z historii?', 'Remove this vote from the history?'),
                  ok: L('Usuń', 'Delete'),
                  danger: true,
                }))
              )
                return;
              back();
              E.cont(() => {
                const m = metaMap(E.doc);
                m.set(
                  'votes',
                  (E.meta.votes ?? []).filter((x) => x.id !== v.id),
                );
                if (live) m.delete('vote');
                if (s) m.delete('show');
              });
            }}
          >
            <Trash2 size={16} />
            {L('Usuń głosowanie', 'Delete this vote')}
          </button>
        </div>
      )}
      {ask && (
        <Dialog
          title={
            ask === 'all'
              ? L('Jak pokazać wyniki wszystkim?', 'How should everyone see the results?')
              : L('Jak pokazać Ci wyniki?', 'How do you want to see the results?')
          }
          onClose={() => setAsk(null)}
        >
          <div className="where">
            <button onClick={() => pick('board')}>
              <Hash size={26} />
              <b>{L('Na tablicy', 'On the board')}</b>
              <small>
                {L('Liczba głosów na rogu każdego elementu.', 'The number of votes on the corner of each element.')}
              </small>
            </button>
            <button onClick={() => pick('window')}>
              <Trophy size={26} />
              <b>{L('W okienku', 'In a window')}</b>
              <small>{L('Tabela od największej liczby głosów.', 'A table, most votes first.')}</small>
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** The results as a table over the board: opened by one person for themselves, or by an editor for everyone. */
export function VoteWindow({ E }: { E: Engine }) {
  useBoard(E, 'meta', 'els');
  const v = E.inWindow();
  if (!v) return null;
  const rows = ranked(v),
    top = rows[0]?.[1] ?? 1;
  const own = E.look?.how === 'window';
  const edit = E.leads();
  return (
    <Dialog key={v.id} title={nameOf(v)} onClose={() => E.unshow(false)}>
      <p className="hint">
        {votes(total(v))}, {people(v.voters ?? 0)}.
        {!own && E.meta.show?.by ? ' ' + L(`Pokazuje: ${E.meta.show.by}.`, `Shown by ${E.meta.show.by}.`) : ''}
      </p>
      <div className="vtab">
        <table>
          <thead>
            <tr>
              <th>{L('Miejsce', 'Place')}</th>
              <th>{L('Element', 'Element')}</th>
              <th>{L('Głosy', 'Votes')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, n]) => {
              const e = E.els.get(id);
              const place = 1 + rows.filter((r) => r[1] > n).length;
              return (
                <tr key={id} className={place === 1 ? 'first' : ''}>
                  <td>{place}</td>
                  <td>
                    <span>
                      {e?.t === 'sticky' && !E.covered(e) && (
                        <i style={{ background: FILLS[e.color ?? 'yellow'] ?? e.color }} />
                      )}
                      {wordsOf(E, id)}
                    </span>
                    <div>
                      <u style={{ width: (100 * n) / top + '%' }} />
                    </div>
                  </td>
                  <td>{n}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && (
        <div className="row">
          {own ? (
            <button className="btn" onClick={() => E.showVote(v.id, 'window', true)}>
              <Users size={17} />
              {L('Pokaż u wszystkich', 'Show to everyone')}
            </button>
          ) : (
            <button className="btn quiet" onClick={() => E.unshow(true)}>
              {L('Zamknij u wszystkich', 'Close for everyone')}
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Step({ v, set, max, label }: { v: number; set: (n: number) => void; max: number; label: string }) {
  return (
    <div className="stepper">
      <button type="button" className="ib" onClick={() => set(Math.max(1, v - 1))} aria-label={label + ': −1'}>
        <Minus size={16} />
      </button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={v || ''}
        onChange={(e) => set(Math.max(0, Math.min(max, parseInt(e.target.value) || 0)))}
      />
      <button type="button" className="ib" onClick={() => set(Math.min(max, v + 1))} aria-label={label + ': +1'}>
        <Plus size={16} />
      </button>
    </div>
  );
}
function Start({ E }: { E: Engine }) {
  useBoard(E, 'ui', 'els');
  const [title, setTitle] = useState('');
  const [per, setPer] = useState(3);
  const [many, setMany] = useState(true);
  const [pick, setPick] = useState<'sel' | 'notes' | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  const sel = [...E.sel].join();
  const picked = useMemo(() => {
    const ids = new Set(E.selected().flatMap((e) => (e.t === 'frame' ? E.withKids([e.id]).map((k) => k.id) : [e.id])));
    return E.order.filter((e) => ids.has(e.id) && E.canVoteFor(e));
  }, [sel, E.ver.els]);
  const everything = E.order.filter((e) => E.canVoteFor(e)).length;
  const notes = E.order.filter((e) => E.canVoteFor(e) && isNote(e.t)).length;
  const on = pick === 'sel' && !picked.length ? null : pick === 'notes' && !notes ? null : pick;
  const what = on ?? (picked.length ? 'sel' : notes ? 'notes' : 'all');
  const go = async () => {
    setBusy(true);
    try {
      await E.startVote({
        per: per || 1,
        max: many ? undefined : 1,
        title: title.trim() || undefined,
        only: what === 'sel' ? picked.map((e) => e.id) : undefined,
        notes: what === 'notes' || undefined,
      });
      E.select([]);
      E.setTool('vote');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="form vstart"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <h3>{L('Nowe głosowanie', 'New vote')}</h3>
      <label>
        {L('O czym decydujecie? (możesz pominąć)', 'What are you deciding? (optional)')}
        <input
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder={L('Co robimy jako pierwsze?', 'What do we do first?')}
        />
      </label>
      <div className="fld">
        <span>{L('Głosów na osobę', 'Votes per person')}</span>
        <Step v={per} set={setPer} max={50} label={L('Głosów na osobę', 'Votes per person')} />
      </div>
      <div className="fld">
        <span>{L('Na jeden element', 'Per element')}</span>
        <div className="seg">
          <button type="button" className={many ? 'on' : ''} aria-pressed={many} onClick={() => setMany(true)}>
            {L('Ile kto chce', 'As many as you like')}
          </button>
          <button type="button" className={many ? '' : 'on'} aria-pressed={!many} onClick={() => setMany(false)}>
            {L('Jeden głos', 'One vote')}
          </button>
        </div>
      </div>
      <div className="fld">
        <span>{L('Na co głosujemy', 'What we vote on')}</span>
        <div className="seg">
          <button
            type="button"
            className={what === 'notes' ? 'on' : ''}
            aria-pressed={what === 'notes'}
            disabled={!notes}
            onClick={() => setPick('notes')}
          >
            {L('Karteczki', 'Notes')} ({notes})
          </button>
          <button
            type="button"
            className={what === 'all' ? 'on' : ''}
            aria-pressed={what === 'all'}
            onClick={() => setPick('all')}
          >
            {L('Wszystko', 'Everything')} ({everything})
          </button>
          <button
            type="button"
            className={what === 'sel' ? 'on' : ''}
            aria-pressed={what === 'sel'}
            disabled={!picked.length}
            onClick={() => setPick('sel')}
          >
            {L('Zaznaczone', 'Selected')} ({picked.length})
          </button>
        </div>
        {!picked.length && (
          <small>
            {L(
              'Zaznacz elementy albo ramkę, żeby głosować tylko na nie.',
              'Select elements or a frame to vote only on them.',
            )}
          </small>
        )}
      </div>
      <button className="btn" disabled={busy || !per || !everything}>
        {L('Rozpocznij głosowanie', 'Start the vote')}
      </button>
    </form>
  );
}
