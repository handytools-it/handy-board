// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { OUT } from './Proof';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { say } from '../../shared/custom';
import {
  Info,
  Bell,
  Blocks,
  Bot,
  Building2,
  Download,
  FolderOpen,
  HardDrive,
  ChevronLeft,
  ChevronRight,
  CircleQuestionMark,
  Crown,
  Ellipsis,
  Eye,
  Hourglass,
  KeyRound,
  Languages,
  LogIn,
  LogOut,
  Mail,
  Palette,
  Pencil,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import { Help } from './Help';
import { GiveRole, PassOn, RolesTab, roleTitle } from './Roles';
import { api, type ApiError, type Me, type Perm } from '../api';
import { ago, L, lang } from '../i18n';
import { LangTab } from './Lang';
import { ask, copyText, Dialog, Page, Part, Pop, sure, toast, useForm } from '../ui';
import { Security, SignInTab } from './Security';
import { AboutBody } from './About';
import { LookTab } from './Look';
import { AgentDialog, LEVELS } from '../board/Workshop';
import { SpacesTab, SpaceTicks } from './Spaces';
import { Face, Select } from '../Pick';
import { Thumb } from '../Thumb';
import { showFolder, useHosting } from '../local';
import { memo } from '../memo';

const PRESETS: { n: string; kind: 'anthropic' | 'openai'; url: string; key: boolean; get?: string }[] = [
  {
    n: 'Anthropic (Claude)',
    kind: 'anthropic',
    url: 'https://api.anthropic.com',
    key: true,
    get: 'https://platform.claude.com/settings/keys',
  },
  {
    n: 'OpenAI',
    kind: 'openai',
    url: 'https://api.openai.com/v1',
    key: true,
    get: 'https://platform.openai.com/api-keys',
  },
  {
    n: 'Google Gemini',
    kind: 'openai',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    key: true,
    get: 'https://aistudio.google.com/api-keys',
  },
  {
    n: 'OpenRouter',
    kind: 'openai',
    url: 'https://openrouter.ai/api/v1',
    key: true,
    get: 'https://openrouter.ai/settings/keys',
  },
  { n: 'Groq', kind: 'openai', url: 'https://api.groq.com/openai/v1', key: true, get: 'https://console.groq.com/keys' },
  {
    n: 'Mistral',
    kind: 'openai',
    url: 'https://api.mistral.ai/v1',
    key: true,
    get: 'https://console.mistral.ai/api-keys',
  },
  {
    n: L('Ollama na tym serwerze', 'Ollama on this server'),
    kind: 'openai',
    url: 'http://host.docker.internal:11434/v1',
    key: false,
  },
  { n: L('Inny, zgodny z OpenAI', 'Other, OpenAI-compatible'), kind: 'openai', url: '', key: true },
];
const OWN = PRESETS.length - 2,
  GEMINI = 2,
  OPENROUTER = 3,
  GROQ = 4;
const FREE = [OPENROUTER, GEMINI, GROQ];

const None = ({ icon: I, children }: { icon: typeof Bot; children: ReactNode }) => (
  <div className="none">
    <I size={20} aria-hidden="true" />
    <p>{children}</p>
  </div>
);

// ---- OpenRouter sign-in: no key to copy. The browser keeps a random secret, OpenRouter sends back a code, the server trades both for a key.
const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
async function openRouter() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('kb-or', JSON.stringify({ verifier, back: location.pathname }));
  location.href =
    'https://openrouter.ai/auth?' +
    new URLSearchParams({
      callback_url: location.origin + '/openrouter',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
}
let returning = false;
export function OpenRouterBack({ done }: { done: (path: string) => void }) {
  useEffect(() => {
    if (returning) return;
    returning = true;
    const code = new URLSearchParams(location.search).get('code');
    let s: { verifier?: string; back?: string } = {};
    try {
      s = JSON.parse(sessionStorage.getItem('kb-or') ?? '{}');
      sessionStorage.removeItem('kb-or');
    } catch {
      /* nothing kept */
    }
    history.replaceState(null, '', '/openrouter');
    const back = /^\/(b\/[\w-]+)?$/.test(s.back ?? '') ? s.back! : '/';
    (code && s.verifier
      ? api('/providers/openrouter', { body: { code, verifier: s.verifier } }).then((r) => {
          memo.set('kb-prov', r.id);
          toast(
            L(
              'Połączono z OpenRouter. Asystent AI jest gotowy.',
              'Connected to OpenRouter. The AI assistant is ready.',
            ),
          );
        })
      : Promise.reject(new Error(L('Nie udało się połączyć z OpenRouter.', 'Could not connect to OpenRouter.')))
    )
      .catch((e) => toast((e as Error).message))
      .finally(() => {
        returning = false;
        done(back);
      });
  }, []);
  return (
    <div className="gate">
      <main>
        <p>{L('Łączę z OpenRouter…', 'Connecting to OpenRouter…')}</p>
      </main>
    </div>
  );
}

/** A checklist of models. The ticked ones can be switched in the assistant. */
function Models({ all, on, set }: { all: string[]; on: string[]; set: (l: string[]) => void }) {
  const [q, setQ] = useState('');
  const [free, setFree] = useState(false);
  const some = all.some((m) => /[:/]free$/.test(m));
  const rest = on.filter((m) => !all.includes(m));
  const k = q.trim().toLowerCase();
  const l = [...rest, ...all].filter((m) => (!free || /[:/]free$/.test(m)) && m.toLowerCase().includes(k));
  const show = [...l.filter((m) => on.includes(m)), ...l.filter((m) => !on.includes(m))].slice(0, 300);
  return (
    <div className="fld">
      <span>
        {L('Modele do wyboru w asystencie', 'Models to choose from in the assistant')} ({on.length})
      </span>
      {all.length > 8 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={L('Szukaj modelu', 'Search models')}
          aria-label={L('Szukaj modelu', 'Search models')}
        />
      )}
      {some && (
        <label className="switch">
          <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />
          <span>{L('Tylko darmowe', 'Only free ones')}</span>
        </label>
      )}
      <div className="models">
        {show.map((m) => (
          <label key={m}>
            <input
              type="checkbox"
              checked={on.includes(m)}
              onChange={(e) => set(e.target.checked ? [...on, m] : on.filter((x) => x !== m))}
            />
            {m}
            {/[:/]free$/.test(m) && <span className="free">{L('za darmo', 'free')}</span>}
          </label>
        ))}
        {!show.length && <p className="hint">{L('Nic nie pasuje.', 'Nothing matches.')}</p>}
      </div>
    </div>
  );
}
function Edit({ x, admin, close }: { x: any; admin: boolean; close: () => void }) {
  const [label, setLabel] = useState(x.label);
  const [key, setKey] = useState('');
  const [on, setOn] = useState<string[]>(x.models);
  const [main, setMain] = useState(x.model);
  const [all, setAll] = useState<string[]>(x.models);
  const [shared, setShared] = useState(x.shared);
  const [extra, setExtra] = useState('');
  const g = useForm(async () => {
    setAll((await api('/providers/models', { body: { id: x.id, key: key || undefined } })).models);
  });
  useEffect(() => {
    g.submit();
  }, []);
  const f = useForm(async () => {
    await api('/providers/' + x.id, {
      method: 'PATCH',
      body: { label, key: key || undefined, models: on, model: on.includes(main) ? main : on[0], shared },
    });
    toast(L('Zapisano.', 'Saved.'));
    close();
  });
  return (
    <form className="form sub" onSubmit={f.submit}>
      <label>
        {L('Nazwa', 'Name')}
        <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label>
        {L('Nowy klucz API', 'New API key')}
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={
            x.hasKey ? L('zapisany; wpisz tylko, gdy chcesz go zmienić', 'saved; type only to replace it') : ''
          }
        />
      </label>
      <Models all={all} on={on} set={setOn} />
      {g.busy && <p className="hint">{L('Pobieram listę modeli…', 'Loading the list of models…')}</p>}
      {g.err && (
        <>
          <p className="err">{g.err}</p>
          <label>
            {L('Dodaj model po nazwie', 'Add a model by name')}
            <input
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const m = extra.trim();
                  if (m && !on.includes(m)) setOn([...on, m]);
                  setExtra('');
                }
              }}
            />
          </label>
        </>
      )}
      {on.length > 1 && (
        <label>
          {L('Domyślny model', 'Default model')}
          <Select value={on.includes(main) ? main : on[0]} onChange={(e) => setMain(e.target.value)}>
            {on.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </label>
      )}
      {admin && <Share on={shared} set={setShared} />}
      {f.err && <p className="err">{f.err}</p>}
      <footer>
        <button type="button" className="btn quiet" onClick={close}>
          {L('Anuluj', 'Cancel')}
        </button>
        <button className="btn" disabled={f.busy || !on.length}>
          {L('Zapisz', 'Save')}
        </button>
      </footer>
    </form>
  );
}
const Share = ({ on, set }: { on: boolean; set: (b: boolean) => void }) => (
  <label className="switch">
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
    <span>
      {L(
        'Udostępnij wszystkim kontom na tym serwerze (Ty płacisz za użycie)',
        'Share with every account on this server (you pay for usage)',
      )}
    </span>
  </label>
);
/** What is worth knowing about the chosen provider before going for a key. */
function About({ p }: { p: number }) {
  return FREE.includes(p) ? (
    <p className="tipbox">
      {p === OPENROUTER
        ? L('Ma darmowe modele.', 'It has free models.')
        : L('Ma darmowy plan z dziennym limitem.', 'It has a free plan with a daily limit.')}{' '}
      {p === GEMINI &&
        L(
          'Jeśli z tego serwera korzystają inne osoby z Unii, Szwajcarii lub Wielkiej Brytanii, Google wymaga płatnego planu.',
          'If other people from the EU, Switzerland or the UK use this server, Google asks for a paid plan.',
        )}{' '}
      {L(
        'Na darmowych planach dostawca może używać treści do ulepszania swoich modeli. Nie dawaj im poufnych tablic.',
        'On free plans the provider may use the content to improve its models. Keep confidential boards away from them.',
      )}
    </p>
  ) : null;
}
function AddKey({ admin, start, close }: { admin: boolean; start: number; close: (added?: boolean) => void }) {
  const [p, setP] = useState(start);
  const [url, setUrl] = useState(PRESETS[start].url);
  const [key, setKey] = useState('');
  const [on, setOn] = useState<string[]>([]);
  const [ms, setMs] = useState<string[] | null>(null);
  const [hand, setHand] = useState(false);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const pre = PRESETS[p];
  const pick = (i: number) => {
    setP(i);
    setUrl(PRESETS[i].url);
    setMs(null);
    setOn([]);
    setName('');
    setKey('');
    setHand(false);
    f.setErr('');
    g.setErr('');
  };
  const typed = name.trim();
  const list = on.length ? on : typed ? [typed] : [];
  const f = useForm(async () => {
    await api('/providers', {
      body: {
        kind: pre.kind,
        label: pre.n,
        base_url: url,
        key: key || undefined,
        model: list[0],
        models: list,
        shared,
      },
    });
    toast(L('Dodano. Model wybierzesz w asystencie.', 'Added. Choose the model in the assistant.'));
    close(true);
  });
  const g = useForm(async () => {
    setMs((await api('/providers/models', { body: { kind: pre.kind, base_url: url, key } })).models);
  });
  const last = !!ms || hand;
  const opt = (i: number) => (
    <option key={i} value={i}>
      {PRESETS[i].n}
    </option>
  );
  return (
    <form
      className="form sub"
      onSubmit={(e) => {
        if (last) f.submit(e);
        else g.submit(e);
      }}
    >
      <h4>{L('Dodaj klucz lub model', 'Add a key or model')}</h4>
      <label>
        {L('Dostawca', 'Provider')}
        <Select value={p} onChange={(e) => pick(+e.target.value)}>
          <optgroup label={L('Można zacząć za darmo', 'You can start for free')}>{FREE.map(opt)}</optgroup>
          <optgroup label={L('Pozostali', 'Others')}>
            {PRESETS.map((_, i) => i)
              .filter((i) => i < OWN && !FREE.includes(i))
              .map(opt)}
          </optgroup>
          <optgroup label={L('Własny model', 'Your own model')}>{[OWN, OWN + 1].map(opt)}</optgroup>
        </Select>
      </label>
      <About p={p} />
      {p >= OWN && (
        <label>
          {L('Adres API', 'API address')}
          <input
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setMs(null);
            }}
            placeholder="https://…/v1"
          />
          {!admin && (
            <small>
              {L(
                'Własny adres może dodać tylko osoba, która ma do tego prawo na tym serwerze.',
                'Only somebody who has that right on this server can add a custom address.',
              )}
            </small>
          )}
        </label>
      )}
      <label>
        {L('Klucz API', 'API key')}
        {!pre.key && L(' (niepotrzebny)', ' (not needed)')}
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setMs(null);
            setOn([]);
          }}
        />
        <small>
          {pre.get && (
            <>
              <a href={pre.get} target="_blank" rel="noopener noreferrer">
                {L('Skąd wziąć klucz', 'Where to get a key')}
              </a>
              {'. '}
            </>
          )}
          {L(
            'Zapisujemy go zaszyfrowany na serwerze. Nie trafia do przeglądarek innych osób.',
            "It is stored encrypted on the server and never sent to other people's browsers.",
          )}
        </small>
      </label>
      {ms && <Models all={ms} on={on} set={setOn} />}
      {hand && !ms && (
        <label>
          {L('Nazwa modelu', 'Name of the model')}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      {last && admin && <Share on={shared} set={setShared} />}
      {(f.err || g.err) && (
        <p className="err" role="alert">
          {f.err || g.err}
        </p>
      )}
      <footer>
        {!last && (
          <button type="button" className="lk" onClick={() => setHand(true)}>
            {L('Wpisz nazwę modelu', 'Type a model name')}
          </button>
        )}
        <button type="button" className="btn quiet" onClick={() => close()}>
          {L('Anuluj', 'Cancel')}
        </button>
        {last ? (
          <button className="btn" disabled={f.busy || !list.length || !url}>
            {L('Dodaj', 'Add')}
          </button>
        ) : (
          <button className="btn" disabled={g.busy || !url || (pre.key && !key)}>
            {g.busy ? L('Sprawdzam…', 'Checking…') : L('Sprawdź klucz i pokaż modele', 'Check the key and show models')}
          </button>
        )}
      </footer>
    </form>
  );
}
function AiTab({ admin }: { admin: boolean }) {
  const [l, set] = useState<any[] | null>(null);
  const [ed, setEd] = useState('');
  const [add, setAdd] = useState<number | null>(null);
  const load = () => api('/providers').then(set);
  useEffect(() => {
    load();
  }, []);
  const easy = !!globalThis.crypto?.subtle;
  if (!l) return null;
  const router = (
    <button
      type="button"
      className={l.length ? 'btn quiet' : 'btn'}
      onClick={() => openRouter().catch((e) => toast((e as Error).message))}
    >
      {L('Połącz z OpenRouter', 'Connect OpenRouter')}
    </button>
  );
  return (
    <Page
      title={L('Modele AI', 'AI models')}
      lead={L(
        'Klucz jest potrzebny tylko wbudowanemu asystentowi. Własny agent, na przykład Claude Code, działa bez klucza: zaprosisz go na tablicy, w panelu AI.',
        'Only the built-in assistant needs a key. Your own agent, for example Claude Code, works without one: invite it on a board, in the AI panel.',
      )}
    >
      {l.length > 0 && (
        <ul className="plain rows">
          {l.map((x) =>
            ed === x.id ? (
              <li key={x.id} className="open">
                <Edit
                  x={x}
                  admin={admin}
                  close={() => {
                    setEd('');
                    load();
                  }}
                />
              </li>
            ) : (
              <li key={x.id}>
                <i className="ic">
                  <Sparkles size={18} />
                </i>
                <span>
                  <b>{x.label}</b>
                  <small>
                    {x.models.length > 3
                      ? `${x.models.slice(0, 3).join(', ')} +${x.models.length - 3}`
                      : x.models.join(', ')}
                  </small>
                </span>
                <em className="tag">{x.shared ? L('Dla wszystkich', 'For everyone') : L('Tylko Ty', 'Only you')}</em>
                {x.mine && (
                  <button
                    className="ib"
                    title={L('Zmień klucz i modele', 'Change key and models')}
                    aria-label={L('Zmień: ', 'Change: ') + x.label}
                    onClick={() => {
                      setEd(x.id);
                      setAdd(null);
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                )}
                {x.mine && (
                  <button
                    className="ib"
                    aria-label={L('Usuń', 'Remove')}
                    title={L('Usuń', 'Remove')}
                    onClick={async () => {
                      if (
                        !(await sure(
                          L(
                            'Klucz zniknie z tego serwera. U dostawcy zostanie.',
                            'The key goes away from this server. It stays with the provider.',
                          ),
                          {
                            title: L(`Usunąć ${x.label}?`, `Remove ${x.label}?`),
                            ok: L('Usuń', 'Remove'),
                            danger: true,
                          },
                        ))
                      )
                        return;
                      await api('/providers/' + x.id, { method: 'DELETE' });
                      load();
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {add !== null ? (
        <AddKey
          admin={admin}
          start={add}
          close={(ok) => {
            setAdd(null);
            if (ok) load();
          }}
        />
      ) : l.length ? (
        <div className="acts">
          <button className="btn" onClick={() => setAdd(GEMINI)}>
            <Plus size={17} />
            {L('Dodaj klucz lub model', 'Add a key or model')}
          </button>
          {easy && !l.some((x) => /openrouter/i.test(x.label)) && router}
        </div>
      ) : (
        <div className="ways">
          {easy && (
            <section>
              <h4>{L('Najprościej i za darmo', 'Easiest, and free')}</h4>
              <p>
                {L(
                  'Logujesz się w OpenRouter i klikasz zgodę. Klucza nie trzeba kopiować, a darmowe modele włączą się od razu.',
                  'You sign in at OpenRouter and click to allow it. There is no key to copy, and free models are switched on at once.',
                )}
              </p>
              {router}
              <small>
                {L(
                  'Darmowe modele mają dzienny limit, a dostawca może używać treści do ich ulepszania. Nie dawaj im poufnych tablic.',
                  'Free models have a daily limit, and the provider may use the content to improve them. Keep confidential boards away from them.',
                )}
              </small>
            </section>
          )}
          <section>
            <h4>{L('Mam klucz albo własny model', 'I have a key or my own model')}</h4>
            <p>
              {L(
                'Anthropic, OpenAI, Google Gemini, Groq, Mistral, Ollama i inne zgodne z OpenAI.',
                'Anthropic, OpenAI, Google Gemini, Groq, Mistral, Ollama and others compatible with OpenAI.',
              )}
            </p>
            <button className={easy ? 'btn quiet' : 'btn'} onClick={() => setAdd(GEMINI)}>
              {L('Dodaj klucz lub model', 'Add a key or model')}
            </button>
          </section>
        </div>
      )}
    </Page>
  );
}
/** Webhooks: the server tells somebody's own agent that a person called it in a comment. */
const hookState = (h: any) =>
  h.last_status == null
    ? L('jeszcze nic nie wysłano', 'nothing sent yet')
    : (h.last_status >= 200 && h.last_status < 300
        ? L('doszło ', 'delivered ')
        : h.last_status === -1
          ? L('adres niedozwolony ', 'address not allowed ')
          : h.last_status === 0
            ? L('brak odpowiedzi ', 'no answer ')
            : L(`błąd ${h.last_status} `, `error ${h.last_status} `)) + ago(h.last_at);
function Hooks() {
  const [l, set] = useState<any[]>([]);
  const [bs, setBs] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [board, setBoard] = useState('');
  const [kind, setKind] = useState('request');
  const [secret, setSecret] = useState('');
  const load = () => api('/hooks').then(set);
  useEffect(() => {
    load();
    api('/boards')
      .then(setBs)
      .catch(() => {});
  }, []);
  const f = useForm(async () => {
    const r = await api('/hooks', { body: { url, board_id: board || null, kind } });
    setSecret(r.secret);
    setUrl('');
    setOpen(false);
    await load();
  });
  return (
    <Part
      title={L('Powiadomienia dla programów', 'Notifications for programs')}
      text={L(
        'Serwer sam wyśle wiadomość pod Twój adres, gdy ktoś napisze „@agent” w komentarzu albo zmieni coś na tablicy.',
        'The server sends a message to your address when somebody writes "@agent" in a comment or changes something on a board.',
      )}
    >
      {l.length > 0 && (
        <ul className="plain rows">
          {l.map((h) => (
            <li key={h.id}>
              <i className="ic">
                <Bell size={18} />
              </i>
              <span>
                <b>{h.url}</b>
                <small>
                  {h.kind === 'changes' ? L('zmiany, ', 'changes, ') : L('wołanie agenta, ', 'calls to the agent, ')}
                  {h.board_id
                    ? L('tablica: ', 'board: ') + (h.board ?? '?')
                    : L('wszystkie tablice', 'all boards')}, {hookState(h)}
                </small>
              </span>
              <button
                className="btn quiet"
                onClick={async () => {
                  const r = await api(`/hooks/${h.id}/test`, { method: 'POST' });
                  await load();
                  toast(
                    r.status >= 200 && r.status < 300
                      ? L('Próba doszła.', 'The test arrived.')
                      : L('Próba nie doszła.', 'The test did not arrive.'),
                  );
                }}
              >
                {L('Wyślij próbę', 'Send a test')}
              </button>
              <button
                className="ib"
                title={L('Usuń', 'Remove')}
                aria-label={L('Usuń powiadomienie', 'Remove notification')}
                onClick={async () => {
                  await api('/hooks/' + h.id, { method: 'DELETE' });
                  load();
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {secret && (
        <div className="form sub" role="status">
          <h4>{L('Sekret do sprawdzania podpisu', 'Secret for checking the signature')}</h4>
          <code className="sec">{secret}</code>
          <p>{L('Zapisz go teraz. Nie pokażemy go drugi raz.', 'Save it now. It will not be shown again.')}</p>
          <footer>
            <button className="btn quiet" onClick={() => copyText(secret)}>
              {L('Kopiuj', 'Copy')}
            </button>
            <button className="btn" onClick={() => setSecret('')}>
              {L('Mam zapisany', 'I saved it')}
            </button>
          </footer>
        </div>
      )}
      {open ? (
        <form className="form sub" onSubmit={f.submit}>
          <label>
            {L('Co wysyłać', 'What to send')}
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="request">{L('Komentarze z „@agent”', 'Comments with "@agent"')}</option>
              <option value="changes">{L('Zmiany elementów na tablicy', 'Changes of elements on a board')}</option>
            </Select>
          </label>
          <label>
            {L('Tablica', 'Board')}
            <Select value={board} onChange={(e) => setBoard(e.target.value)}>
              <option value="">
                {kind === 'changes'
                  ? L('Wybierz tablicę', 'Choose a board')
                  : L('Wszystkie moje tablice', 'All my boards')}
              </option>
              {bs.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {L('Adres (https)', 'Address (https)')}
            <input name="hook-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </label>
          {f.err && (
            <p className="err" role="alert">
              {f.err}
            </p>
          )}
          <footer>
            <button type="button" className="btn quiet" onClick={() => setOpen(false)}>
              {L('Anuluj', 'Cancel')}
            </button>
            <button className="btn" disabled={f.busy || !url || (kind === 'changes' && !board)}>
              {L('Dodaj', 'Add')}
            </button>
          </footer>
        </form>
      ) : (
        <button className="btn quiet" onClick={() => setOpen(true)}>
          <Plus size={17} />
          {L('Dodaj powiadomienie', 'Add notification')}
        </button>
      )}
    </Part>
  );
}
function AgentsTab() {
  const [l, set] = useState<any[] | null>(null);
  const [d, setD] = useState(false);
  const load = () => api('/tokens').then(set);
  useEffect(() => {
    load();
  }, []);
  if (!l) return null;
  return (
    <Page
      title={L('Agenci i API', 'Agents and API')}
      lead={L(
        'Programy, które mogą czytać lub zmieniać Twoje tablice: Claude, ChatGPT, własne skrypty.',
        'Programs that can read or change your boards: Claude, ChatGPT, your own scripts.',
      )}
    >
      {l.length ? (
        <ul className="plain rows">
          {l.map((t) => (
            <li key={t.id}>
              <i className="ic">
                <Bot size={18} />
              </i>
              <span>
                <b>{t.name}</b>
                <small>
                  {LEVELS.find((x) => x[0] === t.level)?.[1]}
                  {', '}
                  {t.board ? L('tablica: ', 'board: ') + (t.boardTitle ?? '?') : L('wszystkie tablice', 'all boards')}
                  {', '}
                  {t.used ? L('użyty ', 'used ') + ago(t.used) : L('jeszcze nieużyty', 'not used yet')}
                </small>
              </span>
              <button
                className="ib"
                title={L('Odłącz', 'Disconnect')}
                aria-label={L('Odłącz', 'Disconnect')}
                onClick={async () => {
                  if (
                    !(await sure(L('Straci dostęp od razu.', 'It loses access at once.'), {
                      title: L(`Odłączyć ${t.name}?`, `Disconnect ${t.name}?`),
                      ok: L('Odłącz', 'Disconnect'),
                      danger: true,
                    }))
                  )
                    return;
                  await api('/tokens/' + t.id, { method: 'DELETE' });
                  load();
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <None icon={Bot}>{L('Żaden agent nie ma teraz dostępu.', 'No agent has access now.')}</None>
      )}
      <button className="btn" onClick={() => setD(true)}>
        <Plus size={17} />
        {L('Podłącz agenta', 'Connect an agent')}
      </button>
      {d && (
        <AgentDialog
          onClose={() => {
            setD(false);
            load();
          }}
        />
      )}
      <Hooks />
    </Page>
  );
}
/** The program on one's own computer: where the boards are, a copy of all of them, the version. */
function DeskTab() {
  const h = useHosting();
  if (!h) return null;
  return (
    <Page
      title={L('Ten komputer', 'This computer')}
      lead={L(
        'Program działa na tym komputerze. Nie ma kont ani serwera w internecie.',
        'The program runs on this computer. There are no accounts and no server on the internet.',
      )}
    >
      <Part
        title={L('Gdzie są tablice', 'Where the boards are')}
        text={L(
          'Wszystkie tablice, obrazki i ustawienia leżą w jednym folderze. Usunięcie programu go nie rusza.',
          'All boards, pictures and settings are in one folder. Removing the program leaves it in place.',
        )}
      >
        <p className="path">{h.data}</p>
        <button className="btn quiet" onClick={() => showFolder().catch((e) => toast(e.message))}>
          <FolderOpen size={17} />
          {L('Pokaż folder z tablicami', 'Show the folder with boards')}
        </button>
      </Part>
      <Part
        title={L('Kopia wszystkich tablic', 'A copy of all boards')}
        text={L(
          'Jeden plik .zip ze wszystkimi tablicami i ich obrazkami. Każdą tablicę wczytasz z niego z powrotem przyciskiem „Wczytaj plik”, także w innym Handy Board. Tablic z kosza, komentarzy, głosów i ustawień w nim nie ma.',
          'One .zip file with all boards and their pictures. Any board can be read back from it with "Import file", also in another Handy Board. Boards in the trash, comments, votes and settings are not in it.',
        )}
      >
        <a className="btn" href="/api/local/backup" download>
          <Download size={17} />
          {L('Zapisz kopię wszystkich tablic', 'Save a copy of all boards')}
        </a>
      </Part>
      <Part
        title={L(`Wersja ${h.version}`, `Version ${h.version}`)}
        text={L(
          'Program nie sprawdza sam, czy jest nowsza wersja, i nie wysyła nikomu żadnych danych o Tobie. Nowe wersje są na stronie handytools.it.',
          'The program does not check for a newer version by itself and sends nobody any data about you. New versions are on handytools.it.',
        )}
      />
    </Page>
  );
}
/** Plugins add new kinds of elements. A file with a description, never a program. */
function PluginsTab() {
  const [l, set] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const load = () => api('/plugins').then(set);
  useEffect(() => {
    load();
  }, []);
  const add = async (f?: File) => {
    setErr('');
    if (!f) return;
    let j: unknown;
    try {
      j = JSON.parse(await f.text());
    } catch {
      return setErr(L('Ten plik nie jest w formacie JSON.', 'This file is not JSON.'));
    }
    try {
      const r = await api('/plugins', { body: j });
      toast(
        r.updated
          ? L('Wtyczka zaktualizowana.', 'Plugin updated.')
          : L(
              'Wtyczka dodana. Jej elementy są na pasku narzędzi tablicy.',
              'Plugin added. Its elements are on the board toolbar.',
            ),
      );
      await load();
    } catch (e) {
      setErr((e as Error).message + ((e as ApiError).detail ? ` ${(e as ApiError).detail}` : ''));
    }
  };
  if (!l) return null;
  return (
    <Page
      title={L('Wtyczki', 'Plugins')}
      lead={L(
        'Własne elementy tablicy, na przykład karta ryzyka z polami Twojej firmy. Zobaczą je wszyscy na tym serwerze.',
        'Your own board elements, for example a risk card with the fields your company uses. Everyone on this server gets them.',
      )}
    >
      {l.length ? (
        <ul className="plain rows">
          {l.map((p) => (
            <li key={p.id}>
              <i className="ic">{p.elements[0]?.icon ?? <Blocks size={18} />}</i>
              <span>
                <b>
                  {say(p.name)} {p.version}
                </b>
                <small>
                  {p.elements.map((e: any) => say(e.name)).join(', ')}
                  {p.author ? `. ${p.author}` : ''}
                  {p.license ? `, ${p.license}` : ''}
                </small>
              </span>
              <button
                className="ib"
                title={L('Usuń', 'Remove')}
                aria-label={L('Usuń wtyczkę ', 'Remove plugin ') + say(p.name)}
                onClick={async () => {
                  if (
                    await sure(
                      L(
                        'Elementy, które już leżą na tablicach, zostaną. Pokażą się jako prosta ramka z treścią.',
                        'Elements already on boards stay. They show as a plain box with their content.',
                      ),
                      {
                        title: L(`Usunąć wtyczkę ${say(p.name)}?`, `Remove the plugin ${say(p.name)}?`),
                        ok: L('Usuń', 'Remove'),
                        danger: true,
                      },
                    )
                  ) {
                    await api('/plugins/' + p.id, { method: 'DELETE' });
                    load();
                  }
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <None icon={Blocks}>{L('Nie ma jeszcze żadnej wtyczki.', 'There are no plugins yet.')}</None>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <button className="btn" onClick={() => pick.current?.click()}>
        <Plus size={17} />
        {L('Dodaj wtyczkę z pliku', 'Add a plugin from a file')}
      </button>
      <input
        ref={pick}
        type="file"
        name="plugin"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          add(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <p className="hint">
        {L(
          'Wtyczka to plik z opisem pól i wyglądu. Nie ma w niej programu.',
          'A plugin is a file that describes fields and looks. There is no program in it.',
        )}
      </p>
    </Page>
  );
}
/** Accounts of the public demo, apart from the people who really have an account here. */
function DemoTab() {
  const [d, set] = useState<any>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState('');
  const [boards, setBoards] = useState<any[]>([]);
  const look = async (id: string) => {
    if (open === id) return setOpen('');
    try {
      setBoards(await api(`/demo-accounts/${id}/boards`));
      setOpen(id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const load = () => api('/demo-accounts').then(set);
  useEffect(() => {
    load();
    const t = setInterval(load, 20e3);
    return () => clearInterval(t);
  }, []);
  if (!d) return null;
  const here = d.list.filter((u: any) => u.here).length,
    rest = d.list.length - here;
  const del = async (path: string, title: string, text: string, ok: string) => {
    setErr('');
    if (!(await sure(text, { title, ok, danger: true }))) return;
    try {
      await api(path, { method: 'DELETE' });
      toast(L('Usunięte.', 'Deleted.'));
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Page
      title={L('Konta demo', 'Demo accounts')}
      lead={L(
        `Goście wersji próbnej. Każde konto samo znika razem z tablicami po ${d.days} dniach. Tablice możesz tylko oglądać. Gdy ktoś na nich jest, widzi, że ogląda je prowadzący.`,
        `Visitors of the try-out version. Every account goes by itself, with its boards, after ${d.days} days. You can only look at the boards. Anybody who is on one sees that the host is looking.`,
      )}
    >
      {d.seats !== undefined && (
        <p>
          {L(
            `Teraz w demo: ${here} z ${d.seats}. W kolejce: ${d.queue}.`,
            `In the demo now: ${here} of ${d.seats}. In the queue: ${d.queue}.`,
          )}
        </p>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {d.list.length ? (
        <>
          <ul className="plain rows">
            {d.list.map((u: any) => (
              <li key={u.id}>
                <i className="ic">
                  <UserRound size={18} />
                </i>
                <span>
                  <b>
                    {L('Gość', 'Guest')} {u.id.slice(0, 4)}
                  </b>
                  <small>
                    {L('od: ', 'since: ')}
                    {ago(u.created)}, {L('tablic: ', 'boards: ')}
                    {u.boards}
                  </small>
                </span>
                {u.here && <em className="tag">{L('Teraz w demo', 'In the demo now')}</em>}
                {u.boards > 0 && (
                  <button
                    className="ib"
                    title={L('Zobacz tablice', 'See the boards')}
                    aria-label={L('Zobacz tablice konta: ', 'See the boards of: ') + u.id.slice(0, 4)}
                    aria-expanded={open === u.id}
                    onClick={() => look(u.id)}
                  >
                    <Eye size={16} />
                  </button>
                )}
                <button
                  className="ib"
                  title={L('Usuń konto', 'Delete account')}
                  aria-label={L('Usuń konto: ', 'Delete account: ') + u.id.slice(0, 4)}
                  onClick={() =>
                    del(
                      '/demo-accounts/' + u.id,
                      L('Usunąć to konto demo?', 'Delete this demo account?'),
                      u.here
                        ? L(
                            'Ta osoba właśnie pracuje. Jej wizyta się skończy, a tablice znikną na dobre.',
                            'This person is working right now. Their visit ends and their boards are gone for good.',
                          )
                        : L('Tablice tej osoby znikną na dobre.', 'The boards of this person are gone for good.'),
                      L('Usuń konto', 'Delete account'),
                    )
                  }
                >
                  <Trash2 size={16} />
                </button>
                {open === u.id && (
                  <ul className="plain demo-b">
                    {boards.map((b) => (
                      <li key={b.id}>
                        <a href={'/b/' + b.id} target="_blank" rel="noopener">
                          <Thumb b={b} />
                          <span>
                            <b>{b.title}</b>
                            <small>{ago(b.updated)}</small>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {rest > 1 && (
            <button
              className="btn quiet"
              onClick={() =>
                del(
                  '/demo-accounts',
                  L(`Usunąć konta demo: ${rest}?`, `Delete demo accounts: ${rest}?`),
                  L(
                    'Ich tablice znikną na dobre. Osoby, które właśnie są w demo, zostają.',
                    'Their boards are gone for good. People who are in the demo right now stay.',
                  ),
                  L('Usuń wszystkie', 'Delete all'),
                )
              }
            >
              <Trash2 size={16} />
              {L('Usuń wszystkie', 'Delete all')}
            </button>
          )}
        </>
      ) : (
        <None icon={UserRound}>{L('Nie ma teraz żadnego konta demo.', 'There are no demo accounts now.')}</None>
      )}
    </Page>
  );
}
const first = (n: string) => ([...n.trim()][0] ?? '?').toUpperCase();
/** Inviting: letters sent by the server, or as many links as needed to pass on by hand. */
function InviteMore({
  done,
  mail,
  every,
}: {
  done: () => void;
  mail: boolean;
  /** may invite into any space, not only those the person leads */ every: boolean;
}) {
  const [how, setHow] = useState<'' | 'mail' | 'links'>('');
  const [to, setTo] = useState('');
  const [who, setWho] = useState('');
  const [links, setLinks] = useState<{ name: string; url: string }[]>([]);
  const [spaces, setSpaces] = useState<string[]>([]);
  const list = to.split(/[\s,;]+/).filter(Boolean);
  const names = who
    .split('\n')
    .map((x) => x.trim().slice(0, 60))
    .filter(Boolean);
  const shut = () => {
    setHow('');
    setLinks([]);
    setTo('');
    setWho('');
  };
  const f = useForm(async () => {
    if (how === 'links') {
      if (names.length > 20) throw new Error(L('Najwyżej 20 linków naraz.', '20 links at most at once.'));
      const r = await api('/invites', { body: { names, spaces } });
      setLinks(r.paths.map((p: string, i: number) => ({ name: names[i]!, url: location.origin + p })));
      return done();
    }
    const wrong = list.filter((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
    if (wrong.length)
      throw new Error(
        L(`To nie jest adres e-mail: ${wrong.join(', ')}`, `This is not an e-mail address: ${wrong.join(', ')}`),
      );
    if (list.length > 20) throw new Error(L('Najwyżej 20 adresów naraz.', '20 addresses at most at once.'));
    const r = await api('/invites', { body: { mail: list, lang, spaces } });
    done();
    if (r.sent.length) toast(L(`Wysłane zaproszenia: ${r.sent.length}.`, `Invitations sent: ${r.sent.length}.`));
    const bad = [
      r.had.length && L(`Mają już konto: ${r.had.join(', ')}.`, `Already have an account: ${r.had.join(', ')}.`),
      r.failed.length &&
        L(`Nie udało się wysłać: ${r.failed.join(', ')}.`, `Could not send to: ${r.failed.join(', ')}.`),
    ]
      .filter(Boolean)
      .join(' ');
    if (bad) {
      setTo(r.failed.join('\n'));
      throw new Error(bad);
    }
    shut();
  });
  if (links.length)
    return (
      <div className="form sub" role="status">
        <h4>{links.length > 1 ? L('Nowe linki', 'New links') : L('Nowy link', 'New link')}</h4>
        <p>
          {links.length > 1
            ? L(
                'Każdy jest dla jednej osoby. Widać je tylko teraz.',
                'Each is for one person. They are shown only now.',
              )
            : L('Jest dla jednej osoby. Widać go tylko teraz.', 'It is for one person. It is shown only now.')}
        </p>
        <ul className="plain rows">
          {links.map((x) => (
            <li key={x.url}>
              <span>
                <b>{x.name}</b>
                <small className="sec mono">{x.url}</small>
              </span>
              <button
                className="btn quiet"
                aria-label={L('Skopiuj', 'Copy') + ': ' + x.name}
                onClick={() => copyText(x.url)}
              >
                {L('Skopiuj', 'Copy')}
              </button>
            </li>
          ))}
        </ul>
        <footer>
          {links.length > 1 && (
            <button className="btn quiet" onClick={() => copyText(links.map((x) => `${x.name}: ${x.url}`).join('\n'))}>
              {L('Skopiuj wszystkie', 'Copy all')}
            </button>
          )}
          <button className="btn" onClick={shut}>
            {L('Gotowe', 'Done')}
          </button>
        </footer>
      </div>
    );
  if (how)
    return (
      <form className="form sub" onSubmit={f.submit}>
        {how === 'mail' ? (
          <label>
            {L('Adresy e-mail, po jednym w wierszu', 'E-mail addresses, one in a line')}
            <textarea
              autoFocus
              rows={3}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="ola@example.com"
            />
          </label>
        ) : (
          <label>
            {L('Dla kogo jest link', 'Who the link is for')}
            <textarea
              autoFocus
              rows={2}
              value={who}
              onChange={(e) => setWho(e.target.value)}
              placeholder={L('Na przykład Ola', 'For example Olivia')}
            />
            <small>
              {L(
                'Tę nazwę widzisz tylko na liście zaproszeń. Kilka osób? Wpisz każdą w osobnym wierszu, każda dostanie własny link.',
                'The name is only for the list of invitations. Several people? Put each on a line of its own and each gets a link.',
              )}
            </small>
          </label>
        )}
        <SpaceTicks every={every} on={spaces} set={setSpaces} />
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="btn quiet"
            onClick={() => {
              f.setErr('');
              shut();
            }}
          >
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={f.busy || (how === 'mail' ? !list.length : !names.length)}>
            {how === 'links'
              ? names.length > 1
                ? L(`Zrób linki: ${names.length}`, `Make links: ${names.length}`)
                : L('Zrób link', 'Make a link')
              : f.busy
                ? L('Wysyłam…', 'Sending…')
                : list.length > 1
                  ? L(`Wyślij zaproszenia: ${list.length}`, `Send invitations: ${list.length}`)
                  : L('Wyślij zaproszenie', 'Send the invitation')}
          </button>
        </footer>
      </form>
    );
  return (
    <div className="acts">
      {mail && (
        <button className="btn" onClick={() => setHow('mail')}>
          <Mail size={17} />
          {L('Zaproś e-mailem', 'Invite by e-mail')}
        </button>
      )}
      <button className={mail ? 'btn quiet' : 'btn'} onClick={() => setHow('links')}>
        <UserPlus size={17} />
        {L('Zrób link', 'Make a link')}
      </button>
    </div>
  );
}
function PeopleTab({ user, mail }: { user: NonNullable<Me['user']>; mail: boolean }) {
  const me = user.id,
    may = (p: Perm) => user.can.includes(p),
    see = may('help') || may('remove') || may('spaces');
  const [l, set] = useState<any[] | null>(null);
  const [inv, setInv] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [role, setRole] = useState<any>(null);
  const [pass, setPass] = useState<any>(null);
  const load = async () => {
    if (may('invite')) setInv(await api('/invites'));
    set(see ? await api('/users') : []);
  };
  useEffect(() => {
    load().catch((e) => {
      setErr(e.message);
      set([]);
    });
  }, []);
  if (!l) return null;
  const act = (f: () => Promise<unknown>, done?: string) => async () => {
    setErr('');
    try {
      await f();
      if (done) toast(done);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const how = (u: any) =>
    [
      u.password && L('hasło', 'password'),
      u.passkeys > 0 && L('klucz dostępu', 'passkey'),
      ...(u.outside
        ? String(u.outside)
            .split(',')
            .map((p) => OUT[p] ?? p)
        : []),
      u.second && L('drugi krok', 'second step'),
    ]
      .filter(Boolean)
      .join(', ');
  // Only the owner acts on people with a role, nobody on the owner. The server checks the same
  const reach = (u: any) => u.id === me || user.owner || (!u.owner && !u.role);
  return (
    <Page
      title={L('Osoby', 'People')}
      lead={L(
        'Do jednej tablicy wystarczy link z przycisku „Udostępnij”, bez konta.',
        'For a single board a link from the "Share" button is enough, with no account.',
      )}
    >
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {may('invite') && (
        <Part
          title={L('Zaproszenia', 'Invitations')}
          text={L(
            'Każda osoba dostaje własny link. Działa 7 dni i tylko raz. Daje zwykłe konto.',
            'Every person gets a link of their own. It works for 7 days and only once. It gives an ordinary account.',
          )}
        >
          {!!inv.length && (
            <ul className="plain rows">
              {inv.map((i) => (
                <li key={i.id}>
                  <i className="ic">
                    <UserPlus size={18} />
                  </i>
                  <span>
                    <b>{i.label ?? i.mail ?? L('Link bez nazwy', 'Link without a name')}</b>
                    <small>
                      {i.label && i.mail ? i.mail + ', ' : ''}
                      {!i.mail && i.tail ? `…${i.tail}, ` : ''}
                      {L('czeka na użycie, ', 'waiting to be used, ')}
                      {i.spaces?.length ? L('przestrzenie: ', 'spaces: ') + i.spaces.join(', ') + ', ' : ''}
                      {i.by ? L('od: ', 'from: ') + i.by + ', ' : ''}
                      {L('ważne do ', 'good until ')}
                      {new Date(i.expires).toLocaleDateString(lang)}
                    </small>
                  </span>
                  <button
                    className="ib"
                    title={L('Zmień nazwę', 'Rename')}
                    aria-label={L('Zmień nazwę', 'Rename') + ': ' + (i.label ?? i.mail ?? i.tail)}
                    onClick={async () => {
                      const n = (
                        await ask(L('Dla kogo jest link', 'Who the link is for'), i.label ?? '', {
                          ok: L('Zapisz', 'Save'),
                        })
                      )?.trim();
                      if (n)
                        act(() => api('/invites/' + i.id, { method: 'PATCH', body: { name: n.slice(0, 60) } }), '')();
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="ib"
                    title={L('Cofnij zaproszenie', 'Take the invitation back')}
                    aria-label={
                      L('Cofnij zaproszenie', 'Take the invitation back') + ': ' + (i.label ?? i.mail ?? i.tail)
                    }
                    onClick={act(
                      () => api('/invites/' + i.id, { method: 'DELETE' }),
                      L(
                        'Zaproszenie cofnięte. Link już nie działa.',
                        'Invitation taken back. The link no longer works.',
                      ),
                    )}
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <InviteMore done={load} mail={mail} every={may('spaces')} />
          {may('help') && l.length > 1 && (
            <p className="hint">
              {L(
                'Ktoś zapomniał hasła? Kluczyk przy imieniu kopiuje link do ustawienia nowego.',
                'Somebody forgot their password? The key next to a name copies a link for setting a new one.',
              )}
            </p>
          )}
        </Part>
      )}
      {see && (
        <Part title={L('Kto ma konto', 'Who has an account')}>
          <ul className="plain rows">
            {l.map((u) => {
              const ok = reach(u),
                other = u.id !== me;
              const items = (close: () => void) =>
                [
                  user.owner && other && (
                    <button
                      key="role"
                      className="mi"
                      onClick={() => {
                        close();
                        setRole(u);
                      }}
                    >
                      <ShieldCheck size={17} />
                      {L('Rola na serwerze…', 'Role on the server…')}
                    </button>
                  ),
                  ok && other && may('help') && !!u.second && (
                    <button
                      key="second"
                      className="mi"
                      onClick={act(async () => {
                        close();
                        if (
                          await sure(
                            L(
                              'Zrób to tylko wtedy, gdy masz pewność, że prosi o to ta osoba. Do logowania wystarczy jej potem samo hasło.',
                              'Do this only when you are sure that this person is asking. The password alone is then enough for them to sign in.',
                            ),
                            {
                              title: L(`Wyłączyć drugi krok: ${u.name}?`, `Switch off the second step of ${u.name}?`),
                              ok: L('Wyłącz', 'Switch off'),
                              danger: true,
                            },
                          )
                        ) {
                          await api(`/users/${u.id}/second-off`, { method: 'POST' });
                          toast(L('Drugi krok wyłączony.', 'The second step is off.'));
                        }
                      })}
                    >
                      <Smartphone size={17} />
                      {L('Wyłącz drugi krok', 'Switch off the second step')}
                    </button>
                  ),
                  ok && may('help') && (
                    <button
                      key="out"
                      className="mi"
                      onClick={act(async () => {
                        close();
                        if (
                          await sure(
                            !other
                              ? L(
                                  'Wylogujemy Cię na innych urządzeniach. Tutaj zostajesz.',
                                  'We sign you out on your other devices. You stay signed in here.',
                                )
                              : L(
                                  'Ta osoba będzie musiała zalogować się od nowa. Jej agenci i tokeny API zostają.',
                                  'This person will have to sign in again. Their agents and API tokens stay.',
                                ),
                            {
                              title: L(`Wylogować wszędzie: ${u.name}?`, `Sign ${u.name} out everywhere?`),
                              ok: L('Wyloguj', 'Sign out'),
                            },
                          )
                        ) {
                          await api(`/users/${u.id}/signout`, { method: 'POST' });
                          toast(L('Wylogowano.', 'Signed out.'));
                        }
                      })}
                    >
                      <LogOut size={17} />
                      {L('Wyloguj wszędzie', 'Sign out everywhere')}
                    </button>
                  ),
                  user.owner && other && (
                    <button
                      key="pass"
                      className="mi"
                      onClick={() => {
                        close();
                        setPass(u);
                      }}
                    >
                      <Crown size={17} />
                      {L('Przekaż serwer…', 'Hand the server over…')}
                    </button>
                  ),
                  ok && other && may('remove') && (
                    <button
                      key="del"
                      className="mi red"
                      onClick={act(async () => {
                        close();
                        const mine = user.owner
                          ? L('Prywatne tablice tej osoby przejdą na Ciebie.', 'Their private boards become yours.')
                          : L(
                              'Prywatne tablice tej osoby przejdą na właściciela serwera.',
                              'Their private boards pass to the owner of the server.',
                            );
                        if (
                          await sure(
                            mine +
                              (u.spaces
                                ? ' ' +
                                  L(
                                    'Tablice przestrzeni zostają w przestrzeniach.',
                                    'Boards of spaces stay in their spaces.',
                                  )
                                : ''),
                            {
                              title: L(`Usunąć konto ${u.name}?`, `Delete the account of ${u.name}?`),
                              ok: L('Usuń konto', 'Delete account'),
                              danger: true,
                            },
                          )
                        )
                          await api('/users/' + u.id, { method: 'DELETE' });
                      })}
                    >
                      <Trash2 size={17} />
                      {L('Usuń konto', 'Delete account')}
                    </button>
                  ),
                ].filter(Boolean);
              return (
                <li key={u.id}>
                  <Face id={u.id} name={u.name} />
                  <span>
                    <b>
                      {u.name}
                      {!other && L(' (Ty)', ' (you)')}
                      {(u.owner || roleTitle(u.role, u.roleName)) && (
                        <em className="tag">
                          {u.owner ? L('Właściciel serwera', 'Server owner') : roleTitle(u.role, u.roleName)}
                        </em>
                      )}
                    </b>
                    <small>
                      {u.email}, {L('tablic: ', 'boards: ')}
                      {u.boards}
                      {u.spaces && L(', przestrzenie: ', ', spaces: ') + u.spaces}
                      {how(u) && (
                        <>
                          <br />
                          {how(u)}
                        </>
                      )}
                    </small>
                  </span>
                  {ok && other && may('help') && (
                    <button
                      className="ib"
                      title={L(
                        'Skopiuj link do zmiany hasła. Działa raz, przez 24 godziny.',
                        'Copy a password reset link. It works once, for 24 hours.',
                      )}
                      aria-label={L('Link do zmiany hasła: ', 'Password reset link: ') + u.name}
                      onClick={act(async () =>
                        copyText(location.origin + (await api(`/users/${u.id}/reset`, { method: 'POST' })).path),
                      )}
                    >
                      <KeyRound size={16} />
                    </button>
                  )}
                  {items(() => {}).length > 0 && (
                    <Pop label={L('Więcej: ', 'More: ') + u.name} button={<Ellipsis size={18} />}>
                      {(close) => <div className="menu">{items(close)}</div>}
                    </Pop>
                  )}
                </li>
              );
            })}
          </ul>
        </Part>
      )}
      {role && <GiveRole who={role} onClose={() => setRole(null)} onDone={load} />}
      {pass && <PassOn who={pass} onClose={() => setPass(null)} />}
    </Page>
  );
}
function MeTab({ user, saved }: { user: NonNullable<Me['user']>; saved: () => void }) {
  const [name, setName] = useState(user.name);
  const f = useForm(async () => {
    await api('/account', { body: { name } });
    toast(L('Zapisano.', 'Saved.'));
    saved();
  });
  return (
    <Page
      title={L('Konto', 'Account')}
      lead={
        __TRY__
          ? L(
              'To imię widać przy Twoim kursorze, komentarzach i głosach. Zostaje w tej przeglądarce.',
              'This name shows next to your cursor, comments and votes. It stays in this browser.',
            )
          : user.demo
            ? L(
                'To jest konto demo. Zniknie razem z tablicami.',
                'This is a demo account. It goes away with its boards.',
              )
            : user.email === 'local@localhost'
              ? L(
                  'Ta aplikacja jest tylko Twoja. Goście wchodzą linkiem do jednej tablicy i podają imię.',
                  'This app is yours alone. Guests come in with a link to one board and enter a name.',
                )
              : user.email
      }
    >
      <form className="form" onSubmit={f.submit}>
        <label>
          {L('Imię, które widzą inni', 'The name others see')}
          <span className="inl">
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={f.busy || !name.trim() || name === user.name}>
              {L('Zapisz', 'Save')}
            </button>
          </span>
        </label>
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
      </form>
      {!user.demo && !__TRY__ && <Security user={user} saved={saved} />}
    </Page>
  );
}
/** One window of a fixed size: what is yours, what is AI, and what concerns the whole server (people with a role on the server). On a phone the list comes first, then the page. */
export function Settings({ tab: t0, onClose }: { tab?: string; onClose: () => void }) {
  const [tab, setTab] = useState<string | null>(() => t0 ?? (matchMedia('(max-width: 700px)').matches ? null : 'me'));
  const [me, setMe] = useState<Me | null>(null);
  const load = () => {
    api<Me>('/me').then(setMe);
  };
  useEffect(load, []);
  const u = me?.user;
  if (!u) return null;
  const now = tab ?? 'me';
  const may = (p: Perm) => u.can.includes(p);
  const G: [string, [string, typeof Bot, string][]][] = [
    [
      L('Dla Ciebie', 'For you'),
      [
        ['me', UserRound, L('Konto', 'Account')],
        ['look', Palette, L('Wygląd', 'Look')],
        ['lang', Languages, L('Język', 'Language')],
      ],
    ],
    [
      L('AI', 'AI'),
      [
        ['ai', Sparkles, L('Modele AI', 'AI models')],
        ['agents', Bot, L('Agenci i API', 'Agents and API')],
      ],
    ],
  ];
  if (__TRY__) G.pop(); /* no server: no AI, no agents, no plugins */
  else if (me?.local)
    G.push([
      L('Aplikacja', 'App'),
      [
        ['desk', HardDrive, L('Ten komputer', 'This computer')],
        ['plugins', Blocks, L('Wtyczki', 'Plugins')],
      ],
    ]);
  else {
    const all: [boolean, [string, typeof Bot, string]][] = [
      [may('invite') || may('help') || may('remove'), ['people', Users, L('Osoby', 'People')]],
      [u.owner, ['roles', ShieldCheck, L('Role', 'Roles')]],
      [may('spaces'), ['spaces', Building2, L('Przestrzenie', 'Spaces')]],
      [!!me?.demo && may('demo'), ['demo', Hourglass, L('Konta demo', 'Demo accounts')]],
      [may('signin'), ['signin', LogIn, L('Logowanie', 'Signing in')]],
      [may('extend'), ['plugins', Blocks, L('Wtyczki', 'Plugins')]],
    ];
    const see = all.filter(([ok]) => ok).map(([, x]) => x);
    if (see.length) G.push([L('Cały serwer', 'Whole server'), see]);
  }
  G.push([
    L('Program', 'The app'),
    [
      ['help', CircleQuestionMark, L('Pomoc', 'Help')],
      ['about', Info, L('O programie', 'About')],
    ],
  ]);
  const has = (k: string) => G.some(([, l]) => l.some(([x]) => x === k));
  return (
    <Dialog title={L('Ustawienia', 'Settings')} cls="set" onClose={onClose}>
      <div className={'setb' + (tab ? '' : ' list')}>
        <nav className="setnav" aria-label={L('Ustawienia', 'Settings')}>
          {G.map(([n, l]) => (
            <div key={n}>
              <small>{n}</small>
              {l.map(([k, I, t]) => (
                <button
                  key={k}
                  className={now === k ? 'on' : ''}
                  aria-current={now === k ? 'page' : undefined}
                  onClick={() => setTab(k)}
                >
                  <I size={18} aria-hidden="true" />
                  <span>{t}</span>
                  <ChevronRight className="chev" size={18} aria-hidden="true" />
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="setpg" key={now}>
          <button className="setback lk" onClick={() => setTab(null)}>
            <ChevronLeft size={18} />
            {L('Wszystkie ustawienia', 'All settings')}
          </button>
          {now === 'ai' && has('ai') ? (
            <AiTab admin={may('network')} />
          ) : now === 'agents' && has('agents') ? (
            <AgentsTab />
          ) : now === 'desk' && has('desk') ? (
            <DeskTab />
          ) : now === 'plugins' && has('plugins') ? (
            <PluginsTab />
          ) : now === 'people' && has('people') ? (
            <PeopleTab user={u} mail={!!me?.mail} />
          ) : now === 'roles' && has('roles') ? (
            <RolesTab />
          ) : now === 'spaces' && has('spaces') ? (
            <SpacesTab
              me={u.id}
              owner={u.owner}
              invite={u.can.includes('invite') ? (me?.mail ? 'mail' : 'link') : undefined}
            />
          ) : now === 'demo' && has('demo') ? (
            <DemoTab />
          ) : now === 'signin' && has('signin') ? (
            <SignInTab />
          ) : now === 'help' ? (
            <Help me={me} title />
          ) : now === 'about' ? (
            <Page title={L('O programie', 'About')} lead={me.app}>
              <AboutBody me={me} />
            </Page>
          ) : now === 'look' ? (
            <LookTab />
          ) : now === 'lang' ? (
            <LangTab admin={may('extend')} />
          ) : (
            <MeTab user={u} saved={load} />
          )}
        </div>
      </div>
    </Dialog>
  );
}
