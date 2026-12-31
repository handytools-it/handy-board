// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { follow, type MoveNews } from '../moving';
import { type ReactNode, useEffect, useState } from 'react';
import { Bot, Fingerprint } from 'lucide-react';
import { canPasskey, outside, sign } from '../passkey';
import { api, ApiError, type Me } from '../api';
import { L, lang } from '../i18n';
import { copyText, Dialog, Head, toast, useForm } from '../ui';
import { LevelPick } from '../board/Workshop';
import { LangPick } from './Lang';
import { AboutLink, CookieNote, DemoNotice } from './About';
import { Try } from './Try';
import { Select } from '../Pick';
import { memo } from '../memo';

const Sheet = ({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) => (
  <div className="gate">
    <main className={wide ? 'wide' : undefined}>
      <Head>
        <LangPick />
      </Head>
      <h1>{title}</h1>
      {children}
    </main>
  </div>
);
/** Other ways in, shown only when the server has them: a passkey, Google. With an invitation, Google makes the new account. */
function Ways({ me, done, invite }: { me: Me; done: () => void; invite?: string }) {
  const k = useForm(async () => {
    const r = await sign('/passkey/options');
    if (!r) return;
    await api('/passkey/login', { body: r });
    done();
  });
  const o = useForm(async () => {});
  const go = (p: 'google') => {
    o.setErr('');
    outside(p, 'in', invite).catch((e) => o.setErr((e as Error).message));
  };
  const key = invite === undefined && me.passkey && canPasskey();
  if (!key && !me.google) return null;
  const say = (n: string) =>
    invite === undefined
      ? L(`Zaloguj się przez ${n}`, `Sign in with ${n}`)
      : L(`Załóż konto przez ${n}`, `Create an account with ${n}`);
  return (
    <div className="alt">
      {key && (
        <button type="button" className="btn quiet" disabled={k.busy} onClick={() => k.submit()}>
          <Fingerprint size={17} />
          {L('Zaloguj się kluczem dostępu', 'Sign in with a passkey')}
        </button>
      )}
      {me.google && (
        <button type="button" className="btn quiet" onClick={() => go('google')}>
          {say('Google')}
        </button>
      )}
      {(k.err || o.err) && (
        <p className="err" role="alert">
          {k.err || o.err}
        </p>
      )}
    </div>
  );
}
/** The second step: a code from the authenticator app, or one of the recovery codes. */
function Second({ done }: { done: () => void }) {
  const [code, setCode] = useState('');
  const [spare, setSpare] = useState(false);
  const f = useForm(async () => {
    await api('/login/second', { body: { code } });
    done();
  });
  const back = async () => {
    await api('/login/cancel', { method: 'POST' }).catch(() => {});
    done();
  };
  return (
    <Sheet title={L('Drugi krok', 'Second step')}>
      <form className="form" onSubmit={f.submit}>
        <label>
          {spare
            ? L('Kod zapasowy', 'Recovery code')
            : L('Kod z aplikacji uwierzytelniającej', 'Code from the authenticator app')}
          <input
            key={String(spare)}
            autoFocus
            required
            autoComplete="one-time-code"
            inputMode={spare ? 'text' : 'numeric'}
            maxLength={40}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <button className="btn" disabled={f.busy}>
          {L('Zaloguj się', 'Sign in')}
        </button>
        <button
          type="button"
          className="lk"
          onClick={() => {
            setSpare(!spare);
            setCode('');
            f.setErr('');
          }}
        >
          {spare
            ? L('Mam jednak kod z aplikacji', 'I have a code from the app after all')
            : L('Nie mam telefonu. Użyję kodu zapasowego', 'I do not have my phone. Use a recovery code')}
        </button>
        <button type="button" className="lk" onClick={back}>
          {L('Wróć do logowania', 'Back to signing in')}
        </button>
        <details>
          <summary>{L('Nie mam żadnego kodu', 'I have no code at all')}</summary>
          <p>
            {L(
              'Poproś administratora, żeby wyłączył Ci drugi krok. Zrobi to w Ustawieniach, w zakładce Osoby.',
              'Ask the administrator to switch off your second step. It is in Settings, under People.',
            )}
          </p>
          <p>
            {L(
              'Jesteś administratorem? Uruchom na serwerze deploy/reset-password.sh ze swoim adresem e-mail i dopiskiem --no-second-step.',
              'Are you the administrator? Run deploy/reset-password.sh on the server with your email and --no-second-step.',
            )}
          </p>
        </details>
      </form>
    </Sheet>
  );
}
export function Login(p: { me: Me; done: () => void; note?: string }) {
  if (p.me.local)
    return (
      <Sheet title={L('To jest aplikacja na czyimś komputerze', "This is an app on somebody's computer")}>
        <p>
          {L(
            'Jeśli to Twój komputer, uruchom aplikację jeszcze raz. Otworzy się od razu.',
            'If this is your computer, start the app again. It opens at once.',
          )}
        </p>
        <p>
          {L(
            'Jeśli masz zaproszenie, otwórz cały link do tablicy. Hasła nie potrzeba.',
            'If you were invited, open the whole link to the board. No password is needed.',
          )}
        </p>
      </Sheet>
    );
  return p.me.second ? <Second done={p.done} /> : <LoginForm {...p} />;
}
function LoginForm({ me, done, note }: { me: Me; done: () => void; note?: string }) {
  const [e, setE] = useState('');
  const [p, setP] = useState('');
  const f = useForm(async () => {
    await api('/login', { body: { email: e, password: p } });
    done();
  });
  return (
    <Sheet title={me.app}>
      <form className="form" onSubmit={f.submit}>
        <label>
          E-mail
          <input type="email" autoComplete="username" required value={e} onChange={(x) => setE(x.target.value)} />
        </label>
        <label>
          {L('Hasło', 'Password')}
          <input
            type="password"
            autoComplete="current-password"
            required
            value={p}
            onChange={(x) => setP(x.target.value)}
          />
        </label>
        {(f.err || note) && (
          <p className="err" role="alert">
            {f.err || note}
          </p>
        )}
        <button className="btn" disabled={f.busy}>
          {L('Zaloguj się', 'Sign in')}
        </button>
        <Ways me={me} done={done} />
        {me.signup && (
          <a className="lk" href="/join">
            {L('Załóż konto', 'Create an account')}
          </a>
        )}
        {me.demo && (
          <>
            <a className="btn quiet" href="/demo">
              {L('Wypróbuj bez konta', 'Try it without an account')}
            </a>
            <p className="hint">
              {me.demoMail
                ? L(
                    'Podajesz tylko e-mail i dostajesz link do własnego demo.',
                    'You enter only your e-mail and get a link to a demo of your own.',
                  )
                : L(
                    'Dostajesz własne konto demo na kilka dni. Potem znika razem z tablicami.',
                    'You get a demo account of your own for a few days. Then it goes, with its boards.',
                  )}
            </p>
          </>
        )}
        <details>
          <summary>{L('Nie pamiętam hasła', 'I forgot my password')}</summary>
          <p>
            {L(
              'Poproś administratora o link do zmiany hasła. Znajdzie go w Ustawieniach, w zakładce Osoby.',
              'Ask the administrator for a reset link. It is in Settings, under People.',
            )}
          </p>
          <p>
            {L(
              'Jesteś administratorem? Uruchom na serwerze deploy/reset-password.sh i podaj swój e-mail.',
              'Are you the administrator? Run deploy/reset-password.sh on the server with your email.',
            )}
          </p>
        </details>
        <CookieNote />
        <AboutLink />
      </form>
    </Sheet>
  );
}
/** The address /demo: one link to send to friends. It first says who runs the demo and what happens to the data; the account is made only after a click. */
export function Demo({ me, done }: { me: Me; done: () => void }) {
  const f = useForm(async () => {
    await api('/demo', { body: { lang } });
    history.replaceState(null, '', '/');
    done();
  });
  if (me.demoMail) return <Try me={me} done={done} />;
  if (!me.demo)
    return (
      <Sheet title={me.app}>
        <p>{L('Na tym serwerze nie ma teraz wersji próbnej.', 'There is no try-out version on this server now.')}</p>
        <a className="lk" href="/">
          {L('Strona logowania', 'Sign-in page')}
        </a>
      </Sheet>
    );
  return (
    <Sheet wide title={L(`Wypróbuj ${me.app}`, `Try ${me.app}`)}>
      <p>
        {L(
          `Dostajesz własne konto na ${me.demoDays} dni, bez hasła i bez adresu e-mail. Przeczytaj najpierw, co dzieje się z danymi.`,
          `You get an account of your own for ${me.demoDays} days, with no password and no e-mail address. First read what happens to your data.`,
        )}
      </p>
      <p className="hint">
        {L(
          'Prowadzący demo może oglądać tablice w demo, na przykład żeby pomóc. Nie wpisuj tu nic poufnego.',
          'Whoever runs the demo may look at boards in it, for example to help. Do not put anything confidential here.',
        )}
      </p>
      {f.err && <p className="err">{f.err}</p>}
      <button className="btn" disabled={f.busy} onClick={() => f.submit()}>
        {L('Zaczynam', 'Start the demo')}
      </button>
      <DemoNotice me={me} />
    </Sheet>
  );
}
export function Reset({ done }: { done: () => void }) {
  const [p, setP] = useState('');
  const token = location.hash.slice(1);
  const f = useForm(async () => {
    await api('/reset', { body: { token, password: p } });
    history.replaceState(null, '', '/');
    done();
  });
  return (
    <Sheet title={L('Ustaw nowe hasło', 'Set a new password')}>
      <p className="hint">
        {L(
          'Zmiana wyloguje Cię na innych urządzeniach i odłączy Twoich agentów.',
          'This signs you out on other devices and disconnects your agents.',
        )}
      </p>
      <form className="form" onSubmit={f.submit}>
        <label>
          {L('Nowe hasło (min. 10 znaków)', 'New password (10 characters or more)')}
          <input
            type="password"
            autoComplete="new-password"
            required
            value={p}
            onChange={(x) => setP(x.target.value)}
          />
        </label>
        {f.err && <p className="err">{f.err}</p>}
        <button className="btn" disabled={f.busy}>
          {L('Zapisz i zaloguj', 'Save and sign in')}
        </button>
      </form>
    </Sheet>
  );
}
export function Register({ setup, me, done }: { setup: boolean; me: Me; done: () => void }) {
  const [v, setV] = useState({ name: '', email: '', password: '' });
  const token = decodeURIComponent(location.hash.slice(1));
  const f = useForm(async () => {
    const r = await api(setup ? '/setup' : '/register', { body: { ...v, token, lang } });
    history.replaceState(null, '', '/');
    if (r.door) setDoor(r.door);
    else done();
  });
  const [door, setDoor] = useState('');
  const I = (k: keyof typeof v, l: string, t: string, ac: string) => (
    <label>
      {l}
      <input type={t} autoComplete={ac} required value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </label>
  );
  if (door)
    return (
      <Sheet title={L('Konto gotowe', 'Your account is ready')}>
        <p>
          {L(
            'Następnym razem zaloguj się pod tym adresem. Zapisz go w zakładkach, na stronie głównej go nie ma.',
            'Next time sign in at this address. Bookmark it, the home page does not show it.',
          )}
        </p>
        <p className="sec mono">{door}</p>
        <div className="acts">
          <button className="btn quiet" onClick={() => copyText(door)}>
            {L('Skopiuj adres', 'Copy the address')}
          </button>
          <button className="btn" onClick={done}>
            {L('Przejdź do tablic', 'Go to the boards')}
          </button>
        </div>
      </Sheet>
    );
  return (
    <Sheet title={setup ? L('Pierwsze uruchomienie', 'First run') : L('Załóż konto', 'Create an account')}>
      {setup && (
        <p>
          {token
            ? L('Utwórz konto właściciela tego serwera.', 'Create the account that owns this server.')
            : L(
                'Otwórz link instalacyjny z logów serwera. Bez niego nikt obcy nie przejmie tej instalacji.',
                'Open the setup link from the server log. It keeps strangers from claiming this server.',
              )}
        </p>
      )}
      {(!setup || token) && (
        <form className="form" onSubmit={f.submit}>
          {I('name', L('Imię', 'Name'), 'text', 'name')}
          {I('email', 'E-mail', 'email', 'username')}
          {I('password', L('Hasło (min. 10 znaków)', 'Password (10 characters or more)'), 'password', 'new-password')}
          {f.err && <p className="err">{f.err}</p>}
          <button className="btn" disabled={f.busy}>
            {L('Utwórz konto', 'Create account')}
          </button>
          {!setup && <Ways me={me} done={done} invite={token} />}
        </form>
      )}
    </Sheet>
  );
}
export function Guest({ id, k, name: n0, done }: { id: string; k: string; name: string; done: () => void }) {
  const [n, setN] = useState(() => n0 || memo.get('kb-name') || '');
  const [need, setNeed] = useState(false),
    [p, setP] = useState('');
  const f = useForm(async () => {
    try {
      await api(`/boards/${id}/enter`, { body: { key: k, name: n, ...(p ? { password: p } : {}) } });
    } catch (e) {
      if (['link_pass', 'bad_link_pass'].includes((e as ApiError).code)) setNeed(true);
      throw e;
    }
    memo.set('kb-name', n);
    history.replaceState(null, '', '/b/' + id);
    done();
  });
  const [t, setT] = useState('');
  useEffect(() => {
    api<{ title: string; pass?: boolean }>(`/boards/${id}/peek`, { body: { key: k } })
      .then((r) => {
        setT(r.title);
        setNeed(!!r.pass);
      })
      .catch(() => {});
  }, [id, k]);
  return (
    <Sheet title={L('Dołącz do tablicy', 'Join the board')}>
      {t && <p className="joins">{t}</p>}
      <form className="form" onSubmit={f.submit}>
        <label>
          {L('Jak masz na imię? Zobaczą to inni na tablicy.', 'What is your name? Others on the board will see it.')}
          <input autoFocus required maxLength={60} value={n} onChange={(e) => setN(e.target.value)} />
        </label>
        {need && (
          <label>
            {L(
              'Hasło do tablicy. Masz je od osoby, która dała Ci link.',
              'Password for the board. The person who gave you the link has it.',
            )}
            <input
              type="password"
              autoComplete="off"
              required
              maxLength={100}
              value={p}
              onChange={(e) => {
                setP(e.target.value);
                f.setErr('');
              }}
            />
          </label>
        )}
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <button className="btn" disabled={f.busy}>
          {L('Wejdź', 'Enter')}
        </button>
      </form>
      <CookieNote />
      <AboutLink />
    </Sheet>
  );
}
/** What a program that wants to work on the boards is asking for. `done` gets the address to go back to. */
function Consent({ req, r, done }: { req: string; r: any; done: (url: string, allow: boolean) => void }) {
  const [level, setLevel] = useState('propose');
  const [board, setBoard] = useState('');
  const f = useForm(async () => {});
  const go = async (allow: boolean) => {
    try {
      done((await api('/oauth/decide', { body: { req, allow, level, board: board || undefined } })).url, allow);
    } catch (e) {
      f.setErr((e as Error).message);
    }
  };
  return (
    <div className="form">
      <p className="who">
        <Bot size={18} />
        {L('Po zgodzie wrócisz pod adres: ', 'After you agree you return to: ')}
        <b>{r.host}</b>
      </p>
      <LevelPick value={level} onChange={setLevel} />
      <label>
        {L('Które tablice', 'Which boards')}
        <Select value={board} onChange={(e) => setBoard(e.target.value)}>
          <option value="">{L('Wszystkie moje tablice', 'All my boards')}</option>
          {r.boards.map((b: any) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </Select>
      </label>
      <p className="hint">
        {L(
          'Dostęp odbierzesz w każdej chwili w Ustawieniach, w zakładce Agenci i API. Zezwól tylko wtedy, gdy to łączenie zaczyna się od Ciebie.',
          'You can remove access any time in Settings, under Agents and API. Allow this only if you started it yourself.',
        )}
      </p>
      {f.err && <p className="err">{f.err}</p>}
      <div className="row">
        <button className="btn quiet" onClick={() => go(false)}>
          {L('Odmów', 'Deny')}
        </button>
        <button className="btn" onClick={() => go(true)}>
          {L('Zezwól', 'Allow')}
        </button>
      </div>
    </div>
  );
}
const wants = (r: any) =>
  L(`${r.client} chce pracować na Twoich tablicach`, `${r.client} wants to work on your boards`);
const Cannot = ({ err }: { err: string }) => (
  <Sheet title={L('Nie można połączyć', 'Cannot connect')}>
    <p>{err}</p>
  </Sheet>
);
export function Connect() {
  const req = new URLSearchParams(location.search).get('req') ?? '';
  const [r, setR] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/oauth/request/' + req)
      .then(setR)
      .catch((e) => setErr(e.message));
  }, []);
  if (err) return <Cannot err={err} />;
  if (!r) return null;
  return (
    <Sheet title={wants(r)}>
      <Consent
        req={req}
        r={r}
        done={(url) => {
          location.href = url;
        }}
      />
    </Sheet>
  );
}
/** The local app: programs open the browser, but the owner answers in the app. This page waits for the answer and goes back with it. */
export function ConnectElsewhere() {
  const req = new URLSearchParams(location.search).get('req') ?? '';
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let on = true;
    const h = setInterval(() => ask(), 1000);
    const ask = () =>
      api<{ url: string | null; client?: string }>('/oauth/answer/' + req)
        .then((r) => {
          if (!on) return;
          if (r.url) {
            on = false;
            clearInterval(h);
            setGone(true);
            location.href = r.url;
          } else setName(r.client ?? '');
        })
        .catch((e) => {
          if (on && e.status) {
            clearInterval(h);
            setErr(e.message);
          }
        });
    ask();
    return () => {
      on = false;
      clearInterval(h);
    };
  }, []);
  if (err) return <Cannot err={err} />;
  if (gone)
    return (
      <Sheet title={L('Gotowe', 'Done')}>
        <p>{L('Możesz zamknąć tę kartę.', 'You can close this tab.')}</p>
      </Sheet>
    );
  if (!name) return null;
  return (
    <Sheet title={L('Odpowiedz w oknie aplikacji', 'Answer in the app window')}>
      <p role="status">
        {L(
          `${name} prosi o dostęp do Twoich tablic. Pytanie czeka w oknie aplikacji z tablicami. Nie zamykaj tej karty.`,
          `${name} asks for access to your boards. The question waits in the window of the board app. Keep this tab open.`,
        )}
      </p>
    </Sheet>
  );
}
/** The question itself, over whatever the owner is doing in the app. Closing it means no. */
export function Asking() {
  const [q, setQ] = useState<any>(null);
  const busy = !!q;
  useEffect(() => {
    if (busy) return;
    let on = true;
    const ask = async () => {
      try {
        const { req } = await api<{ req: string | null }>('/oauth/asking');
        if (!req || !on) return;
        const r = await api<any>('/oauth/request/' + req);
        if (on) setQ({ ...r, req });
      } catch {
        /* asked again in a moment */
      }
    };
    // Asked only while somebody can see the answer. When a program asks for access, the app brings its window to the front, and the window asks at once: the question comes no later than before
    let h = 0;
    const turn = () => {
      clearInterval(h);
      h = 0;
      if (document.visibilityState !== 'visible') return;
      void ask();
      h = window.setInterval(ask, 2000);
    };
    turn();
    document.addEventListener('visibilitychange', turn);
    window.addEventListener('focus', turn);
    return () => {
      on = false;
      clearInterval(h);
      document.removeEventListener('visibilitychange', turn);
      window.removeEventListener('focus', turn);
    };
  }, [busy]);
  if (!q) return null;
  const no = () => {
    api('/oauth/decide', { body: { req: q.req, allow: false } })
      .catch(() => {})
      .finally(() => setQ(null));
  };
  return (
    <Dialog key={q.req} title={wants(q)} onClose={no}>
      <Consent
        req={q.req}
        r={q}
        done={(_u, allow) => {
          setQ(null);
          if (allow) toast(L(`${q.client} ma już dostęp.`, `${q.client} has access now.`));
        }}
      />
    </Dialog>
  );
}
/** Somebody came with the link and the host has not let them in yet. */
export function Wait({ id, done }: { id: string; done: () => void }) {
  const [t, setT] = useState('');
  useEffect(() => {
    let on = true;
    const ask = () =>
      api<{ state: string; title?: string; move?: MoveNews }>(`/boards/${id}/door`)
        .then((r) => {
          if (!on) return;
          if (r.state === 'wait') {
            setT(r.title ?? '');
            if (r.move) void follow(id, r.move, { on: () => on });
          } else done();
        })
        .catch(() => {});
    ask();
    const h = setInterval(ask, 3000);
    return () => {
      on = false;
      clearInterval(h);
    };
  }, [id]);
  return (
    <Sheet title={L('Zaraz wejdziesz', 'Almost there')}>
      {t && <p className="joins">{t}</p>}
      <p role="status">
        {L(
          'Poczekaj, aż osoba prowadząca Cię wpuści. Tablica otworzy się wtedy sama. Nie zamykaj tej strony.',
          'Wait until the host lets you in. The board then opens by itself. Keep this page open.',
        )}
      </p>
      <AboutLink />
    </Sheet>
  );
}

/** What somebody who is not signed in gets. Where signing in is hidden, it is the demo, and nothing says that there is anything else. */
export const Way = (p: { me: Me; done: () => void; note?: string }) =>
  p.me.signin || p.me.second || p.me.local ? <Login {...p} /> : <Demo {...p} />;
/** The secret address of the sign-in page. Its secret part stays in the address bar, so it can be saved as a bookmark. A wrong one behaves like any other address. */
export function Knock({ me, done }: { me: Me; done: () => void }) {
  const [ok, setOk] = useState(false);
  const out = () => {
    history.replaceState(null, '', '/');
    done();
  };
  const inn = !!me.user && !me.user.demo;
  useEffect(() => {
    if (inn || !location.hash) return out();
    api('/in', { body: { key: location.hash.slice(1) } }).then(() => {
      done();
      setOk(true);
    }, out);
  }, []);
  return ok && (me.inside || me.signin) && !inn ? <Login me={me} done={out} /> : null;
}
