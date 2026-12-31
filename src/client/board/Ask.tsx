// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The Question element in the browser: what lies over the card (the button that runs it, the places to answer), the notice and the window for answering, and the window where a question is written.
 *  The card itself is drawn in shared/draw.ts. Answers go to the server and never into the board; this tab knows only its own. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Eye, Play, Plus, RotateCcw, X } from 'lucide-react';
import type { Engine } from './engine';
import type { AskKind, El } from '../../shared/types';
import {
  ASK_MAX_END,
  ASK_MAX_OPT,
  ASK_MAX_OPTS,
  ASK_MAX_TEXT,
  ASK_MAX_WORD,
  ASK_MAX_WORDS,
  ASK_MIN_OPTS,
  ASK_MIN_W,
  askLayout,
  kindOf,
  markOf,
} from '../../shared/ask';
import { api } from '../api';
import { L } from '../i18n';
import { Dialog, sure, toast, useBoard, useHold } from '../ui';
import { ASK_KINDS } from './Rail';

const short = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 2).trimEnd() + '…' : s);
/** My answer in words. */
const said = (e: El, v: number | string[] | undefined) =>
  v === undefined
    ? ''
    : Array.isArray(v)
      ? v.join(', ')
      : kindOf(e) === 'choice'
        ? (e.opts?.[v] ?? '').trim()
        : String(v);
const again = async (E: Engine, e: El) => {
  if (
    await sure(
      L(
        'Odpowiedzi i wynik znikną, a pytanie otworzy się jeszcze raz.',
        'The answers and the result go away, and the question opens once more.',
      ),
      { title: L('Zacząć od nowa?', 'Start again?'), ok: L('Zacznij od nowa', 'Start again') },
    )
  )
    E.askRun(e.id, 'again');
};
/** The one button that runs a question, for those who may: start it, show the result, start again. */
export function askStep(E: Engine, e: El): { icon: ReactNode; name: string; run: () => void; main: boolean } | null {
  if (e.t !== 'ask' || !E.leads() || e.lock || e.hid || E.hidden.has(e.id)) return null;
  return !e.st
    ? { icon: <Play size={15} />, name: L('Zacznij', 'Begin'), run: () => E.askRun(e.id, 'start'), main: true }
    : e.st === 'on'
      ? {
          icon: <Eye size={15} />,
          name: L('Pokaż wynik', 'Show the result'),
          run: () => E.askRun(e.id, 'show'),
          main: true,
        }
      : { icon: <RotateCcw size={15} />, name: L('Od nowa', 'Start again'), run: () => again(E, e), main: false };
}
/** Under a finger the places to answer on the card have to be full size; when they are smaller, the window with big buttons is the way. A mouse hits smaller ones. */
const FINGER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Below this width on the screen the button does not fit on the card; it is on the bar of the selected element then. */
export const ASK_FITS = 250;

