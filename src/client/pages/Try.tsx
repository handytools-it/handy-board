// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { leavingNow } from '../leave';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Hourglass, MailCheck } from 'lucide-react';
import { api, ApiError, type Me } from '../api';
import { L, lang } from '../i18n';
import { Head, Pop, sure, toast, useForm } from '../ui';
import { LangPick } from './Lang';
import { CookieNote, DemoNotice } from './About';
import { anyWay, from, WayList, WaysDialog } from '../Ways';

/** The demo that opens by e-mail: the page /demo, the clock of a visit, and the page after it. The rules are in src/server/demo.ts. */
const Sheet = ({
  title,
  wide,
  icon,
  children,
}: {
  title: string;
  wide?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}) => (
  <div className="gate">
    <main className={wide ? 'wide try' : 'try'}>
      <Head icon={icon}>
        <LangPick />
      </Head>
      <h1>{title}</h1>
      {children}
    </main>
  </div>
);
const when = (at: number) => {
  const d = new Date(at);
  return d.toLocaleString(lang, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
};
const left = (ms: number) => {
  const m = Math.max(0, Math.ceil(ms / 60e3));
  return m <= 90 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
const Facts = ({ me }: { me: Me }) => {
  const f = me.demoMail!;
  return (
    <ul className="facts">
      <li>
        <b>{f.minutes} min</b>
        {L('na jedną wizytę', 'for one visit')}
      </li>
      <li>
        <b>{f.week}×</b>
        {L('w tygodniu, raz dziennie', 'a week, once a day')}
      </li>
      <li>
        <b>{f.people}</b>
        {L('osób na tablicy', 'people on a board')}
      </li>
      <li>
        <b>{f.agents}</b>
        {L('agentów AI', 'AI agents')}
      </li>
    </ul>
  );
};

/** Where to go on from here, under what the page itself says. */
const Next = ({ me, title }: { me: Me; title: string }) =>
  anyWay(me.ways) ? (
    <section className="next">
      <h2>{title}</h2>
      <WayList ways={me.ways!} apps={false} />
    </section>
  ) : null;

type State =
  | { state: 'link' | 'old' | 'in' }
  | { state: 'spent'; at: number; why: 'day' | 'week' }
  | { state: 'ready'; until: number; now: number }
  | { state: 'queue'; ahead: number; minutes: number; now: number };
export function Try({ me, done }: { me: Me; done: () => void }) {
  const [token, setToken] = useState(location.hash.slice(1));
  const [s, set] = useState<State | null>(null);
  const [sent, setSent] = useState('');
  const [mail, setMail] = useState('');
  const look = () =>
    api<State>('/demo/look', { body: { token } })
      .then(set)
      .catch((e) => toast(e.message));
  useEffect(() => {
    const f = () => {
      setToken(location.hash.slice(1));
      setSent('');
      set(null);
    };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    if (token) look();
  }, [token]);
  const waiting = s?.state === 'queue' || s?.state === 'ready';
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(look, 10e3);
    return () => clearInterval(t);
  }, [waiting, token]);
  // somebody who waits in another tab sees it in the name of the tab
  useEffect(() => {
    if (s?.state !== 'ready') return;
    const t = document.title;
    document.title = '● ' + L('Twoja kolej', 'Your turn');
    return () => {
      document.title = t;
    };
  }, [s?.state]);
  const ask = useForm(async () => {
    await api('/demo/mail', { body: { email: mail, lang } });
    setSent(mail.trim());
  });
  const again = () => {
    history.replaceState(null, '', '/demo');
    setToken('');
    set(null);
    setSent('');
  };
  const start = useForm(async () => {
    const r = await api<State>('/demo/start', { body: { token } });
    if (r.state === 'in') {
      history.replaceState(null, '', '/');
      done();
    } else set(r);
  });
  const Err = ({ t }: { t: string }) =>
    t ? (
      <p className="err" role="alert">
        {t}
      </p>
    ) : null;
  if (token) {
    if (!s) return null;
    if (s.state === 'old')
      return (
        <Sheet title={L('Ten link już nie działa', 'This link no longer works')}>
          <p>
            {L(
              'Link działa 30 minut i tylko raz. Poproś o nowy.',
              'A link works for 30 minutes and only once. Ask for a new one.',
            )}
          </p>
          <button className="btn" onClick={again}>
            {L('Wyślij nowy link', 'Send a new link')}
          </button>
        </Sheet>
      );
    if (s.state === 'spent')
      return (
        <Sheet
          title={
            s.why === 'week'
              ? L('To był komplet wizyt na ten tydzień', 'That was all for this week')
              : L('Dzisiejsza wizyta już się odbyła', 'You have had your visit for today')
          }
        >
          <p>
            {L('Możesz wrócić: ', 'You can come back: ')}
            <b>{when(s.at)}</b>.
          </p>
          <p>
            {L(
              'Limit jest po to, żeby każdy mógł spróbować. Tablica na własnym serwerze nie ma takich limitów.',
              'The limit is there so that everybody gets a try. A board on your own server has no such limits.',
            )}
          </p>
          <Next me={me} title={L('Nie chcesz czekać?', 'Do not want to wait?')} />
        </Sheet>
      );
    if (s.state === 'queue')
      return (
        <Sheet title={L('Jesteś w kolejce', 'You are in the queue')} icon={<Hourglass size={40} className="big" />}>
          <p role="status">
            {s.ahead
              ? L(`Osoby przed Tobą: ${s.ahead}.`, `People before you: ${s.ahead}.`)
              : L('Następne wolne miejsce jest Twoje.', 'The next free place is yours.')}{' '}
            {L(`Szacowany czas: do ${left(s.minutes * 60e3)}.`, `Estimated wait: up to ${left(s.minutes * 60e3)}.`)}
          </p>
          <p>
            {L(
              'Możesz zamknąć tę stronę. Gdy przyjdzie Twoja kolej, dostaniesz e-mail i około 20 minut na wejście.',
              'You can close this page. When it is your turn, you get an e-mail and about 20 minutes to come in.',
            )}
          </p>
          <button
            className="btn quiet"
            onClick={async () => {
              await api('/demo/leave', { body: { token } }).catch(() => {});
              again();
            }}
          >
            {L('Opuść kolejkę', 'Leave the queue')}
          </button>
          <Next me={me} title={L('Nie chcesz czekać?', 'Do not want to wait?')} />
        </Sheet>
      );
    const ready = s.state === 'ready';
    return (
      <Sheet title={ready ? L('Teraz Twoja kolej', 'It is your turn') : L('Wszystko gotowe', 'All set')}>
        <p>
          {ready
            ? s.until > s.now
              ? L(
                  `Miejsce czeka na Ciebie jeszcze ${left(s.until - s.now)}.`,
                  `Your place is kept for ${left(s.until - s.now)} more.`,
                )
              : L('Miejsce jest jeszcze wolne.', 'The place is still free.')
            : L(
                'Twój adres jest potwierdzony. Czas zacznie płynąć po kliknięciu.',
                'Your address is confirmed. The time starts when you click.',
              )}
        </p>
        <Facts me={me} />
        <Err t={start.err} />
        <button className="btn" disabled={start.busy} onClick={() => start.submit()}>
          {L('Zaczynam', 'Start the demo')}
        </button>
      </Sheet>
    );
  }
  if (sent)
    return (
      <Sheet title={L('Sprawdź skrzynkę', 'Check your mailbox')} icon={<MailCheck size={40} className="big" />}>
        <p>
          {L('Link do demo wysłany na adres ', 'A link to the demo is on its way to ')}
          <b className="brk">{sent}</b>.
        </p>
        <p>
          {L(
            'Działa 30 minut. Jeśli nie ma go po dwóch minutach, zajrzyj do folderu ze spamem.',
            'It works for 30 minutes. If it is not there in two minutes, look in the spam folder.',
          )}
        </p>
        <button className="btn quiet" onClick={() => setSent('')}>
          {L('Zmień adres albo wyślij jeszcze raz', 'Change the address or send again')}
        </button>
      </Sheet>
    );
  return (
    <Sheet wide title={L(`Wypróbuj ${me.app}`, `Try ${me.app}`)}>
      <p>
        {L(
          'Podaj e-mail, a wyślemy Ci link. Bez hasła i bez rejestracji.',
          'Enter your e-mail and we send you a link. No password, no sign-up.',
        )}
      </p>
      <form className="form row" onSubmit={ask.submit}>
        <label>
          E-mail
          <input
            type="email"
            autoComplete="email"
            required
            maxLength={200}
            value={mail}
            onChange={(e) => setMail(e.target.value)}
          />
        </label>
        <button className="btn" disabled={ask.busy}>
          {ask.busy ? L('Wysyłam…', 'Sending…') : L('Wyślij link', 'Send the link')}
        </button>
      </form>
      <Err t={ask.err} />
      <p className="hint">
        {L(
          'Na ten adres wyślemy link do demo, a z kolejki także wiadomość, że zwolniło się miejsce. Nic więcej: bez reklam i newslettera.',
          'We send the demo link to this address and, from the queue, a note that a place is free. Nothing else: no ads, no newsletter.',
        )}{' '}
        {L(
          `Adres kasujemy, gdy nie trzeba już na niego pisać, najpóźniej po 24 godzinach. Do liczenia wizyt zostaje jego skrót, najdłużej ${Math.max(7, me.demoDays ?? 7)} dni po ostatniej wizycie.`,
          `We delete the address once we no longer need to write to it, after 24 hours at the latest. A fingerprint of it stays to count visits, for ${Math.max(7, me.demoDays ?? 7)} days after your last visit at the most.`,
        )}
      </p>
      <p className="hint">
        {L(
          'Prowadzący demo może oglądać tablice w demo, na przykład żeby pomóc. Nie wpisuj tu nic poufnego.',
          'Whoever runs the demo may look at boards in it, for example to help. Do not put anything confidential here.',
        )}
      </p>
      {me.operator?.terms && (
        <p className="hint">
          {L(
            'Wysyłając adres, korzystasz z demo na tych warunkach: ',
            'By sending the address you use the demo under these terms: ',
          )}
          <a href={me.operator.terms} target="_blank" rel="noopener noreferrer">
            {L('warunki demo', 'demo terms')}
          </a>
          .
        </p>
      )}
      <CookieNote />
      <Facts me={me} />
      <Next me={me} title={L('Inne możliwości', 'Other ways')} />
      <DemoNotice me={me} />
    </Sheet>
  );
}

