// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type ReactNode } from 'react';
import { AppWindow, Mail, MonitorSmartphone, Server } from 'lucide-react';
import { L, lang } from './i18n';
import { Dialog } from './ui';

/** Where a visitor of a demo can go from here. Both demos show the same list; each leaves out itself, and a way without an address is not shown. */
export interface Ways {
  /** the demo by e-mail */ mail?: string;
  /** the demo in the browser alone */ browser?: string;
  /** how to install the program on one's own server */ install?: string;
}
const Way = ({
  icon,
  title,
  text,
  href,
  go,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  href?: string;
  go?: string;
}) => (
  <li>
    {icon}
    <div>
      <b>{title}</b>
      <p>{text}</p>
      {href && (
        <a className="lk" href={href} target="_blank" rel="noopener noreferrer">
          {go}
        </a>
      )}
    </div>
  </li>
);
/** What the server of this demo says about it, kept here when the program starts (main.tsx). */
export const from: { ways?: Ways } = {};
export const anyWay = (w?: Ways) => !!(w && (w.mail || w.browser || w.install));
export function WayList({ ways: w, apps = true }: { ways: Ways; apps?: boolean }) {
  return (
    <ul className="onward">
      {w.mail && (
        <Way
          icon={<Mail size={20} />}
          title={L('Demo z e-mailem', 'The e-mail demo')}
          text={L(
            'Zaprosisz prawdziwe osoby linkiem i dodasz agenta AI. Wystarczy adres e-mail, bez hasła. Czas wizyty jest ograniczony.',
            'Invite real people with a link and add an AI agent. An e-mail address is enough, no password. The time of a visit is limited.',
          )}
          href={w.mail}
          go={L('Otwórz demo z e-mailem', 'Open the e-mail demo')}
        />
      )}
      {w.browser && (
        <Way
          icon={<AppWindow size={20} />}
          title={L('Demo w przeglądarce', 'The demo in the browser')}
          text={L(
            'Bez adresu e-mail, bez kolejki i bez limitu czasu. Pracujesz w nim bez innych osób i bez AI.',
            'No e-mail address, no queue and no time limit. You work there without other people and without AI.',
          )}
          href={w.browser + (w.browser.includes('?') ? '&' : '?') + 'lang=' + encodeURIComponent(lang)}
          go={L('Otwórz demo w przeglądarce', 'Open the demo in the browser')}
        />
      )}
      {w.install && (
        <Way
          icon={<Server size={20} />}
          title={L('Własny serwer', 'Your own server')}
          text={L(
            'Pełna wersja: konta, przestrzenie, goście i AI, bez limitu czasu. Tablice zostają u Ciebie. Program jest darmowy i ma otwarty kod.',
            'The full version: accounts, spaces, guests and AI, with no time limit. The boards stay with you. The program is free and open source.',
          )}
          href={w.install}
          go={L('Zobacz, jak zainstalować', 'See how to install it')}
        />
      )}
      {w.install && apps && (
        <Way
          icon={<MonitorSmartphone size={20} />}
          title={L('Program na Maca i Windows', 'The app for Mac and Windows')}
          text={L('Jeszcze nad nim pracujemy.', 'We are still working on it.')}
        />
      )}
    </ul>
  );
}
export const WaysDialog = ({ ways, onClose }: { ways: Ways; onClose: () => void }) => (
  <Dialog title={L('Co dalej po demo', 'What comes after the demo')} onClose={onClose}>
    <WayList ways={ways} />
  </Dialog>
);
