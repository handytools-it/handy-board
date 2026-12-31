// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Spaces on the screen: the people of one space, moving a board in or out, and the page of the administrator. The rules are in docs/SPACES.md. */
import { useEffect, useState } from 'react';
import { Building2, Pencil, Plus, Trash2, UserRoundMinus } from 'lucide-react';
import { api } from '../api';
import { L, lang } from '../i18n';
import { ask, copyText, Dialog, Page, sure, toast, useForm } from '../ui';
import { badOnes, Face, PeoplePick, Select, whoBody, type Who } from '../Pick';
import { memo } from '../memo';

export interface Space {
  id: string;
  name: string;
  lead: boolean;
  people: number;
  boards: number;
  /** the owner of the server only stepped in here to help */ support?: boolean;
  /** somebody put me into this space and I have not looked yet: their name */ by?: string;
}
const noAccount = (l: string[]) =>
  L(
    `Nie ma konta z adresem: ${l.join(', ')}. Nowe konta zaprasza osoba, która prowadzi serwer.`,
    `No account with this address: ${l.join(', ')}. Whoever runs the server invites new accounts.`,
  );
/** What people of a space may do on one of its boards. */
export const SPACE_ROLES: [string, string][] = [
  ['edit', L('Edytować', 'Edit')],
  ['comment', L('Komentować', 'Comment')],
  ['view', L('Tylko oglądać', 'Only look')],
];

