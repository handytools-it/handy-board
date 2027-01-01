// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { NameCard } from '../NameCard';
import { Thumb } from '../Thumb';
import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleQuestionMark,
  FileUp,
  LogOut,
  MoreVertical,
  Plus,
  Power,
  Settings as Gear,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { api, type Me } from '../api';
import { ago, L, lang } from '../i18n';
import { Back, Dialog, Mark, Pop, sure, toast } from '../ui';
import { AboutDialog } from './About';
import { HelpDialog } from './Help';
import { Settings } from './Settings';
import { DemoClock, endVisit } from './Try';
import { TemplateGrid } from '../board/Workshop';
import { MoveDialog, NewSpace, SpacePeople, type Space } from './Spaces';
import { take, TryNote } from '../try/ui';
import { anyWay, WaysDialog } from '../Ways';
import { LangPick } from './Lang';
import { eachBoard, type FromFile } from '../zip';
import { hostMode, showFolder, useHosting, type Hosting } from '../local';
import { HostPill } from '../board/Host';
import { memo } from '../memo';

/** Closes the program on this computer. The version with its own window closes that window and does the rest itself. */
async function shut(done: () => void) {
  if (/ Electron\//.test(navigator.userAgent)) return window.close();
  try {
    if (!(await (window as any).handyLeave())) return;
    await api('/local/quit', { method: 'POST' });
    done();
  } catch (e) {
    toast((e as Error).message);
  }
}
/** The program on one's own computer. At the first start: where the boards are and how to bring others in. */
function DeskNote({ h }: { h: Hosting }) {
  const [seen, setSeen] = useState(() => memo.get('kb-desk') === '1');
  const run = (f: () => Promise<unknown>) => {
    f().catch((e) => toast(e.message));
  };
  if (seen || hostMode(h) !== 'me') return null;
  return (
    <div className="sphd desk">
      <p>
        <b>
          {L(
            'Tablice są zapisane na tym komputerze i nikt inny ich nie widzi.',
            'Your boards are saved on this computer and nobody else sees them.',
          )}
        </b>{' '}
        {L(
          'Żeby pracować z innymi, otwórz tablicę i wybierz „Udostępnij”. Żeby pracować z agentem AI, otwórz tablicę i wybierz „AI”.',
          'To work with others, open a board and choose "Share". To work with an AI agent, open a board and choose "AI".',
        )}
      </p>
      <button className="btn quiet" onClick={() => run(showFolder)}>
        {L('Pokaż folder z tablicami', 'Show the folder with boards')}
      </button>
      <button
        className="btn"
        onClick={() => {
          memo.set('kb-desk', '1');
          setSeen(true);
        }}
      >
        {L('Rozumiem', 'Got it')}
      </button>
    </div>
  );
}
/** Boards on one page of the list: full rows in two, three, four and six columns. */
export const PER_PAGE = 24;
/** The numbers under the list: the first, the last, the open one and its neighbours; 0 stands for a gap. */
export const pageNumbers = (n: number, at: number) => {
  const l = Array.from({ length: n }, (_, i) => i + 1).filter(
    (i) => n <= 7 || i === 1 || i === n || Math.abs(i - at) <= 1 || (at <= 3 && i <= 4) || (at >= n - 2 && i >= n - 3),
  );
  return l.flatMap((i, k) => (k && i - l[k - 1] > 1 ? [0, i] : [i]));
};
export function Home({ me, open, reload }: { me: Me; open: (id: string) => void; reload: () => void }) {
  const [l, set] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [tpl, setTpl] = useState(false);
  const [card, setCard] = useState<any>(null);
  const [cfg, setCfg] = useState(() => {
    const back = !!sessionStorage.getItem('kb-set');
    sessionStorage.removeItem('kb-set');
    return back;
  });
  const [trash, setTrash] = useState<any[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);
  const load = (quiet = false) => {
    if (!quiet) setBad(false);
    return api('/boards')
      .then((x) => {
        set(x);
        setBad(false);
      })
      .catch((e) => {
        if (!quiet) {
          setBad(true);
          toast(e.message);
        }
      });
  };
  // The tabs are always here, spaces come after them. In the demo and in the local app every board is one's own, so there are none
  const plain = (!!me.local && !__TRY__) || !!me.user?.demo;
  const [sp, setSp] = useState<Space[]>([]);
  const [tab, setTab] = useState(() => memo.get('kb-tab') || 'all');
  const [ppl, setPpl] = useState<{ start?: string[] } | null>(null);
  const [mk, setMk] = useState(false);
  const [move, setMove] = useState<any>(null);
  const loadSp = async () => {
    if (!plain)
      await api<Space[]>('/spaces')
        .then(setSp)
        .catch(() => {});
  };
  const all = (quiet = false) => {
    loadSp();
    return load(quiet);
  };
  useEffect(() => {
    all();
    document.title = me.app;
    const f = () => {
      if (!document.hidden) all(true);
    };
    /* what was changed anywhere on this page, also in Settings; and, once in a while, what other people changed */ let t = 0;
    const saved = (e: Event) => {
      if (
        /^\/(spaces|boards|users|demo-accounts)\b/.test((e as CustomEvent).detail) &&
        !/\/seen$/.test((e as CustomEvent).detail)
      ) {
        clearTimeout(t);
        t = window.setTimeout(() => all(true), 60);
      }
    };
    const every = setInterval(f, 30e3);
    document.addEventListener('visibilitychange', f);
    addEventListener('focus', f);
    addEventListener('hb-saved', saved);
    return () => {
      clearTimeout(t);
      clearInterval(every);
      document.removeEventListener('visibilitychange', f);
      removeEventListener('focus', f);
      removeEventListener('hb-saved', saved);
    };
  }, []);
  const cur = sp.find((x) => x.id === tab);
  const at = cur ? tab : !plain && (tab === 'mine' || (tab === 'shared' && !__TRY__)) ? tab : 'all';
  const go = (t: string) => {
    setTab(t);
    memo.set('kb-tab', t);
    if (sp.find((x) => x.id === t)?.by !== undefined)
      api(`/spaces/${t}/seen`, { method: 'POST' })
        .then(loadSp)
        .catch(() => {});
  };
  const news = sp.find((x) => x.by !== undefined);
  // Five spaces fit in the row. The one that is open is always among them, the rest are under "More"
  const row = sp.length <= 6 ? sp : cur && sp.indexOf(cur) > 4 ? [...sp.slice(0, 4), cur] : sp.slice(0, 5),
    more = sp.filter((x) => !row.includes(x));
  const quit = async (x: Space) => {
    if (
      !(await sure(
        L(
          'Nie zobaczysz jej tablic. Wrócisz tylko wtedy, gdy opiekun doda Cię jeszcze raz.',
          'You will not see its boards. You come back only when a lead adds you again.',
        ),
        {
          title: L(`Opuścić przestrzeń ${x.name}?`, `Leave the space ${x.name}?`),
          ok: L('Opuść przestrzeń', 'Leave the space'),
          danger: true,
        },
      ))
    )
      return;
    try {
      await api(`/spaces/${x.id}/people/${me.user!.id}`, { method: 'DELETE' });
    } catch (e) {
      toast((e as Error).message);
    }
    all();
  };
  const make = async (b: any) => {
    try {
      open((await api('/boards', { body: { lang, ...b, ...(cur ? { space: cur.id } : {}) } })).id);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const imp = async (fs: File[]) => {
    // a copy made by the app also carries comments and the plan of the workshop
    const more = (j: object) => ({
      comments: (j as { comments?: unknown }).comments,
      plan: (j as { plan?: unknown }).plan,
    });
    // one board is held in memory at a time: a copy of all boards can be larger than what a browser may use
    let first: FromFile | undefined,
      n = 0;
    const not: string[] = [];
    const send = async (j: FromFile) => {
      try {
        await api('/boards', {
          body: {
            lang,
            title: j.title,
            els: j.els,
            files: j.files,
            askRight: j.askRight,
            ...more(j),
            ...(cur ? { space: cur.id } : {}),
          },
        });
        n++;
      } catch (e) {
        not.push(`${j.title || '?'}: ${(e as Error).message}`);
      }
    };
    for (const f of fs)
      try {
        for await (const j of eachBoard(f)) {
          if (!first && !n && !not.length) {
            first = j;
            continue;
          }
          if (first) await send(first);
          first = undefined;
          await send(j);
        }
      } catch {
        not.push(`${f.name}: ${L('plik jest uszkodzony albo za duży', 'the file is damaged or too large')}`);
      }
    if (!first && !n && !not.length)
      return toast(L('To nie jest plik tablicy (.handyboard.json).', 'This is not a board file (.handyboard.json).'));
    if (first && !not.length)
      return make({ title: first.title, els: first.els, files: first.files, askRight: first.askRight, ...more(first) });
    if (first) await send(first);
    if (n) toast(L(`Wczytane tablice: ${n}.`, `Boards imported: ${n}.`));
    if (not.length)
      toast(
        L(
          `Nie udało się wczytać (${not.length}): ${not.slice(0, 5).join(', ')}`,
          `Could not be imported (${not.length}): ${not.slice(0, 5).join(', ')}`,
        ),
      );
    load();
  };
  const here = l?.filter((b) =>
    at === 'all' ? true : at === 'mine' ? b.mine : at === 'shared' ? !b.mine && !b.space : b.space === at,
  );
  const list = here?.filter((b) => b.title.toLowerCase().includes(q.toLowerCase()));
  // the list in pages. Another tab or another search starts from the first one, and without the search the page from before is back; when boards go, the last page that is left opens
  const [turn, setTurn] = useState({ of: '', n: 1 });
  const of = at + '|' + q,
    pages = Math.max(1, Math.ceil((list?.length ?? 0) / PER_PAGE)),
    page = turn.of === of ? Math.min(turn.n, pages) : 1,
    first = (page - 1) * PER_PAGE,
    shown = list?.slice(first, first + PER_PAGE);
  const sheets = useRef<HTMLDivElement>(null);
  const flip = (n: number) => {
    setTurn({ of, n });
    requestAnimationFrame(() => {
      sheets.current?.querySelector<HTMLElement>('article a')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  };
  const desk = useHosting(!!me.local && !__TRY__);
  const [about, setAbout] = useState(false);
  const [ways, setWays] = useState(false);
  const [help, setHelp] = useState(false);
  const [off, setOff] = useState(false);
  const out = me.user?.demo && me.demoMail ? L('Zakończ wizytę', 'End the visit') : L('Wyloguj', 'Sign out');
  if (off)
    return (
      <div className="gate">
        <main>
          <Mark size={44} />
          <h1>{L('Program jest zamknięty', 'The program is closed')}</h1>
          <p>
            {L(
              'Tablice są zapisane na Twoim komputerze. Możesz zamknąć tę kartę. Żeby wrócić, uruchom program jeszcze raz.',
              'Your boards are saved on your computer. You can close this tab. To come back, start the program again.',
            )}
          </p>
        </main>
      </div>
    );
  return (
    <div className="home-p">
      <header className="mat">
        <div className="in">
          <Back className="ib back" />
          <Mark size={34} />
          <strong>{me.app}</strong>
          <span className="sp" />
          {me.local && !__TRY__ && <HostPill />}
          {me.user?.demo && me.demoMail && <DemoClock />}
          <button
            className="ib"
            onClick={() => setHelp(true)}
            title={L('Pomoc', 'Help')}
            aria-label={L('Pomoc', 'Help')}
          >
            <CircleQuestionMark size={20} />
          </button>
          <button
            className="ib"
            onClick={() => setCfg(true)}
            title={L('Ustawienia', 'Settings')}
            aria-label={L('Ustawienia', 'Settings')}
          >
            <Gear size={20} />
          </button>
          {me.local && !__TRY__ && (
            <button
              className="ib"
              title={L('Zamknij program', 'Close the program')}
              aria-label={L('Zamknij program', 'Close the program')}
              onClick={() => shut(() => setOff(true))}
            >
              <Power size={19} />
            </button>
          )}
          {!me.local && (
            <button
              className="ib"
              title={out}
              aria-label={out}
              onClick={async () => {
                if (me.user?.demo && me.demoMail) return endVisit();
                if (
                  me.user?.demo &&
                  !(await sure(
                    L(
                      'To konto nie ma hasła. Po wylogowaniu nie wrócisz do swoich tablic.',
                      'This account has no password. After signing out you cannot get back to your boards.',
                    ),
                    {
                      title: L('Wylogować się z konta demo?', 'Sign out of the demo account?'),
                      ok: L('Wyloguj', 'Sign out'),
                      danger: true,
                    },
                  ))
                )
                  return;
                api('/logout', { method: 'POST' }).then(reload);
              }}
            >
              <LogOut size={19} />
            </button>
          )}
        </div>
      </header>
      <main className="in">
        {__TRY__ && <TryNote mem={me.mem} newer={me.newer} />}
        {desk && <DeskNote h={desk} />}
        {me.user?.demo && (
          <p className="demo-n" role="note">
            {me.demoMail
              ? L(
                  `To demo. Między wizytami tablice są zamknięte, a po ${me.user.days ?? 7} dniach od pierwszej wizyty znikają. Znajomych zaproś linkiem z przycisku „Udostępnij” na tablicy.`,
                  `This is a demo. Between visits the boards are closed, and ${me.user.days ?? 7} days after the first visit they are removed. Invite friends with the link from the Share button on a board.`,
                )
              : L(
                  `To konto demo. Zniknie razem z tablicami po ${me.user.days ?? 7} dniach. Nie ma hasła, więc po wylogowaniu nie da się do niego wrócić. Znajomych zaproś linkiem z przycisku „Udostępnij” na tablicy.`,
                  `This is a demo account. It goes, with its boards, after ${me.user.days ?? 7} days. It has no password, so after signing out there is no way back in. Invite friends with the link from the Share button on a board.`,
                )}
            {anyWay(me.ways) && (
              <>
                {' '}
                <button className="lk" onClick={() => setWays(true)}>
                  {L('Pełna wersja', 'The full version')}
                </button>
              </>
            )}
          </p>
        )}
        <div className="bar">
          <h1>{L('Tablice', 'Boards')}</h1>
          {(here?.length ?? 0) > 6 && (
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={L('Szukaj po nazwie', 'Search by name')}
              aria-label={L('Szukaj po nazwie', 'Search by name')}
            />
          )}
          <span className="sp" />
          <button
            className="btn ghost"
            onClick={() =>
              api('/trash')
                .then(setTrash)
                .catch((e) => toast(e.message))
            }
          >
            <Trash2 size={17} />
            {L('Kosz', 'Trash')}
          </button>
          <button className="btn quiet" onClick={() => file.current?.click()}>
            <FileUp size={17} />
            {L('Wczytaj plik', 'Import file')}
          </button>
          <button className="btn quiet" onClick={() => setTpl(true)}>
            {L('Z szablonu', 'From a template')}
          </button>
          <button className="btn" onClick={() => make({})}>
            <Plus size={18} />
            {L('Nowa tablica', 'New board')}
          </button>
          <input
            ref={file}
            hidden
            type="file"
            multiple
            accept=".json,application/json,.zip,application/zip"
            onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              if (f.length) imp(f);
              e.target.value = '';
            }}
          />
        </div>
        {news && (
          <div className="sphd" role="status">
            <p>
              <b>{L(`Masz nową przestrzeń: ${news.name}.`, `You have a new space: ${news.name}.`)}</b>{' '}
              {news.by && L(`Zaprasza: ${news.by}.`, `Invited by ${news.by}.`)}
            </p>
            {!news.lead && (
              <button className="btn quiet" onClick={() => quit(news)}>
                {L('Opuść', 'Leave')}
              </button>
            )}
            <button className="btn" onClick={() => go(news.id)}>
              {L('Zobacz', 'Open')}
            </button>
          </div>
        )}
        {!plain && (
          <div className="tabrow">
            <div className="tabs" role="tablist" aria-label={L('Czyje tablice', 'Whose boards')}>
              {[
                ['all', L('Wszystkie', 'All')],
                ['mine', L('Moje', 'Mine')],
                ...(__TRY__ ? [] : [['shared', L('Udostępnione mi', 'Shared with me')]]),
                ...row.map((x) => [x.id, x.name]),
              ].map(([k, n]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={at === k}
                  className={at === k ? 'on' : ''}
                  onClick={() => go(k)}
                >
                  {n}
                </button>
              ))}
            </div>
            {more.length > 0 && (
              <Pop
                className="chip"
                label={L(`Więcej (${more.length})`, `More (${more.length})`)}
                button={L(`Więcej (${more.length})`, `More (${more.length})`)}
              >
                {(c) => (
                  <div className="menu tall">
                    {more.map((x) => (
                      <button
                        key={x.id}
                        className="mi"
                        onClick={() => {
                          c();
                          go(x.id);
                        }}
                      >
                        {x.name}
                      </button>
                    ))}
                  </div>
                )}
              </Pop>
            )}
            <button className="chip new" onClick={() => setMk(true)}>
              <Plus size={16} />
              {L('Nowa przestrzeń', 'New space')}
            </button>
          </div>
        )}
        {cur && (
          <div className="sphd">
            <p>
              <b>{cur.name}</b>{' '}
              {__TRY__
                ? L(
                    'W tym demo przestrzeń porządkuje Twoje tablice. W pełnej wersji to wspólne miejsce zespołu: każda osoba z przestrzeni widzi jej tablice.',
                    'In this demo a space keeps your boards in order. In the full version it is a shared place of a team: everybody in the space sees its boards.',
                  )
                : cur.support
                  ? L(
                      'Pomagasz tu jako właściciel serwera. Osoby z przestrzeni widzą Cię na liście.',
                      'You are here to help as the owner of the server. People of the space see you on their list.',
                    )
                  : L(
                      `Osoby z tej przestrzeni widzą wszystkie jej tablice. Nowa tablica zrobiona tutaj też należy do przestrzeni.`,
                      `People in this space see all its boards. A new board made here belongs to the space too.`,
                    )}
            </p>
            {cur.support && (
              <button
                className="btn quiet"
                onClick={async () => {
                  try {
                    await api(`/spaces/${cur.id}/people/${me.user!.id}`, { method: 'DELETE' });
                    go('all');
                  } catch (e) {
                    toast((e as Error).message);
                  }
                  all();
                }}
              >
                {L('Wyjdź z przestrzeni', 'Leave the space')}
              </button>
            )}
            <button className="btn quiet" onClick={() => setPpl({})}>
              <UsersRound size={17} />
              {__TRY__
                ? L('Ustawienia przestrzeni', 'Space settings')
                : L(`Osoby (${cur.people})`, `People (${cur.people})`)}
            </button>
          </div>
        )}
        {!l && bad && (
          <p className="hint big">
            {L('Nie udało się wczytać tablic.', 'The boards could not be loaded.')}{' '}
            <button className="btn quiet" onClick={() => load()}>
              {L('Spróbuj ponownie', 'Try again')}
            </button>
          </p>
        )}
        <div className="sheets" ref={sheets} aria-busy={!l && !bad}>
          {!l &&
            !bad &&
            Array.from({ length: 4 }, (_, i) => (
              <article key={i} className="soon" aria-hidden="true">
                <div className="th" />
                <b />
                <small />
              </article>
            ))}
          {shown?.map((b) => (
            <article key={b.id}>
              <a
                href={(__TRY__ ? '#' : '') + '/b/' + b.id}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey) return;
                  e.preventDefault();
                  open(b.id);
                }}
              >
                <Thumb b={b} />
                <b>{b.title}</b>
                <small>
                  {ago(b.updated)}
                  {cur ? b.by && `, ${b.by}` : !b.mine && b.owner && `, ${b.owner}`}
                </small>
              </a>
              <Pop label={L('Opcje', 'Options')} button={<MoreVertical size={18} />}>
                {(c) => {
                  const I = (n: string, f: () => void, red = false) => (
                    <button
                      className={'mi' + (red ? ' red' : '')}
                      onClick={() => {
                        c();
                        f();
                      }}
                    >
                      {n}
                    </button>
                  );
                  return (
                    <>
                      {b.role !== 'view' &&
                        b.role !== 'comment' &&
                        I(L('Nazwa i miniatura…', 'Name and picture…'), () => setCard(b))}
                      {I(L('Zrób kopię', 'Make a copy'), async () => {
                        try {
                          await api(`/boards/${b.id}/copy`, {
                            body: {
                              title: b.title + L(' (kopia)', ' (copy)'),
                              ...(cur && b.space === cur.id ? { space: cur.id } : {}),
                            },
                          });
                          if (sp.length)
                            toast(
                              cur && b.space === cur.id
                                ? L('Kopia jest w tej przestrzeni.', 'The copy is in this space.')
                                : L(
                                    'Kopia jest tylko Twoja. Znajdziesz ją w „Moje”.',
                                    'The copy is yours alone. You find it under "Mine".',
                                  ),
                            );
                        } catch (e) {
                          toast((e as Error).message);
                        }
                        load();
                      })}
                      {__TRY__ &&
                        I(
                          L('Pobierz jako plik', 'Download as a file'),
                          () => void take(`/api/boards/${b.id}/export/json`),
                        )}
                      {((b.mine && sp.length > 0) || (b.space && b.lead)) &&
                        I(L('Przenieś do…', 'Move to…'), () => setMove(b))}
                      {b.role === 'owner'
                        ? I(
                            L('Przenieś do kosza', 'Move to trash'),
                            async () => {
                              await api('/boards/' + b.id, { method: 'DELETE' });
                              load();
                              toast(
                                L(
                                  'Tablica w koszu. Zniknie na dobre po 30 dniach.',
                                  'Board moved to trash. It is deleted for good after 30 days.',
                                ),
                                {
                                  label: L('Cofnij', 'Undo'),
                                  run: () => api(`/boards/${b.id}/untrash`, { method: 'POST' }).then(load),
                                },
                              );
                            },
                            true,
                          )
                        : !!b.direct &&
                          !b.space &&
                          I(
                            L('Opuść tablicę', 'Leave board'),
                            async () => {
                              await api(`/boards/${b.id}/leave`, { method: 'POST' });
                              load();
                            },
                            true,
                          )}
                    </>
                  );
                }}
              </Pop>
            </article>
          ))}
        </div>
        {here && !here.length && (
          <p className="hint big">
            {at === 'shared'
              ? L('Nikt nie udostępnił Ci jeszcze tablicy.', 'Nobody has shared a board with you yet.')
              : cur && __TRY__
                ? L(
                    'W tej przestrzeni nie ma jeszcze tablic. Zrób nową albo przenieś tu inną z jej menu.',
                    'There are no boards in this space yet. Make a new one, or move another here from its menu.',
                  )
                : cur
                  ? L(
                      'W tej przestrzeni nie ma jeszcze tablic. Zrób pierwszą: od razu zobaczą ją wszystkie osoby z przestrzeni.',
                      'There are no boards in this space yet. Make the first one: everybody in the space sees it at once.',
                    )
                  : L(
                      'Nie masz jeszcze żadnej tablicy. Zacznij od pustej albo wybierz szablon.',
                      'You have no boards yet. Start with an empty one or pick a template.',
                    )}
          </p>
        )}
        {here && here.length > 0 && !list?.length && (
          <p className="hint big">{L('Żadna tablica nie ma takiej nazwy.', 'No board has that name.')}</p>
        )}
        {list && pages > 1 && (
          <nav className="pages" aria-label={L('Strony listy', 'Pages of the list')}>
            <button
              className="ib"
              disabled={page === 1}
              onClick={() => flip(page - 1)}
              title={L('Poprzednia strona', 'Previous page')}
              aria-label={L('Poprzednia strona', 'Previous page')}
            >
              <ChevronLeft size={20} />
            </button>
            {pageNumbers(pages, page).map((n, k) =>
              n ? (
                <button
                  key={k}
                  className={'pg' + (n === page ? ' on' : '')}
                  aria-current={n === page ? 'page' : undefined}
                  aria-label={L(`Strona ${n}`, `Page ${n}`)}
                  onClick={() => flip(n)}
                >
                  {n}
                </button>
              ) : (
                <span key={k} aria-hidden="true">
                  …
                </span>
              ),
            )}
            <button
              className="ib"
              disabled={page === pages}
              onClick={() => flip(page + 1)}
              title={L('Następna strona', 'Next page')}
              aria-label={L('Następna strona', 'Next page')}
            >
              <ChevronRight size={20} />
            </button>
            <small>
              {L(
                `${first + 1}–${Math.min(first + PER_PAGE, list.length)} z ${list.length}`,
                `${first + 1}–${Math.min(first + PER_PAGE, list.length)} of ${list.length}`,
              )}
            </small>
          </nav>
        )}
      </main>
      <footer className="foot-p">
        <div className="in">
          <Mark size={22} />
          <span>{me.app}</span>
          <span className="sp" />
          {__TRY__ && <LangPick />}
          <button className="lk" onClick={() => setHelp(true)}>
            {L('Pomoc', 'Help')}
          </button>
          <button className="lk" onClick={() => setAbout(true)}>
            {L('O programie', 'About')}
          </button>
        </div>
      </footer>
      {about && <AboutDialog onClose={() => setAbout(false)} />}
      {ways && me.ways && <WaysDialog ways={me.ways} onClose={() => setWays(false)} />}
      {ppl && cur && (
        <SpacePeople
          id={cur.id}
          me={me.user!.id}
          admin={me.user!.can.includes('spaces')}
          owner={me.user!.owner}
          start={ppl.start}
          invite={me.user!.can.includes('invite') ? (me.mail ? 'mail' : 'link') : undefined}
          onClose={() => setPpl(null)}
          onChange={() => all()}
        />
      )}
      {mk && (
        <NewSpace
          me={me.user!.id}
          onClose={() => setMk(false)}
          onDone={async (id, missing) => {
            setMk(false);
            await loadSp();
            go(id);
            if (missing.length) setPpl({ start: missing });
          }}
        />
      )}
      {move && <MoveDialog board={move} onClose={() => setMove(null)} onDone={() => all()} />}
      {card && <NameCard id={card.id} title={card.title} onClose={() => setCard(null)} onSaved={() => load()} />}
      {tpl && (
        <Dialog wide title={L('Nowa tablica z szablonu', 'New board from a template')} onClose={() => setTpl(false)}>
          <TemplateGrid onPick={(template, lang) => make({ template, lang })} />
        </Dialog>
      )}
      {cfg && <Settings onClose={() => setCfg(false)} />}
      {help && <HelpDialog me={me} onClose={() => setHelp(false)} />}
      {trash && (
        <Dialog title={L('Kosz', 'Trash')} onClose={() => setTrash(null)}>
          {trash.length ? (
            <ul className="plain">
              {trash.map((b) => (
                <li key={b.id}>
                  <span>
                    {b.title}
                    <small>
                      {L('Usunięta ', 'Deleted ')}
                      {ago(b.deleted)}
                    </small>
                  </span>
                  <button
                    className="btn quiet"
                    onClick={async () => {
                      await api(`/boards/${b.id}/untrash`, { method: 'POST' });
                      setTrash(await api('/trash'));
                      load();
                    }}
                  >
                    {L('Przywróć', 'Restore')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">{L('Kosz jest pusty.', 'The trash is empty.')}</p>
          )}
        </Dialog>
      )}
    </div>
  );
}
