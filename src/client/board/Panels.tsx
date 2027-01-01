// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  Crosshair,
  MessageSquare,
  PenLine,
  Pencil,
  Plug,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { Engine } from './engine';
import type { Thread } from '../../shared/types';
import { bounds, pinAt, union } from '../../shared/geometry';
import { iconOf, titleOf } from './List';
import { api, ApiError } from '../api';
import { ago, L, lang, plural, two } from '../i18n';
import { sure, ask, initials, toast, useBoard } from '../ui';
import { Settings } from '../pages/Settings';
import { ROLES, roleById } from '../../shared/roles';
import { Select } from '../Pick';
import { memo } from '../memo';

const Head = ({ title, onClose, extra }: { title: string; onClose: () => void; extra?: ReactNode }) => (
  <header>
    <h2>{title}</h2>
    {extra}
    <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
      <X size={19} />
    </button>
  </header>
);

// ---- assistant. The conversation stays in this tab and is not stored on the server.
/** A request that comes from a button. `show` = what the person sees in the talk, `text` = the full instruction for the model. */
export interface Seed {
  text: string;
  show?: string;
  n: number;
}
export type AskAi = (text: string, show?: string) => void;
interface M {
  role: 'user' | 'assistant';
  text: string;
  show?: string;
  steps?: { name: string; ok?: boolean }[];
  err?: boolean;
  took?: number;
  sel?: string[];
}
/** What the assistant is doing now. `at` = when the model last gave a sign, `net` = when our server did. */
interface Live {
  s: 'send' | 'wait' | 'next' | 'think' | 'write' | 'prepare' | 'run';
  name?: string;
  n?: number;
  start: number;
  at: number;
  net: number;
}
const talks = new Map<string, M[]>();
const STEP: Record<string, [string, string]> = {
  get_board: ['Czyta tablicę', 'Reads the board'],
  view_board: ['Ogląda tablicę', 'Looks at the board'],
  add_elements: ['Dodaje elementy', 'Adds elements'],
  add_diagram: ['Rysuje diagram', 'Draws a diagram'],
  update_elements: ['Zmienia elementy', 'Changes elements'],
  organize: ['Układa', 'Organises'],
  delete_elements: ['Usuwa', 'Deletes'],
  add_template: ['Dodaje szablon', 'Adds a template'],
  list_templates: ['Przegląda szablony', 'Browses templates'],
  comment: ['Komentuje', 'Comments'],
  timer: ['Ustawia timer', 'Sets the timer'],
  read_document: ['Czyta PDF', 'Reads the PDF'],
  get_votes: ['Czyta wyniki głosowania', 'Reads the vote'],
};
/** Standing agents of this board. Everybody sees how to call them; people who can edit put them here, on their own key. */
function Standing({ E, prov }: { E: Engine; prov: string }) {
  const [l, set] = useState<any[]>([]);
  const [role, setRole] = useState('');
  const [extra, setExtra] = useState('');
  const [err, setErr] = useState('');
  const load = () =>
    api(`/boards/${E.id}/agents`)
      .then(set)
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const free = ROLES.filter((r) => !l.some((a) => a.role === r.id));
  const pick = free.find((r) => r.id === role) ?? free[0];
  const name = (r: { pl: string; en: string }) => '@' + (lang === 'pl' ? r.pl : r.en);
  const add = async () => {
    setErr('');
    try {
      await api(`/boards/${E.id}/agents`, {
        body: { role: pick!.id, provider: prov, extra: extra.trim() || undefined },
      });
      setExtra('');
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (!l.length && !E.can('edit')) return null;
  return (
    <details className="standing" open={l.length > 0}>
      <summary>
        {L('Stali agenci', 'Standing agents')}
        {l.length > 0 && ` (${l.length})`}
      </summary>
      <p>
        {L(
          'Odpowiadają tylko wtedy, gdy ktoś ich zawoła w komentarzu, na przykład „@skryba zapisz ustalenia”. Pracują na kluczu osoby, która ich dodała.',
          'They answer only when somebody calls them in a comment, for example "@scribe write down what we agreed". They run on the key of the person who added them.',
        )}
      </p>
      <ul className="plain">
        {l.map((a) => {
          const r = roleById(a.role);
          return (
            r && (
              <li key={a.id}>
                <span>
                  <b>{name(r)}</b>
                  <small>
                    {L(r.aboutPl, r.aboutEn)} {L('Dodał(a): ', 'Added by: ')}
                    {a.by}
                  </small>
                </span>
                {(a.mine || E.can('owner')) && (
                  <button
                    className="ib"
                    aria-label={L('Usuń agenta ', 'Remove agent ') + name(r)}
                    onClick={async () => {
                      await api(`/boards/${E.id}/agents/${a.id}`, { method: 'DELETE' });
                      load();
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            )
          );
        })}
      </ul>
      {E.can('edit') &&
        pick &&
        (prov ? (
          <div className="standing-add">
            <Select aria-label={L('Rola', 'Role')} value={pick.id} onChange={(e) => setRole(e.target.value)}>
              {free.map((r) => (
                <option key={r.id} value={r.id}>
                  {name(r)}: {L(r.aboutPl, r.aboutEn)}
                </option>
              ))}
            </Select>
            <input
              aria-label={L('Dodatkowa wskazówka', 'Extra instruction')}
              placeholder={L('Dodatkowa wskazówka (niekonieczna)', 'Extra instruction (optional)')}
              maxLength={500}
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <button type="button" className="btn quiet" onClick={add}>
              {L('Dodaj agenta', 'Add agent')}
            </button>
          </div>
        ) : (
          <p>
            {L('Żeby dodać agenta, wybierz najpierw model poniżej.', 'To add an agent, choose a model below first.')}
          </p>
        ))}
      {err && <p className="err">{err}</p>}
    </details>
  );
}
/** One line under the answer: what happens now, for how long, and an honest word when nothing comes. */
function Doing({ live, model }: { live: Live; model: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const now = Date.now();
  const all = Math.max(0, Math.round((now - live.start) / 1000)),
    quiet = Math.round((now - live.at) / 1000);
  const step = live.name ? L(...(STEP[live.name] ?? [live.name, live.name])) : '';
  const what =
    live.s === 'send'
      ? L('Wysyła prośbę', 'Sending the request')
      : live.s === 'wait'
        ? L(`Czeka na model ${model}`, `Waiting for ${model}`)
        : live.s === 'next'
          ? L('Model sprawdza wynik i planuje dalej', 'The model checks the result and plans on')
          : live.s === 'think'
            ? L('Model myśli', 'The model is thinking')
            : live.s === 'write'
              ? L('Pisze odpowiedź', 'Writing the answer')
              : live.s === 'run'
                ? step
                : `${step}, ${live.n ? L(`przygotowane: ${live.n}`, `prepared: ${live.n}`) : L('przygotowuje', 'preparing')}`;
  const lost = now - live.net > 16000,
    slow = live.s !== 'run' && quiet >= 20;
  return (
    <div className="doing">
      <i className="spin" />
      <span role="status">{what}</span>
      <small>{all < 60 ? `${all} s` : `${Math.floor(all / 60)} min ${all % 60} s`}</small>
      {(lost || slow) && (
        <p>
          {lost
            ? L(
                'Brak połączenia z serwerem tablicy. Sprawdź internet albo zatrzymaj i spróbuj jeszcze raz.',
                'No connection to the board server. Check your internet, or stop and try again.',
              )
            : L(
                `Model nic nie przysłał od ${quiet} s. Darmowe i lokalne modele bywają wolne. Możesz poczekać albo zatrzymać i wybrać inny.`,
                `Nothing from the model for ${quiet} s. Free and local models can be slow. You can wait, or stop and choose another one.`,
              )}
        </p>
      )}
    </div>
  );
}
/** The person's own agent on this board (Claude Code or another program) and the private talk with it. The server keeps it, so it is there after a reload. */
interface Mine {
  agent: { name: string; s: 'wait' | 'work' | 'stop'; doing: string; since: number; seen: number } | null;
  msgs: {
    id: string;
    by: 'me' | 'agent';
    name: string;
    text: string;
    at: number;
    taken: number | null;
    sel?: string[];
  }[];
  off: number;
}
const seenKey = (id: string) => 'kb-talk-' + id;
/** A dot on the AI button when the agent has answered and the talk is not open. */
export function AgentDot({ id, open }: { id: string; open: boolean }) {
  const t = useTalk(id, true, 60e3);
  const l = t?.msgs[t.msgs.length - 1];
  useEffect(() => {
    if (open && l) memo.set(seenKey(id), String(l.at));
  }, [open, l?.id]);
  return !open && l?.by === 'agent' && l.at > +(memo.get(seenKey(id)) ?? 0) ? (
    <i className="dotnew" role="status" aria-label={L('Agent odpisał', 'The agent has answered')} />
  ) : null;
}
export function useTalk(id: string, on = true, every = 20e3) {
  const [t, set] = useState<Mine | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true,
      asked = 0,
      shown = 0;
    const load = () => {
      const n = ++asked;
      return api(`/boards/${id}/talk`)
        .then((r) => {
          if (!live || n < shown) return;
          shown = n;
          set({ ...r, off: r.now - Date.now() });
        })
        .catch(() => {});
    };
    load();
    addEventListener('kb-talk', load);
    const h = setInterval(load, every);
    return () => {
      live = false;
      clearInterval(h);
      removeEventListener('kb-talk', load);
    };
  }, [id, on]);
  return t;
}
const short = (n: string) => n.replace(/ \([^)]*\)$/, '');
/** What the agent changed before this answer, with the way back right under it. */
function Did({ E, name, from, to }: { E: Engine; name: string; from: number; to: number }) {
  useBoard(E, 'meta');
  const l = E.changes.filter((c) => c.by === name && c.at > from && c.at <= to + 1000);
  if (!l.length) return null;
  const wait = l.filter((c) => c.status === 'pending'),
    done = l.filter((c) => c.status === 'applied' || c.status === 'accepted'),
    n = l.reduce((s, c) => s + c.ops.length, 0);
  const b = union(
    l
      .filter((c) => !['undone', 'rejected'].includes(c.status))
      .map((c) => E.changeBox(c))
      .filter((x) => !!x),
  );
  return (
    <div className="did">
      <small>
        {plural(n, 'zmiana', 'zmiany', 'zmian', 'change', 'changes')}
        {!wait.length && !done.length && L(', cofnięte', ', undone')}
      </small>
      {b && (
        <button className="lk" onClick={() => E.zoomTo(b)}>
          {L('Pokaż', 'Show')}
        </button>
      )}
      {E.can('edit') &&
        (wait.length > 0 ? (
          <>
            <button className="lk" onClick={() => wait.forEach((c) => E.decide(c, true))}>
              {L('Przyjmij', 'Accept')}
            </button>
            <button className="lk red" onClick={() => wait.forEach((c) => E.decide(c, false))}>
              {L('Odrzuć', 'Reject')}
            </button>
          </>
        ) : (
          done.length > 0 && (
            <button className="lk" onClick={() => done.forEach((c) => E.revert(c))}>
              {L('Cofnij', 'Undo')}
            </button>
          )
        ))}
    </div>
  );
}
function AgentLine({ E, t }: { E: Engine; t: Mine }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const h = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(h);
  }, []);
  const a = t.agent;
  if (!a) return null;
  const now = Date.now() + t.off,
    all = Math.max(0, Math.round((now - a.since) / 1000)),
    quiet = Math.round((now - a.seen) / 1000);
  const post = (p: string) => api(`/boards/${E.id}/talk/${p}`, { method: 'POST' }).catch((e) => toast(e.message));
  const what =
    a.s === 'wait'
      ? L('czeka na wiadomość', 'waits for a message')
      : a.s === 'stop'
        ? L('kończy krok i się zatrzyma', 'finishes this step and stops')
        : a.doing
          ? L(...(STEP[a.doing] ?? ['Pracuje', 'Working'])).toLowerCase()
          : L('myśli', 'thinking');
  const bye = (
    <button
      className="lk"
      aria-label={L('Zakończ rozmowę z agentem', 'End the session with the agent')}
      onClick={async () => {
        if (
          await sure(
            L(
              'Agent wyjdzie z tablicy. Zaprosisz go znowu w każdej chwili. To, co zrobił, zostaje.',
              'The agent leaves the board. You can invite it again any time. What it did stays.',
            ),
            { title: L('Zakończyć rozmowę z agentem?', 'End the session with the agent?'), ok: L('Zakończ', 'End') },
          )
        )
          post('end');
      }}
    >
      {L('Zakończ', 'End')}
    </button>
  );
  return (
    <div className={'mate is-' + a.s}>
      <i className={a.s === 'wait' ? 'dot' : 'spin'} />
      <p role="status">
        <b>{short(a.name)}</b> {what}
        {a.s !== 'wait' && (
          <small> {all < 60 ? `${all}\u00a0s` : `${Math.floor(all / 60)}\u00a0min ${all % 60}\u00a0s`}</small>
        )}
      </p>
      {a.s === 'work' ? (
        <button className="lk" onClick={() => post('stop')}>
          {L('Zatrzymaj', 'Stop')}
        </button>
      ) : (
        bye
      )}
      {a.s !== 'wait' && quiet >= 90 && (
        <p className="late">
          {L(
            `Od ${Math.floor(quiet / 60)} min ${quiet % 60} s nic nie zrobił na tablicy. Zajrzyj do jego okna: może czeka na Twoją zgodę.`,
            `It has done nothing on the board for ${Math.floor(quiet / 60)} min ${quiet % 60} s. Look at its window: it may be waiting for your permission.`,
          )}{' '}
          {a.s === 'work' && bye}
        </p>
      )}
    </div>
  );
}
/** What went along with a message: the elements selected then, or the comment it was written in. Opens into a list; a name shows its element on the board. */
function Sent({ E, ids = [] }: { E: Engine; ids?: string[] }) {
  useBoard(E, 'els', 'meta');
  const [open, setOpen] = useState(false);
  const els = ids.filter((x) => !x.startsWith('thread:')),
    th = ids.find((x) => x.startsWith('thread:'))?.slice(7);
  if (!ids.length) return null;
  const has = els.filter((x) => E.els.has(x) && E.vis(x)),
    gone = els.length - has.length;
  const show = (l: string[]) => {
    const b = union(l.map((x) => bounds(E.els.get(x)!, E.get)));
    E.select(l);
    if (b) E.zoomTo(b, { max: Math.max(1, E.cam.z) });
  };
  return (
    <div className="sent">
      {th &&
        (E.threads.some((t) => t.id === th) ? (
          <button className="lk" onClick={() => E.openThread(th, true)}>
            <MessageSquare size={14} />
            {L('Napisane w komentarzu', 'Written in a comment')}
          </button>
        ) : (
          <small>{L('Napisane w komentarzu, którego już nie ma', 'Written in a comment that is gone')}</small>
        ))}
      {els.length > 0 && (
        <>
          <button className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Crosshair size={14} />
            {L('Zaznaczone: ', 'Selected: ')}
            {els.length}
          </button>
          {open && (
            <ul className="plain">
              {has.slice(0, 30).map((x) => {
                const e = E.els.get(x)!,
                  Icon = iconOf(e);
                return (
                  <li key={x}>
                    <button onClick={() => show([x])}>
                      <Icon size={14} />
                      <span>{titleOf(E, e)}</span>
                    </button>
                  </li>
                );
              })}
              {has.length > 30 && (
                <li>
                  <small>+{has.length - 30}</small>
                </li>
              )}
              {gone > 0 && (
                <li>
                  <small>
                    {L('Już niedostępne: ', 'No longer available: ')}
                    {gone}
                  </small>
                </li>
              )}
              {has.length > 1 && (
                <li>
                  <button className="all" onClick={() => show(has)}>
                    {L('Zaznacz je znowu', 'Select them again')}
                  </button>
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
type AiProps = { E: Engine; seed: Seed | null; onClose: () => void; onAgent: () => void };
/** The talk with AI, or why there is none here: what is on the board goes to an AI company only when its owner agrees. */
export function AiPanel(p: AiProps) {
  useBoard(p.E, 'ui');
  if (p.E.mayAi()) return <AiTalk {...p} />;
  return (
    <>
      <Head title="AI" onClose={p.onClose} />
      <div className="hint">
        <p>
          {L(
            'Właściciel tej tablicy nie zezwolił innym na używanie własnego AI. Treść tablicy trafiłaby wtedy do firmy, której nie wybrał.',
            'The owner of this board has not allowed others to use their own AI. What is on the board would then go to a company the owner has not chosen.',
          )}
        </p>
        <p>
          {L(
            'Może to zmienić tylko właściciel, w oknie „Udostępnij”.',
            'Only the owner can change this, in the “Share” window.',
          )}
        </p>
      </div>
    </>
  );
}
function AiTalk({ E, seed, onClose, onAgent }: AiProps) {
  useBoard(E, 'ui');
  const [ms, setMs] = useState<M[]>(() => talks.get(E.id) ?? []);
  const [q, setQ] = useState('');
  const [live, setLive] = useState<Live | null>(null);
  const busy = !!live;
  const [pv, setPv] = useState<any[] | null>(null);
  const [cur, setCur] = useState(() => memo.get('kb-prov') ?? '');
  const [apply, setApply] = useState(() => memo.get('kb-apply') === '1');
  const [cfg, setCfg] = useState(false);
  const ac = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const used = useRef(0);
  const t = useTalk(E.id);
  const [to, setTo] = useState<'agent' | 'model' | null>(null);
  const here = !!t?.agent;
  const was = useRef(false);
  useEffect(() => {
    if (here && !was.current) setTo('agent');
    was.current = here;
  }, [here]);
  const mode = to ?? (here || (t?.msgs.length && pv?.length === 0) ? 'agent' : 'model');
  const nobody = pv?.length === 0 && !!t && !t.agent && !t.msgs.length;
  const ordered = useRef(false);
  const order = async (text: string, show?: string) => {
    if (!text.trim() || ordered.current) return;
    ordered.current = true;
    try {
      await api(`/boards/${E.id}/talk`, {
        body: { text: (show ?? text).trim(), how: show ? text : undefined, sel: [...E.sel].slice(0, 200) },
      });
      setQ('');
    } catch (e) {
      toast((e as Error).message);
    }
    ordered.current = false;
  };
  const go = (text: string) => (mode === 'agent' ? order(text) : send(text));
  const [prov, model] = cur.split('|');
  const load = () =>
    api('/providers')
      .then((l) => {
        setPv(l);
        setCur((c) => {
          const [i, m] = c.split('|');
          const p = l.find((x: any) => x.id === i);
          return p ? (m && p.models.includes(m) && m !== p.model ? c : p.id) : (l[0]?.id ?? '');
        });
      })
      .catch(() => setPv([]));
  useEffect(() => {
    load();
    addEventListener('kb-models', load);
    return () => removeEventListener('kb-models', load);
  }, []);
  useEffect(() => {
    talks.set(E.id, ms);
    end.current?.scrollIntoView({ block: 'end' });
  }, [ms, live?.s, t?.msgs.length, mode]);
  useEffect(() => () => ac.current?.abort(), []);
  const send = async (text: string, show?: string) => {
    if (!text.trim() || busy) return;
    if (!cur) {
      setCfg(true);
      return;
    }
    const hist: M[] = [...ms.filter((m) => !m.err), { role: 'user', text: text.trim(), show, sel: [...E.sel] }];
    setMs([...hist, { role: 'assistant', text: '', steps: [] }]);
    setQ('');
    const start = Date.now();
    let got = false,
      bad = false;
    setLive({ s: 'send', start, at: start, net: start });
    const now = (o: Partial<Live>) => setLive((v) => v && { ...v, net: Date.now(), at: Date.now(), ...o });
    const c = (ac.current = new AbortController());
    const upd = (f: (m: M) => M) => setMs((l) => [...l.slice(0, -1), f(l[l.length - 1])]);
    try {
      const r = await fetch(`/api/boards/${E.id}/ai`, {
        method: 'POST',
        signal: c.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: prov,
          model,
          apply,
          lang,
          selection: [...E.sel],
          messages: hist.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error ?? 'http_' + r.status, r.status);
      const rd = r.body!.getReader();
      const d = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        buf += d.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!l.startsWith('data:')) continue;
          const e = JSON.parse(l.slice(5));
          if (e.t === 'text') {
            if (e.d.trim()) got = true;
            upd((m) => ({ ...m, text: m.text + e.d }));
          } else if (e.t === 'beat') setLive((v) => v && { ...v, net: Date.now() });
          else if (e.t === 'wait') now({ s: e.step ? 'next' : 'wait', name: undefined, n: undefined });
          else if (e.t === 'live') now(e.s ? { s: e.s, name: e.name, n: e.n } : {});
          else if (e.t === 'tool') {
            got = true;
            now({ s: 'run', name: e.name });
            upd((m) => ({ ...m, steps: [...(m.steps ?? []), { name: e.name }] }));
          } else if (e.t === 'did')
            upd((m) => ({ ...m, steps: m.steps?.map((s, k, l) => (k === l.length - 1 ? { ...s, ok: e.ok } : s)) }));
          else if (e.t === 'error')
            ((bad = true), upd((m) => ({ ...m, text: (m.text + '\n' + two(e.message)).trim(), err: true })));
        }
      }
      if (!got && !bad)
        upd((m) => ({
          ...m,
          text: L(
            'Model nic nie odpowiedział. Spróbuj jeszcze raz albo wybierz inny model.',
            'The model gave no answer. Try again or choose another model.',
          ),
          err: true,
        }));
    } catch (e) {
      if ((e as Error).name === 'AbortError')
        upd((m) => ({ ...m, text: `${m.text.trim()}\n${L('Zatrzymano.', 'Stopped.')}`.trim() }));
      else upd((m) => ({ ...m, text: (m.text + '\n' + (e as Error).message).trim(), err: true }));
    } finally {
      setLive(null);
      upd((m) => (m?.role === 'assistant' ? { ...m, took: Math.round((Date.now() - start) / 1000) } : m));
    }
  };
  useEffect(() => {
    if (seed && seed.n !== used.current && pv && t) {
      used.current = seed.n;
      if (mode === 'agent' || !pv.length) {
        setTo('agent');
        order(seed.text, seed.show);
      } else send(seed.text, seed.show);
    }
  }, [seed, pv, t]);
  const ideas = E.order.length
    ? [
        L('Co jest tu najważniejsze? Trzy zdania.', 'What matters most here? Three sentences.'),
        L('Pogrupuj karteczki według znaczenia.', 'Group the notes by meaning.'),
        L('Czego brakuje na tej tablicy?', 'What is missing on this board?'),
      ]
    : [
        L('Przygotuj retro na 45 minut dla zespołu płatności.', 'Set up a 45-minute retro for a payments team.'),
        L('Narysuj przepływ zwrotu płatności kartą.', 'Draw the flow of a card refund.'),
        L('Zrób mapę myśli: wdrożenie Kanbana.', 'Make a mind map: introducing Kanban.'),
      ];
  return (
    <>
      <Head
        title="AI"
        onClose={onClose}
        extra={
          (mode === 'agent' ? !!t?.msgs.length : ms.length > 0) && (
            <button
              className="lk"
              onClick={() =>
                mode === 'agent'
                  ? sure(
                      L(
                        'Zniknie tylko rozmowa. Tablica się nie zmieni.',
                        'Only the talk goes away. The board stays as it is.',
                      ),
                      {
                        title: L('Wyczyścić rozmowę z agentem?', 'Clear the talk with the agent?'),
                        ok: L('Wyczyść', 'Clear'),
                      },
                    )
                      .then((y) => {
                        if (y) return api(`/boards/${E.id}/talk`, { method: 'DELETE' });
                      })
                      .catch((e) => toast(e.message))
                  : setMs([])
              }
            >
              {mode === 'agent' ? L('Wyczyść rozmowę', 'Clear the talk') : L('Nowa rozmowa', 'New chat')}
            </button>
          )
        }
      />
      {mode === 'agent' && t && <AgentLine E={E} t={t} />}
      {mode === 'agent' && t ? (
        <div className="chat">
          {!t.msgs.length && (
            <div className="ideas">
              <p>
                {L(
                  `Napisz do agenta jak na czacie. Widzi tę tablicę i to, co zaznaczysz. Rozmowę widzisz tylko Ty.`,
                  `Write to the agent as in a chat. It sees this board and what you select. Only you see this talk.`,
                )}
              </p>
              {ideas.map((i) => (
                <button key={i} onClick={() => order(i)}>
                  {i}
                </button>
              ))}
            </div>
          )}
          {t.msgs.map((m, i) => (
            <div key={m.id} className={'m ' + (m.by === 'me' ? 'user' : 'assistant')}>
              <p>{m.text}</p>
              {m.by === 'me' && <Sent E={E} ids={m.sel} />}
              {m.by === 'me' && (!m.taken || m.taken < 0) && (
                <small className="took">
                  {m.taken
                    ? L('pominięta, bo praca została zatrzymana', 'skipped, because the work was stopped')
                    : t.agent
                      ? L('przeczyta za chwilę', 'it reads this in a moment')
                      : L('czeka na agenta', 'waits for the agent')}
                </small>
              )}
              {m.by === 'agent' && (
                <Did
                  E={E}
                  name={m.name}
                  from={
                    t.msgs
                      .slice(0, i)
                      .reverse()
                      .find((x) => x.by === 'agent')?.at ?? 0
                  }
                  to={m.at}
                />
              )}
            </div>
          ))}
          {!t.agent && (
            <div className="note">
              <p>
                {t.msgs.some((m) => m.by === 'me' && !m.taken)
                  ? L(
                      'Agenta nie ma jeszcze na tablicy. Gdy wejdzie, od razu przeczyta Twoją wiadomość.',
                      'The agent is not on the board yet. When it comes, it reads your message at once.',
                    )
                  : L('Agenta nie ma teraz na tablicy.', 'The agent is not on the board now.')}
              </p>
              <button className="btn quiet" onClick={onAgent}>
                <Plug size={17} />
                {L('Zaproś agenta', 'Invite an agent')}
              </button>
              {pv?.length === 0 && (
                <button className="lk" onClick={() => setCfg(true)}>
                  {L('Wolę klucz do modelu', 'I prefer a key to a model')}
                </button>
              )}
            </div>
          )}
          <div ref={end} />
        </div>
      ) : (
        <div className="chat">
          {nobody ? (
            <div className="note pickai">
              <h3>{L('Kto ma Ci pomóc?', 'Who should help you?')}</h3>
              <section>
                <b>{L('Twój agent', 'Your own agent')}</b>
                <p>
                  {L(
                    'Masz Claude Code albo innego agenta? Wejdzie na tablicę jak uczestnik i będziesz pisać do niego tutaj. Bez klucza.',
                    'Do you have Claude Code or another agent? It joins the board like a participant and you write to it here. No key needed.',
                  )}
                </p>
                <button className="btn" onClick={onAgent}>
                  <Bot size={17} />
                  {L('Zaproś agenta', 'Invite an agent')}
                </button>
              </section>
              <section>
                <b>{L('Wbudowany asystent', 'The built-in assistant')}</b>
                <p>
                  {L(
                    'Działa od razu, bez innych programów. Potrzebuje klucza do modelu. Są też darmowe: w ustawieniach jest krótki poradnik.',
                    'Works at once, without other programs. It needs a key to a model. There are free ones too: the settings have a short guide.',
                  )}
                </p>
                <button className="btn quiet" onClick={() => setCfg(true)}>
                  {L('Dodaj klucz lub model', 'Add a key or model')}
                </button>
              </section>
            </div>
          ) : (
            !ms.length && (
              <div className="ideas">
                {ideas.map((i) => (
                  <button key={i} onClick={() => send(i)}>
                    {i}
                  </button>
                ))}
              </div>
            )
          )}
          {ms.map((m, i) => (
            <div key={i} className={'m ' + m.role + (m.err ? ' err' : '')}>
              {m.steps && m.steps.length > 0 && (
                <div className="steps">
                  {m.steps.map((s, k) => (
                    <span key={k} className={s.ok === false ? 'no' : ''}>
                      {s.ok === undefined && busy && i === ms.length - 1 ? (
                        <i className="spin" />
                      ) : s.ok === false ? (
                        <RotateCcw size={13} />
                      ) : (
                        <Check size={13} />
                      )}
                      {L(...(STEP[s.name] ?? [s.name, s.name]))}
                      {s.ok === false && L(' (poprawia)', ' (retrying)')}
                    </span>
                  ))}
                </div>
              )}
              {m.text.trim() && <p>{(m.show ?? m.text).trim().replace(/\n{3,}/g, '\n\n')}</p>}
              {m.role === 'user' && <Sent E={E} ids={m.sel} />}
              {live && i === ms.length - 1 ? (
                <Doing live={live} model={model || pv?.find((x) => x.id === prov)?.model || ''} />
              ) : (
                m.role === 'assistant' && !!m.took && <small className="took">{m.took} s</small>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
      )}
      {mode === 'model' && !nobody && <Standing E={E} prov={prov} />}
      {!nobody && (
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            go(q);
          }}
        >
          {E.sel.size > 0 && (
            <small>
              {plural(
                E.sel.size,
                'zaznaczony element',
                'zaznaczone elementy',
                'zaznaczonych elementów',
                'selected element',
                'selected elements',
              )}
            </small>
          )}
          <textarea
            rows={3}
            value={q}
            placeholder={
              mode === 'agent'
                ? L('Napisz do agenta', 'Write to the agent')
                : L('Napisz, co zrobić na tablicy', 'Say what to do on the board')
            }
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                go(q);
              }
            }}
          />
          <div className="row">
            {mode === 'model' && E.can('edit') && (
              <button
                type="button"
                className={'mode' + (apply ? '' : ' on')}
                onClick={() => {
                  memo.set('kb-apply', apply ? '0' : '1');
                  setApply(!apply);
                }}
                title={L('Przełącz sposób pracy', 'Switch mode')}
              >
                <PenLine size={15} />
                {apply ? L('Zmienia od razu', 'Changes at once') : L('Najpierw propozycja', 'Drafts first')}
              </button>
            )}
            <Select
              value={mode === 'agent' ? '@' : cur}
              aria-label={L('Do kogo piszesz', 'Who you write to')}
              onChange={(e) => {
                if (e.target.value === '+') setCfg(true);
                else if (e.target.value === '@+') onAgent();
                else if (e.target.value === '@') setTo('agent');
                else {
                  setTo('model');
                  setCur(e.target.value);
                  memo.set('kb-prov', e.target.value);
                }
              }}
            >
              {here || !!t?.msgs.length ? (
                <option value="@">
                  {t?.agent ? short(t.agent.name) : L('Twój agent (nieobecny)', 'Your agent (away)')}
                </option>
              ) : (
                <option value="@+">{L('Zaproś agenta…', 'Invite an agent…')}</option>
              )}
              {!cur && mode === 'model' && <option value="">{L('Brak modelu', 'No model')}</option>}
              {pv?.map((p) => (
                <optgroup key={p.id} label={p.label}>
                  {p.models.map((m: string) => (
                    <option key={m} value={m === p.model ? p.id : `${p.id}|${m}`}>
                      {m}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value="+">{L('Ustawienia modeli…', 'Model settings…')}</option>
            </Select>
            {busy && mode === 'model' ? (
              <button
                type="button"
                className="go"
                onClick={() => ac.current?.abort()}
                aria-label={L('Zatrzymaj', 'Stop')}
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : (
              <button className="go" disabled={!q.trim()} aria-label={L('Wyślij', 'Send')}>
                <ArrowUp size={18} />
              </button>
            )}
          </div>
        </form>
      )}
      {cfg && (
        <Settings
          tab="ai"
          onClose={() => {
            setCfg(false);
            load();
          }}
        />
      )}
    </>
  );
}

// ---- comments
const mention = (t: string) =>
  t.split(/(@(?:agent|ai)\b)/i).map((x, i) =>
    /^@(agent|ai)$/i.test(x) ? (
      <b key={i} className="at">
        {x}
      </b>
    ) : (
      x
    ),
  );
function Say({ onSend, ph, auto }: { onSend: (t: string) => Promise<any>; ph: string; auto?: boolean }) {
  const [t, set] = useState('');
  const [b, setB] = useState(false);
  const go = async () => {
    if (!t.trim() || b) return;
    setB(true);
    try {
      await onSend(t.trim());
      set('');
    } catch (e) {
      toast((e as Error).message);
    }
    setB(false);
  };
  return (
    <form
      className="say"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <textarea
        autoFocus={auto}
        rows={2}
        value={t}
        placeholder={ph}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            go();
          }
        }}
      />
      <button className="go" disabled={!t.trim() || b} aria-label={L('Wyślij', 'Send')}>
        <ArrowUp size={17} />
      </button>
    </form>
  );
}
function Line({ E, t, m }: { E: Engine; t: Thread; m: Thread['msgs'][0] }) {
  const [ed, setEd] = useState<string | null>(null);
  const mine = m.uid === E.me.id && !m.agent,
    may = mine || E.role === 'owner';
  const url = `/boards/${E.id}/comments/${t.id}/${m.id}`;
  const run = (p: Promise<any>) => p.then(() => setEd(null)).catch((e) => toast(e.message));
  return (
    <div className="msg">
      <b className={m.agent ? 'bot' : ''}>
        {m.agent && <Bot size={13} />}
        {m.by}
      </b>
      <time>
        {ago(m.at)}
        {m.edited && L(', poprawione', ', edited')}
      </time>
      {may && ed === null && (
        <span className="own">
          {mine && (
            <button onClick={() => setEd(m.text)} aria-label={L('Popraw', 'Edit')}>
              <Pencil size={14} />
            </button>
          )}
          <button
            onClick={async () => {
              if (
                t.msgs.length > 1 ||
                (await sure(L('Usunąć ten komentarz?', 'Delete this comment?'), {
                  ok: L('Usuń', 'Delete'),
                  danger: true,
                }))
              )
                run(api(url, { method: 'DELETE' }));
            }}
            aria-label={L('Usuń', 'Delete')}
          >
            <Trash2 size={14} />
          </button>
        </span>
      )}
      {ed === null ? (
        <p>{mention(m.text)}</p>
      ) : (
        <form
          className="say"
          onSubmit={(e) => {
            e.preventDefault();
            if (ed.trim()) run(api(url, { method: 'PATCH', body: { text: ed } }));
          }}
        >
          <textarea
            autoFocus
            rows={2}
            value={ed}
            aria-label={L('Popraw komentarz', 'Edit the comment')}
            onChange={(e) => setEd(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') setEd(null);
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (ed.trim()) run(api(url, { method: 'PATCH', body: { text: ed } }));
              }
            }}
          />
          <button className="go" aria-label={L('Zapisz', 'Save')}>
            <Check size={17} />
          </button>
        </form>
      )}
    </div>
  );
}
const say = (E: Engine, t: Thread, b: { text?: string; resolve?: boolean }) =>
  api(`/boards/${E.id}/comments`, { body: { thread: t.id, ...b } });
function Replies({ E, t, from = 0, after }: { E: Engine; t: Thread; from?: number; after?: () => void }) {
  const mine = E.role === 'owner' || t.msgs[0]?.uid === E.me.id;
  return (
    <>
      {t.msgs.slice(from).map((m) => (
        <Line key={m.id} E={E} t={t} m={m} />
      ))}
      {E.can('comment') && (
        <>
          <Say
            onSend={(text) => say(E, t, { text })}
            ph={L('Odpowiedz. Napisz @agent, żeby poprosić agenta.', 'Reply. Write @agent to ask an agent.')}
          />
          <div className="row">
            <button
              className="lk"
              onClick={() =>
                say(E, t, { resolve: !t.done })
                  .then(() => {
                    after?.();
                  })
                  .catch((e) => toast(e.message))
              }
            >
              {t.done ? L('Otwórz ponownie', 'Reopen') : L('Załatwione', 'Resolve')}
            </button>
            {mine && (
              <button
                className="lk red"
                onClick={async () => {
                  if (
                    await sure(L('Usunąć cały wątek?', 'Delete the whole thread?'), {
                      ok: L('Usuń', 'Delete'),
                      danger: true,
                    })
                  )
                    api(`/boards/${E.id}/comments/${t.id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
                }}
              >
                {L('Usuń', 'Delete')}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
const About = ({ E, el }: { E: Engine; el?: string }) => {
  const e = el ? E.els.get(el) : undefined;
  const Icon = e ? iconOf(e) : MessageSquare;
  return (
    <div className="abt">
      <Icon size={14} />
      <span>{e ? L('Komentarz do: ', 'Comment on: ') + titleOf(E, e) : L('Osobny wątek', 'A thread of its own')}</span>
    </div>
  );
};
const brief = (t: string) => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 90 ? s.slice(0, 88).trimEnd() + '…' : s;
};
export function Threads({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'meta', 'els', 'ui');
  const drag = useRef<{ id: number; x: number; y: number; at: { x: number; y: number }; on: boolean } | null>(null);
  const moved = useRef(false);
  const list = E.threads.filter((t) => (!t.done || E.thread === t.id) && (!t.el || E.vis(t.el)));
  const pos = (s: { x: number; y: number }) => ({
    left: Math.max(8, Math.min(E.size.w - 308, s.x + 18)),
    top: Math.max(8, Math.min(E.size.h - 300, s.y)),
  });
  const over = E.pin?.el ? E.els.get(E.pin.el) : undefined;
  const box = over && bounds(over, E.get);
  const a = box && E.toScreen(box);
  const hint = E.pin && E.toScreen(E.pin);
  return (
    <div className="pins">
      {box && a && (
        <div
          className="pinto"
          style={{ left: a.x - 5, top: a.y - 5, width: box.w * E.cam.z + 10, height: box.h * E.cam.z + 10 }}
        />
      )}
      {list.map((t) => {
        const held = E.pin?.id === t.id;
        const s = E.toScreen(held ? E.pin! : pinAt(t, E.get));
        if (!held && (s.x < -30 || s.y < -30 || s.x > E.size.w + 30 || s.y > E.size.h + 30)) return null;
        const can = E.canMove(t);
        return (
          <div key={t.id}>
            <button
              className={
                'pin' +
                (E.thread === t.id ? ' on' : '') +
                (t.msgs[0]?.agent ? ' bot' : '') +
                (E.unread(t) ? ' new' : '') +
                (can ? ' can' : '') +
                (held ? ' moving' : '')
              }
              style={{ transform: `translate(${s.x}px,${s.y}px)` }}
              onPointerDown={(e) => {
                moved.current = false;
                if (e.button || !can) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: pinAt(t, E.get), on: false };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId) return;
                const x = e.clientX - d.x,
                  y = e.clientY - d.y;
                if (!d.on && Math.hypot(x, y) < 6) return;
                if (d.on && !E.pin) {
                  drag.current = null;
                  return;
                }
                if (!d.on) {
                  d.on = moved.current = true;
                  if (E.thread) E.openThread(null);
                }
                E.dragPin(t.id, { x: d.at.x + x / E.cam.z, y: d.at.y + y / E.cam.z });
              }}
              onPointerUp={() => {
                if (drag.current?.on && E.pin) E.dropPin();
                drag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
                if (E.pin) {
                  E.pin = null;
                  E.emit('cam');
                }
              }}
              onClick={() => {
                if (moved.current) {
                  moved.current = false;
                  return;
                }
                E.openThread(E.thread === t.id ? null : t.id);
              }}
              title={t.msgs[0] && `${t.msgs[0].by}: ${brief(t.msgs[0].text)}`}
              aria-label={L('Komentarz', 'Comment') + ': ' + t.msgs[0]?.text}
            >
              {t.msgs[0]?.agent ? <Bot size={17} /> : initials(t.msgs[0]?.by ?? '')}
              {t.msgs.length > 1 && <sup>{t.msgs.length}</sup>}
            </button>
            {E.thread === t.id && !E.pin && (
              <div className="tbox" style={pos(s)}>
                <About E={E} el={t.el} />
                <div className="talk">
                  <Replies
                    E={E}
                    t={t}
                    after={() => {
                      E.thread = null;
                      E.emit('ui');
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
      {hint && (
        <div
          className={'pinhint' + (over ? ' yes' : '')}
          role="status"
          style={{
            left: Math.max(8, Math.min(E.size.w - 260, hint.x + 14)),
            top: Math.max(8, Math.min(E.size.h - 44, hint.y + 14)),
          }}
        >
          {over ? L('Komentarz do: ', 'Comment on: ') + titleOf(E, over) : L('Osobny wątek', 'A thread of its own')}
        </div>
      )}
      {E.pending && (
        <div className="tbox" style={pos(E.toScreen(E.pending))}>
          <About E={E} el={E.pending.el} />
          <Say
            auto
            ph={L('Komentarz. Napisz @agent, żeby poprosić agenta.', 'Comment. Write @agent to ask an agent.')}
            onSend={async (text) => {
              const p = E.pending!;
              const r = await api(`/boards/${E.id}/comments`, { body: { text, x: p.x, y: p.y, el: p.el } });
              E.openThread(r.id);
            }}
          />
          <button
            className="lk"
            onClick={() => {
              E.pending = null;
              E.emit('ui');
            }}
          >
            {L('Anuluj', 'Cancel')}
          </button>
        </div>
      )}
    </div>
  );
}
const last = (t: Thread) => t.msgs[t.msgs.length - 1]?.at ?? 0;
/** One comment in the list, with its replies under it. */
function Card({ E, t, go }: { E: Engine; t: Thread; go: () => void }) {
  const [open, setOpen] = useState(false);
  const n = t.msgs.length - 1;
  const fresh = E.unread(t);
  const by = [...new Set(t.msgs.slice(1).map((m) => m.by))];
  useEffect(() => {
    if (open && E.unread(t)) {
      E.read(t);
      E.emit('ui');
    }
  }, [open, t.msgs.length]);
  return (
    <article className={'cm' + (fresh ? ' new' : '')}>
      <Line E={E} t={t} m={t.msgs[0]} />
      <div className="row">
        <button className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open
            ? L('Zwiń', 'Collapse')
            : n
              ? plural(n, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'reply', 'replies')
              : E.can('comment')
                ? L('Odpowiedz', 'Reply')
                : L('Rozwiń', 'Expand')}
        </button>
        {!open && n > 0 && (
          <small>
            {by.slice(0, 2).join(', ')}
            {by.length > 2 && ` +${by.length - 2}`}, {ago(last(t))}
          </small>
        )}
        <button
          className="ib"
          onClick={go}
          title={L('Pokaż na tablicy', 'Show on the board')}
          aria-label={L('Pokaż na tablicy', 'Show on the board')}
        >
          <Crosshair size={16} />
        </button>
      </div>
      {open && (
        <div className="talk re">
          <Replies E={E} t={t} from={1} />
        </div>
      )}
    </article>
  );
}
export function CommentsPanel({ E, onClose }: { E: Engine; onClose: () => void }) {
  useBoard(E, 'meta', 'els', 'ui');
  const [done, setDone] = useState(false);
  const l = E.threads.filter((t) => !!t.done === done && (!t.el || E.vis(t.el))).sort((a, b) => last(b) - last(a));
  const go = (t: Thread) => {
    if (innerWidth < 700) onClose();
    E.openThread(t.id, true);
  };
  const groups = new Map<string, Thread[]>();
  for (const t of l) {
    const k = t.el && E.els.has(t.el) ? t.el : '';
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  return (
    <>
      <Head title={L('Komentarze', 'Comments')} onClose={onClose} />
      <div className="seg wide pad">
        <button className={done ? '' : 'on'} onClick={() => setDone(false)}>
          {L('Otwarte', 'Open')}
        </button>
        <button className={done ? 'on' : ''} onClick={() => setDone(true)}>
          {L('Załatwione', 'Resolved')}
        </button>
      </div>
      <div className="list">
        {[...groups].map(([k, ts]) => {
          const e = k ? E.els.get(k) : undefined;
          const Icon = e ? iconOf(e) : MessageSquare;
          return (
            <section key={k || 'own'} className="cg">
              <h3>
                <Icon size={15} />
                <span>{e ? titleOf(E, e) : L('Osobne wątki', 'Separate threads')}</span>
                {ts.length > 1 && <i>{ts.length}</i>}
              </h3>
              {ts.map((t) => (
                <Card key={t.id} E={E} t={t} go={() => go(t)} />
              ))}
            </section>
          );
        })}
        {!l.length && (
          <p className="hint">
            {done
              ? L('Nic tu jeszcze nie ma.', 'Nothing here yet.')
              : L(
                  'Brak otwartych komentarzy. Zaznacz element na tablicy i wybierz dymek z plusem.',
                  'No open comments. Select an element on the board and pick the speech bubble with a plus.',
                )}
          </p>
        )}
      </div>
    </>
  );
}

// ---- what agents did
const ST: Record<string, [string, string]> = {
  pending: ['czeka na decyzję', 'waiting'],
  applied: ['wprowadzona', 'applied'],
  accepted: ['przyjęta', 'accepted'],
  rejected: ['odrzucona', 'rejected'],
  undone: ['cofnięta', 'undone'],
};
export function ChangesPanel({ E, onClose, onAgent }: { E: Engine; onClose: () => void; onAgent: () => void }) {
  useBoard(E, 'meta');
  return (
    <>
      <Head title={E.me.guest ? L('Zmiany AI', 'AI changes') : L('AI', 'AI')} onClose={onClose} />
      <div className="list">
        {E.changes.map((c) => {
          const b = E.changeBox(c);
          return (
            <div key={c.id} className={'li ch ' + c.status}>
              <b className="bot">
                <Bot size={14} />
                {c.by}
              </b>
              <time>{ago(c.at)}</time>
              {c.note && <p>{c.note}</p>}
              <small>
                {plural(c.ops.length, 'zmiana', 'zmiany', 'zmian', 'change', 'changes')}, {L(...ST[c.status])}
              </small>
              <div className="row">
                {b && !['undone', 'rejected'].includes(c.status) && (
                  <button className="lk" onClick={() => E.zoomTo(b)}>
                    {L('Pokaż', 'Show')}
                  </button>
                )}
                {E.decides() && c.status === 'pending' && (
                  <>
                    <button className="lk" onClick={() => E.decide(c, true)}>
                      {L('Przyjmij', 'Accept')}
                    </button>
                    <button className="lk red" onClick={() => E.decide(c, false)}>
                      {L('Odrzuć', 'Reject')}
                    </button>
                  </>
                )}
                {E.decides() && (c.status === 'applied' || c.status === 'accepted') && (
                  <button className="lk" onClick={() => E.revert(c)}>
                    {L('Cofnij całość', 'Undo all of it')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!E.changes.length && (
          <div className="hint">
            <p>
              {L(
                'Tu zobaczysz każdą zmianę zrobioną przez AI. Każdą przyjmiesz, odrzucisz albo cofniesz jednym kliknięciem.',
                'Every change made by AI shows up here. You can accept, reject or undo each with one click.',
              )}
            </p>
            {E.mayAi() && (
              <button className="btn quiet" onClick={onAgent}>
                <Plug size={17} />
                {L('Podłącz agenta', 'Connect an agent')}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

export function HistoryPanel({ E, onClose }: { E: Engine; onClose: () => void }) {
  useBoard(E, 'ui');
  const [l, set] = useState<any[] | null>(null);
  const load = () =>
    api(`/boards/${E.id}/history`)
      .then(set)
      .catch((e) => toast(e.message));
  useEffect(() => {
    load();
  }, []);
  return (
    <>
      <Head
        title={L('Historia wersji', 'Version history')}
        onClose={onClose}
        extra={
          <button
            className="lk"
            onClick={async () => {
              const n = await ask(L('Nazwa tej wersji', 'Name of this version'), '', { ok: L('Zapisz', 'Save') });
              if (n) {
                await api(`/boards/${E.id}/history`, { body: { label: n } });
                load();
              }
            }}
          >
            {L('Zapisz wersję', 'Save version')}
          </button>
        }
      />
      <div className="list">
        {l?.map((s) => (
          <div key={s.id} className="li">
            <b>
              {(s.label && two(s.label)) ||
                new Date(s.at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}
            </b>
            <time>{ago(s.at)}</time>
            <small>
              {plural(s.count, 'element', 'elementy', 'elementów', 'element', 'elements')}
              {s.by ? `, ${s.by}` : ''}
            </small>
            {E.leads() && (
              <div className="row">
                <button
                  className="lk"
                  onClick={async () => {
                    if (
                      !(await sure(
                        L(
                          'Przywrócić tę wersję? Obecny stan zapiszemy w historii.',
                          'Restore this version? The current state is saved in history first.',
                        ),
                        { ok: L('Przywróć', 'Restore') },
                      ))
                    )
                      return;
                    try {
                      await api(`/boards/${E.id}/history/${s.id}`, { method: 'POST' });
                      toast(L('Wersja przywrócona.', 'Version restored.'));
                      load();
                    } catch (e) {
                      toast((e as Error).message);
                    }
                  }}
                >
                  <RotateCcw size={14} /> {L('Przywróć', 'Restore')}
                </button>
              </div>
            )}
          </div>
        ))}
        {l && !l.length && (
          <p className="hint">
            {L('Wersje zapisują się same co kwadrans pracy.', 'Versions are saved every quarter of an hour of work.')}
          </p>
        )}
      </div>
    </>
  );
}
export { Trash2 };
