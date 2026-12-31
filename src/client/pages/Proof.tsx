// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { api, setProver } from '../api';
import { L } from '../i18n';
import { Dialog, useForm } from '../ui';
import { canPasskey, outside, sign } from '../passkey';

export const OUT: Record<string, string> = { google: 'Google' };
/** Before a change to what guards an account the server wants a fresh proof of identity. This window asks for it, and the change then goes on by itself. */
export function Proofs() {
  const [q, setQ] = useState<{ done: (ok: boolean) => void } | null>(null);
  useEffect(() => {
    setProver(() => new Promise<boolean>((done) => setQ({ done })));
  }, []);
  return q ? (
    <ProofBox
      close={(ok) => {
        setQ(null);
        q.done(ok);
      }}
    />
  ) : null;
}
function ProofBox({ close }: { close: (ok: boolean) => void }) {
  const [s, setS] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    api('/security')
      .then(setS)
      .catch(() => close(false));
  }, []);
  const f = useForm(async () => {
    await api('/confirm', { body: { password: pw || undefined, code: code || undefined } });
    close(true);
  });
  const k = useForm(async () => {
    const r = await sign('/confirm/options');
    if (!r) return;
    await api('/confirm', { body: { passkey: r } });
    close(true);
  });
  const o = useForm(async () => {});
  if (!s) return null;
  const key = canPasskey() && s.passkeys.some((p: any) => p.here),
    typed = s.password || s.second,
    out: string[] = typed ? [] : s.identities.map((i: any) => i.provider).filter((p: string) => s[p]);
  const err = f.err || k.err || o.err;
  return (
    <Dialog title={L('Potwierdź, że to Ty', 'Confirm that it is you')} onClose={() => close(false)}>
      <form className="form proof" onSubmit={f.submit}>
        <p>
          {L(
            'Ta zmiana dotyczy bezpieczeństwa. Dlatego pytamy jeszcze raz.',
            'This change is about safety. That is why we ask once more.',
          )}
        </p>
        {s.password && (
          <label>
            {L('Hasło', 'Password')}
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={pw}
              onChange={(e) => setPw(e.target.value)}
            />
          </label>
        )}
        {s.second && (
          <label>
            {L('Kod z aplikacji albo kod zapasowy', 'Code from the app, or a recovery code')}
            <input
              autoComplete="one-time-code"
              autoFocus={!s.password}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        {!typed && !key && !out.length && (
          <p>
            {L(
              'Wyloguj się i zaloguj jeszcze raz. Potem wróć tutaj w ciągu dziesięciu minut.',
              'Sign out and sign in again. Then come back here within ten minutes.',
            )}
          </p>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <footer>
          <button type="button" className="btn quiet" onClick={() => close(false)}>
            {L('Anuluj', 'Cancel')}
          </button>
          {out.map((p) => (
            <button
              key={p}
              type="button"
              className="btn quiet"
              onClick={() => {
                sessionStorage.setItem('kb-set', 'me');
                o.setErr('');
                outside(p as 'google', 'proof').catch((e) => o.setErr((e as Error).message));
              }}
            >
              {L(`Potwierdź przez ${OUT[p]}`, `Confirm with ${OUT[p]}`)}
            </button>
          ))}
          {key && (
            <button
              type="button"
              className={'btn' + (typed ? ' quiet' : '')}
              disabled={k.busy}
              onClick={() => k.submit()}
            >
              <Fingerprint size={17} />
              {L('Użyj klucza dostępu', 'Use a passkey')}
            </button>
          )}
          {typed && (
            <button className="btn" disabled={f.busy || (s.password && !pw) || (s.second && !code)}>
              {L('Potwierdź', 'Confirm')}
            </button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}
