// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type ReactNode, useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { L } from '../i18n';
import { Dialog, Head, toast } from '../ui';

/** Where the original program lives. A changed version keeps this address and gives its own in SOURCE_URL; without one the page points to the source of exactly this version. */
const ORIGIN = 'https://github.com/handytools-it/handy-board';
type Operator = NonNullable<Me['operator']>;
/** What a visitor of the public demo has to know before they start. Keep it true: change it together with what the server stores (`api.ts`, `demo.ts`, `accounts.ts`, `auth.ts`, `boards.ts`, `preview.ts`). */
const notice = (
  o: Operator,
  days: number,
  m?: Me['demoMail'],
  previews = false,
): { h: string; p: string[]; li: string[] }[] => [
  ...(m
    ? [
        {
          h: L(`Adres e-mail`, `Your e-mail address`),
          p: [],
          li: [
            L(
              `Na podany adres serwer wysyła link do demo. Osoba z kolejki dostaje też wiadomość, że zwolniło się miejsce. Innych wiadomości demo nie wysyła.`,
              `The server sends the demo link to the address you give. A person in the queue also gets a note that a place is free. The demo sends no other messages.`,
            ),
            L(
              `Adres w czytelnej postaci zostaje tylko tak długo, jak trzeba na niego pisać: do kliknięcia linku (najwyżej 30 minut) albo do końca czekania w kolejce (najwyżej 24 godziny). Potem serwer go kasuje.`,
              `The readable address stays only while the server may still have to write to it: until you click the link (30 minutes at most) or until your wait in the queue ends (24 hours at most). Then the server deletes it.`,
            ),
            L(
              `Zostaje skrót adresu i daty wizyt. Skrót to kod wyliczony z adresu i tajnego klucza serwera. Adresu nie da się z niego odczytać, ale ten sam adres daje zawsze ten sam kod.`,
              `What stays is a fingerprint of the address and the dates of your visits. The fingerprint is a code computed from the address and a secret key of the server. The address cannot be read back from it, but the same address always gives the same code.`,
            ),
            L(
              `Skrót służy do liczenia limitu wizyt i do tego, żeby przy następnej wizycie otworzyć Twoje tablice. Serwer kasuje go najpóźniej ${Math.max(7, days)} dni po ostatniej wizycie.`,
              `The fingerprint is used to count the visit limit and to open your boards on your next visit. The server deletes it ${Math.max(7, days)} days after your last visit at the latest.`,
            ),
            L(
              `Różne zapisy tej samej skrzynki liczą się jako jeden adres: inna wielkość liter, w Gmailu, Outlooku, iCloud i Protonie także dopisek po znaku plus, a w Gmailu także kropki w nazwie.`,
              `Different spellings of one mailbox count as one address: other capital letters, with Gmail, Outlook, iCloud and Proton also a tag after a plus sign, and with Gmail also dots in the name.`,
            ),
            L(
              `Wiadomości wysyła serwer pocztowy, który wybrał prowadzący. Program nie zapisuje ich kopii.`,
              `The messages go out through a mail server chosen by the operator. The app keeps no copy of them.`,
            ),
          ],
        },
      ]
    : []),
  {
    h: L(`Co zapisuje serwer`, `What the server keeps`),
    p: [],
    li: [
      L(
        `Tablice, które zrobisz, i pliki, które wgrasz. Także komentarze, głosy, reakcje na karteczkach, podniesione ręce, historię zmian, listę imion na kole losowania i Twoją rozmowę z agentem AI.`,
        `The boards you make and the files you upload. Also comments, votes, reactions on notes, raised hands, the history of changes, the names on the picker wheel and your talk with an AI agent.`,
      ),
      L(
        `Odpowiedzi na pytania na tablicy. Serwer trzyma je przy Twoim koncie albo wejściu gościa tylko do pokazania wyniku. Potem zostaje sam wynik, bez informacji, kto co odpowiedział. Przy quizie zapisane jest też, które odpowiedzi są poprawne i kto ułożył pytanie.`,
        `Answers to questions on a board. The server keeps them with your account or guest visit only until the result is shown. After that only the result stays, with nothing about who answered what. For a quiz the server also keeps which answers are right and who made the question.`,
      ),
      m
        ? L(
            `Konto demo. Nie ma w nim adresu e-mail, jest tylko połączone z jego skrótem. Twoje imię jest tam tylko wtedy, gdy wpiszesz je w Ustawieniach.`,
            `A demo account. It holds no e-mail address and is only tied to the fingerprint. Your name is there only if you type it in Settings.`,
          )
        : L(
            `Konto demo. Nie ma w nim adresu e-mail. Twoje imię jest tam tylko wtedy, gdy wpiszesz je w Ustawieniach.`,
            `A demo account. It holds no e-mail address, and your name only if you type it in Settings.`,
          ),
      L(
        `Imię, które wpisze osoba zaproszona linkiem. Serwer pamięta je do 30 dni, a przy karteczkach i komentarzach tej osoby aż do usunięcia tablicy. Jeśli kogoś wyprosisz z tablicy, to imię zostaje na liście, aż zdejmiesz blokadę albo usuniesz tablicę. Imię osoby, która współprowadzi tablicę, zostaje, aż odbierzesz jej tę rolę albo usuniesz tablicę.`,
        `The name typed by a person you invite with a link. The server remembers it for up to 30 days, and next to that person's notes and comments until the board is deleted. If you remove somebody from a board, their name stays on the list until you unblock them or delete the board. The name of a co-host stays until you take that role away or delete the board.`,
      ),
    ],
  },
  {
    h: L(`Co zapisuje Twoja przeglądarka`, `What your browser keeps`),
    p: [],
    li: [
      L(
        `Niezbędny plik cookie, po którym serwer Cię rozpoznaje: jeden dla konta, najdłużej 60 dni, albo jeden dla każdej tablicy, na którą wchodzisz jako gość, najdłużej 30 dni. Bez niego program nie działa.`,
        `A necessary cookie by which the server knows you: one for an account, for 60 days at most, or one for each board you enter as a guest, for 30 days at most. The app does not work without it.`,
      ),
      L(
        `Czasem także plik cookie na kilka minut, który znika sam.`,
        `Sometimes also a cookie for a few minutes, which goes by itself.`,
      ),
      L(
        `Wybrany język, kolory, wpisane imię i kilka ustawień widoku.`,
        `The language and colours you chose, the name you typed and a few view settings.`,
      ),
      L(`Nie ma reklam, śledzenia ani statystyk odwiedzin.`, `There are no ads, no tracking and no visit statistics.`),
    ],
  },
  {
    h: L(`Adres IP`, `IP address`),
    p: [
      L(
        `Serwer widzi Twój adres IP, jak każda strona. Program trzyma go tylko w pamięci, żeby ograniczać nadużycia, i nie zapisuje go na dysku. Prowadzący może mieć zwykły dziennik połączeń serwera.`,
        `The server sees your IP address, as every website does. The app holds it only in memory, to limit abuse, and does not write it to disk. The operator may keep an ordinary web server log.`,
      ),
    ],
    li: [],
  },
  {
    h: L(`Jak długo`, `For how long`),
    p: [],
    li: [
      L(
        `Po ${days} dniach od pierwszej wizyty konto demo znika razem z tablicami i plikami. Sprzątanie działa co kilka godzin.`,
        `${days} days after your first visit the demo account is removed with its boards and files. The clean-up runs every few hours.`,
      ),
      L(
        `Kopie zapasowe robione skryptem dołączonym do programu pomijają konta demo i ich tablice.`,
        `Backups made with the script that comes with the program leave demo accounts and their boards out.`,
      ),
    ],
  },
  {
    h: L(`Kto to widzi`, `Who can see it`),
    p: [],
    li: [
      L(
        `Inne konta nie widzą Twoich tablic. Widzi je każdy, komu dasz link.`,
        `Other accounts cannot see your boards. Anyone you give a link to can.`,
      ),
      ...(m
        ? [
            L(
              `Między wizytami Twoje tablice są zamknięte, także dla zaproszonych osób.`,
              `Between your visits your boards are closed, also for the people you invited.`,
            ),
          ]
        : []),
      L(
        `Prowadzący ma techniczny dostęp do wszystkiego, co jest na serwerze. Serwer może stać u firmy hostingowej, którą wybrał.`,
        `The operator has technical access to everything on the server. The server may be rented from a hosting company of the operator's choice.`,
      ),
    ],
  },
  {
    h: L(`Kiedy dane trafiają dalej`, `When data goes elsewhere`),
    p: [],
    li: [
      L(
        `Film z YouTube ładuje się dopiero po kliknięciu. Wtedy Twoja przeglądarka łączy się z YouTube (Google). Jeśli wybierzesz odtwarzanie ze swoim kontem, YouTube wie, że to Ty.`,
        `A YouTube film loads only after you click it. Then your browser connects to YouTube (Google). If you choose to play it with your account, YouTube knows it is you.`,
      ),
      previews
        ? L(
            `Gdy wkleisz adres strony na tablicy demo, zostaje sam odnośnik: serwer nie otwiera tej strony. Na tablicy osoby ze zwykłym kontem serwer raz otwiera wklejoną stronę, żeby pobrać jej tytuł i obrazek.`,
            `When you paste a web address on a demo board, only the link stays: the server does not open that page. On a board of somebody with an ordinary account the server opens the pasted page once to get its title and picture.`,
          )
        : L(
            `Gdy wkleisz adres strony, w demo zostaje sam odnośnik. Serwer nie otwiera wklejonych stron.`,
            `When you paste a web address, the demo keeps only the link. The server does not open pasted pages.`,
          ),
      L(
        `AI działa tylko wtedy, gdy dodasz własny klucz albo podłączysz własnego agenta. Wtedy treść tablicy trafia do dostawcy, którego wybierzesz.`,
        `AI works only if you add your own key or connect your own agent. Then the content of the board goes to the provider you chose.`,
      ),
      L(
        `Kto ma konto, może podłączyć do swojej tablicy inny program. Wtedy jej treść i zmiany trafiają do tego programu.`,
        `Whoever has an account can connect another program to their board. Then its content and changes go to that program.`,
      ),
    ],
  },
  {
    h: L(`Zasady`, `Rules`),
    p: [],
    li: [
      ...(m ? [L(`Podaj własny adres e-mail, nie cudzy.`, `Give your own e-mail address, not somebody else's.`)] : []),
      L(
        `Nie wgrywaj treści niezgodnych z prawem, cudzych danych osobowych ani tajemnic.`,
        `Do not upload illegal content, other people's personal data or secrets.`,
      ),
      L(
        `Nie trzymaj tu niczego ważnego. To demo: wszystko zniknie.`,
        `Do not keep anything important here. This is a demo: everything will be removed.`,
      ),
      L(
        `Prowadzący może oglądać tablice w demo: żeby pomóc, sprawdzić, jak demo działa, albo wyjaśnić zgłoszenie. Kto jest wtedy na tablicy, widzi go na liście osób.`,
        `The operator may look at boards in the demo: to help, to check how the demo works, or to look into a report. Anybody on the board then sees them on the list of people.`,
      ),
      L(
        `Prowadzący może usunąć treść albo konto demo, gdy łamią prawo lub te zasady albo zagrażają działaniu serwera.`,
        `The operator may remove content or a demo account when they break the law or these rules, or put the server at risk.`,
      ),
    ],
  },
  {
    h: L(`Twoje prawa`, `Your rights`),
    p: [],
    li: [
      L(
        `Możesz poprosić o dostęp do swoich danych, kopię do przeniesienia, poprawienie, wcześniejsze usunięcie albo ograniczenie ich użycia. Możesz też wnieść sprzeciw albo zgłosić treść. Napisz: ${o.contact}.`,
        `You may ask to see your data, to get a copy to take elsewhere, to correct it, to delete it earlier or to limit its use. You may also object, or report content. Write to: ${o.contact}.`,
      ),
      L(
        `Podanie danych jest dobrowolne, ale bez nich demo się nie zacznie. Limity stosuje program, bez udziału człowieka.`,
        `Giving the data is up to you, but the demo does not start without it. The limits are applied by the program, without a person.`,
      ),
      ...(m
        ? [
            L(
              `Pisz z adresu, którego dotyczy prośba. Sam skrót nie mówi prowadzącemu, czyje to dane.`,
              `Write from the address your request is about. The fingerprint alone does not tell the operator whose data it is.`,
            ),
          ]
        : []),
      m
        ? L(
            `Adres e-mail i treść tablic są potrzebne, żeby demo działało (art. 6 ust. 1 lit. b RODO). Skrót adresu, daty wizyt i adres IP służą do pilnowania limitów i ochrony serwera (lit. f).`,
            `The e-mail address and the content of boards are needed to make the demo work (Article 6(1)(b) GDPR). The fingerprint, the dates of visits and the IP address serve to keep the limits and protect the server (point (f)).`,
          )
        : L(
            `Dane są potrzebne, żeby demo działało i żeby chronić serwer (art. 6 ust. 1 lit. b i f RODO).`,
            `The data is needed to make the demo work and to protect the server (Article 6(1)(b) and (f) GDPR).`,
          ),
      L(
        `Możesz złożyć skargę do organu ochrony danych. W Polsce to Prezes UODO.`,
        `You may complain to a data protection authority. In Poland this is the President of UODO.`,
      ),
    ],
  },
];
/** What an ordinary server keeps and where data goes: for everybody who uses it, also guests who come with a link. The demo has its own, fuller text above.
 *  Keep it true: change it together with the code. The numbers come from `cleanup` in boards.ts (bin, the state from before tidying), `snapshot` in rooms.ts (versions), journal.ts, door.ts and auth.ts (guests, cookies), talk.ts, and the outside addresses from preview.ts, assistant.ts, hooks.ts, mail.ts. tests/unit.test.ts holds the numbers against the code. */
