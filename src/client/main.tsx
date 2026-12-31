// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { arrive } from './moving';
import { DemoOver } from './pages/Try';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { mayLeave } from './leave';
import { api, ApiError, tellFailures, type Me } from './api';
import { L } from './i18n';
import { ownerHere } from './local';
import { from } from './Ways';
import { Toasts, Asks, Tips, Head, setSite, sure, toast } from './ui';
import { Proofs } from './pages/Proof';
import { Home } from './pages/Home';
import { Asking, Connect, ConnectElsewhere, Demo, Guest, Knock, Login, Register, Reset, Wait, Way } from './pages/Auth';
import { OpenRouterBack } from './pages/Settings';
import { About } from './pages/About';
import { HelpDialog } from './pages/Help';
import { Board } from './board/Board';
import { setCustom, setTongue } from '../shared/custom';
import { lang } from './i18n';
import { startLook } from './look';
import { Caught } from './Caught';
setTongue(lang === 'pl' ? 'pl' : 'en');
startLook();

/** What happened at Google. The server sends the browser back with one short word, never with an address. */
const BACK: Record<string, () => string> = {
  failed: () => L('Logowanie się nie udało. Spróbuj jeszcze raz.', 'Signing in did not work. Try again.'),
  cancelled: () => L('Logowanie zostało przerwane.', 'Signing in was cancelled.'),
  invite: () =>
    L(
      'Na tym serwerze konto zakłada się z zaproszenia. Poproś administratora o link.',
      'On this server an account needs an invitation. Ask the administrator for a link.',
    ),
  email_taken: () =>
    L(
      'Ten e-mail ma już konto. Zaloguj się jak zwykle, a potem połącz konto w Ustawieniach.',
      'This email already has an account. Sign in as usual, then connect the account in Settings.',
    ),
  no_email: () =>
    L(
      'Nie dostaliśmy adresu e-mail. Bez niego nie da się założyć konta.',
      'We got no email address. An account cannot be made without one.',
    ),
  elsewhere: () =>
    L(
      'To konto jest już połączone z inną osobą na tym serwerze.',
      'This account is already connected to another person on this server.',
    ),
  linked: () => L('Połączono.', 'Connected.'),
  proved: () => L('Potwierdzone. Możesz teraz dokończyć zmianę.', 'Confirmed. You can finish the change now.'),
};
const came = new URLSearchParams(location.search).get('oidc'),
  note = came && BACK[came] ? BACK[came]() : '';
if (came) history.replaceState(null, '', location.pathname);
let told = false;