/** What lies over the cards of questions. */
export function AskLayer({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'els', 'ui', 'aware');
  const z = E.cam.z,
    box = useRef<HTMLDivElement>(null);
  // a browser scrolls even a clipped box to show a button that gets the focus at its edge; the board moves only with its own camera, so that is taken back
  useEffect(() => {
    const l = [box.current, box.current?.parentElement].filter((x): x is HTMLElement => !!x),
      fix = (x: Event) => {
        const t = x.currentTarget as HTMLElement;
        if (t.scrollTop || t.scrollLeft) t.scrollTo(0, 0);
      };
    l.forEach((x) => x.addEventListener('scroll', fix));
    return () => l.forEach((x) => x.removeEventListener('scroll', fix));
  }, []);
  return (
    <div className="votes" ref={box}>
      <div className="sr" aria-live="polite">
        {E.askNews}
      </div>
      {E.order.map((e) => {
        if (e.t !== 'ask' || e.hid || E.hidden.has(e.id) || E.cardOpen === e.id) return null;
        const s = E.toScreen(e),
          W = Math.max(ASK_MIN_W, e.w),
          H = e.h;
        if (s.x + W * z < 0 || s.y + H * z < 0 || s.x > E.size.w || s.y > E.size.h || W * z < 70) return null;
        return (
          <div
            key={e.id}
            className="askbox"
            data-ask={e.id}
            style={{
              width: W,
              height: H,
              transform: `translate(${s.x}px,${s.y}px) scale(${z})${e.r ? ` translate(${W / 2}px,${H / 2}px) rotate(${e.r}deg) translate(${-W / 2}px,${-H / 2}px)` : ''}`,
            }}
          >
            <AskOn E={E} e={e} />
          </div>
        );
      })}
    </div>
  );
}
function AskOn({ E, e }: { E: Engine; e: El }) {
  const z = E.cam.z,
    l = askLayout(e),
    W = Math.max(ASK_MIN_W, e.w),
    sw = W * z,
    k = kindOf(e),
    on = e.st === 'on',
    can = on && E.can('comment'),
    mine = E.myAsk[e.id],
    step = sw >= ASK_FITS ? askStep(E, e) : null;
  const direct = can && k !== 'words' && sw >= 230 && z >= (FINGER ? 0.95 : 0.6),
    top = l.box?.y ?? l.rows[0]?.y ?? l.fy - 44,
    mid = (top + l.fy - 12) / 2,
    open = () => {
      E.askAt = e.id;
      E.emit('ui');
    };
  return (
    <>
      {direct &&
        l.rows.map(
          (o) =>
            (k === 'scale' || (e.opts?.[o.i] ?? '').trim()) && (
              <button
                key={o.i}
                className={
                  'askopt' + (k === 'scale' ? ' num' : '') + (mine === (k === 'scale' ? o.i + 1 : o.i) ? ' me' : '')
                }
                style={{ left: o.x, top: o.y, width: o.w, height: o.h }}
                aria-pressed={mine === (k === 'scale' ? o.i + 1 : o.i)}
                aria-label={
                  (k === 'scale' ? String(o.i + 1) : e.opts![o.i].trim()) +
                  (mine === (k === 'scale' ? o.i + 1 : o.i) ? L(' (Twoja odpowiedź)', ' (your answer)') : '')
                }
                onClick={() => E.answer(e.id, k === 'scale' ? o.i + 1 : o.i)}
              />
            ),
        )}
      {can && !direct && (
        <div
          className="askgo"
          style={{
            left: W / 2,
            top: mid,
            transform: `translate(-50%,-50%) scale(${1 / z})`,
            maxWidth: Math.max(60, sw - 20),
          }}
        >
          {mine === undefined ? (
            <button className="btn" onClick={open}>
              {L('Odpowiedz', 'Answer')}
            </button>
          ) : (
            <>
              <span>
                {L('Twoja odpowiedź: ', 'Your answer: ')}
                <b>{short(said(e, mine), 44)}</b>
              </span>
              <button className="lk" onClick={open}>
                {L('Zmień', 'Change')}
              </button>
            </>
          )}
        </div>
      )}
      {step && (
        <button
          className={'btn askrun' + (step.main ? '' : ' quiet')}
          style={{ right: l.pad - 4, top: l.fy - 6, transform: `scale(${Math.min(1.12, Math.max(1, 1 / z))})` }}
          onClick={step.run}
        >
          {step.icon}
          {step.name}
        </button>
      )}
    </>
  );
}