const keeps = (previews: boolean): { h: string; li: string[] }[] => [
  {
    h: L(`Co zapisuje serwer`, `What the server keeps`),
    li: [
      L(
        `Tablice i pliki, które na nie trafiają. Także komentarze, głosy, reakcje na karteczkach, podniesione ręce, plan warsztatu, listę imion na kole losowania i listę zmian zrobionych przez agentów AI.`,
        `Boards and the files put on them. Also comments, votes, reactions on notes, raised hands, the workshop plan, the names on the picker wheel and the list of changes made by AI agents.`,
      ),
      L(
        `Odpowiedzi na pytania na tablicy. Serwer trzyma je przy Twoim koncie albo wejściu gościa tylko do pokazania wyniku. Potem zostaje sam wynik, bez informacji, kto co odpowiedział. Przy quizie zapisane jest też, które odpowiedzi są poprawne i kto ułożył pytanie.`,
        `Answers to questions on a board. The server keeps them with your account or guest visit only until the result is shown. After that only the result stays, with nothing about who answered what. For a quiz the server also keeps which answers are right and who made the question.`,
      ),
      L(
        `Wersje tablicy. Serwer zapisuje wersję sam po kwadransie pracy i na koniec spotkania (zostaje najwyżej 60 najnowszych) oraz wtedy, gdy ktoś zapisze ją ręcznie. Wersje znikają razem z tablicą.`,
        `Versions of a board. The server saves one by itself after a quarter of an hour of work and at the end of a meeting (at most the newest 60 stay), and when somebody saves one by hand. Versions go together with the board.`,
      ),
      L(
        `Usunięta tablica leży w koszu 30 dni. Potem serwer kasuje ją razem z plikami, wersjami i komentarzami. Sprzątanie działa co kilka godzin.`,
        `A deleted board stays in the bin for 30 days. Then the server deletes it with its files, versions and comments. The clean-up runs every few hours.`,
      ),
      L(
        `Po spotkaniu serwer porządkuje zapis tablicy. Stan sprzed porządków zostaje jeszcze do 14 dni, żeby karta przeglądarki, która była bez sieci, mogła donieść swoje zmiany. Może w nim być to, co w tym czasie usunięto z tablicy. Usunięty element może też dalej być w zapisanych wersjach, a wgrany plik zostaje na serwerze, aż tablica zostanie skasowana na dobre.`,
        `After a meeting the server tidies the record of a board. The state from before stays for up to 14 days, so that a browser tab that was offline can bring its changes. It may hold what was deleted from the board in that time. A deleted element may also remain in saved versions, and an uploaded file stays on the server until the board is deleted for good.`,
      ),
      L(
        `Przy każdym elemencie serwer pamięta, kiedy się ostatnio zmienił, co się w nim zmieniło i czyje imię albo który agent to zrobił. O usuniętym elemencie pamięta to bez jego treści, zwykle 30 dni. Starsze zapisy znikają przy następnej zmianie na tablicy. Dzięki temu podłączone programy nadążają za zmianami.`,
        `For every element the server remembers when it last changed, what changed in it and whose name or which agent did it. For a deleted element it remembers this without its content, usually for 30 days. Older records go at the next change on the board. This lets connected programs follow the changes.`,
      ),
      L(
        `Imię, które wpisze osoba zaproszona linkiem: do 30 dni. Dłużej zostaje przy tym, co ta osoba zrobiła na tablicy, na przykład przy karteczkach i komentarzach, aż tablica zniknie. Imię osoby wyproszonej z tablicy zostaje na liście, aż ktoś zdejmie blokadę albo usunie tablicę. Imię osoby, która współprowadzi tablicę, zostaje, aż straci tę rolę albo tablica zniknie.`,
        `The name typed by a person who comes with a link: for up to 30 days. It stays longer next to what the person made on the board, such as notes and comments, until the board is gone. The name of somebody removed from a board stays on the list until they are unblocked or the board is deleted. The name of a co-host stays until that role is taken away or the board is deleted.`,
      ),
      L(
        `Rozmowę z zaproszonym agentem AI: 300 ostatnich wiadomości jednej osoby na jednej tablicy. Rozmowy z asystentem, który działa na kluczu AI, serwer nie zapisuje.`,
        `The talk with an invited AI agent: the last 300 messages of one person on one board. The server does not save the talk with the assistant that works on an AI key.`,
      ),
      L(
        `Klucze AI i sekrety podłączonych programów, zaszyfrowane. Tokeny dostępu dla agentów jako skróty, z których nie da się ich odczytać.`,
        `AI keys and the secrets of connected programs, encrypted. Access tokens for agents as hashes that cannot be read back.`,
      ),
    ],
  },
  {
    h: L(`Co zapisuje Twoja przeglądarka`, `What your browser keeps`),
    li: [
      L(
        `Niezbędny plik cookie, po którym serwer Cię rozpoznaje: jeden dla konta, najdłużej 60 dni, albo jeden dla każdej tablicy, na którą wchodzisz jako gość, najdłużej 30 dni. Bez niego program nie działa.`,
        `A necessary cookie by which the server knows you: one for an account, for 60 days at most, or one for each board you enter as a guest, for 30 days at most. The app does not work without it.`,
      ),
      L(
        `Czasem także plik cookie na kilka minut, który znika sam.`,
        `Sometimes also a cookie for a few minutes, which goes by itself.`,
      ),
      L(
        `Wybrany język, kolory, wpisane imię i kilka ustawień widoku.`,
        `The language and colours you chose, the name you typed and a few view settings.`,
      ),
      L(`Nie ma reklam, śledzenia ani statystyk odwiedzin.`, `There are no ads, no tracking and no visit statistics.`),
    ],
  },
  {
    h: L(`Adres IP`, `IP address`),
    li: [
      L(
        `Serwer widzi Twój adres IP, jak każda strona. Program trzyma go tylko w pamięci, żeby ograniczać nadużycia, i nie zapisuje go na dysku. Prowadzący może mieć zwykły dziennik połączeń serwera.`,
        `The server sees your IP address, as every website does. The app holds it only in memory, to limit abuse, and does not write it to disk. The operator may keep an ordinary web server log.`,
      ),
    ],
  },
  {
    h: L(`Kto to widzi`, `Who can see it`),
    li: [
      L(
        `Tablicę widzą osoby, które zostały do niej dodane, i każdy, kto ma do niej link. Inne konta jej nie widzą.`,
        `A board is seen by the people who were added to it and by anyone who has a link to it. Other accounts cannot see it.`,
      ),
      L(
        `Prowadzący ma techniczny dostęp do wszystkiego, co jest na serwerze. Serwer może stać u firmy hostingowej, którą wybrał.`,
        `The operator has technical access to everything on the server. The server may be rented from a hosting company of the operator's choice.`,
      ),
    ],
  },
  {
    h: L(`Kiedy dane trafiają dalej`, `When data goes elsewhere`),
    li: [
      L(
        `Film z YouTube ładuje się dopiero po kliknięciu. Wtedy Twoja przeglądarka łączy się z YouTube (Google). Jeśli wybierzesz odtwarzanie ze swoim kontem, YouTube wie, że to Ty.`,
        `A YouTube film loads only after you click it. Then your browser connects to YouTube (Google). If you choose to play it with your account, YouTube knows it is you.`,
      ),
      previews
        ? L(
            `Gdy ktoś wklei na tablicę adres strony, serwer raz pobiera jej tytuł i obrazek, i zapisuje je przy tablicy. Obrazek może leżeć w innym serwisie. Te serwisy widzą wtedy adres serwera, nie Twój.`,
            `When somebody pastes a web address on a board, the server fetches its title and picture once, and keeps them with the board. The picture may come from another site. Those sites then see the address of the server, not yours.`,
          )
        : L(
            `Gdy ktoś wklei na tablicę adres strony, zostaje sam odnośnik. Ten serwer nie otwiera wklejonych stron.`,
            `When somebody pastes a web address on a board, only the link stays. This server does not open pasted pages.`,
          ),
      L(
        `AI działa tylko wtedy, gdy ktoś doda klucz albo podłączy własnego agenta. Wtedy treść tablicy trafia do dostawcy, którego ta osoba wybrała.`,
        `AI works only when somebody adds a key or connects their own agent. Then the content of the board goes to the provider that person chose.`,
      ),
      L(
        `Kto ma konto, może podłączyć do swojej tablicy inny program. Wtedy jej treść i zmiany trafiają do tego programu.`,
        `Whoever has an account can connect another program to their board. Then its content and changes go to that program.`,
      ),
      L(
        `Jeśli serwer wysyła e-mail, na przykład zaproszenie, wiadomość idzie przez serwer pocztowy, który wybrał prowadzący. Program nie zapisuje jej kopii.`,
        `If the server sends an e-mail, for example an invitation, it goes out through a mail server chosen by the operator. The app keeps no copy of it.`,
      ),
    ],
  },
];
/** An e-mail address or a web address becomes a link, anything else stays text. */
function Contact({ v }: { v: string }) {
  return /^https?:\/\//i.test(v) ? (
    <a href={v} target="_blank" rel="noopener noreferrer">
      {v}
    </a>
  ) : /^[^\s@]+@[^\s@]+$/.test(v) ? (
    <a href={'mailto:' + v}>{v}</a>
  ) : (
    <>{v}</>
  );
}
export function DemoNotice({ me }: { me: Me }) {
  const who = L('do osoby, od której masz link', 'the person who gave you the link');
  const o: Operator = me.operator ?? { name: '', contact: who };
  return (
    <div className="notice">
      {me.operator ? (
        <p>
          {L('To jest wersja próbna. Prowadzi ją: ', 'This is a try-out version. Run by: ')}
          <b>{o.name}</b>. {L('Kontakt: ', 'Contact: ')}
          <Contact v={o.contact} />.
        </p>
      ) : (
        <p>
          {L(
            'To jest wersja próbna. Prowadzący nie podał tu jeszcze swojego kontaktu. Pytania kieruj do osoby, od której masz link.',
            'This is a try-out version. The person who runs it has not given a contact here yet. Send questions to the person who gave you the link.',
          )}
        </p>
      )}
      {notice(o, me.demoDays ?? 7, me.demoMail, !!me.previews).map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {!!s.li.length && (
            <ul>
              {s.li.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {o.info && (
        <p>
          <a href={o.info} target="_blank" rel="noopener noreferrer">
            {L('Więcej od prowadzącego', 'More from the operator')}
          </a>
        </p>
      )}
    </div>
  );
}
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="lk" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);
const Sec = ({ h, children }: { h: string; children: ReactNode }) => (
  <section>
    <h2>{h}</h2>
    {children}
  </section>
);
/** Everything there is to say about the program and what this server keeps. The same in Settings, over a board and at the address /about, which letters and the sign-in page lead to. */
export function AboutBody({ me }: { me: Me }) {
  // an ordinary server, or an ordinary account on a server that also runs the demo. Somebody who is not signed in on a demo server reads the text of the demo
  const ordinary = !me.local && !__TRY__ && (!me.demo || (!!me.user && !me.user.demo));
  return (
    <div className="notice about">
      <Sec h={L('Wersja i licencja', 'Version and licence')}>
        <p>
          {L('Wersja ', 'Version ')}
          {me.version}
          {'. '}
          {L(
            '© 2026 Handy Tools i współautorzy. Wolne oprogramowanie: możesz go używać, zmieniać i przekazywać na licencji GNU AGPL w wersji 3 lub nowszej, z dodatkowym zezwoleniem Handy Board Own-Use Exception. Autorzy nie udzielają gwarancji.',
            '© 2026 Handy Tools and contributors. Free software: you may use it, change it and pass it on under the GNU AGPL, version 3 or later, with the additional Handy Board Own-Use Exception. The authors provide no warranty.',
          )}
        </p>
        <p>
          {L(
            'Zmieniasz program? Swoje zmiany możesz zachować dla siebie, gdy używasz tablicy do własnej pracy, także z zaproszonymi osobami. Gdy dajesz ją innym do ich osobnej pracy, udostępnij im kod.',
            'Changing the program? You may keep your changes to yourself when you use the board for your own work, also with guests. When you give it to others for work of their own, share the code with them.',
          )}
        </p>
        {/* The exception asks for this notice: which program this comes from, where its source is, and that there is no warranty. Leave it here in a changed version. */}
        <p>
          {(me.source || !me.soon) && (
            <>
              <Out href={me.source || `${ORIGIN}/tree/v${me.version}`}>
                {L('Kod źródłowy tej wersji', 'Source code of this version')}
              </Out>
              {' · '}
            </>
          )}
          {me.soon ? (
            L('Kod źródłowy nie jest jeszcze opublikowany.', 'The source code is not published yet.')
          ) : (
            <Out href={ORIGIN}>
              {L('Program pierwotny: Handy Board, kod źródłowy', 'Original program: Handy Board, source code')}
            </Out>
          )}
        </p>
        <div className="who">
          {[
            ['LICENSE', L('Licencja', 'Licence')],
            ['LICENSE-EXCEPTION', L('Dodatkowe zezwolenie z przykładami', 'Additional permission with examples')],
            ['TRADEMARKS', L('Nazwa i logo', 'Name and logo')],
          ].map(([f, n]) => (
            <Out key={f} href={`${__TRY__ ? '.' : ''}/${f}.txt`}>
              {n}
            </Out>
          ))}
          <Out href={(__TRY__ ? '.' : '') + '/THIRD-PARTY-NOTICES.txt'}>
            {L('Biblioteki i czcionki innych autorów', 'Libraries and fonts by other people')}
          </Out>
        </div>
      </Sec>
      {me.operator && !me.demo && (
        <Sec h={L('Kto prowadzi serwer', 'Who runs the server')}>
          <p>
            <b>{me.operator.name}</b>. {L('Kontakt: ', 'Contact: ')}
            <Contact v={me.operator.contact} />.
          </p>
        </Sec>
      )}
      {me.local && (
        <Sec h={L('Gdzie są Twoje dane', 'Where your data is')}>
          <p>
            {__TRY__
              ? L(
                  'Tablice i pliki są zapisane tylko w tej przeglądarce, na tym urządzeniu. Nic z nich nie jest nigdzie wysyłane. Znikną, gdy wyczyścisz dane przeglądarki.',
                  'The boards and files are kept only in this browser, on this device. Nothing of them is sent anywhere. They go away when you clear the browser data.',
                )
              : L('Tablice i pliki są tylko na tym komputerze.', 'The boards and files are only on this computer.')}
          </p>
          {!__TRY__ && (
            <>
              <p>
                {L(
                  'Gdy otworzysz tablice dla gości przez tunel, wszystko, co robią goście, przechodzi przez serwery firmy, która prowadzi tunel. W sieci lokalnej nic nie wychodzi poza Twoją sieć. Agent AI łączy się z tablicami tylko z tego komputera.',
                  'When you open the boards to guests through a tunnel, everything the guests do passes through the servers of the company that runs the tunnel. In the local network nothing leaves your network. An AI agent connects to the boards only from this computer.',
                )}
              </p>
              <p>
                {L(
                  'W folderze z tablicami program trzyma to samo, co trzymałby serwer: tablice i pliki, wersje tablic, kosz przez 30 dni i imiona gości. Przeglądarka gościa dostaje niezbędny plik cookie dla tablicy, na którą wchodzi, najdłużej na 30 dni.',
                  'In the folder with your boards the program keeps what a server would keep: boards and files, versions of boards, the bin for 30 days and the names of guests. The browser of a guest gets a necessary cookie for the board they enter, for 30 days at most.',
                )}
              </p>
              {me.previews && (
                <p>
                  {L(
                    'Gdy Ty albo gość z prawem edycji wklei na tablicę adres strony, ten komputer raz otwiera tę stronę, żeby pobrać jej tytuł i obrazek. Strona widzi wtedy adres internetowy tego komputera.',
                    'When you or a guest who may edit pastes a web address on a board, this computer opens that page once to get its title and picture. The page then sees the internet address of this computer.',
                  )}
                </p>
              )}
              <p>
                {L(
                  'Jeśli dodasz klucz AI, treść tablicy trafia do wybranego dostawcy, gdy używasz asystenta.',
                  'If you add an AI key, the content of a board goes to the provider you chose when you use the assistant.',
                )}
              </p>
              <p>
                {L(
                  'Program nie sprawdza, czy jest nowsza wersja, i nie wysyła nikomu danych o tym, jak go używasz.',
                  'The program does not check for a newer version and sends nobody any data about how you use it.',
                )}
              </p>
            </>
          )}
        </Sec>
      )}
      {ordinary && me.demo && (
        <p>
          {L(
            'Ten serwer ma zwykłe konta i demo. Najpierw to, co dotyczy tablic zwykłych kont, niżej to, co dotyczy demo.',
            'This server has ordinary accounts and a demo. First what holds for the boards of ordinary accounts, then what holds for the demo.',
          )}
        </p>
      )}
      {ordinary &&
        keeps(!!me.previews).map((s) => (
          <Sec key={s.h} h={s.h}>
            <ul>
              {s.li.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Sec>
        ))}
      {!me.local && (me.signin || (me.user && !me.user.demo)) && (
        <>
          <Sec h={L('Co serwer zapisuje o koncie', 'What the server keeps about an account')}>
            <p>
              {L(
                'Konto na tym serwerze to imię, adres e-mail i hasło zapisane jako skrót, z którego nie da się go odczytać. Serwer pamięta też, kiedy ostatnio było potwierdzenie, że to Ty. Jeśli włączysz drugi krok albo klucz dostępu, serwer zapisuje zaszyfrowany klucz aplikacji uwierzytelniającej, skróty kodów zapasowych oraz publiczną część klucza dostępu z jego nazwą i datą użycia. Przy logowaniu w kilku krokach przeglądarka dostaje na kilka minut dodatkowy plik cookie. Gdy administrator wysyła zaproszenie e-mailem, adres zostaje na serwerze do założenia konta, najdłużej około 7 dni. Tak samo nazwa, którą ktoś nada linkowi z zaproszeniem, na przykład imię.',
                'An account on this server is a name, an e-mail address and a password kept as a hash that cannot be read back. The server also remembers when you last confirmed that it is you. If you switch on the second step or a passkey, the server keeps the encrypted key of the authenticator app, hashes of the recovery codes, and the public half of the passkey with its name and the date it was used. When signing in takes several steps, the browser gets one more cookie for a few minutes. When an administrator sends an invitation by e-mail, the address stays on the server until the account is made, for about 7 days at most. So does the name somebody gives to an invitation link, for example a first name.',
              )}
            </p>
            {me.google && (
              <p>
                {L(
                  'Gdy logujesz się przez Google, Twoja przeglądarka łączy się z tą firmą i firma dowiaduje się, że korzystasz z tego serwera. Serwer dostaje od niej numer Twojego konta, adres e-mail i imię, i zapisuje je. Niczego więcej nie pobiera.',
                  'When you sign in with Google, your browser connects to that company, and the company learns that you use this server. The server gets the number of your account, your e-mail address and your name from it, and keeps them. It fetches nothing else.',
                )}
              </p>
            )}
          </Sec>
          <Sec h={L('Przestrzenie i role', 'Spaces and roles')}>
            <p>
              {L(
                'Każda osoba z kontem może założyć przestrzeń, czyli wspólne miejsce na tablice zespołu albo projektu. Serwer zapisuje wtedy, kto jest w której przestrzeni, od kiedy, kto dodał tę osobę i kto jest opiekunem, a przy tablicy przestrzeni, kto ją zrobił. Imiona osób z przestrzeni widzi każdy, kto w niej jest. Adresy e-mail widzą tylko opiekunowie i osoby, które pomagają prowadzić serwer. Te osoby widzą nazwy przestrzeni, osoby i liczbę tablic, ale nie same tablice. Właściciel serwera może wejść do każdej przestrzeni, żeby pomóc. Widać go wtedy na liście jej osób. Serwer zapisuje też, kto jest właścicielem serwera i kto ma na nim jaką rolę. Zaproszenie może od razu wskazywać przestrzenie dla nowego konta.',
                'Anybody with an account can make a space: a shared place for the boards of a team or a project. The server then keeps who is in which space, since when, who added them and who leads it, and for a board of a space, who made it. Everybody in a space sees the names of its people. Only its leads and people who help run the server see the e-mail addresses. Those helpers see the names of spaces, their people and how many boards they have, but not the boards. The owner of the server can step into any space to help, and is then on the list of its people. The server also keeps who owns it and who has which role on it. An invitation can name spaces for the new account.',
              )}
            </p>
          </Sec>
        </>
      )}
      {me.demo && <DemoNotice me={me} />}
      <Sec h={L('Metody warsztatowe innych autorów', 'Workshop methods by other people')}>
        <p>
          {L(
            'Szablony z grupy Liberating Structures korzystają z metod, które opisali Henri Lipmanowicz, Keith McCandless i Nancy White. Strona autorów: ',
            'The templates in the group Liberating Structures use methods described by Henri Lipmanowicz, Keith McCandless and Nancy White. The page of the authors: ',
          )}
          <Out href="https://www.liberatingstructures.com/">www.liberatingstructures.com</Out>
          {L('. Licencja: ', '. Licence: ')}
          <Out href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Out>
          {L(
            '. Układ tablic i słowa są nasze, autorzy metod ich nie sprawdzali.',
            '. The arrangement of the boards and the words are ours; the authors of the methods have not checked them.',
          )}
        </p>
      </Sec>
      {!__TRY__ && (
        <Sec h={L('Filmy z YouTube', 'YouTube films')}>
          <p>
            {L(
              'Filmy na tablicy odtwarza YouTube. Obowiązują wtedy ',
              'Films on a board are played by YouTube, under its ',
            )}
            <Out href="https://www.youtube.com/t/terms">{L('warunki YouTube', 'terms of service')}</Out>
            {L(' i ', ' and the ')}
            <Out href="https://policies.google.com/privacy">
              {L('zasady prywatności Google', 'Google privacy policy')}
            </Out>
            .
          </p>
        </Sec>
      )}
    </div>
  );
}
/** The address /about. */
export function About({ me }: { me: Me }) {
  return (
    <div className="gate">
      <main className="wide">
        <Head />
        <h1>{me.app}</h1>
        <AboutBody me={me} />
        <a className="btn quiet" href={__TRY__ ? '#/' : '/'}>
          {L('Strona główna', 'Home page')}
        </a>
      </main>
    </div>
  );
}
/** The same in a window over a board, also for guests. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<Me>('/me')
      .then(setMe)
      .catch((e) => {
        toast(e.message);
        onClose();
      });
  }, []);
  return (
    me && (
      <Dialog title={L('O programie', 'About')} onClose={onClose}>
        <AboutBody me={me} />
      </Dialog>
    )
  );
}
/** Said where the cookie comes from: before somebody signs in, joins a board or asks for the demo. Only necessary cookies are used, so this informs and does not ask. A new kind of cookie that is not necessary would need a question first. */
export const CookieNote = () => (
  <p className="hint">
    {L(
      'Używamy tylko niezbędnych plików cookie, żeby Cię rozpoznać. Bez reklam i śledzenia.',
      'We use only necessary cookies, to know that it is you. No ads and no tracking.',
    )}{' '}
    <a href="/about" target="_blank" rel="noopener noreferrer">
      {L('Co zapisujemy', 'What we keep')}
    </a>
  </p>
);
export const AboutLink = () => (
  <a className="lk" href="/about" target="_blank" rel="noopener noreferrer">
    {L('O programie', 'About')}
  </a>
);