function App() {
  const [me, setMe] = useState<Me | null>(null);
  return (
    <>
      <Pages me={me} setMe={setMe} />
      {me?.local && me.user && <Asking />}
      {me?.local && me.user && <FromMenu me={me} />}
    </>
  );
}
function Pages({ me, setMe }: { me: Me | null; setMe: (m: Me) => void }) {
  const [path, setPath] = useState(location.pathname);
  const [down, setDown] = useState('');
  const load = useCallback(
    () =>
      api<Me>('/me')
        .then((m) => {
          setSite(m.site);
          from.ways = m.ways;
          ownerHere(!!m.local && !!m.user && !__TRY__);
          setMe(m);
          setPath(location.pathname);
          setDown('');
        })
        .catch((e) => {
          setDown(e.message);
          /* the server is starting, or the way to it is just being switched: the page comes back by itself */ setTimeout(
            load,
            3000,
          );
        }),
    [],
  );
  useEffect(() => {
    load();
    // Back and Forward: the address has changed already. When the open board has something the server lacks, the address goes back to the board until the person has answered
    const f = () => {
      const to = location.pathname,
        here = at.current;
      if (to === here) return;
      const may = mayLeave();
      if (may === true) return setPath(to);
      history.pushState(null, '', here);
      void leave(may, to);
    };
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  const at = useRef(path),
    asking = useRef(false);
  at.current = path;
  const show = (p: string) => {
    history.pushState(null, '', p);
    setPath(p);
  };
  const leave = async (may: Promise<boolean>, to: string) => {
    if (asking.current) return;
    asking.current = true;
    const ok = await may.finally(() => (asking.current = false));
    if (ok) show(to);
  };
  const go = (p: string) => {
    if (asking.current) return;
    const may = mayLeave();
    if (may === true) show(p);
    else void leave(may, p);
  };
  useEffect(() => {
    if (me?.user && note && !told) {
      told = true;
      toast(note);
    }
  }, [me]);
  if (down)
    return (
      <div className="gate">
        <main>
          <h1>{L('Serwer nie odpowiada', 'The server is not responding')}</h1>
          <p>{down}</p>
          <button className="btn" onClick={() => location.reload()}>
            {L('Spróbuj ponownie', 'Try again')}
          </button>
        </main>
      </div>
    );
  if (!me) return null;
  if (path === '/about') return <About me={me} />;
  if (me.setup) return <Register setup me={me} done={load} />;
  if (path === '/openrouter' && me.user) return <OpenRouterBack done={go} />;
  if (path === '/local' && location.hash) return <Local done={load} />;
  if (path === '/in' && !me.local) return <Knock me={me} done={load} />;
  const m = path.match(/^\/b\/([\w-]+)/);
  if (m)
    return (
      <Enter
        key={m[1] + (me.user?.id ?? '')}
        id={m[1]}
        me={me}
        home={() => (me.user ? go('/') : load())}
        login={load}
      />
    );
  if (path === '/reset' && location.hash) return <Reset done={load} />;
  if (path === '/join' && !me.user && !me.local && (location.hash || me.signin))
    return <Register setup={false} me={me} done={load} />;
  if (path === '/connect' && !me.user && me.local) return <ConnectElsewhere />;
  if (!me.user && me.local)
    return (
      <div className="gate">
        <main>
          <h1>{me.app}</h1>
          <p>
            {L(
              'Ta tablica działa na czyimś komputerze. Wejdź linkiem do tablicy, który masz od tej osoby. Jeśli to Twój komputer, uruchom aplikację jeszcze raz.',
              "This board runs on somebody's computer. Use the board link you were given. If it is your computer, start the app again.",
            )}
          </p>
        </main>
      </div>
    );
  if (me.over && !me.user && path !== '/demo') return <DemoOver me={me} again={() => go('/demo')} />;
  if (path === '/demo') {
    if (!me.user) return <Demo me={me} done={load} />;
    history.replaceState(null, '', '/');
  }
  if (!me.user) return <Way me={me} done={load} note={note} />;
  if (path === '/connect') return <Connect />;
  return <Home me={me} open={(id) => go('/b/' + id)} reload={load} />;
}
/** The program with its own window has "Help" in the menu of the system. The menu cannot reach into the page, so it only says: show the help. */
function FromMenu({ me }: { me: Me }) {
  const [on, set] = useState(false);
  useEffect(() => {
    const f = () => set(true);
    addEventListener('hb-help', f);
    return () => removeEventListener('hb-help', f);
  }, []);
  return on ? <HelpDialog me={me} onClose={() => set(false)} /> : null;
}
/** The local app opens the browser with a one-time code, so the owner never types a password. */
function Local({ done }: { done: () => void }) {
  useEffect(() => {
    api('/local/enter', { body: { token: location.hash.slice(1) } })
      .catch(() => {})
      .finally(() => {
        history.replaceState(null, '', '/');
        done();
      });
  }, []);
  return null;
}
function Enter({ id, me, home, login }: { id: string; me: Me; home: () => void; login: () => void }) {
  const [s, set] = useState<any>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const k = new URLSearchParams(location.hash.slice(1)).get('k');
  const load = () => {
    setErr(null);
    api(`/boards/${id}`)
      .then((r) => {
        setCustom(r.custom ?? []);
        set(r);
      })
      .catch(setErr);
  };
  useEffect(() => {
    const m = new URLSearchParams(location.hash.slice(1)).get('m');
    if (m)
      arrive(id, m).then(
        (again) => {
          if (!again) load();
        },
        () => {
          history.replaceState(null, '', '/b/' + id);
          load();
        },
      );
    else load();
  }, [id]);
  if (me.over && !me.user && err && !k)
    return (
      <DemoOver
        me={me}
        again={() => {
          location.href = '/demo';
        }}
      />
    );
  if (s) return <Board id={id} demo={!!me.demoMail && !!me.user?.demo && !!s.mine} me={s.me} onHome={home} />;
  if (!err) return null;
  if (err.code === 'waiting') return <Wait id={id} done={load} />;
  if (err.code === 'shown_out')
    return (
      <div className="gate">
        <main>
          <h1>{L('Brak dostępu', 'No access')}</h1>
          <p>{err.message}</p>
          <button className="btn" onClick={load}>
            {L('Spróbuj ponownie', 'Try again')}
          </button>
        </main>
      </div>
    );
  if (k) return <Guest id={id} k={k} name={me.user?.name ?? ''} done={load} />;
  if (err.status === 401 && !me.signin && !me.second && !me.local)
    return (
      <div className="gate">
        <main>
          <Head />
          <h1>{L('Tej tablicy nie da się otworzyć', 'This board cannot be opened')}</h1>
          <p>
            {L(
              'Użyj całego linku z zaproszenia. Jeśli to Twoja tablica z demo, wejdź do demo jeszcze raz.',
              'Use the whole link from the invitation. If it is your board from the demo, come into the demo again.',
            )}
          </p>
          <a className="btn" href="/">
            {L('Wypróbuj demo', 'Try the demo')}
          </a>
        </main>
      </div>
    );
  if (err.status === 401) return <Login me={me} done={login} />;
  return (
    <div className="gate">
      <main>
        <h1>{L('Brak dostępu', 'No access')}</h1>
        <p>{err.message}</p>
        <button className="btn" onClick={home}>
          {L('Moje tablice', 'My boards')}
        </button>
      </main>
    </div>
  );
}
/** The desktop app asks this before it closes: with it the boards close for the guests too. */
(window as any).handyLeave = async () => {
  const h = await api<{ guests: number; lanOn?: boolean; tunnelOn?: boolean }>('/local').catch(() => null);
  if (!h || (!h.guests && !h.lanOn && !h.tunnelOn)) return true;
  return !!(await sure(
    L(
      'Dla gości tablice też się zamkną. Wszystko, co zrobili, jest już zapisane na Twoim komputerze.',
      'The boards close for your guests too. Everything they did is already saved on your computer.',
    ),
    {
      title: h.guests
        ? L('Goście są jeszcze na tablicy. Zamknąć aplikację?', 'Guests are still on a board. Close the app?')
        : L('Tablice są otwarte dla gości. Zamknąć aplikację?', 'The boards are open to guests. Close the app?'),
      ok: L('Zamknij aplikację', 'Close the app'),
      danger: true,
    },
  ));
};
// iPhones zoom the page when a small field gets focus. This stops only that: Safari still lets people zoom by hand.
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  document.querySelector<HTMLMetaElement>('meta[name=viewport]')!.content += ', maximum-scale=1';
tellFailures(toast);
createRoot(document.getElementById('root')!).render(
  <Caught>
    <App />
    <Toasts />
    <Asks />
    <Proofs />
    <Tips />
  </Caught>,
);
