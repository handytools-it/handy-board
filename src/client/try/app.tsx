// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The start of the demo in the browser (`npm run build:try`). The same program as usual, with two differences: what a server would answer is answered here (patch.ts, server.ts), and the address of a page sits after the #, so the files can lie in any folder and need nothing from whoever serves them. */
import { Caught } from '../Caught';
import './patch';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import { api, tellFailures, type Me } from '../api';
import { L, lang } from '../i18n';
import { Asks, Tips, Toasts, setSite, toast } from '../ui';
import { Home } from '../pages/Home';
import { About } from '../pages/About';
import { Board } from '../board/Board';
import { setCustom, setTongue } from '../../shared/custom';
import { startLook } from '../look';
import { serveWith } from './patch';
import { full, handle, nextTab, onTrouble, wipeAll } from './server';
import { socket } from './room';
import { Gone, link, useTrouble } from './ui';

serveWith({ handle, socket });
Object.assign(link, {
  nextTab,
  wipe: wipeAll,
  demo: import.meta.env.VITE_TRY_DEMO ?? '',
  site: import.meta.env.VITE_TRY_SITE ?? '',
  install: (lang === 'pl' && import.meta.env.VITE_TRY_INSTALL_PL) || import.meta.env.VITE_TRY_INSTALL || '',
});
setTongue(lang === 'pl' ? 'pl' : 'en');
startLook();
const here = () => location.hash.replace(/^#/, '') || '/';

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [path, setPath] = useState(here);
  const [down, setDown] = useState('');
  useTrouble(onTrouble, full);
  const go = useCallback((p: string) => {
    history.pushState(null, '', p === '/' ? location.pathname + location.search : '#' + p);
    setPath(p);
  }, []);
  const load = useCallback(
    () =>
      api<Me>('/me')
        .then((m) => {
          setSite(m.site);
          setMe(m);
        })
        .catch((e) => setDown(e.message)),
    [],
  );
  useEffect(() => {
    if (here() !== '/gone') load();
    const f = () => setPath(here());
    addEventListener('hashchange', f);
    addEventListener('popstate', f);
    return () => {
      removeEventListener('hashchange', f);
      removeEventListener('popstate', f);
    };
  }, []);
  if (path === '/gone') return <Gone />;
  if (down)
    return (
      <div className="gate">
        <main>
          <h1>{L('Nie udało się uruchomić demo', 'The demo could not start')}</h1>
          <p>{down}</p>
          <button className="btn" onClick={() => location.reload()}>
            {L('Spróbuj ponownie', 'Try again')}
          </button>
        </main>
      </div>
    );
  if (!me) return null;
  if (path === '/about') return <About me={me} />;
  const m = path.match(/^\/b\/([\w-]+)/);
  if (m) return <Enter key={m[1]} id={m[1]} home={() => go('/')} />;
  return <Home me={me} open={(id) => go('/b/' + id)} reload={load} />;
}
function Enter({ id, home }: { id: string; home: () => void }) {
  const [s, set] = useState<any>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    api(`/boards/${id}`)
      .then((r) => {
        setCustom(r.custom ?? []);
        set(r);
      })
      .catch(() => setGone(true));
  }, [id]);
  if (s) return <Board id={id} me={s.me} onHome={home} />;
  if (!gone) return null;
  return (
    <div className="gate">
      <main>
        <h1>{L('Tej tablicy tu nie ma', 'This board is not here')}</h1>
        <p>
          {L(
            'Tablice z tego demo są zapisane tylko w przeglądarce, w której powstały. Link do nich nie działa na innym urządzeniu ani w innej przeglądarce.',
            'Boards of this demo are kept only in the browser they were made in. A link to them does not work on another device or in another browser.',
          )}
        </p>
        <button className="btn" onClick={home}>
          {L('Moje tablice', 'My boards')}
        </button>
      </main>
    </div>
  );
}
// iPhones zoom the page when a small field gets focus. This stops only that: Safari still lets people zoom by hand.
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  document.querySelector<HTMLMetaElement>('meta[name=viewport]')!.content += ', maximum-scale=1';
tellFailures(toast);
createRoot(document.getElementById('root')!).render(
  <Caught>
    <App />
    <Toasts />
    <Asks />
    <Tips />
  </Caught>,
);
