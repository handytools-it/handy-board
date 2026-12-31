// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import type { Who } from '../help/topics';
import { L } from '../i18n';
import { Dialog } from '../ui';

type Role = Who['role'];
const whoIs = (me: Me, role?: Role): Who => ({
  user: !!me.user,
  role,
  local: !!me.local,
  demo: !!me.user?.demo,
  trial: !!me.demo,
  owner: !!me.user?.owner,
  can: me.user?.can ?? [],
  try: !!me.try,
});
let body: typeof import('./HelpBody') | undefined;
/** The help for people who use the board: one component for the settings window, the home page and a board. The topics are a file of their own and come from the same server, only when somebody asks for them. */
export function Help({ me, role, title }: { me: Me; role?: Role; title?: boolean }) {
  const [B, set] = useState(() => body?.HelpBody);
  const [bad, setBad] = useState(false);
  const load = () => {
    setBad(false);
    import('./HelpBody')
      .then((m) => {
        body = m;
        set(() => m.HelpBody);
      })
      .catch(() => setBad(true));
  };
  useEffect(() => {
    if (!B) load();
  }, []);
  return B ? (
    <B who={whoIs(me, role)} title={title} />
  ) : bad ? (
    <p className="err" role="alert">
      {L(
        'Nie udało się wczytać pomocy. Odśwież stronę i spróbuj jeszcze raz.',
        'The help could not be loaded. Reload the page and try again.',
      )}
    </p>
  ) : null;
}
/** The same in a window, also for guests of a board. */
export function HelpDialog({ me: given, role, onClose }: { me?: Me; role?: Role; onClose: () => void }) {
  const [me, setMe] = useState<Me | undefined>(given);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!given)
      api<Me>('/me')
        .then(setMe)
        .catch((e) => setErr(e.message));
  }, []);
  return (
    <Dialog title={L('Pomoc', 'Help')} cls="hp-dlg" onClose={onClose}>
      {me ? (
        <Help me={me} role={role} />
      ) : (
        err && (
          <p className="err" role="alert">
            {err}
          </p>
        )
      )}
    </Dialog>
  );
}