/** Above the bottom edge: a notice that a question is open, and the window to answer it in. On a phone the window is the way to answer; on a computer it opens when the card is too small on the screen, and for words. */
export function AskBar({ E }: { E: Engine }) {
  useBoard(E, 'els', 'ui');
  const at = E.askAt ? E.els.get(E.askAt) : undefined;
  if (at?.st === 'on' && E.can('comment')) return <AskSheet key={at.id} E={E} e={at} />;
  const e = E.asks().find((q) => E.myAsk[q.id] === undefined && !E.askShut.has(q.id) && q.host !== E.me.id);
  if (!e) return null;
  const t = (e.text ?? '').trim();
  return (
    <div className="vbar askbar">
      <div>
        <b>{L('Pytanie', 'Question')}</b>
        {t && <span>{short(t, 90)}</span>}
      </div>
      <div className="bact">
        <button
          className="btn"
          onClick={() => {
            E.askAt = e.id;
            E.emit('ui');
          }}
        >
          {L('Odpowiedz', 'Answer')}
        </button>
        <button
          className="ib"
          aria-label={L('Schowaj', 'Hide')}
          title={L('Schowaj', 'Hide')}
          onClick={() => {
            E.askShut.add(e.id);
            E.emit('ui');
          }}
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
function AskSheet({ E, e }: { E: Engine; e: El }) {
  const k = kindOf(e),
    mine = E.myAsk[e.id],
    box = useRef<HTMLDivElement>(null),
    [words, setWords] = useState<string[]>(() =>
      Array.from({ length: ASK_MAX_WORDS }, (_, i) => (Array.isArray(mine) ? (mine[i] ?? '') : '')),
    ),
    [change, setChange] = useState(mine === undefined),
    [busy, setBusy] = useState(false),
    name = useId();
  const close = () => {
    E.askAt = null;
    E.askShut.add(e.id);
    E.emit('ui');
  };
  // Tab stays in the window. When it closes, the keyboard goes back to the button that opened it; that button may be gone by then, so to the card of this question, or to the notice of the next one.
  useHold(box, {
    back: () =>
      document.querySelector<HTMLElement>(`.askbox[data-ask="${e.id}"] button`) ??
      document.querySelector<HTMLElement>('.askbar .btn'),
  });
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('.askpick, input')?.focus();
  }, []);
  const pick = async (v: number) => {
      if (busy) return;
      setBusy(true);
      await E.answer(e.id, v);
      setBusy(false);
    },
    send = async () => {
      const l = words.map((w) => w.trim()).filter(Boolean);
      if (!l.length || busy) return;
      setBusy(true);
      if (await E.answer(e.id, l)) setChange(false);
      setBusy(false);
    };
  return (
    <div
      className="asksheet"
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-labelledby={name}
      onKeyDown={(x) => {
        if (x.key === 'Escape') {
          x.stopPropagation();
          close();
        }
      }}
    >
      <header>
        <b id={name}>{(e.text ?? '').trim() || L('Pytanie', 'Question')}</b>
        <button className="ib" onClick={close} aria-label={L('Zamknij', 'Close')}>
          <X size={20} />
        </button>
      </header>
      {k === 'choice' && (
        <div className="askpicks">
          {(e.opts ?? []).map(
            (o, i) =>
              o.trim() && (
                <button
                  key={i}
                  className={'askpick' + (mine === i ? ' me' : '')}
                  aria-pressed={mine === i}
                  onClick={() => pick(i)}
                >
                  <i />
                  {o.trim()}
                </button>
              ),
          )}
        </div>
      )}
      {k === 'scale' && (
        <>
          <div className="askscale">
            {[1, 2, 3, 4, 5].map((v) => (
              <button
                key={v}
                className={'askpick' + (mine === v ? ' me' : '')}
                aria-pressed={mine === v}
                onClick={() => pick(v)}
              >
                {v}
              </button>
            ))}
          </div>
          {e.ends?.some((s) => s.trim()) && (
            <div className="askends">
              <span>{e.ends[0]}</span>
              <span>{e.ends[1]}</span>
            </div>
          )}
        </>
      )}
      {k === 'words' && change && (
        <form
          className="form"
          onSubmit={(x) => {
            x.preventDefault();
            send();
          }}
        >
          {words.map((w, i) => (
            <input
              key={i}
              value={w}
              maxLength={ASK_MAX_WORD}
              enterKeyHint={i === ASK_MAX_WORDS - 1 ? 'send' : 'next'}
              aria-label={L(`Słowo ${i + 1} z ${ASK_MAX_WORDS}`, `Word ${i + 1} of ${ASK_MAX_WORDS}`)}
              placeholder={
                i
                  ? L('Jeszcze jedno, jeśli chcesz', 'One more, if you like')
                  : L('Słowo albo krótkie hasło', 'A word or a short phrase')
              }
              onChange={(x) => setWords(words.map((q, j) => (j === i ? x.target.value : q)))}
            />
          ))}
          <footer>
            <button className="btn" disabled={busy || !words.some((w) => w.trim())}>
              {L('Wyślij', 'Send')}
            </button>
          </footer>
        </form>
      )}
      <p className="askmine" aria-live="polite">
        {mine !== undefined && (k !== 'words' || !change) && (
          <>
            {L('Twoja odpowiedź: ', 'Your answer: ')}
            <b>{said(e, mine)}</b>
            {k === 'words' ? (
              <button className="lk" onClick={() => setChange(true)}>
                {L('Zmień', 'Change')}
              </button>
            ) : (
              <span>
                {L('Możesz ją zmienić, dopóki nie ma wyniku.', 'You can change it until the result is shown.')}
              </span>
            )}
          </>
        )}
      </p>
      {mine !== undefined && (k !== 'words' || !change) && (
        <footer>
          <button className="btn quiet" onClick={close}>
            {L('Gotowe', 'Done')}
          </button>
        </footer>
      )}
    </div>
  );
}

