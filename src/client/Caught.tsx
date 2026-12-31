// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** When a part of the interface fails while it is being drawn, React takes the whole page away and leaves it white.
 *  This stands around the page and shows a short message with a way out instead.
 *  It never shows what went wrong: the text of an error can hold an address, and an address can hold a secret. The browser keeps the details in its own console. */
import { Component, useEffect, useState, type ReactNode } from 'react';
import { L } from './i18n';
import { leavingNow } from './leave';

/** A board that stays open under the message, so that what it has not sent yet still goes out. An Engine fits here. */
export interface Open {
  id: string;
  net: { status: string; sentAll(): Promise<boolean> };
}
interface Props {
  children: ReactNode;
  /** given around the drawing of a board: the board itself lives on and keeps sending */ board?: Open;
}

export class Caught extends Component<Props, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError() {
    return { broke: true };
  }
  /** Going back in the browser is a way out too: the page it leads to is tried again. */
  private again = () => {
    if (!this.props.board && this.state.broke) this.setState({ broke: false });
  };
  componentDidMount() {
    addEventListener('popstate', this.again);
  }
  componentWillUnmount() {
    removeEventListener('popstate', this.again);
  }
  componentDidUpdate(was: Props) {
    if (was.board !== this.props.board && this.state.broke) this.setState({ broke: false });
  }
  render() {
    return this.state.broke ? <Broke board={this.props.board} /> : this.props.children;
  }
}

/** The demo that runs in the browser alone keeps its pages after the `#`. */
const START = __TRY__ ? location.pathname + location.search : '/';
const where = () => (__TRY__ ? location.hash.slice(1) || '/' : location.pathname);
/** The name the server gave to the file. The demo in the browser says it in a header of its own. */
const fileName = (r: Response) => {
  try {
    const n = decodeURIComponent(
      r.headers.get('X-File') ?? r.headers.get('Content-Disposition')?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? '',
    )
      .replace(/[\\/:*?"<>|]/g, '')
      .trim();
    if (n) return n;
  } catch {
    /* the plain name then */
  }
  return 'board.handyboard.json';
};

function Broke({ board }: { board?: Open }) {
  const id = board?.id ?? where().match(/^\/b\/([\w-]+)/)?.[1];
  /** null: not known yet */
  const [sent, setSent] = useState<boolean | null>(board ? null : true);
  const [warn, setWarn] = useState(false);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState<string[]>([]);
  const all = async () => !board || board.net.status === 'gone' || (await board.net.sentAll().catch(() => false));
  useEffect(() => {
    if (!board) return;
    let off = false;
    (async () => {
      while (!off) {
        const ok = await all();
        if (off) return;
        setSent(ok);
        if (ok) return setWarn(false);
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => {
      off = true;
    };
  }, [board]);
  const reload = async (anyway: boolean) => {
    if (!anyway && !sent) {
      setBusy('reload');
      const ok = await all();
      setBusy('');
      if (!ok) return setWarn(true);
    }
    // the person chose to reload, knowing what is not sent: the browser does not ask a second time (leave.ts)
    leavingNow();
    location.reload();
  };
  const copy = async () => {
    setBusy('copy');
    try {
      const r = await fetch(`/api/boards/${id}/export/json`);
      if (!r.ok) throw 0;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob());
      a.download = fileName(r);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      const left = +(r.headers.get('X-HandyBoard-Left') ?? 0),
        priv = +(r.headers.get('X-HandyBoard-Private') ?? 0);
      setSaid([
        L('Kopia jest w pobranych plikach.', 'The copy is in your downloads.'),
        ...(left
          ? [
              L(
                `Plik nie zawiera wszystkich obrazków i plików PDF: razem były za duże. Pominięte: ${left}.`,
                `The file does not hold all pictures and PDF files: together they were too large. Left out: ${left}.`,
              ),
            ]
          : []),
        ...(priv
          ? [
              L(
                `Trwa prywatne pisanie, więc w pliku nie ma treści karteczek: ${priv}. Zakończ je i pobierz plik jeszcze raz.`,
                `Private writing is on, so the words of ${priv} notes are not in the file. End it and download the file again.`,
              ),
            ]
          : []),
      ]);
    } catch {
      setSaid([L('Nie udało się pobrać pliku. Spróbuj jeszcze raz.', 'The file could not be downloaded. Try again.')]);
    }
    setBusy('');
  };
  return (
    <div className="gate" data-caught={board ? 'board' : 'page'}>
      <main role="alert">
        <h1>{L('Coś poszło nie tak', 'Something went wrong')}</h1>
        <p>
          {L(
            'Program natrafił na błąd i nie może pokazać tej strony.',
            'The program ran into an error and cannot show this page.',
          )}
        </p>
        {sent !== null && (
          <p data-sent={sent ? 'yes' : 'no'}>
            {sent
              ? (board ? L('Twoja praca jest zapisana.', 'Your work is saved.') + ' ' : '') +
                L('Wczytaj stronę ponownie.', 'Reload the page.')
              : warn
                ? L(
                    'Ostatnie zmiany nie dotarły jeszcze na serwer. Po wczytaniu strony ich nie będzie.',
                    'Your last changes have not reached the server yet. After a reload they will be gone.',
                  )
                : L(
                    'Ostatnie zmiany jeszcze się wysyłają. Zostaw tę stronę otwartą: gdy wróci połączenie, wyślą się same.',
                    'Your last changes are still being sent. Keep this page open: when the connection is back, they go out by themselves.',
                  )}
          </p>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button className="btn" disabled={busy === 'reload'} onClick={() => reload(false)}>
            {L('Wczytaj ponownie', 'Reload')}
          </button>
          {warn && !sent && (
            <button className="btn quiet" onClick={() => reload(true)}>
              {L('Wczytaj mimo to', 'Reload anyway')}
            </button>
          )}
          {id && (
            <button className="btn quiet" disabled={busy === 'copy'} onClick={copy}>
              {L('Pobierz kopię tablicy', 'Download a copy of the board')}
            </button>
          )}
          {where() !== '/' && (
            <a className="btn quiet" href={START}>
              {L('Strona startowa', 'Start page')}
            </a>
          )}
        </div>
        {said.map((s) => (
          <p key={s}>{s}</p>
        ))}
      </main>
    </div>
  );
}