/** After a visit. */
export function DemoOver({ me, again }: { me: Me; again: () => void }) {
  const o = me.over!;
  const t =
    o.why === 'idle'
      ? L(
          'Długo nic się nie działo, więc miejsce dostał ktoś inny.',
          'Nothing happened for a while, so the place went to somebody else.',
        )
      : o.why === 'left'
        ? L('Dziękujemy za zwolnienie miejsca.', 'Thank you for making room for others.')
        : L('Czas tej wizyty minął.', 'The time of this visit is up.');
  return (
    <Sheet title={L('Koniec wizyty w demo', 'Your demo visit is over')}>
      <p>{t}</p>
      <p>
        {o.at ? (
          <>
            {L('Możesz wrócić: ', 'You can come back: ')}
            <b>{when(o.at)}</b>.
          </>
        ) : (
          L('Możesz teraz wrócić.', 'You can come back now.')
        )}{' '}
        {L(
          `Twoje tablice czekają do ${me.demoDays} dni od pierwszej wizyty.`,
          `Your boards wait for you up to ${me.demoDays} days from the first visit.`,
        )}
      </p>
      {o.at ? (
        <button
          className="btn quiet"
          onClick={async () => {
            await api('/logout', { method: 'POST' }).catch(() => {});
            leaveTo('/');
          }}
        >
          {L('Zamknij', 'Close')}
        </button>
      ) : (
        <button className="btn" onClick={again}>
          {L('Wejdź jeszcze raz', 'Come in again')}
        </button>
      )}
      <Next me={me} title={L('Podoba Ci się? Pracuj dalej', 'Do you like it? Keep working')} />
      {me.site && (
        <a className="lk" href={me.site}>
          {L('Zobacz inne narzędzia', 'See the other tools')}
        </a>
      )}
    </Sheet>
  );
}