/** Who is in a space. Everybody in it sees the names; a lead (and whoever looks after all spaces) also adds and removes people. */
export function SpacePeople({
  id,
  me,
  admin,
  owner,
  start,
  invite,
  onClose,
  onChange,
}: {
  id: string;
  me: string;
  admin?: boolean;
  owner?: boolean;
  /** addresses that did not work a moment ago, to correct */ start?: string[];
  /** may invite new accounts: with a letter from the server, or with a link to pass on */ invite?: 'mail' | 'link';
  onClose: () => void;
  onChange?: () => void;
}) {
  const [d, set] = useState<any>(null);
  const [to, setTo] = useState<Who[]>(badOnes(start ?? []));
  const [end, setEnd] = useState(false);
  const [q, setQ] = useState('');
  const load = () => api('/spaces/' + id).then(set);
  useEffect(() => {
    if (start?.length) f.setErr(noAccount(start));
    load().catch((e) => {
      toast(e.message);
      onClose();
    });
  }, []);
  const good = to.filter((w) => !w.bad);
  const [typed, setTyped] = useState(false);
  const f = useForm(async () => {
    const r = await api(`/spaces/${id}/people`, { body: whoBody(good) });
    setTo(badOnes(r.missing));
    await load();
    onChange?.();
    if (r.added)
      toast(
        r.added === 1
          ? L('Dodano do przestrzeni.', 'Added to the space.')
          : L(`Dodane osoby: ${r.added}.`, `People added: ${r.added}.`),
      );
    if (r.missing.length) throw new Error(noAccount(r.missing));
  });
  const ask1 = async (email: string) => {
    try {
      if (invite === 'mail') {
        const r = await api('/invites', { body: { mail: [email], spaces: [id], lang } });
        if (!r.sent?.length)
          throw new Error(L('Nie udało się wysłać zaproszenia.', 'The invitation could not be sent.'));
        toast(
          L(
            `Zaproszenie wysłane: ${email}. Po założeniu konta ta osoba od razu będzie w przestrzeni.`,
            `Invitation sent: ${email}. With an account made, this person is in the space at once.`,
          ),
        );
      } else
        copyText(
          location.origin + (await api('/invites', { body: { names: [email.slice(0, 60)], spaces: [id] } })).path,
        );
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) toast(done);
      await load();
      onChange?.();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  if (!d) return null;
  const meIn = d.people.some((p: any) => p.id === me),
    own = d.people.filter((p: any) => p.lead && !p.support).length;
  const out = async (p: any) => {
    if (
      !(await sure(
        L(
          'Ta osoba od razu straci dostęp do wszystkich tablic tej przestrzeni. Tablice zostają w przestrzeni.',
          'This person loses all boards of this space at once. The boards stay in the space.',
        ),
        {
          title: L(`Usunąć z przestrzeni: ${p.name}?`, `Remove from the space: ${p.name}?`),
          ok: L('Usuń z przestrzeni', 'Remove from the space'),
          danger: true,
        },
      ))
    )
      return;
    await act(
      () => api(`/spaces/${id}/people/${p.id}`, { method: 'DELETE' }),
      L(`${p.name} nie ma już dostępu.`, `${p.name} no longer has access.`),
    );
  };
  const leave = async () => {
    if (
      !d.support &&
      !(await sure(
        L(
          'Stracisz dostęp do wszystkich tablic tej przestrzeni. Tablice zostają w przestrzeni. Wrócisz tylko wtedy, gdy opiekun doda Cię jeszcze raz.',
          'You lose all boards of this space. The boards stay in the space. You come back only when a lead adds you again.',
        ),
        {
          title: L(`Opuścić przestrzeń ${d.name}?`, `Leave the space ${d.name}?`),
          ok: L('Opuść przestrzeń', 'Leave the space'),
          danger: true,
        },
      ))
    )
      return;
    try {
      await api(`/spaces/${id}/people/${me}`, { method: 'DELETE' });
      onChange?.();
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const lead = async (p: any, on: boolean) => {
    if (
      on &&
      !(await sure(
        L(
          'Opiekun dodaje i usuwa osoby, zarządza każdą tablicą przestrzeni i może ją z niej wyjąć.',
          'A lead adds and removes people, manages every board of the space and can take a board out of it.',
        ),
        { title: L(`Zrobić opiekunem: ${p.name}?`, `Make ${p.name} a lead?`), ok: L('Zrób opiekunem', 'Make a lead') },
      ))
    )
      return;
    await act(() => api(`/spaces/${id}/people/${p.id}`, { method: 'PATCH', body: { lead: on } }));
  };
  const only = (p: any) =>
    p.lead && !p.support && own < 2
      ? L('To jedyny opiekun. Najpierw wyznacz innego.', 'This is the only lead. Name another one first.')
      : undefined;
  const w = q.trim().toLowerCase(),
    see = d.people.filter((p: any) => `${p.name} ${p.email ?? ''}`.toLowerCase().includes(w));
  return (
    <Dialog title={d.name} onClose={onClose} cls="spd">
      <div className="form">
        <p>
          {L(
            'Osoby z tej przestrzeni od razu widzą wszystkie jej tablice.',
            'People in this space see all its boards right away.',
          )}
          {!d.member &&
            ' ' +
              L(
                'Nie jesteś w tej przestrzeni, więc nie widzisz jej tablic.',
                'You are not in this space, so you do not see its boards.',
              )}
        </p>
        {__TRY__ && (
          <p className="tipbox">
            {L(
              'W pełnej wersji dodajesz tu osoby i wybierasz, kto prowadzi przestrzeń. Do tego potrzebne są konta, a to demo ich nie ma.',
              'In the full version you add people here and choose who leads the space. That needs accounts, and this demo has none.',
            )}
          </p>
        )}
        {d.canManage && !__TRY__ && (
          <form className="addp" onSubmit={f.submit}>
            <b>{L('Dodaj osoby', 'Add people')}</b>
            <div className="row">
              <PeoplePick
                onText={setTyped}
                label={L('Dodaj osoby', 'Add people')}
                value={to}
                onChange={(l) => {
                  setTo(l);
                  f.setErr('');
                }}
                not={id}
                skip={d.member || owner ? [] : [me]}
                me={me}
                invite={
                  invite && (d.lead || admin)
                    ? {
                        text:
                          invite === 'mail'
                            ? L('Wyślij zaproszenie', 'Send an invitation')
                            : L('Skopiuj link z zaproszeniem', 'Copy an invitation link'),
                        run: ask1,
                      }
                    : undefined
                }
              />
              <button className="btn" disabled={f.busy || (!good.length && !typed)}>
                {L('Dodaj', 'Add')}
              </button>
            </div>
            {f.err && (
              <p className="err" role="alert">
                {f.err}
              </p>
            )}
          </form>
        )}
        <div className="phd">
          <b>{L(`Osoby (${d.people.length})`, `People (${d.people.length})`)}</b>
          {d.people.length > MANY && (
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={L('Szukaj osoby', 'Find a person')}
              aria-label={L('Szukaj osoby', 'Find a person')}
            />
          )}
        </div>
        <ul className="plain ppl">
          {see.map((p: any) => (
            <li key={p.id}>
              <Face id={p.id} name={p.name} />
              <span>
                <b>
                  {p.name}
                  {p.id === me && L(' (Ty)', ' (you)')}
                </b>
                {p.email && <small>{p.email}</small>}
              </span>
              {p.support ? (
                <em className="tag">{L('Właściciel serwera, pomaga', 'Server owner, here to help')}</em>
              ) : d.canManage ? (
                <Select
                  value={p.lead ? 'lead' : 'member'}
                  disabled={!!only(p)}
                  title={only(p)}
                  aria-label={L('Rola: ', 'Role: ') + p.name}
                  onChange={(e) => lead(p, e.target.value === 'lead')}
                >
                  <option value="lead">{L('Opiekun', 'Space lead')}</option>
                  <option value="member">{L('Uczestnik', 'Member')}</option>
                </Select>
              ) : (
                p.lead && <em className="tag">{L('Opiekun', 'Space lead')}</em>
              )}
              {d.canManage && p.id !== me && (
                <button
                  className="ib"
                  disabled={!!only(p)}
                  title={only(p) ?? L('Usuń z przestrzeni', 'Remove from the space')}
                  aria-label={L('Usuń z przestrzeni: ', 'Remove from the space: ') + p.name}
                  onClick={() => out(p)}
                >
                  <UserRoundMinus size={17} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {!see.length && !!d.people.length && (
          <p className="hint">{L('Nie ma takiej osoby.', 'There is no such person.')}</p>
        )}
        {!d.people.length && (
          <p className="hint">{L('W tej przestrzeni nie ma nikogo.', 'Nobody is in this space.')}</p>
        )}
        <div className="row end">
          {d.canManage && (
            <button
              className="btn quiet"
              onClick={async () => {
                const n = await ask(L('Nazwa przestrzeni', 'Name of the space'), d.name, { ok: L('Zapisz', 'Save') });
                if (n && n !== d.name)
                  act(() => api('/spaces/' + id, { method: 'PATCH', body: { name: n.slice(0, 60) } }));
              }}
            >
              <Pencil size={16} />
              {L('Zmień nazwę', 'Rename')}
            </button>
          )}
          {d.canManage && (
            <button className="btn quiet red" onClick={() => setEnd(true)}>
              <Trash2 size={16} />
              {L('Usuń przestrzeń…', 'Delete the space…')}
            </button>
          )}
          {meIn && (d.support || !(d.lead && own < 2)) && (
            <button className="btn quiet" onClick={leave}>
              {L('Opuść przestrzeń', 'Leave the space')}
            </button>
          )}
        </div>
        {end && (
          <CloseSpace
            space={{ id, name: d.name, boards: d.boards }}
            me={me}
            admin={admin}
            owner={owner}
            onClose={() => setEnd(false)}
            onDone={() => {
              onChange?.();
              onClose();
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

/** A new space of one's own, with its first people. */
export function NewSpace({
  me,
  onClose,
  onDone,
}: {
  me: string;
  onClose: () => void;
  onDone: (id: string, missing: string[]) => void;
}) {
  const [name, setName] = useState('');
  const [to, setTo] = useState<Who[]>([]);
  const f = useForm(async () => {
    const w = whoBody(to),
      r = await api('/spaces', { body: { name, people: w.emails, ids: w.ids } });
    onDone(r.id, r.missing);
  });
  return (
    <Dialog title={L('Nowa przestrzeń', 'New space')} onClose={onClose}>
      <form className="form" onSubmit={f.submit}>
        <p>
          {L(
            'Wspólne miejsce na tablice zespołu albo projektu. Kto jest w przestrzeni, od razu widzi wszystkie jej tablice.',
            'A shared place for the boards of a team or a project. Whoever is in a space sees all its boards right away.',
          )}
        </p>
        <label>
          {L('Nazwa', 'Name')}
          <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        {__TRY__ ? (
          <p className="hint">
            {L(
              'W pełnej wersji dodasz tu osoby, które mają konto na tym samym serwerze. W tym demo kont nie ma.',
              'In the full version you add people here who have an account on the same server. This demo has no accounts.',
            )}
          </p>
        ) : (
          <>
            <div className="fld">
              <span>{L('Kogo dodać (możesz też później)', 'Who to add (you can also do it later)')}</span>
              <PeoplePick label={L('Kogo dodać', 'Who to add')} value={to} onChange={setTo} skip={[me]} />
            </div>
            <p className="hint">
              {L(
                'Będziesz jej opiekunem. Właściciel serwera może wejść do przestrzeni, żeby pomóc. Widać go wtedy na liście osób.',
                'You will be its lead. The owner of the server can step into the space to help. You then see them on the list of people.',
              )}
            </p>
          </>
        )}
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={f.busy || !name.trim()}>
            {L('Utwórz przestrzeń', 'Create the space')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The end of a space. When boards lie in it, the person says where they go: to another space, to a new one, or to somebody. */
export function CloseSpace({
  space,
  me,
  admin,
  owner,
  onClose,
  onDone,
}: {
  space: { id: string; name: string; boards: number };
  me: string;
  admin?: boolean;
  owner?: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [how, setHow] = useState<'space' | 'new' | 'person'>('new');
  const [sp, setSp] = useState<any[]>([]);
  const [pp, setPp] = useState<any[]>([]);
  const [to, setTo] = useState('');
  const [who, setWho] = useState<Who[]>([]);
  const [name, setName] = useState('');
  const [ready, setReady] = useState(false);
  const [hid, setHid] = useState(false);
  const [n, setN] = useState(space.boards);
  useEffect(() => {
    (async () => {
      const d = await api('/spaces/' + space.id);
      const hid = !d.member && !owner;
      setHid(hid);
      setN(d.boards); /* a helper from outside does not get to see the boards this way */
      const l = (await api(admin ? '/spaces?all' : '/spaces')).filter(
        (x: any) => x.id !== space.id && !(hid && x.member),
      );
      setSp(l);
      if (l.length) {
        setHow('space');
      }
      setPp((admin ? await api('/users') : d.people).filter((p: any) => !(hid && p.id === me)));
      setReady(true);
    })().catch((e) => {
      toast(e.message);
      onClose();
    });
  }, []);
  const f = useForm(async () => {
    if (n)
      await api(`/spaces/${space.id}/close`, {
        body: {
          to: how,
          id: how === 'space' ? to : how === 'person' ? who[0]?.id : undefined,
          name: how === 'new' ? name : undefined,
        },
      });
    else await api('/spaces/' + space.id, { method: 'DELETE' });
    toast(
      n
        ? L('Tablice przeniesione. Przestrzeń usunięta.', 'The boards are moved. The space is deleted.')
        : L('Przestrzeń usunięta.', 'The space is deleted.'),
    );
    onDone();
    onClose();
  });
  if (!ready) return null;
  const O = (k: typeof how, t: string, s: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={how === k}
      className={how === k ? 'on' : ''}
      onClick={() => {
        setHow(k);
      }}
    >
      <b>{t}</b>
      <small>{s}</small>
    </button>
  );
  return (
    <Dialog title={L(`Usunąć przestrzeń ${space.name}?`, `Delete the space ${space.name}?`)} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.stopPropagation();
          f.submit(e);
        }}
      >
        {!n ? (
          <p>
            {L(
              'Osoby stracą tę przestrzeń. Tablice, które leżą w jej koszu, znikną na dobre.',
              'Its people lose this space. Boards that lie in its trash are gone for good.',
            )}
          </p>
        ) : (
          <>
            <p>
              {L(
                `Co zrobić z tablicami tej przestrzeni? Jest ich ${n}.`,
                `What to do with the boards of this space? There are ${n}.`,
              )}
            </p>
            <div
              className="levels"
              role="radiogroup"
              aria-label={L('Co zrobić z tablicami', 'What to do with the boards')}
            >
              {sp.length > 0 &&
                O(
                  'space',
                  L('Przenieś do innej przestrzeni', 'Move to another space'),
                  L('Zobaczy je każda osoba z tamtej przestrzeni', 'Everybody in that space sees them'),
                )}
              {O(
                'new',
                L('Przenieś do nowej przestrzeni', 'Move to a new space'),
                hid
                  ? L('Powstanie teraz, z tymi samymi opiekunami', 'Made now, with the same leads')
                  : L('Powstanie teraz i będziesz w niej tylko Ty', 'Made now, with only you in it'),
              )}
              {pp.length > 0 &&
                O(
                  'person',
                  L('Oddaj jednej osobie', 'Give to one person'),
                  L('Będą jej prywatnymi tablicami', 'They become private boards of that person'),
                )}
            </div>
            {how === 'space' ? (
              <label>
                {L('Przestrzeń', 'Space')}
                <Select value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="">{L('Wybierz przestrzeń', 'Choose a space')}</option>
                  {sp.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              </label>
            ) : how === 'new' ? (
              <label>
                {L('Nazwa nowej przestrzeni', 'Name of the new space')}
                <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              </label>
            ) : (
              <div className="fld">
                <span>{L('Osoba', 'Person')}</span>
                <PeoplePick one label={L('Osoba', 'Person')} from={pp} me={me} value={who} onChange={setWho} />
              </div>
            )}
            <p className="tipbox">
              {L(
                'Osoby z tej przestrzeni stracą dostęp do jej tablic. Zostają osoby dodane do tablicy osobno i goście z linku.',
                'People of this space lose its boards. People added to a board one by one and guests with a link stay.',
              )}
            </p>
          </>
        )}
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button
            className="btn danger"
            disabled={f.busy || (n > 0 && (how === 'space' ? !to : how === 'new' ? !name.trim() : !who.length))}
          >
            {n
              ? L('Przenieś i usuń przestrzeń', 'Move and delete the space')
              : L('Usuń przestrzeń', 'Delete the space')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Puts a board into a space, takes it out, or passes it to another space. */
export function MoveDialog({
  board,
  onClose,
  onDone,
}: {
  board: { id: string; title: string; space: string | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const [l, set] = useState<Space[] | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [role, setRole] = useState(board.space ? '' : 'edit');
  useEffect(() => {
    api<Space[]>('/spaces')
      .then((s) => {
        const rest = s.filter((x) => x.id !== board.space);
        set(rest);
        setTo(rest[0]?.id ?? '');
      })
      .catch((e) => {
        toast(e.message);
        onClose();
      });
  }, []);
  const f = useForm(async () => {
    await api(`/boards/${board.id}/space`, { body: to ? { space: to, role: role || undefined } : { space: null } });
    toast(
      to
        ? L('Tablica jest w przestrzeni.', 'The board is in the space.')
        : L('Tablica jest tylko Twoja.', 'The board is yours alone.'),
    );
    onDone();
    onClose();
  });
  if (!l) return null;
  const sp = l.find((x) => x.id === to);
  return (
    <Dialog title={L(`Przenieś „${board.title}”`, `Move "${board.title}"`)} onClose={onClose}>
      <form className="form" onSubmit={f.submit}>
        <div className="levels" role="radiogroup" aria-label={L('Dokąd', 'Where to')}>
          {l.map((s) => (
            <button
              type="button"
              role="radio"
              aria-checked={to === s.id}
              key={s.id}
              className={to === s.id ? 'on' : ''}
              onClick={() => setTo(s.id)}
            >
              <b>{s.name}</b>
              <small>{L(`Osoby: ${s.people}`, `People: ${s.people}`)}</small>
            </button>
          ))}
          {board.space && (
            <button
              type="button"
              role="radio"
              aria-checked={to === ''}
              className={to === '' ? 'on' : ''}
              onClick={() => setTo('')}
            >
              <b>{L('Tylko moja', 'Only mine')}</b>
              <small>{L('Poza przestrzenią', 'Outside any space')}</small>
            </button>
          )}
        </div>
        {sp ? (
          <>
            <label>
              {L('Osoby z przestrzeni mogą', 'People in the space can')}
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                {board.space && <option value="">{L('To, co dotąd', 'The same as now')}</option>}
                {SPACE_ROLES.map(([r, n]) => (
                  <option key={r} value={r}>
                    {n}
                  </option>
                ))}
              </Select>
            </label>
            <p className="tipbox">
              {L(
                `Tablicę od razu zobaczy każda osoba z tej przestrzeni (${sp.people}).`,
                `Everybody in this space (${sp.people}) sees the board at once.`,
              )}{' '}
              {role === 'edit' &&
                L('Kto edytuje, widzi też to, co zakryte.', 'Whoever edits also sees what is covered.')}{' '}
              {L(
                'Tablica będzie należeć do przestrzeni, nie do Ciebie. Dalej nią zarządzasz.',
                'The board will belong to the space, not to you. You still manage it.',
              )}
              {board.space &&
                ' ' +
                  L(
                    'Osoby z dotychczasowej przestrzeni stracą dostęp.',
                    'People of the space it is in now lose access.',
                  )}
            </p>
          </>
        ) : (
          <p className="tipbox">
            {L(
              'Osoby z przestrzeni stracą dostęp. Zostają osoby dodane osobno i goście z linku. Tablica będzie należeć tylko do Ciebie.',
              'People of the space lose access. People added one by one and guests with a link stay. The board will belong to you alone.',
            )}
          </p>
        )}
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={f.busy || to === null || (!to && !board.space)}>
            {L('Przenieś', 'Move')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const MANY = 8;
const Find = ({ q, set }: { q: string; set: (s: string) => void }) => (
  <input
    type="search"
    value={q}
    onChange={(e) => set(e.target.value)}
    placeholder={L('Szukaj przestrzeni', 'Search spaces')}
    aria-label={L('Szukaj przestrzeni', 'Search spaces')}
  />
);
/** Spaces to put new accounts into, for an invitation. Shows nothing on a server without spaces. */
export function SpaceTicks({ every, on, set }: { every: boolean; on: string[]; set: (l: string[]) => void }) {
  const [l, setL] = useState<any[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    api(every ? '/spaces?all' : '/spaces')
      .then((x) => setL(every ? x : x.filter((s: Space) => s.lead)))
      .catch(() => {});
  }, []);
  if (!l.length) return null;
  const see = l.filter((s) => on.includes(s.id) || s.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  return (
    <div className="fld">
      <span>{L('Od razu dodaj do przestrzeni', 'Add to these spaces right away')}</span>
      {l.length > MANY && <Find q={q} set={setQ} />}
      {see.map((s) => (
        <label key={s.id} className="switch">
          <input
            type="checkbox"
            checked={on.includes(s.id)}
            onChange={(e) => set(e.target.checked ? [...on, s.id] : on.filter((x) => x !== s.id))}
          />
          <span>{s.name}</span>
        </label>
      ))}
    </div>
  );
}

/** For whoever looks after all spaces: every space of the server, without the names of its boards. */
export function SpacesTab({ me, owner, invite }: { me: string; owner?: boolean; invite?: 'mail' | 'link' }) {
  const [l, set] = useState<any[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [lead, setLead] = useState<Who[]>([]);
  const [show, setShow] = useState<string | null>(null);
  const [del, setDel] = useState<any>(null);
  const [q, setQ] = useState('');
  const load = () => api('/spaces?all').then(set);
  useEffect(() => {
    load();
  }, []);
  const f = useForm(async () => {
    await api('/spaces', { body: { name, leads: lead.map((x) => x.email) } });
    setName('');
    setLead([]);
    setOpen(false);
    await load();
    toast(L('Przestrzeń gotowa. Opiekun może dodawać osoby.', 'The space is ready. Its lead can add people.'));
  });
  const enter = async (s: any) => {
    if (
      !(await sure(
        L(
          'Zobaczysz wszystkie jej tablice i będziesz nią zarządzać. Osoby z przestrzeni zobaczą Cię na liście. Twoi agenci AI nie dostaną tych tablic.',
          'You will see all its boards and manage it. People of the space will see you on their list. Your AI agents do not get these boards.',
        ),
        { title: L(`Wejść do przestrzeni ${s.name}?`, `Step into the space ${s.name}?`), ok: L('Wejdź', 'Step in') },
      ))
    )
      return;
    try {
      await api(`/spaces/${s.id}/enter`, { method: 'POST' });
      memo.set('kb-tab', s.id);
      location.assign('/');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  if (!l) return null;
  const w = q.trim().toLowerCase();
  const hit = l.filter((s) => `${s.name} ${s.leads ?? ''}`.toLowerCase().includes(w)),
    see = hit.slice(0, 100);
  return (
    <Page
      title={L('Przestrzenie', 'Spaces')}
      lead={L(
        'Wspólne miejsce na tablice działu albo projektu. Kto jest w przestrzeni, od razu widzi wszystkie jej tablice. Przestrzeń może założyć każda osoba z kontem.',
        'A shared place for the boards of a department or a project. Whoever is in a space sees all its boards right away. Anybody with an account can make a space.',
      )}
    >
      {l.length > MANY && <Find q={q} set={setQ} />}
      {l.length ? (
        <ul className="plain rows">
          {see.map((s) => (
            <li key={s.id}>
              <i className="ic">
                <Building2 size={18} />
              </i>
              <span>
                <b>{s.name}</b>
                <small>
                  {L(`Osoby: ${s.people}, tablice: ${s.boards}`, `People: ${s.people}, boards: ${s.boards}`)}
                  {s.leads ? L(', opiekun: ', ', lead: ') + s.leads : ''}
                </small>
              </span>
              {!s.leads && <em className="tag warn">{L('Bez opiekuna', 'No lead')}</em>}
              {owner && !s.member && (
                <button className="btn quiet" onClick={() => enter(s)}>
                  {L('Wejdź', 'Step in')}
                </button>
              )}
              <button className="btn quiet" onClick={() => setShow(s.id)}>
                {L('Osoby', 'People')}
              </button>
              <button
                className="ib"
                title={L('Usuń przestrzeń', 'Delete the space')}
                aria-label={L('Usuń przestrzeń: ', 'Delete the space: ') + s.name}
                onClick={() => setDel(s)}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="none">
          <Building2 size={20} aria-hidden="true" />
          <p>
            {L(
              'Nie ma jeszcze żadnej przestrzeni. Bez nich każda tablica należy do jednej osoby, jak dotąd.',
              'There are no spaces yet. Without them every board belongs to one person, as before.',
            )}
          </p>
        </div>
      )}
      {open ? (
        <form className="form sub" onSubmit={f.submit}>
          <label>
            {L('Nazwa, na przykład dział albo projekt', 'Name, for example a department or a project')}
            <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="fld">
            <span>{L('Opiekun', 'Space lead')}</span>
            <PeoplePick label={L('Opiekun', 'Space lead')} value={lead} onChange={setLead} me={me} />
            <small>
              {L(
                'Opiekun dodaje i usuwa osoby i zarządza tablicami przestrzeni. Może ich być kilku.',
                'A lead adds and removes people and manages the boards of the space. There can be several.',
              )}
            </small>
          </div>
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
                setOpen(false);
                f.setErr('');
              }}
            >
              {L('Anuluj', 'Cancel')}
            </button>
            <button className="btn" disabled={f.busy || !name.trim() || !lead.length}>
              {L('Utwórz przestrzeń', 'Create the space')}
            </button>
          </footer>
        </form>
      ) : (
        <button className="btn" onClick={() => setOpen(true)}>
          <Plus size={17} />
          {L('Nowa przestrzeń', 'New space')}
        </button>
      )}
      <p className="hint">
        {owner
          ? L(
              'Tablice przestrzeni zobaczysz dopiero po wejściu do niej. Wyjść możesz w każdej chwili.',
              'You see the boards of a space only after you step into it. You can leave at any time.',
            )
          : L(
              'Widzisz nazwy przestrzeni, osoby i liczbę tablic, ale nie same tablice.',
              'You see the names of spaces, their people and how many boards they have, but not the boards.',
            )}
      </p>
      {hit.length > see.length && (
        <p className="hint">
          {L(
            `Pokazane pierwsze ${see.length} z ${hit.length}. Wpisz nazwę, żeby znaleźć inną.`,
            `The first ${see.length} of ${hit.length} are shown. Type a name to find another one.`,
          )}
        </p>
      )}
      {del && <CloseSpace space={del} me={me} admin owner={owner} onClose={() => setDel(null)} onDone={load} />}
      {show && (
        <SpacePeople
          id={show}
          invite={invite}
          me={me}
          admin
          owner={owner}
          onClose={() => setShow(null)}
          onChange={load}
        />
      )}
    </Page>
  );
}
