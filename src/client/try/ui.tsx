// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What only the demo in the browser shows: where the boards are kept, the way to take them along or remove them, and a short word in the places where the full program has things that need a server.
 *  This file must not load the part that stands in for the server: the usual build reads it too and has to be able to leave all of it out. What it needs from there is handed over in `link`. */
import { useEffect, useState } from 'react';
import { AppWindow, Download, HardDrive, Trash2, X } from 'lucide-react';
import { L } from '../i18n';
import { Dialog, Mark, Pop, sure, toast } from '../ui';
import { anyWay, WaysDialog, type Ways } from '../Ways';

/** Filled in by try/main.tsx. */
export const link = { nextTab: (_board: string) => '', wipe: async () => {}, demo: '', site: '', install: '' };
const ways = (): Ways => ({ mail: link.demo || undefined, install: link.install || undefined });
/** Opens the list of what there is besides this demo. */
function More({ className = 'lk' }: { className?: string }) {
  const [on, set] = useState(false);
  return anyWay(ways()) ? (
    <>
      <button type="button" className={className} onClick={() => set(true)}>
        {L('Pełna wersja', 'The full version')}
      </button>
      {on && <WaysDialog ways={ways()} onClose={() => set(false)} />}
    </>
  ) : null;
}
const kept = () =>
  L(
    'To demo działa w Twojej przeglądarce. Tablice są zapisane tylko na tym urządzeniu i znikną, gdy wyczyścisz dane przeglądarki.',
    'This demo runs in your browser. The boards are kept only on this device and go away when you clear the browser data.',
  );
/** One way on, for whoever looks for what needs a server. */
const Further = ({ text }: { text: string }) => (
  <>
    {link.demo && (
      <p className="tr-more">
        {text}{' '}
        <a className="lk" href={link.demo} target="_blank" rel="noopener noreferrer">
          {L('Otwórz demo z e-mailem', 'Open the e-mail demo')}
        </a>
      </p>
    )}
    {link.install && (
      <p className="tr-more">
        {L(
          'Na własnym serwerze masz to na stałe, bez limitu czasu.',
          'On your own server you have it for good, with no time limit.',
        )}{' '}
        <a className="lk" href={link.install} target="_blank" rel="noopener noreferrer">
          {L('Zobacz, jak zainstalować', 'See how to install it')}
        </a>
      </p>
    )}
  </>
);