/** The window where a question is written: its kind, its text, the options and which of them are right, or what 1 and 5 mean. */
export function AskDialog({ E }: { E: Engine }) {
  const id = E.cardOpen!,
    e = E.els.get(id),
    open = e?.st === 'on';
  const [f, setF] = useState(() => ({
    kind: (e ? kindOf(e) : 'choice') as AskKind,
    text: e?.text ?? '',
    opts: e?.opts?.length ? [...e.opts] : ['', ''],
    right: [] as boolean[],
    lo: e?.ends?.[0] ?? '',
    hi: e?.ends?.[1] ?? '',
  }));
  /** the right options as the server has them: only who marked them, the owner and co-hosts get them */
  const [marks, setMarks] = useState<'wait' | 'mine' | 'hidden'>('wait'),
    had = useRef(''),
    first = useRef<HTMLTextAreaElement>(null),
    key = (l: string[]) => JSON.stringify([...l].sort());
  useEffect(() => {
    first.current?.focus();
    if (open) return;
    let live = true;
    api(`/boards/${E.id}/ask/${id}/right`)
      .then((r) => {
        if (!live) return;
        if (r.hidden) return setMarks('hidden');
        const m: string[] = r.right ?? [];
        had.current = key(m);
        setF((q) => ({ ...q, right: q.opts.map((o) => m.includes(markOf(o))) }));
        setMarks('mine');
      })
      .catch(() => live && setMarks('mine'));
    return () => {
      live = false;
    };
  }, []);
  if (!e) return null;
  const store = async (quiet = false): Promise<boolean> => {
    const cur = E.els.get(id);
    if (!cur) return true;
    const p: Partial<El> = {},
      text = f.text.trim().slice(0, ASK_MAX_TEXT);
    if (text !== (cur.text ?? '')) p.text = text;
    const kept = f.opts.map((o, i) => [o.trim(), !!f.right[i]] as const).filter(([o]) => o),
      opts = kept.map(([o]) => o),
      right = marks === 'mine' && f.kind === 'choice' ? kept.filter(([, r]) => r).map(([o]) => markOf(o)) : [];
    if (cur.st !== 'on') {
      if (f.kind !== kindOf(cur)) p.ask = f.kind;
      if (f.kind !== 'choice') {
        if (cur.opts) p.opts = undefined;
      } else if (JSON.stringify(opts) !== JSON.stringify(cur.opts ?? [])) p.opts = opts.length ? opts : ['', ''];
    }
    const ends: [string, string] = [f.lo.trim(), f.hi.trim()];
    if (f.kind !== 'scale') {
      if (cur.ends && cur.st !== 'on') p.ends = undefined;
    } else if (JSON.stringify(ends) !== JSON.stringify(cur.ends ?? ['', '']))
      p.ends = ends[0] || ends[1] ? ends : undefined;
    const marked = marks === 'mine' && cur.st !== 'on' && key(right) !== had.current,
      held = 'ask' in p || 'opts' in p || marked;
    if (cur.st === 'done' && held) {
      if (quiet) return true;
      if (
        !(await sure(
          L(
            'Wynik, który jest na tablicy, zniknie razem z odpowiedziami.',
            'The result that is on the board goes away, together with the answers.',
          ),
          { title: L('Zmienić pytanie?', 'Change the question?'), ok: L('Zmień', 'Change') },
        ))
      )
        return false;
      if (!(await E.askRun(id, 'again', false))) return false;
    }
    if (Object.keys(p).length) E.patch([id], p);
    if (marked)
      try {
        await api(`/boards/${E.id}/ask/${id}/right`, { body: { right } });
        had.current = key(right);
      } catch (x) {
        toast((x as Error).message);
        return false;
      }
    return true;
  };
  E.saveCard = () => {
    store(true);
  };
  const save = async () => {
    if (await store()) E.closeCard();
  };
  const opt = (i: number, v: string) => {
      E.typing();
      setF({ ...f, opts: f.opts.map((o, j) => (j === i ? v : o)) });
    },
    move = (i: number, d: number) => {
      const o = [...f.opts],
        r = f.opts.map((_, j) => !!f.right[j]);
      [o[i], o[i + d]] = [o[i + d], o[i]];
      [r[i], r[i + d]] = [r[i + d], r[i]];
      setF({ ...f, opts: o, right: r });
    },
    drop = (i: number) =>
      setF({
        ...f,
        opts: f.opts.filter((_, j) => j !== i),
        right: f.opts.map((_, j) => !!f.right[j]).filter((_, j) => j !== i),
      });
  return (
    <Dialog title={L('Pytanie', 'Question')} onClose={save}>
      <form
        className="form askform"
        onSubmit={(x) => {
          x.preventDefault();
          save();
        }}
      >
        {open ? (
          <small>
            {L(
              'Pytanie jest otwarte, więc zmienisz tylko jego treść.',
              'The question is open, so only its text can change.',
            )}
          </small>
        ) : (
          <div className="seg icons" role="group" aria-label={L('Rodzaj pytania', 'Kind of question')}>
            {ASK_KINDS().map(([k, icon, name]) => (
              <button
                type="button"
                key={k}
                className={f.kind === k ? 'on' : ''}
                aria-pressed={f.kind === k}
                onClick={() => setF({ ...f, kind: k })}
              >
                {icon}
                <small>{name}</small>
              </button>
            ))}
          </div>
        )}
        <label>
          {L('Pytanie', 'Question')}
          <textarea
            ref={first}
            rows={2}
            maxLength={ASK_MAX_TEXT}
            value={f.text}
            onChange={(x) => {
              E.typing();
              setF({ ...f, text: x.target.value });
            }}
          />
        </label>
        {f.kind === 'choice' && !open && (
          <fieldset className="askrows">
            <legend>{L('Odpowiedzi do wyboru', 'Options')}</legend>
            {f.opts.map((o, i) => (
              <div className="askrow" key={i}>
                {marks === 'mine' && (
                  <input
                    type="checkbox"
                    checked={!!f.right[i]}
                    title={L('Poprawna odpowiedź', 'Right answer')}
                    aria-label={L(`Odpowiedź ${i + 1} jest poprawna`, `Option ${i + 1} is right`)}
                    onChange={(x) =>
                      setF({ ...f, right: f.opts.map((_, j) => (j === i ? x.target.checked : !!f.right[j])) })
                    }
                  />
                )}
                <input
                  value={o}
                  maxLength={ASK_MAX_OPT}
                  aria-label={L(`Odpowiedź ${i + 1}`, `Option ${i + 1}`)}
                  placeholder={L(`Odpowiedź ${i + 1}`, `Option ${i + 1}`)}
                  onChange={(x) => opt(i, x.target.value)}
                />
                <button
                  type="button"
                  className="ib"
                  disabled={!i}
                  onClick={() => move(i, -1)}
                  aria-label={L(`Odpowiedź ${i + 1} wyżej`, `Move option ${i + 1} up`)}
                >
                  <ArrowUp size={17} />
                </button>
                <button
                  type="button"
                  className="ib"
                  disabled={i === f.opts.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={L(`Odpowiedź ${i + 1} niżej`, `Move option ${i + 1} down`)}
                >
                  <ArrowDown size={17} />
                </button>
                <button
                  type="button"
                  className="ib"
                  disabled={f.opts.length <= ASK_MIN_OPTS}
                  onClick={() => drop(i)}
                  aria-label={L(`Usuń odpowiedź ${i + 1}`, `Remove option ${i + 1}`)}
                >
                  <X size={17} />
                </button>
              </div>
            ))}
            {f.opts.length < ASK_MAX_OPTS && (
              <button type="button" className="lk" onClick={() => setF({ ...f, opts: [...f.opts, ''] })}>
                <Plus size={16} />
                {L('Dodaj odpowiedź', 'Add an option')}
              </button>
            )}
            <small>
              {marks === 'hidden'
                ? L(
                    'Poprawne odpowiedzi zaznaczył ktoś inny. Widzi je ta osoba i osoby prowadzące tablicę.',
                    'Somebody else marked the right answers. That person and the hosts of the board see them.',
                  )
                : L(
                    'Zaznacz poprawne odpowiedzi, jeśli są. Inni zobaczą je dopiero z wynikiem.',
                    'Tick the right answers, if there are any. Others see them only with the result.',
                  )}
            </small>
          </fieldset>
        )}
        {f.kind === 'scale' && (
          <div className="row">
            <label>
              {L('Co znaczy 1', 'What 1 means')}
              <input
                value={f.lo}
                maxLength={ASK_MAX_END}
                onChange={(x) => {
                  E.typing();
                  setF({ ...f, lo: x.target.value });
                }}
              />
            </label>
            <label>
              {L('Co znaczy 5', 'What 5 means')}
              <input
                value={f.hi}
                maxLength={ASK_MAX_END}
                onChange={(x) => {
                  E.typing();
                  setF({ ...f, hi: x.target.value });
                }}
              />
            </label>
          </div>
        )}
        {f.kind === 'words' && (
          <small>
            {L(
              'Każda osoba wpisze do trzech słów. Te, które się powtarzają, będą większe.',
              'Each person writes up to three words. Those that repeat come out bigger.',
            )}
          </small>
        )}
        <footer>
          <button className="btn">{L('Zapisz', 'Save')}</button>
        </footer>
      </form>
    </Dialog>
  );
}