/** How much of the visit is left. Also tells the server that the person is still there, and warns before the end. The page loads again only when a visit that was there has ended, so it can never go round in circles. */
export function DemoClock() {
  const ways = from.ways;
  const [more, setMore] = useState(false);
  const [v, set] = useState<{ ends: number; idle: number; waiting: number; off: number } | null>(null);
  const [, beat] = useState(0);
  const act = useRef(true),
    told = useRef('');
  useEffect(() => {
    const did = () => {
      act.current = true;
    };
    const ev = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    ev.forEach((e) => addEventListener(e, did, { passive: true, capture: true }));
    let had = false;
    const load = async () => {
      const active = act.current;
      act.current = false;
      try {
        const r = await api('/demo/visit', { body: { active } });
        had = true;
        set({ ...r, off: r.now - Date.now() });
      } catch (e) {
        if (had && e instanceof ApiError && e.status === 401) leaveTo('/');
      }
    };
    load();
    const t = setInterval(load, 20e3),
      b = setInterval(() => beat((n) => n + 1), 5e3);
    const say = () => {
      act.current = true;
      load();
    };
    addEventListener('kb-here', say);
    return () => {
      clearInterval(t);
      clearInterval(b);
      removeEventListener('kb-here', say);
      ev.forEach((e) => removeEventListener(e, did, { capture: true } as EventListenerOptions));
    };
  }, []);
  const now = Date.now() + (v?.off ?? 0),
    rest = v ? v.ends - now : 0,
    idle = v ? v.idle - now : 0;
  useEffect(() => {
    if (!v) return;
    if (idle < 4 * 60e3 && idle < rest) {
      if (told.current !== 'idle') {
        told.current = 'idle';
        toast(
          L(
            `Jesteś tam? Bez ruchu demo skończy się za ${left(idle)}.`,
            `Are you there? With no activity the demo ends in ${left(idle)}.`,
          ),
          { label: L('Jestem', 'I am here'), run: () => dispatchEvent(new Event('kb-here')) },
        );
      }
    } else if (rest < 5 * 60e3) {
      if (told.current !== 'end') {
        told.current = 'end';
        toast(
          L(
            'Demo kończy się za 5 minut. Tablicę możesz zapisać do pliku w menu przy jej nazwie.',
            'The demo ends in 5 minutes. You can save a board to a file in the menu next to its name.',
          ),
        );
      }
    } else told.current = '';
  });
  if (!v) return null;
  const late = rest < 5 * 60e3 || idle < 4 * 60e3;
  return (
    <>
      {more && ways && <WaysDialog ways={ways} onClose={() => setMore(false)} />}
      <Pop
        className={'chip demo-c' + (late ? ' late' : '')}
        label={L('Czas demo', 'Demo time')}
        button={
          <>
            <Hourglass size={15} />
            <b>{left(rest)}</b>
          </>
        }
      >
        {(close) => (
          <div className="demo-p">
            <b>{L('Wizyta w demo', 'Demo visit')}</b>
            <p>
              {v.waiting
                ? L(
                    `Osoby w kolejce: ${v.waiting}. Po tym czasie miejsce dostanie następna.`,
                    `People in the queue: ${v.waiting}. After this time the next one gets the place.`,
                  )
                : L(
                    'Nikt nie czeka, więc czas może się sam przedłużyć.',
                    'Nobody is waiting, so the time may get longer by itself.',
                  )}
            </p>
            <p>
              {L(
                'Zapisz tablicę do pliku, jeśli chcesz ją zachować: menu przy nazwie tablicy.',
                'Save a board to a file if you want to keep it: the menu next to its name.',
              )}
            </p>
            {anyWay(ways) && (
              <button
                className="btn quiet"
                onClick={() => {
                  close();
                  setMore(true);
                }}
              >
                {L('Pełna wersja', 'The full version')}
              </button>
            )}
            <button
              className="btn quiet"
              onClick={() => {
                close();
                endVisit();
              }}
            >
              {L('Zakończ wizytę', 'End the visit')}
            </button>
          </div>
        )}
      </Pop>
    </>
  );
}
export async function endVisit() {
  if (
    await sure(
      L(
        'Miejsce dostanie następna osoba. Dziś już nie wrócisz do demo.',
        'The next person gets the place. You cannot come back to the demo today.',
      ),
      { title: L('Zakończyć wizytę?', 'End the visit?'), ok: L('Zakończ', 'End'), danger: true },
    )
  ) {
    await api('/demo/end', { method: 'POST' }).catch(() => {});
    leaveTo('/');
  }
}
/** The visit is over, by the visitor's own choice or by the clock: the page goes, and the browser does not ask whether it may. */
function leaveTo(to: string) {
  leavingNow();
  location.assign(to);
}