/** Saves what a server would send as a file. */
export async function take(url: string) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(L('Nie udało się przygotować pliku.', 'The file could not be made.'));
    const a = document.createElement('a'),
      u = URL.createObjectURL(await r.blob());
    a.href = u;
    a.download = decodeURIComponent(r.headers.get('X-File') ?? 'board');
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60e3);
  } catch (e) {
    toast((e as Error).message);
  }
}
/** Asks first, then removes every board, picture and setting of the demo from this browser. */
export async function removeAll() {
  if (
    !(await sure(
      L(
        'Znikną wszystkie tablice, obrazy i ustawienia tego demo, także z kosza. Tego nie da się cofnąć. Jeśli chcesz coś zachować, pobierz najpierw tablicę jako plik.',
        'All boards, pictures and settings of this demo will go, also those in the trash. This cannot be undone. To keep something, download the board as a file first.',
      ),
      {
        title: L('Usunąć wszystko z tej przeglądarki?', 'Remove everything from this browser?'),
        ok: L('Usuń wszystko', 'Remove everything'),
        danger: true,
      },
    ))
  )
    return;
  await link.wipe();
  location.hash = '/gone';
  location.reload();
}
/** On the list of boards: where they are kept, said once and quietly. */
export function TryNote({ mem, newer }: { mem?: boolean; newer?: boolean }) {
  if (newer)
    return (
      <p className="demo-n tr-n" role="note">
        {L(
          'W tej przeglądarce są tablice zapisane przez nowszą wersję programu, więc ta ich nie otworzy. Odśwież stronę, żeby wczytać nową wersję.',
          'This browser holds boards saved by a newer version of the program, so this one will not open them. Reload the page to get the new version.',
        )}{' '}
        <button className="lk" onClick={() => location.reload()}>
          {L('Odśwież', 'Reload')}
        </button>
      </p>
    );
  if (mem)
    return (
      <p className="demo-n tr-n" role="note">
        {L(
          'Ta przeglądarka nie pozwala tu niczego zapisać. Tak bywa w oknie prywatnym. Tablice znikną, gdy zamkniesz tę kartę, więc pobierz jako plik te, które chcesz zachować.',
          'This browser does not let the page keep anything. That happens in a private window. The boards go away when you close this tab, so download the ones you want to keep as files.',
        )}
      </p>
    );
  return (
    <p className="tr-n" role="note">
      <HardDrive size={17} aria-hidden="true" />
      <span>
        {kept()}{' '}
        {L(
          'Każdą tablicę możesz pobrać jako plik i wczytać w pełnej wersji.',
          'You can download any board as a file and open it in the full version.',
        )}
      </span>
      <More />
      <button className="lk" onClick={removeAll}>
        {L('Usuń wszystko', 'Remove everything')}
      </button>
    </p>
  );
}
/** On a board, next to its name. */
export function TryChip({ id }: { id: string }) {
  return (
    <Pop
      className="chip tr-chip"
      left
      label={L('Demo w przeglądarce', 'Demo in the browser')}
      button={
        <>
          <HardDrive size={16} aria-hidden="true" />
          <span>{L('Demo', 'Demo')}</span>
        </>
      }
    >
      {(close) => (
        <div className="tr-pop">
          <p>{kept()}</p>
          <button
            className="mi"
            onClick={() => {
              close();
              void take(`/api/boards/${id}/export/json`);
            }}
          >
            <Download size={18} />
            {L('Pobierz tę tablicę jako plik', 'Download this board as a file')}
          </button>
          <button
            className="mi red"
            onClick={() => {
              close();
              void removeAll();
            }}
          >
            <Trash2 size={18} />
            {L('Usuń wszystko', 'Remove everything')}
          </button>
          {anyWay(ways()) && (
            <p className="tr-more">
              {L('Chcesz pracować z innymi osobami albo z AI?', 'Want to work with other people or with AI?')} <More />
            </p>
          )}
        </div>
      )}
    </Pop>
  );
}
/** In the place of sharing: there is nobody to send a link to, but a second tab shows how two people work. */
export function TryShare({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <Dialog title={L('Udostępnij', 'Share')} onClose={onClose}>
      <div className="tr-box">
        <p>
          {L(
            'W tym demo tablica jest zapisana tylko w Twojej przeglądarce, więc nikt inny nie otworzy jej linkiem.',
            'In this demo the board is kept only in your browser, so nobody else can open it with a link.',
          )}
        </p>
        <p>
          {L(
            'Pracę kilku osób naraz zobaczysz w drugiej karcie. To druga osoba na tej samej tablicy: ma własny kursor, własne głosy i komentarze.',
            'To see several people at work, open a second tab. It is a second person on the same board, with a cursor, votes and comments of their own.',
          )}
        </p>
        <button
          className="btn"
          onClick={() => {
            window.open(link.nextTab(id), '_blank', 'noopener');
            onClose();
          }}
        >
          <AppWindow size={18} />
          {L('Otwórz drugą kartę', 'Open a second tab')}
        </button>
        <Further
          text={L(
            'Prawdziwe osoby zaprosisz linkiem w demo z e-mailem.',
            'In the e-mail demo you invite real people with a link.',
          )}
        />
      </div>
    </Dialog>
  );
}
/** In the place of the AI panel. */
export function TryAi({ onClose }: { onClose: () => void }) {
  return (
    <>
      <header>
        <h2>{L('AI', 'AI')}</h2>
        <button className="ib" onClick={onClose} aria-label={L('Zamknij', 'Close')}>
          <X size={19} />
        </button>
      </header>
      <div className="tr-box">
        <p>
          {L(
            'Asystent AI i agenci potrzebują serwera, dlatego w tym demo ich nie ma.',
            'The AI assistant and agents need a server, so this demo has none.',
          )}
        </p>
        <Further
          text={L(
            'W demo z e-mailem zaprosisz na tablicę własnego agenta albo podłączysz model swoim kluczem.',
            'In the e-mail demo you can invite your own agent to a board or connect a model with your own key.',
          )}
        />
      </div>
    </>
  );
}
/** After everything was removed: nothing is made again until the person asks for it. */
export function Gone() {
  return (
    <div className="gate">
      <main>
        <Mark size={44} />
        <h1>{L('Wszystko usunięte', 'Everything is removed')}</h1>
        <p>{L('W tej przeglądarce nie zostało nic z tego demo.', 'Nothing of this demo is left in this browser.')}</p>
        <button
          className="btn"
          onClick={() => {
            location.hash = '';
            location.reload();
          }}
        >
          {L('Zacznij od nowa', 'Start again')}
        </button>
        {link.site && (
          <a className="lk" href={link.site}>
            {L('Wróć na stronę', 'Back to the website')}
          </a>
        )}
      </main>
    </div>
  );
}
/** Says, at most once a minute, that the browser could not keep a change. */
export function useTrouble(listen: (f: (why: 'full' | 'fail') => void) => void, full: () => string) {
  const [, set] = useState(0);
  useEffect(() => {
    let last = 0;
    listen((why) => {
      if (Date.now() - last < 60e3) return;
      last = Date.now();
      set((n) => n + 1);
      toast(
        why === 'full'
          ? full()
          : L(
              'Nie udało się zapisać zmian w tej przeglądarce. Spróbuję jeszcze raz za chwilę.',
              'The changes could not be saved in this browser. Trying again in a moment.',
            ),
      );
    });
  }, []);
}
