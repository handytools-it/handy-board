// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Roles on the server: what each lets a person do, giving one to somebody, and handing the whole server over. Only the owner of the server sees these. The rules are in docs/ROLES.md. */
import { useEffect, useState } from 'react';
import { Crown, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api, type Perm } from '../api';
import { L } from '../i18n';
import { Dialog, Page, sure, toast, useForm } from '../ui';

const PERMS: [Perm, string, string, boolean][] = [
  [
    'invite',
    L('Zapraszanie osób', 'Inviting people'),
    L('Wysyła i cofa zaproszenia do założenia konta.', 'Sends and takes back invitations to make an account.'),
    false,
  ],
  [
    'spaces',
    L('Zarządzanie przestrzeniami', 'Looking after spaces'),
    L(
      'Widzi wszystkie przestrzenie i ich osoby, dodaje i usuwa osoby. Tablic nie widzi, ale może dodać do przestrzeni kogoś, kto je zobaczy.',
      'Sees all spaces and their people, adds and removes people. Does not see the boards, but can add somebody who will.',
    ),
    false,
  ],
  [
    'extend',
    L('Wtyczki i języki', 'Plugins and languages'),
    L('Dodaje i usuwa je dla całego serwera.', 'Adds and removes them for the whole server.'),
    false,
  ],
  [
    'signin',
    L('Sposób logowania', 'Signing in'),
    L('Decyduje, kto może założyć konto i jak się loguje.', 'Decides who may make an account and how people sign in.'),
    false,
  ],
  [
    'demo',
    L('Konta demo', 'Demo accounts'),
    L(
      'Ogląda konta i tablice gości demo i je usuwa.',
      'Looks at accounts and boards of demo visitors and deletes them.',
    ),
    false,
  ],
  [
    'help',
    L('Pomoc z logowaniem', 'Help with signing in'),
    L(
      'Zmienia hasło i wyłącza drugi krok. Kto to może, wejdzie też na te konta.',
      'Resets passwords and switches off the second step. Whoever may do this can also get into those accounts.',
    ),
    true,
  ],
  [
    'remove',
    L('Usuwanie kont', 'Deleting accounts'),
    L(
      'Prywatne tablice usuniętej osoby przechodzą na właściciela serwera.',
      'Private boards of a deleted person pass to the owner of the server.',
    ),
    true,
  ],
  [
    'network',
    L('Wspólne modele AI i sieć', 'Shared AI models and the network'),
    L(
      'Udostępnia klucz AI wszystkim i podaje własne adresy, także w sieci serwera.',
      'Shares an AI key with everybody and adds custom addresses, also inside the network of the server.',
    ),
    true,
  ],
];
const READY: Record<string, string> = { admin: L('Administrator', 'Administrator'), helper: L('Pomocnik', 'Helper') };
/** The name of a role: ready ones are translated, the others keep the name the owner gave them. */
export const roleTitle = (id: string | null | undefined, name?: string) => (id ? (READY[id] ?? name ?? '') : '');
const short = (perms: Perm[]) =>
  perms.length === PERMS.length
    ? L('Wszystko poza nadawaniem ról', 'Everything except giving roles')
    : PERMS.filter(([p]) => perms.includes(p))
        .map(([, n]) => n.toLowerCase())
        .join(', ');

