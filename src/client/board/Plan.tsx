// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { AskAi } from './Panels';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  LocateFixed,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { Engine } from './engine';
import { type Act, type Plan, type Step, newId } from '../../shared/types';
import { L } from '../i18n';
import { ask, useBoard } from '../ui';
import { Select } from '../Pick';

const ACTS: [Act, () => string, () => string][] = [
  ['talk', () => L('Rozmowa', 'Talk'), () => L('Rozmawiamy.', 'We talk.')],
  [
    'write',
    () => L('Pisanie w ciszy', 'Silent writing'),
    () =>
      L(
        'Każdy pisze swoje karteczki. Inni zobaczą je po tym kroku.',
        'Everyone writes their own notes. Others see them after this step.',
      ),
  ],
  [
    'group',
    () => L('Grupowanie', 'Grouping'),
    () => L('Układamy podobne karteczki obok siebie.', 'We put similar notes together.'),
  ],
  [
    'vote',
    () => L('Głosowanie', 'Voting'),
    () => L('Kliknij karteczki, na które głosujesz.', 'Click the notes you vote for.'),
  ],
];
const act = (a: Act) => ACTS.find((x) => x[0] === a) ?? ACTS[0];

/** The plan of a workshop: steps with a time and an activity. The facilitator edits it here and starts it. */
/** What the facilitator asks the assistant for. The assistant only proposes: frames come as a draft, and nobody but a person starts a step. */
const AI = {
  before: (goal: string) =>
    L(
      `Zaplanuj warsztat na tej tablicy. Cel i warunki: ${goal}\nNajpierw dodaj jedną ramkę na każdy krok (add_elements, ramki obok siebie, około 1200 na 800, w każdej krótka instrukcja dla uczestników jako tekst). Potem zapisz plan narzędziem set_plan: od 3 do 6 kroków, minuty, rodzaj pracy (talk, write, group, vote) i identyfikator ramki kroku. Nie zaczynaj warsztatu. Na końcu napisz mi w dwóch zdaniach, co proponujesz.`,
      `Plan a workshop on this board. Goal and conditions: ${goal}\nFirst add one frame per step (add_elements, frames side by side, about 1200 by 800, each with a short instruction for participants as text). Then write the plan with set_plan: 3 to 6 steps, minutes, kind of work (talk, write, group, vote) and the id of the step's frame. Do not start the workshop. Finish by telling me in two sentences what you propose.`,
    ),
  group: (frame: string) =>
    L(
      `Pogrupuj karteczki w ramce „${frame}” według znaczenia (organize). Nazwij każdą grupę zdaniem, które mówi, co z niej wynika. Nie zmieniaj treści karteczek i żadnej nie usuwaj.`,
      `Group the notes in the frame "${frame}" by meaning (organize). Name each group with a sentence that says what follows from it. Do not change the text of any note and do not delete any.`,
    ),
  after: () =>
    L(
      'Podsumuj ten warsztat. Przeczytaj plan (get_plan), tablicę (get_board) i wynik głosowania (get_votes). Dodaj nową ramkę „Podsumowanie”: dla każdego kroku najważniejsze ustalenia jako krótkie karteczki, osobno wynik głosowania i lista działań. Pisz tylko to, co jest na tablicy; jeśli nie wiadomo, kto ma coś zrobić, napisz „do ustalenia”.',
      'Summarise this workshop. Read the plan (get_plan), the board (get_board) and the voting result (get_votes). Add a new frame "Summary": for every step the main points as short notes, then the voting result and a list of actions. Write only what is on the board; when it is not known who does something, write "to be agreed".',
    ),
};
export function PlanPanel({ E, onClose, askAi }: { E: Engine; onClose: () => void; askAi: AskAi }) {
  useBoard(E, 'meta', 'els', 'aware');
  const p: Plan = E.meta.plan ?? { steps: [] };
  const frames = E.frames();
  const on = !!p.on;
  const total = p.steps.reduce((a, s) => a + s.min, 0);
  const lead = E.leads();
  // the running step is found again by what it is, not by its number: steps before it come and go
  const save = (steps: Step[]) => {
    const cur = on && p.at !== undefined ? p.steps[p.at]?.id : undefined,
      at = steps.findIndex((s) => s.id === cur);
    E.planSet({
      ...p,
      steps,
      at: on && p.at !== undefined ? (at < 0 ? Math.min(p.at, steps.length - 1) : at) : undefined,
      on: on && steps.length > 0,
    });
  };
  const put = (i: number, c: Partial<Step>) => save(p.steps.map((s, k) => (k === i ? { ...s, ...c } : s)));
  const add = () => save([...p.steps, { id: newId(), title: L('Nowy krok', 'New step'), min: 5, act: 'talk' }]);
  const fromFrames = () =>
    save(
      frames
        .filter((f) => !f.skip)
        .map((f) => ({ id: newId(), title: f.text || L('Krok', 'Step'), min: 5, act: 'talk' as Act, frame: f.id })),
    );
  const ai = !E.me.guest && !__TRY__;
  const design = async () => {
    const g = await ask(L('Jaki jest cel warsztatu?', 'What is the workshop for?'), '', {
      text: L(
        'Napisz też, ile macie czasu i ile będzie osób. AI przygotuje ramki i kroki. Wszystko możesz potem zmienić, odrzucić albo cofnąć.',
        'Also say how much time you have and how many people come. AI prepares frames and steps. You can change, reject or undo everything afterwards.',
      ),
      ok: L('Zaproponuj plan', 'Propose a plan'),
    });
    if (g) askAi(AI.before(g), L(`Zaproponuj plan warsztatu: ${g}`, `Propose a workshop plan: ${g}`));
  };
  const move = (i: number, d: number) => {
    const l = [...p.steps];
    const [s] = l.splice(i, 1);
    l.splice(i + d, 0, s);
    const cur = on && p.at !== undefined ? p.steps[p.at].id : null;
    E.planSet({ ...p, steps: l, at: cur ? l.findIndex((x) => x.id === cur) : undefined });
  };
  return (
    <>
      <header>
        <h2>{L('Plan warsztatu', 'Workshop plan')}</h2>
        <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
          <X size={19} />
        </button>
      </header>
      <div className="fbar">
        {!lead ? (
          <p className="hint">
            {L(
              'Plan układa i prowadzi właściciel tablicy albo osoba, która ją współprowadzi.',
              'The owner of the board or a co-host writes the plan and runs it.',
            )}
          </p>
        ) : on ? (
          <button className="btn quiet" onClick={() => E.planGo(null)}>
            <Square size={16} />
            {L('Zakończ warsztat', 'End the workshop')}
          </button>
        ) : (
          <button
            className="btn"
            disabled={!p.steps.length}
            onClick={() => {
              E.planGo(0);
              if (innerWidth < 700) onClose();
            }}
          >
            <Play size={17} />
            {L('Rozpocznij warsztat', 'Start the workshop')}
          </button>
        )}
      </div>
      <fieldset className="list plan" disabled={!lead}>
        {!p.steps.length && (
          <p className="hint">
            {L(
              'Dodaj kroki warsztatu. Każdy ma czas i rodzaj pracy. Gdy klikniesz „Dalej”, wszyscy przechodzą do ramki kroku, rusza timer i zaczyna się praca.',
              'Add the steps of your workshop. Each has a time and a kind of work. When you click "Next", everyone moves to the step\'s frame, the timer starts and the work begins.',
            )}
          </p>
        )}
        {p.steps.map((s, i) => (
          <div key={s.id} className={'st' + (on && p.at === i ? ' now' : '')}>
            <div className="st1">
              <b>{i + 1}</b>
              <input
                value={s.title}
                maxLength={200}
                aria-label={L('Nazwa kroku', 'Step name')}
                onChange={(e) => put(i, { title: e.target.value })}
              />
              <button className="ib" disabled={i === 0} aria-label={L('Wyżej', 'Up')} onClick={() => move(i, -1)}>
                <ArrowUp size={16} />
              </button>
              <button
                className="ib"
                disabled={i === p.steps.length - 1}
                aria-label={L('Niżej', 'Down')}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={16} />
              </button>
              <button
                className="ib"
                aria-label={L('Usuń krok', 'Remove step')}
                disabled={on && p.at === i}
                onClick={() => save(p.steps.filter((_, k) => k !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="st2">
              <label>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={s.min}
                  aria-label={L('Minuty', 'Minutes')}
                  onChange={(e) => put(i, { min: Math.max(0, Math.min(600, Math.round(+e.target.value || 0))) })}
                />
                {' min'}
              </label>
              <Select
                value={s.act}
                aria-label={L('Rodzaj pracy', 'Kind of work')}
                onChange={(e) => put(i, { act: e.target.value as Act })}
              >
                {ACTS.map(([a, n]) => (
                  <option key={a} value={a}>
                    {n()}
                  </option>
                ))}
              </Select>
              <Select
                value={s.frame && E.els.has(s.frame) ? s.frame : ''}
                aria-label={L('Ramka', 'Frame')}
                onChange={(e) => put(i, { frame: e.target.value || undefined })}
              >
                <option value="">{L('Bez ramki', 'No frame')}</option>
                {frames.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.text || L('Ramka', 'Frame')}
                  </option>
                ))}
              </Select>
              {s.act === 'vote' && (
                <label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={s.per ?? 3}
                    aria-label={L('Głosów na osobę', 'Votes per person')}
                    onChange={(e) => put(i, { per: Math.max(1, Math.min(50, Math.round(+e.target.value || 3))) })}
                  />{' '}
                  {L('głosy', 'votes')}
                </label>
              )}
            </div>
            {on && lead && p.at !== i && (
              <button className="lk" onClick={() => E.planGo(i)}>
                {L('Przejdź do tego kroku', 'Go to this step')}
              </button>
            )}
          </div>
        ))}
        <div className="st-add">
          <button className="btn quiet" disabled={p.steps.length >= 40} onClick={add}>
            <Plus size={17} />
            {L('Dodaj krok', 'Add a step')}
          </button>
          {!p.steps.length && frames.length > 0 && (
            <button className="btn quiet" onClick={fromFrames}>
              <ListChecks size={17} />
              {L('Zrób kroki z ramek', 'Make steps from frames')}
            </button>
          )}
          {ai && !p.steps.length && (
            <button className="btn quiet pencil" onClick={design}>
              <Sparkles size={17} />
              {L('Ułóż plan z AI', 'Draft a plan with AI')}
            </button>
          )}
          {ai && !on && p.steps.length > 0 && (
            <button
              className="btn quiet pencil"
              onClick={() => askAi(AI.after(), L('Podsumuj warsztat', 'Summarise the workshop'))}
            >
              <Sparkles size={17} />
              {L('Podsumuj warsztat z AI', 'Summarise the workshop with AI')}
            </button>
          )}
        </div>
        {p.steps.length > 0 && <p className="hint">{L(`Razem: ${total} min.`, `Total: ${total} min.`)}</p>}
      </fieldset>
    </>
  );
}

