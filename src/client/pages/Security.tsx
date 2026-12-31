// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api, type Me } from '../api';
import { ago, L } from '../i18n';
import { ask, copyText, Dialog, Page, Part, sure, toast, useForm } from '../ui';
import { addPasskey, canPasskey, outside } from '../passkey';
import { qr, qrPath } from '../qr';
import { OUT } from './Proof';

/** Recovery codes, shown once. */
function Codes({ codes, close }: { codes: string[]; close: () => void }) {
  return (
    <Dialog title={L('Kody zapasowe', 'Recovery codes')} onClose={close}>
      <div className="form">
        <p>
          {L(
            'Zapisz je teraz w bezpiecznym miejscu. Nie pokażemy ich drugi raz. Każdy kod działa raz, zamiast kodu z aplikacji.',
            'Save them now in a safe place. We will not show them again. Each code works once, in place of the code from the app.',
          )}
        </p>
        <ul className="codes">
          {codes.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
        <footer>
          <button type="button" className="btn quiet" onClick={() => copyText(codes.join('\n'))}>
            {L('Skopiuj kody', 'Copy the codes')}
          </button>
          <button type="button" className="btn" onClick={close}>
            {L('Mam je zapisane', 'I saved them')}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
/** Switching the second step on: the authenticator app reads the QR code, and one code from it proves that it worked. */
function SecondOn({
  start,
  close,
}: {
  start: { t: string; secret: string; uri: string };
  close: (codes?: string[]) => void;
}) {
  const [code, setCode] = useState('');
  const f = useForm(async () => {
    close((await api('/totp/on', { body: { t: start.t, code } })).codes);
  });
  const m = qr(start.uri);
  return (
    <Dialog title={L('Włącz drugi krok', 'Switch on the second step')} onClose={() => close()}>
      <form className="form" onSubmit={f.submit}>
        <p>
          {L(
            'Otwórz w telefonie aplikację uwierzytelniającą i zeskanuj kod. Potem wpisz sześć cyfr, które pokaże.',
            'Open an authenticator app on your phone and scan the code. Then type the six digits it shows.',
          )}
        </p>
        {m && (
          <svg
            className="qr"
            viewBox={`0 0 ${m.length + 8} ${m.length + 8}`}
            role="img"
            aria-label={L('Kod QR dla aplikacji uwierzytelniającej', 'QR code for the authenticator app')}
          >
            <rect width="100%" height="100%" fill="#fff" />
            <path d={qrPath(m)} fill="#000" />
          </svg>
        )}
        <details>
          <summary>{L('Nie mogę zeskanować', 'I cannot scan it')}</summary>
          <p>{L('Wpisz w aplikacji ten klucz:', 'Type this key into the app:')}</p>
          <p className="sec mono">{start.secret.match(/.{1,4}/g)!.join(' ')}</p>
          <div className="acts">
            <button type="button" className="btn quiet" onClick={() => copyText(start.secret)}>
              {L('Skopiuj klucz', 'Copy the key')}
            </button>
            <a className="btn quiet" href={start.uri}>
              {L('Otwórz w aplikacji na tym urządzeniu', 'Open in the app on this device')}
            </a>
          </div>
        </details>
        <label>
          {L('Kod z aplikacji', 'Code from the app')}
          <input
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {f.err && (
          <p className="err" role="alert">
            {f.err}
          </p>
        )}
        <footer>
          <button type="button" className="btn quiet" onClick={() => close()}>
            {L('Anuluj', 'Cancel')}
          </button>
          <button className="btn" disabled={f.busy || code.replace(/\D/g, '').length !== 6}>
            {L('Włącz', 'Switch on')}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
/** What guards the account. Somebody who wants only a password finds it first and can stop reading there. */
export function Security({ user, saved }: { user: NonNullable<Me['user']>; saved: () => void }) {
  const [s, setS] = useState<any>(null);
  const load = () => api('/security').then(setS);
  useEffect(() => {
    load();
  }, []);
  const [old, setOld] = useState('');
  const [pw, setPw] = useState('');
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<any>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const g = useForm(async () => {
    await api('/account', { body: { name: user.name, old: old || undefined, password: pw } });
    setOld('');
    setPw('');
    setOpen(false);
    toast(L('Zapisano.', 'Saved.'));
    saved();
    load();
  });
  const act = (f: () => Promise<unknown>) => async () => {
    setErr('');
    try {
      await f();
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (!s || s.plain) return null;
  const outs = (['google'] as const).filter((p) => s[p] || s.identities.some((i: any) => i.provider === p));
  return (
    <>
      {s.door && (
        <Part
          title={L('Adres logowania', 'Sign-in address')}
          text={L(
            'Zapisz go w zakładkach. Na stronie głównej go nie ma.',
            'Bookmark it. The home page does not show it.',
          )}
        >
          <p className="inl wrap">
            <span className="sec mono">{s.door}</span>
            <button className="btn quiet" onClick={() => copyText(s.door)}>
              {L('Skopiuj', 'Copy')}
            </button>
          </p>
        </Part>
      )}
      <Part
        title={L('Hasło', 'Password')}
        text={
          s.password
            ? undefined
            : L(
                'To konto nie ma hasła. Możesz je ustawić, żeby mieć drugi sposób logowania.',
                'This account has no password. You can set one to have another way in.',
              )
        }
      >
        {open ? (
          <form className="form sub" onSubmit={g.submit}>
            {s.password && (
              <label>
                {L('Obecne hasło', 'Current password')}
                <input
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={old}
                  onChange={(e) => setOld(e.target.value)}
                />
              </label>
            )}
            <label>
              {L('Nowe hasło (min. 10 znaków)', 'New password (10 characters or more)')}
              <input
                type="password"
                autoComplete="new-password"
                autoFocus={!s.password}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
              />
            </label>
            {g.err && (
              <p className="err" role="alert">
                {g.err}
              </p>
            )}
            <footer>
              <button type="button" className="btn quiet" onClick={() => setOpen(false)}>
                {L('Anuluj', 'Cancel')}
              </button>
              <button className="btn" disabled={g.busy || (s.password && !old) || pw.length < 10}>
                {s.password ? L('Zmień hasło', 'Change password') : L('Ustaw hasło', 'Set a password')}
              </button>
            </footer>
          </form>
        ) : (
          <button className="btn quiet" onClick={() => setOpen(true)}>
            <KeyRound size={16} />
            {s.password ? L('Zmień hasło', 'Change password') : L('Ustaw hasło', 'Set a password')}
          </button>
        )}
      </Part>
      <Part
        title={L('Klucze dostępu', 'Passkeys')}
        text={L(
          'Logujesz się odciskiem palca, twarzą albo kodem urządzenia, bez hasła.',
          'You sign in with a fingerprint, your face or the code of your device, with no password.',
        )}
      >
        {!!s.passkeys.length && (
          <ul className="plain rows">
            {s.passkeys.map((p: any) => (
              <li key={p.id}>
                <i className="ic">
                  <Fingerprint size={18} />
                </i>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.here
                      ? p.used
                        ? L('użyty ', 'used ') + ago(p.used)
                        : L('jeszcze nieużyty', 'not used yet')
                      : L(`Działa tylko pod adresem ${p.host}.`, `Works only on the address ${p.host}.`)}
                  </small>
                </span>
                <button
                  className="ib"
                  title={L('Usuń klucz', 'Remove passkey')}
                  aria-label={L('Usuń klucz: ', 'Remove passkey: ') + p.name}
                  onClick={async () => {
                    if (
                      await sure(
                        L(
                          'Nie zalogujesz się już tym kluczem. Usuń go też w swoim urządzeniu.',
                          'You will not sign in with this passkey any more. Remove it from your device too.',
                        ),
                        {
                          title: L(`Usunąć klucz ${p.name}?`, `Remove the passkey ${p.name}?`),
                          ok: L('Usuń', 'Remove'),
                          danger: true,
                        },
                      )
                    )
                      await act(() => api('/passkeys/' + encodeURIComponent(p.id), { method: 'DELETE' }))();
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {canPasskey() ? (
          <button
            className="btn quiet"
            onClick={act(async () => {
              const name = await ask(
                L('Jak nazwać ten klucz?', 'What to call this passkey?'),
                L('Mój komputer', 'My computer'),
                {
                  text: L(
                    'Na przykład nazwa urządzenia. Przyda się, gdy będziesz mieć kilka.',
                    'For example the name of the device. It helps when you have several.',
                  ),
                },
              );
              if (name && (await addPasskey(name.slice(0, 60)))) toast(L('Klucz dodany.', 'Passkey added.'));
            })}
          >
            <Plus size={17} />
            {L('Dodaj klucz dostępu', 'Add a passkey')}
          </button>
        ) : (
          <p className="hint">
            {L(
              'Ta przeglądarka albo ten adres nie obsługuje kluczy dostępu.',
              'This browser or this address does not support passkeys.',
            )}
          </p>
        )}
      </Part>
      <Part
        title={L('Drugi krok', 'Second step')}
        text={
          s.second
            ? L(
                `Włączony. Po haśle podajesz kod z aplikacji. Kodów zapasowych: ${s.codes}.`,
                `On. After the password you give a code from the app. Recovery codes left: ${s.codes}.`,
              )
            : L(
                'Po haśle podajesz jeszcze kod z aplikacji w telefonie. Cudze hasło wtedy nie wystarczy.',
                'After the password you also give a code from an app on your phone. A stolen password is then not enough.',
              )
        }
      >
        {s.second ? (
          <div className="acts">
            <button
              className="btn quiet"
              onClick={act(async () => {
                if (
                  await sure(L('Stare kody przestaną działać.', 'The old codes stop working.'), {
                    title: L('Zrobić nowe kody zapasowe?', 'Make new recovery codes?'),
                    ok: L('Zrób nowe', 'Make new ones'),
                  })
                )
                  setCodes((await api('/totp/codes', { method: 'POST' })).codes);
              })}
            >
              {L('Nowe kody zapasowe', 'New recovery codes')}
            </button>
            <button
              className="btn quiet"
              onClick={act(async () => {
                if (
                  await sure(
                    L('Do logowania wystarczy wtedy samo hasło.', 'The password alone is then enough to sign in.'),
                    {
                      title: L('Wyłączyć drugi krok?', 'Switch off the second step?'),
                      ok: L('Wyłącz', 'Switch off'),
                      danger: true,
                    },
                  )
                )
                  await api('/totp/off', { method: 'POST' });
              })}
            >
              {L('Wyłącz drugi krok', 'Switch off the second step')}
            </button>
          </div>
        ) : (
          <button
            className="btn quiet"
            onClick={act(async () => setStart(await api('/totp/start', { method: 'POST' })))}
          >
            <ShieldCheck size={17} />
            {L('Włącz drugi krok', 'Switch on the second step')}
          </button>
        )}
      </Part>
      {!!outs.length && (
        <Part
          title={'Google'}
          text={L(
            'Logowanie kontem, które już masz. Połączone konto otwiera tylko Twoje konto tutaj.',
            'Sign in with an account you already have. A connected account opens only your account here.',
          )}
        >
          <ul className="plain rows">
            {outs.map((p) => {
              const i = s.identities.find((x: any) => x.provider === p);
              return (
                <li key={p}>
                  <i className="ic">
                    <Link2 size={18} />
                  </i>
                  <span>
                    <b>{OUT[p]}</b>
                    <small>{i ? (i.email ?? L('połączone', 'connected')) : L('niepołączone', 'not connected')}</small>
                  </span>
                  {i ? (
                    <button
                      className="btn quiet"
                      onClick={act(async () => {
                        if (
                          await sure(
                            L(
                              `Nie zalogujesz się już przez ${OUT[p]}.`,
                              `You will not sign in with ${OUT[p]} any more.`,
                            ),
                            {
                              title: L(`Odłączyć ${OUT[p]}?`, `Disconnect ${OUT[p]}?`),
                              ok: L('Odłącz', 'Disconnect'),
                              danger: true,
                            },
                          )
                        )
                          await api('/identities/' + p, { method: 'DELETE' });
                      })}
                    >
                      {L('Odłącz', 'Disconnect')}
                    </button>
                  ) : (
                    <button
                      className="btn quiet"
                      onClick={act(async () => {
                        sessionStorage.setItem('kb-set', 'me');
                        await outside(p, 'link');
                      })}
                    >
                      {L('Połącz', 'Connect')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Part>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      {start && (
        <SecondOn
          start={start}
          close={(c) => {
            setStart(null);
            if (c) {
              setCodes(c);
              load();
            }
          }}
        />
      )}
      {codes && (
        <Codes
          codes={codes}
          close={() => {
            setCodes(null);
            load();
          }}
        />
      )}
    </>
  );
}
/** For administrators: who may register, and which ways of signing in the server offers. */
export function SignInTab() {
  const [s, setS] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api('/signin').then(setS);
  }, []);
  if (!s) return null;
  const set = async (b: object) => {
    setErr('');
    try {
      setS(await api('/signin', { body: b }));
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(s.address);
  const Out = ({ id, name, keys }: { id: 'google'; name: string; keys: string }) => {
    const o = s[id];
    return (
      <Part
        title={name}
        text={
          o.set
            ? undefined
            : L(
                `Wyłączone: na serwerze nie ma kluczy ${name}. Wpisz je w pliku .env (${keys}) i uruchom serwer ponownie. Opis krok po kroku jest w docs/ACCOUNTS.md.`,
                `Off: the server has no ${name} keys. Put them into the .env file (${keys}) and restart the server. The steps are in docs/ACCOUNTS.md.`,
              )
        }
      >
        {o.set && (
          <label className="switch">
            <input type="checkbox" checked={o.on} onChange={(e) => set({ [id]: e.target.checked })} />
            <span>
              {L(
                `Przycisk „Zaloguj się przez ${name}” na stronie logowania`,
                `The "Sign in with ${name}" button on the sign-in page`,
              )}
            </span>
          </label>
        )}
        <p>{L(`Adres powrotu do wpisania w ${name}:`, `Return address to enter at ${name}:`)}</p>
        <p className="inl wrap">
          <span className="sec mono">{o.back}</span>
          <button className="btn quiet" onClick={() => copyText(o.back)}>
            {L('Skopiuj', 'Copy')}
          </button>
        </p>
      </Part>
    );
  };
  return (
    <Page
      title={L('Logowanie', 'Signing in')}
      lead={L(
        'Kto może założyć konto i jakimi sposobami ludzie się logują. Dotyczy całego serwera.',
        'Who may create an account and which ways people sign in. This is for the whole server.',
      )}
    >
      <Part title={L('Rejestracja', 'Registration')}>
        <label className="switch">
          <input type="checkbox" checked={s.signup} onChange={(e) => set({ signup: e.target.checked })} />
          <span>
            {L(
              'Każdy może założyć konto na stronie rejestracji',
              'Anyone can create an account on the registration page',
            )}
            <small>
              {s.signup
                ? L(
                    'Strona rejestracji jest otwarta dla każdego, kto zna adres serwera.',
                    'The registration page is open to anyone who knows the address of the server.',
                  )
                : L(
                    'Konto zakłada się tylko z zaproszenia. Zaproszenia robisz w zakładce Osoby.',
                    'An account needs an invitation. You make invitations under People.',
                  )}
            </small>
          </span>
        </label>
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
      </Part>
      {s.hidden !== undefined && (
        <Part title={L('Strona logowania', 'Sign-in page')}>
          <label className="switch">
            <input type="checkbox" checked={s.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
            <span>
              {L('Ukryj logowanie przed gośćmi demo', 'Hide signing in from demo visitors')}
              <small>
                {s.hidden
                  ? L(
                      'Goście widzą tylko demo. Logujesz się pod tym adresem. Zapisz go w zakładkach i dawaj tylko osobom z kontem.',
                      'Visitors see only the demo. You sign in at this address. Bookmark it and give it only to people with an account.',
                    )
                  : L('Strona logowania jest widoczna dla każdego.', 'Everybody can see the sign-in page.')}
              </small>
            </span>
          </label>
          {s.door && (
            <p className="inl wrap">
              <span className="sec mono">{s.door}</span>
              <button className="btn quiet" onClick={() => copyText(s.door)}>
                {L('Skopiuj', 'Copy')}
              </button>
              <button
                className="btn quiet"
                onClick={async () => {
                  if (
                    await sure(
                      L(
                        'Stary adres przestanie działać. Nowy trzeba podać osobom z kontem.',
                        'The old address stops working. People with an account need the new one.',
                      ),
                      { title: L('Zmienić adres logowania?', 'Change the sign-in address?'), ok: L('Zmień', 'Change') },
                    )
                  )
                    set({ door: 'new' });
                }}
              >
                {L('Zmień adres', 'Change the address')}
              </button>
            </p>
          )}
        </Part>
      )}
      <Part
        title={L('Adres serwera', 'Address of the server')}
        text={L(
          'Klucze dostępu i logowanie przez Google są przypisane do tego adresu.',
          'Passkeys and signing in with Google are tied to this address.',
        )}
      >
        <p className="sec mono">{s.address}</p>
        {!s.fixed && !local && (
          <p className="tipbox">
            {L(
              'Serwer nie ma ustawionego BASE_URL. Wpisz tam adres, pod którym ludzie go otwierają. Bez tego klucze dostępu i Google nie będą działać poprawnie.',
              'The server has no BASE_URL. Put the address people open it with there. Without it passkeys and Google will not work properly.',
            )}
          </p>
        )}
        <p>
          {L(
            'Gdy adres się zmieni: klucze dostępu trzeba dodać od nowa, a w Google wpisać nowy adres powrotu. Hasła działają dalej. Przed zmianą sprawdź, czy każdy administrator ma hasło.',
            'When the address changes: passkeys have to be added again, and the new return address entered at Google. Passwords keep working. Before the change, check that every administrator has a password.',
          )}
        </p>
        {s.stale > 0 && (
          <p className="tipbox">
            {L(
              `Klucze dostępu zrobione pod innym adresem: ${s.stale}. Tutaj nie działają.`,
              `Passkeys made on another address: ${s.stale}. They do not work here.`,
            )}
          </p>
        )}
      </Part>
      <Out id="google" name="Google" keys="GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET" />
    </Page>
  );
}