function RoleForm({ role, close }: { role?: any; close: (saved?: boolean) => void }) {
  const [name, setName] = useState(role?.name ?? '');
  const [on, set] = useState<Perm[]>(role?.perms ?? []);
  const f = useForm(async () => {
    await api('/roles' + (role ? '/' + role.id : ''), { method: role ? 'PATCH' : 'POST', body: { name, perms: on } });
    toast(L('Zapisano.', 'Saved.'));
    close(true);
  });
  const Ticks = ({ hot }: { hot: boolean }) => (
    <>
      {PERMS.filter((p) => p[3] === hot).map(([p, n, h]) => (
        <label key={p} className="switch">
          <input
            type="checkbox"
            checked={on.includes(p)}
            onChange={(e) => set(e.target.checked ? [...on, p] : on.filter((x) => x !== p))}
          />
          <span>
            <b>{n}</b>
            <small>{h}</small>
          </span>
        </label>
      ))}
    </>
  );
  return (
    <form className="form sub" onSubmit={f.submit}>
      <label>
        {L('Nazwa roli', 'Name of the role')}
        <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="fld">
        <span>{L('Co może robić', 'What it lets a person do')}</span>
        {Ticks({ hot: false })}
      </div>
      <div className="fld">
        <span>{L('Tylko dla zaufanych osób', 'Only for people you trust')}</span>
        {Ticks({ hot: true })}
      </div>
      {f.err && (
        <p className="err" role="alert">
          {f.err}
        </p>
      )}
      <footer>
        <button type="button" className="btn quiet" onClick={() => close()}>
          {L('Anuluj', 'Cancel')}
        </button>
        <button className="btn" disabled={f.busy || !name.trim() || !on.length}>
          {role ? L('Zapisz', 'Save') : L('Utwórz rolę', 'Create the role')}
        </button>
      </footer>
    </form>
  );
}
export function RolesTab() {
  const [l, set] = useState<any[] | null>(null);
  const [ed, setEd] = useState('');
  const load = () => api('/roles').then(set);
  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);
  if (!l) return null;
  const close = (saved?: boolean) => {
    setEd('');
    if (saved) load();
  };
  const del = async (r: any) => {
    if (
      !(await sure(
        r.people
          ? L(
              `Osoby z tą rolą (${r.people}) stracą jej uprawnienia. Ich konta zostają.`,
              `People with this role (${r.people}) lose what it lets them do. Their accounts stay.`,
            )
          : L('Nikt nie ma teraz tej roli.', 'Nobody has this role now.'),
        {
          title: L(`Usunąć rolę ${r.name}?`, `Delete the role ${r.name}?`),
          ok: L('Usuń rolę', 'Delete the role'),
          danger: true,
        },
      ))
    )
      return;
    try {
      await api('/roles/' + r.id, { method: 'DELETE' });
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <Page
      title={L('Role', 'Roles')}
      lead={L(
        'Rola pozwala komuś pomagać Ci w prowadzeniu serwera. Nadajesz ją w zakładce Osoby.',
        'A role lets somebody help you run the server. You give it on the People page.',
      )}
    >
      <ul className="plain rows">
        <li>
          <i className="ic">
            <Crown size={18} />
          </i>
          <span>
            <b>{L('Właściciel serwera', 'Server owner')}</b>
            <small>
              {L(
                'To Ty. Możesz wszystko. Nikt nie usunie Twojego konta ani nie zmieni Ci hasła.',
                'This is you. You can do everything. Nobody can delete your account or change your password.',
              )}
            </small>
          </span>
        </li>
        {l.map((r) =>
          ed === r.id ? (
            <li key={r.id} className="open">
              <RoleForm role={r} close={close} />
            </li>
          ) : (
            <li key={r.id}>
              <i className="ic">
                <ShieldCheck size={18} />
              </i>
              <span>
                <b>{roleTitle(r.id, r.name)}</b>
                <small>
                  {short(r.perms)}
                  {r.people > 0 && (
                    <>
                      <br />
                      {L(`Osoby: ${r.people}`, `People: ${r.people}`)}
                    </>
                  )}
                </small>
              </span>
              {!r.ready && (
                <>
                  <button
                    className="ib"
                    title={L('Zmień', 'Change')}
                    aria-label={L('Zmień rolę: ', 'Change the role: ') + r.name}
                    onClick={() => setEd(r.id)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="ib"
                    title={L('Usuń', 'Remove')}
                    aria-label={L('Usuń rolę: ', 'Delete the role: ') + r.name}
                    onClick={() => del(r)}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </li>
          ),
        )}
      </ul>
      {ed === 'new' ? (
        <RoleForm close={close} />
      ) : (
        <button className="btn" onClick={() => setEd('new')}>
          <Plus size={17} />
          {L('Nowa rola', 'New role')}
        </button>
      )}
      <p className="hint">
        {L(
          'Osoba z rolą działa tylko na kontach bez roli. Ról nie nadaje nikt poza Tobą.',
          'A person with a role acts only on accounts without one. Nobody but you gives roles.',
        )}
      </p>
    </Page>
  );
}

/** Which role somebody has on the server. */
export function GiveRole({
  who,
  onClose,
  onDone,
}: {
  who: { id: string; name: string; role: string | null };
  onClose: () => void;
  onDone: () => void;
}) {
  const [l, set] = useState<any[] | null>(null);
  const [to, setTo] = useState<string | null>(who.role);
  useEffect(() => {
    api('/roles')
      .then(set)
      .catch((e) => {
        toast(e.message);
        onClose();
      });
  }, []);
  const f = useForm(async () => {
    await api(`/users/${who.id}/role`, { body: { role: to } });
    toast(L('Zapisano.', 'Saved.'));
    onDone();
    onClose();
  });
  if (!l) return null;
  const O = (id: string | null, n: string, h: string) => (
    <button
      type="button"
      role="radio"
      key={id ?? ''}
      aria-checked={to === id}
      className={to === id ? 'on' : ''}
      onClick={() => setTo(id)}
    >
      <b>{n}</b>
      <small>{h}</small>
    </button>
  );
  return (
    <Dialog title={L(`Rola na serwerze: ${who.name}`, `Role on the server: ${who.name}`)} onClose={onClose}>
      <form className="form" onSubmit={f.submit}>
        <div className="levels" role="radiogroup" aria-label={L('Rola na serwerze', 'Role on the server')}>
          {O(
            null,
            L('Bez roli', 'No role'),
            L('Zwykłe konto: swoje tablice i przestrzenie', 'An ordinary account: their own boards and spaces'),
          )}
          {l.map((r) => O(r.id, roleTitle(r.id, r.name), short(r.perms)))}
        </div>
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={f.busy || to === who.role}>
            {L('Zapisz', 'Save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
/** Handing the server over. Only the new owner could give it back, so the address is typed by hand. */
export function PassOn({ who, onClose }: { who: { id: string; name: string; email: string }; onClose: () => void }) {
  const [mail, setMail] = useState('');
  const [stay, setStay] = useState(true);
  const f = useForm(async () => {
    await api(`/users/${who.id}/owner`, { body: { email: mail, stay } });
    location.reload();
  });
  return (
    <Dialog title={L(`Przekazać serwer: ${who.name}?`, `Hand the server over to ${who.name}?`)} onClose={onClose}>
      <form className="form" onSubmit={f.submit}>
        <p>
          {L(
            'Ta osoba będzie mogła wszystko, także usunąć Twoje konto. Cofnąć to może tylko ona.',
            'This person will be able to do everything, also delete your account. Only they can undo this.',
          )}
        </p>
        <label>
          {L('Wpisz adres e-mail tej osoby', 'Type the e-mail address of this person')}
          <input
            autoFocus
            autoComplete="off"
            value={mail}
            onChange={(e) => setMail(e.target.value)}
            placeholder={who.email}
          />
        </label>
        <label className="switch">
          <input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} />
          <span>
            <b>{L('Zostaję administratorem', 'I stay an administrator')}</b>
            <small>
              {L('Bez tego będziesz mieć zwykłe konto.', 'Without this you will have an ordinary account.')}
            </small>
          </span>
        </label>
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <div className="row end">
          <button type="button" className="btn quiet" onClick={onClose}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn danger" disabled={f.busy || mail.trim().toLowerCase() !== who.email.toLowerCase()}>
            {L('Przekaż serwer', 'Hand the server over')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