/** What everybody sees while a workshop runs: which step it is and what to do. The facilitator also gets "Next". */
export function StepBar({ E, askAi }: { E: Engine; askAi: AskAi }) {
  useBoard(E, 'meta', 'ui', 'aware');
  const p = E.meta.plan;
  const s = E.planStep();
  if (!p || !s || p.at === undefined || E.present !== null || E.watching !== null) return null;
  const lead = E.leads();
  const last = p.at === p.steps.length - 1;
  const a = act(s.act);
  return (
    <div className="stepbar" role="status">
      <span className="n">
        {p.at + 1}/{p.steps.length}
      </span>
      <span className="t">
        <b>{s.title}</b>
        <small>{a[2]()}</small>
      </span>
      {s.frame && E.els.has(s.frame) && (
        <button
          className="ib"
          title={L('Pokaż miejsce tego kroku', 'Show where this step is')}
          aria-label={L('Pokaż miejsce tego kroku', 'Show where this step is')}
          onClick={() => E.planFocus()}
        >
          <LocateFixed size={18} />
        </button>
      )}
      {lead && !E.me.guest && !__TRY__ && s.act === 'group' && s.frame && E.els.has(s.frame) && (
        <button
          className="ib pencil"
          title={L('Pogrupuj z AI', 'Group with AI')}
          aria-label={L('Pogrupuj z AI', 'Group with AI')}
          onClick={() =>
            askAi(
              AI.group(E.els.get(s.frame!)!.text || ''),
              L('Pogrupuj karteczki w tej ramce', 'Group the notes in this frame'),
            )
          }
        >
          <Sparkles size={18} />
        </button>
      )}
      {lead && (
        <>
          <button
            className="ib"
            disabled={p.at === 0}
            aria-label={L('Poprzedni krok', 'Previous step')}
            onClick={() => E.planGo(p.at! - 1)}
          >
            <ChevronLeft size={19} />
          </button>
          <button className="btn next" onClick={() => E.planGo(last ? null : p.at! + 1)}>
            {last ? L('Zakończ', 'Finish') : L('Dalej', 'Next')}
            {!last && <ChevronRight size={18} />}
          </button>
        </>
      )}
    </div>
  );
}
