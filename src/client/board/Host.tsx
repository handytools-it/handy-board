// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, FolderOpen, QrCode, RotateCcw, TriangleAlert } from 'lucide-react';
import type { Engine } from './engine';
import { api } from '../api';
import { L, lang } from '../i18n';
import { guestBase, host, hostMode, showFolder, useHosting, type Hosting } from '../local';
import { qr, qrPath } from '../qr';
import { copyText, Dialog, sure, toast, useForm } from '../ui';
import { Select } from '../Pick';
import { LinkPass } from './Workshop';

/** Where Cloudflare publishes its tunnel program. Read on 30 December 2026. */
export const CLOUDFLARED =
  'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/';
const call = async (f: () => Promise<unknown>) => {
  try {
    await f();
  } catch (e) {
    toast((e as Error).message);
  }
};
/** The question before anything leaves this computer. The owner has to know that another company carries the traffic. */
const askTunnel = (n: string, after?: string | null) =>
  sure(
    L(
      `Tablica dostanie publiczny adres w usłudze ${n}. Cały ruch między gośćmi a tym komputerem przejdzie przez serwery tej firmy, na jej warunkach. Firma technicznie może go odczytać. Każdy, kto ma link do tablicy, wejdzie z internetu, dopóki tunel działa i ten program jest włączony.`,
      `The board gets a public address at ${n}. All traffic between your guests and this computer passes through that company's servers, under its terms. The company is technically able to read it. Anyone with a board link can come in from the internet while the tunnel is on and this program is running.`,
    ) +
      (after
        ? ' ' +
          L(
            `Po kilku lub kilkunastu minutach ruch przejmie tunel firmy ${after}, który nie ma limitu czasu.`,
            `After some minutes a tunnel run by ${after}, which has no time limit, takes over.`,
          )
        : ''),
    { title: L('Włączyć tunel?', 'Switch the tunnel on?'), ok: L('Włącz tunel', 'Switch on') },
  );
/** Which company takes over from a tunnel that closes by itself. */
const later = (h: Hosting, n: string) => (n === 'Pinggy' && h.tools.includes('Cloudflare') ? 'Cloudflare' : null);
/** Chooses who can reach this computer. Guests who are on a board are told about first. */
export async function setMode(h: Hosting, to: 'me' | 'lan' | 'net') {
  const now = hostMode(h);
  if (to === now && !(to === 'net' && h.tunnelState === 'broken')) return;
  if (
    to === 'me' &&
    h.guests > 0 &&
    !(await sure(
      L(
        'Goście stracą połączenie z tablicą. Wszystko, co zrobili, jest już zapisane na Twoim komputerze.',
        'Your guests lose their connection to the board. Everything they did is already saved on your computer.',
      ),
      {
        title: L('Zamknąć tablice dla gości?', 'Close the boards to guests?'),
        ok: L('Zamknij dla gości', 'Close to guests'),
        danger: true,
      },
    ))
  )
    return;
  if (to === 'net' && !h.own && h.next && !(await askTunnel(h.next, later(h, h.next)))) return; // with no tunnel program there is nothing to ask about yet: the window says what to install
  await call(async () => {
    if (to !== 'net' && h.tunnelOn) await host('tunnel', { on: false });
    if (to !== 'lan' && h.lanOn) await host('lan', { on: false });
    if (to === 'lan') await host('lan', { on: true });
    if (to === 'net') await host('tunnel', { on: true });
  });
}
/** Another company for the tunnel. The old address goes, so guests who are inside need the new link. */
async function useTool(h: Hosting, name: string) {
  if (
    h.guests > 0 &&
    !(await sure(
      L(
        'Goście stracą połączenie i będą potrzebować nowego linku.',
        'Your guests lose their connection and will need the new link.',
      ),
      { title: L('Zmienić tunel?', 'Change the tunnel?'), ok: L('Zmień', 'Change'), danger: true },
    ))
  )
    return;
  if (await askTunnel(name, later(h, name)))
    await call(async () => {
      if (h.lanOn) await host('lan', { on: false });
      await host('tunnel', { on: true, tool: name });
    });
}
const ABOUT = (n: string) =>
  n === 'Pinggy'
    ? L(
        'Bez konta i bez instalowania, gotowy po kilku sekundach. Zamyka się po 60 minutach. Goście najpierw widzą ostrzeżenie Pinggy, a w adresie jest numer IP Twojej sieci. Dobry na krótkie spotkanie.',
        'No account, nothing to install, ready in seconds. It closes after 60 minutes. Guests first see a warning from Pinggy, and the address contains the IP number of your network. Good for a short meeting.',
      )
    : n === 'ngrok'
      ? L(
          'Wymaga konta ngrok, połączonego z programem ngrok na tym komputerze. Goście najpierw widzą ostrzeżenie ngrok.',
          'Needs an ngrok account, connected to the ngrok program on this computer. Guests first see a warning from ngrok.',
        )
      : L(
          'Bez konta i bez limitu czasu. Nowy adres zwykle działa po minucie, czasem dopiero po kilkunastu.',
          'No account and no time limit. A new address usually works after a minute, sometimes only after a quarter of an hour.',
        );
/** How many people this way is good for, as measured: docs/DESKTOP-GUIDE.md, "How many people". Only a hint, nobody is stopped. */
const fits = (h: Hosting) => {
  const by = hostMode(h) === 'lan' ? '' : h.own ? 'own' : (h.tunnelBy ?? 'Cloudflare');
  if (by === 'ngrok') return L('Tego tunelu nie sprawdziliśmy z grupą.', 'We have not tried this tunnel with a group.');
  const n = by === 'Pinggy' ? 20 : 40;
  return L(
    `Działa dobrze do ${n} osób naraz. Przy większej grupie, wielu dużych zdjęciach albo wolnym internecie może być niestabilnie.`,
    `Works well with up to ${n} people at once. With a larger group, many large photos or slow internet it may be unstable.`,
  );
};
/** In plain words: is the way in open, on its way, or broken, and why. */
export function hostState(h: Hosting): { tone: 'ok' | 'wait' | 'bad' | 'off'; text: string } {
  const m = hostMode(h);
  if (m === 'me')
    return {
      tone: 'off',
      text: L('Nikt poza Tobą nie otworzy teraz tablic.', 'Nobody but you can open the boards now.'),
    };
  if (m === 'lan')
    return { tone: 'ok', text: L('Otwarte dla osób w tej samej sieci.', 'Open to people on the same network.') };
  const e = h.tunnelError,
    offline = L(
      'Brak odpowiedzi. Sprawdź, czy ten komputer ma internet.',
      'No answer. Check that this computer is online.',
    );
  if (h.tunnelState === 'ready')
    return {
      tone: 'ok',
      text:
        h.tunnelBy === 'own'
          ? L('Gotowe. Twój adres prowadzi do tego programu.', 'Ready. Your address leads to this program.')
          : L('Gotowe. Adres działa i goście mogą wchodzić.', 'Ready. The address works and guests can come in.'),
    };
  if (h.tunnelState === 'starting')
    return {
      tone: 'wait',
      text:
        e === 'offline'
          ? offline + ' ' + L('Próbuję dalej.', 'Still trying.')
          : h.tunnelBy === 'own' && h.domain && e === 'late'
            ? L(
                'Tunel działa, a Cloudflare przygotowuje jeszcze certyfikat adresu. Za pierwszym razem trwa to kilka minut.',
                'The tunnel works, and Cloudflare is still preparing the certificate for the address. The first time this takes a few minutes.',
              )
            : h.tunnelBy === 'own'
              ? L(
                  'Sprawdzam, czy Twój adres prowadzi do tego programu.',
                  'Checking that your address leads to this program.',
                )
              : e === 'late'
                ? L(
                    'Tunel działa, ale jego nowy adres nie jest jeszcze widoczny w internecie. Czasem trwa to kilkanaście minut. Nie wyłączaj tunelu: link pokaże się tutaj sam.',
                    'The tunnel works, but its new address is not visible on the internet yet. This can take a quarter of an hour. Leave the tunnel on: the link will show up here by itself.',
                  )
                : L(
                    'Otwieram tunel i sprawdzam, czy adres działa. Zwykle trwa to około minuty, czasem kilkanaście.',
                    'Opening the tunnel and checking that the address works. It usually takes about a minute, sometimes a quarter of an hour.',
                  ),
    };
  if (h.tunnelState === 'reconnecting')
    return {
      tone: 'wait',
      text:
        L(
          'Połączenie z tunelem zostało przerwane. Łączę ponownie. Goście wrócą na tablicę sami.',
          'The connection to the tunnel was lost. Reconnecting. Guests come back to the board by themselves.',
        ) + (e === 'offline' ? ' ' + offline : ''),
    };
  return {
    tone: 'bad',
    text:
      e === 'no_tool'
        ? L('Na tym komputerze nie ma jeszcze programu do tunelu.', 'This computer has no tunnel program yet.')
        : e === 'offline'
          ? L(
              'Tunel nie działa: ten komputer nie ma połączenia z internetem albo sieć blokuje tunel.',
              'The tunnel is not working: this computer is offline, or the network blocks the tunnel.',
            )
          : e === 'busy'
            ? L(
                'Tunel nie działa: usługa odmówiła, bo dostała za dużo próśb. Spróbuj za kilka minut.',
                'The tunnel is not working: the service refused because it got too many requests. Try again in a few minutes.',
              )
            : e === 'own'
              ? L(
                  'Twój adres nie prowadzi do tego programu. Sprawdź, czy Twój tunel działa i kieruje na ten komputer.',
                  'Your address does not lead to this program. Check that your tunnel is running and points to this computer.',
                )
              : e === 'unseen'
                ? L(
                    'Program do tunelu działa, ale adres dla gości nie odpowiada. Spróbuj ponownie. Jeśli to się powtarza, zaktualizuj program do tunelu albo zaproś gości w tej samej sieci.',
                    'The tunnel program is running, but the address for guests does not answer. Try again. If it keeps happening, update the tunnel program or invite guests on the same network.',
                  )
                : e === 'hidden'
                  ? L(
                      'Twój tunel ukrywa, że goście przychodzą z zewnątrz, więc program nie odróżni ich od Ciebie. Nie zapraszaj tak gości. Ustaw w tunelu, żeby przekazywał nazwę adresu (Host) albo nagłówek X-Forwarded-For.',
                      'Your tunnel hides that guests come from outside, so the program cannot tell them from you. Do not invite guests this way. Set the tunnel to pass on the name of the address (Host) or the X-Forwarded-For header.',
                    )
                  : e === 'timeout'
                    ? L(
                        'Tunel nie odpowiedział. Sieć może go blokować.',
                        'The tunnel did not answer. The network may block it.',
                      )
                    : L(
                        'Tunel nie wystartował. Sieć może go blokować.',
                        'The tunnel did not start. The network may block it.',
                      ),
  };
}
export const Dot = ({ tone }: { tone: string }) =>
  tone === 'wait' ? (
    <i className="spin" aria-hidden="true" />
  ) : tone === 'bad' ? (
    <TriangleAlert size={17} aria-hidden="true" />
  ) : (
    <i className={'hdot t-' + tone} aria-hidden="true" />
  );

/** On the Share button: a dot while guests can come in. It also speaks up when the way in breaks or the address changes, because the owner then looks at the board and not at this window. */
export function HostBadge() {
  const h = useHosting(),
    tone = h ? hostState(h).tone : 'off',
    was = useRef(tone),
    moved = !!h && (h.lanNew || h.tunnelNew);
  useEffect(() => {
    const old = was.current;
    was.current = tone;
    if (!h || old === tone || hostMode(h) === 'me') return;
    if (tone === 'bad' || (tone === 'wait' && old === 'ok')) toast(hostState(h).text);
    else if (tone === 'ok' && old !== 'off')
      toast(L('Tablice są otwarte dla gości.', 'The boards are open to guests.'));
  }, [tone]);
  useEffect(() => {
    if (moved)
      toast(
        L(
          'Adres dla gości się zmienił. Nowy link jest w „Udostępnij”.',
          'The address for guests has changed. The new link is in "Share".',
        ),
      );
  }, [moved]);
  return h && hostMode(h) !== 'me' ? (
    <i className={'hdot t-' + tone} role="img" aria-label={hostState(h).text} />
  ) : null;
}
/** The code for phones, drawn from the address. Black on white in every look of the app, because cameras need it so. */
function Code({ text }: { text: string }) {
  const m = useMemo(() => qr(text), [text]);
  return m ? (
    <svg
      className="qr big"
      role="img"
      aria-label={L('Kod QR z linkiem do tablicy', 'QR code with the link to the board')}
      viewBox={`0 0 ${m.length + 8} ${m.length + 8}`}
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={qrPath(m)} fill="#000" />
    </svg>
  ) : (
    <p className="hint">
      {L('Ten link jest za długi na kod. Skopiuj go.', 'This link is too long for a code. Copy it instead.')}
    </p>
  );
}

/** What is missing for a tunnel, and how to get it. Nothing is downloaded by the app itself. */
function NoTool({ h }: { h: Hosting }) {
  const page = (
      <a className="btn quiet" href={CLOUDFLARED} target="_blank" rel="noreferrer">
        {L('Strona Cloudflare', 'The Cloudflare page')}
      </a>
    ),
    folder = (
      <button type="button" className="btn quiet" onClick={() => call(showFolder)}>
        <FolderOpen size={16} />
        {L('Pokaż folder z tablicami', 'Show the folder with boards')}
      </button>
    );
  const quick = h.services.includes('Pinggy') && !h.tools.length;
  return (
    <div className="note need">
      {quick && (
        <>
          <p>
            <b>{L('Od razu, bez instalowania:', 'At once, with nothing to install:')}</b> {ABOUT('Pinggy')}
          </p>
          <div className="row">
            <button type="button" className="btn" onClick={() => useTool(h, 'Pinggy')}>
              {L('Użyj Pinggy', 'Use Pinggy')}
            </button>
          </div>
        </>
      )}
      <p>
        {quick && (
          <b>{L('Bez limitu czasu i bez ostrzeżenia dla gości:', 'With no time limit and no warning for guests:')} </b>
        )}
        {L(
          'Potrzebny jest mały, darmowy program firmy Cloudflare: cloudflared. Handy Board nie pobiera go sam. Najlepszy na warsztat, sprawdziliśmy go z 40 osobami.',
          'It takes a small free program made by Cloudflare: cloudflared. Handy Board does not download it by itself. Best for a workshop: we tried it with 40 people.',
        )}
      </p>
      {h.system === 'darwin' ? (
        <ul>
          <li>
            {L(
              'Otwórz Terminal i wklej to polecenie (wymaga Homebrew):',
              'Open Terminal and paste this command (it needs Homebrew):',
            )}
            <Snip s="brew install cloudflared" />
          </li>
          <li>
            {L(
              'Bez Homebrew: pobierz plik dla Maca ze strony Cloudflare, rozpakuj go i przenieś plik cloudflared do folderu z tablicami.',
              'Without Homebrew: download the file for Mac from the Cloudflare page, unpack it and move the file cloudflared into the folder with your boards.',
            )}
          </li>
        </ul>
      ) : h.system === 'win32' ? (
        <ol>
          <li>
            {L(
              'Pobierz plik cloudflared-windows-amd64.exe ze strony Cloudflare.',
              'Download the file cloudflared-windows-amd64.exe from the Cloudflare page.',
            )}
          </li>
          <li>{L('Zmień jego nazwę na cloudflared.exe.', 'Rename it to cloudflared.exe.')}</li>
          <li>{L('Przenieś go do folderu z tablicami.', 'Move it into the folder with your boards.')}</li>
        </ol>
      ) : (
        <p>
          {L(
            'Zainstaluj cloudflared tak, jak opisuje strona Cloudflare.',
            'Install cloudflared the way the Cloudflare page describes.',
          )}
        </p>
      )}
      <div className="row">
        {page}
        {folder}
      </div>
      {h.tools.length ? (
        <p className="ok" role="status">
          {L('Program do tunelu już jest.', 'The tunnel program is here now.')}{' '}
          <button type="button" className="btn" onClick={() => setMode(h, 'net')}>
            {L('Włącz tunel', 'Switch on')}
          </button>
        </p>
      ) : (
        <p className="waits" role="status">
          <i className="spin" />
          {L(
            'Czekam na cloudflared. To okno samo zauważy, że już jest.',
            'Waiting for cloudflared. This window notices by itself when it is there.',
          )}
        </p>
      )}
    </div>
  );
}
/** A line to copy: a command, an address, a piece of a settings file. */
export const Snip = ({ s }: { s: string }) => (
  <div className="code">
    <code>{s}</code>
    <button type="button" className="ib" onClick={() => copyText(s)} aria-label={L('Kopiuj', 'Copy')}>
      <Copy size={16} />
    </button>
  </div>
);

/** Why a permanent address did not come about, in plain words. */
const JOIN_ERR = (e: string | null) =>
  e === 'consent'
    ? L(
        'Nie było zgody na stronie Cloudflare. Spróbuj jeszcze raz.',
        'There was no consent on the Cloudflare page. Try again.',
      )
    : e === 'other_domain'
      ? L(
          'Na stronie Cloudflare wybrano inną domenę niż w adresie. Spróbuj jeszcze raz i wybierz tę samą. W ustawieniach DNS tamtej domeny mógł zostać zbędny wpis: możesz go usunąć.',
          'A different domain than the one in the address was picked on the Cloudflare page. Try again and pick the same one. An unneeded record may be left in the DNS settings of that domain: you can delete it.',
        )
      : e === 'offline'
        ? L(
            'Brak odpowiedzi od Cloudflare. Sprawdź, czy ten komputer ma internet.',
            'No answer from Cloudflare. Check that this computer is online.',
          )
        : e === 'late'
          ? L(
              'Pytanie czekało za długo, więc zgoda została usunięta z tego komputera. Zacznij jeszcze raz.',
              'The question waited too long, so the consent was deleted from this computer. Start again.',
            )
          : L(
              'Cloudflare odmówił utworzenia adresu. Spróbuj jeszcze raz za chwilę.',
              'Cloudflare refused to make the address. Try again in a moment.',
            );
/** A permanent address in the owner's own domain: type it, agree once on Cloudflare's page, and the app does the rest and starts the tunnel by itself from then on. */
function OwnDomain({ h }: { h: Hosting }) {
  const j = h.joining,
    [v, setV] = useState(j?.host ?? ''),
    [bad, setBad] = useState(false),
    go = (body: object) => call(() => host('domain', body));
  if (h.domain)
    return (
      <>
        <p className="ok">
          {L(
            `Połączono: ${h.domain}. Tunel włącza się sam, gdy wybierzesz „Każda osoba z linkiem”.`,
            `Connected: ${h.domain}. The tunnel starts by itself when you choose "Anyone with the link".`,
          )}
        </p>
        <div className="row">
          <button
            type="button"
            className="btn quiet"
            onClick={async () => {
              if (
                await sure(
                  L(
                    'Ten komputer zapomni adres. Linki z nim przestaną działać. Tunel i adres możesz potem usunąć na swoim koncie Cloudflare.',
                    'This computer forgets the address. Links with it stop working. You can then delete the tunnel and the address in your Cloudflare account.',
                  ),
                  {
                    title: L('Odłączyć adres?', 'Disconnect the address?'),
                    ok: L('Odłącz', 'Disconnect'),
                    danger: true,
                  },
                )
              )
                await go({ do: 'forget' });
            }}
          >
            {L('Odłącz adres', 'Disconnect the address')}
          </button>
        </div>
      </>
    );
  const stop = (
    <button type="button" className="btn quiet" onClick={() => go({ do: 'cancel' })}>
      {L('Anuluj', 'Cancel')}
    </button>
  );
  if (j?.step === 'asking')
    return (
      <>
        <p className="waits" role="status">
          <i className="spin" />
          {L(
            `Czekam na zgodę. W przeglądarce otworzyła się strona Cloudflare: kliknij w tabeli nazwę swojej domeny. Dopiero wtedy pojawi się przycisk „Authorize”. Naciśnij go.`,
            `Waiting for your consent. A Cloudflare page has opened in the browser: click the name of your domain in the table there. Only then the "Authorize" button appears. Press it.`,
          )}
        </p>
        <div className="row">
          {j.url && (
            <a className="btn quiet" href={j.url} target="_blank" rel="noreferrer">
              {L('Otwórz stronę jeszcze raz', 'Open the page again')}
            </a>
          )}
          {stop}
        </div>
      </>
    );
  if (j?.step === 'making')
    return (
      <p className="waits" role="status">
        <i className="spin" />
        {L(`Tworzę adres ${j.host}.`, `Making the address ${j.host}.`)}
      </p>
    );
  if (j?.step === 'taken')
    return (
      <>
        <p role="alert">
          {L(
            `Adres ${j.host} już prowadzi gdzie indziej. Jeśli działa pod nim strona albo inny program, wybierz inną nazwę. Jeśli to Twoja wcześniejsza tablica, możesz go przejąć.`,
            `The address ${j.host} already leads somewhere else. If a website or another program works there, choose another name. If it was your earlier board, you can take it over.`,
          )}
        </p>
        <div className="row">
          <button
            type="button"
            className="btn quiet"
            onClick={async () => {
              if (
                await sure(
                  L(
                    `${j.host} przestanie prowadzić tam, gdzie teraz, i będzie prowadzić do tego programu.`,
                    `${j.host} stops leading where it leads now, and leads to this program.`,
                  ),
                  {
                    title: L('Przejąć adres?', 'Take the address over?'),
                    ok: L('Przejmij', 'Take over'),
                    danger: true,
                  },
                )
              )
                await go({ do: 'replace' });
            }}
          >
            {L('Przejmij adres', 'Take the address over')}
          </button>
          <button type="button" className="btn quiet" onClick={() => go({ do: 'cancel' })}>
            {L('Wybiorę inną nazwę', 'Choose another name')}
          </button>
        </div>
      </>
    );
  return (
    <>
      <p>
        {L(
          'Link jest wtedy zawsze ten sam i bez limitu czasu. Potrzebna jest domena na Twoim koncie Cloudflare. Wpisz adres, potwierdź raz na stronie Cloudflare, a program zrobi resztę.',
          'The link is then always the same, with no time limit. You need a domain in your own Cloudflare account. Type the address, confirm once on the Cloudflare page, and the program does the rest.',
        )}
      </p>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          setBad(false);
          if (
            !/^[^\s/]+\.[^\s/]+$/.test(
              v
                .trim()
                .replace(/^https?:\/\//, '')
                .replace(/\/+$/, ''),
            )
          ) {
            setBad(true);
            return;
          }
          if (await askTunnel('Cloudflare')) await go({ do: 'start', host: v });
        }}
      >
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          placeholder="board.example.com"
          aria-label={L('Adres w Twojej domenie', 'Address in your domain')}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
        />
        <button className="btn" disabled={!v.trim()}>
          {L('Połącz z Cloudflare', 'Connect with Cloudflare')}
        </button>
      </form>
      {bad ? (
        <p className="err" role="alert">
          {L('Podaj adres w postaci board.twoja-domena.pl.', 'Give the address in the form board.your-domain.com.')}
        </p>
      ) : (
        j?.step === 'failed' && (
          <p className="err" role="alert">
            {JOIN_ERR(j.error)}
          </p>
        )
      )}
    </>
  );
}
/** The owner's own address instead of a new one at every start. Either the app runs the tunnel behind it, or the owner does and the app only checks that it leads here. */
function OwnAddress({ h }: { h: Hosting }) {
  const [v, setV] = useState(h.own ?? '');
  const f = useForm(async () => {
    await host('own', { url: v.trim() });
    toast(
      v.trim()
        ? L(
            'Adres zapisany. Wybierz „Każda osoba z linkiem”, żeby go użyć.',
            'The address is saved. Choose "Anyone with the link" to use it.',
          )
        : L('Adres usunięty.', 'The address is removed.'),
    );
  });
  return (
    <details className="mydom" open={!!h.joining || undefined}>
      <summary>{L('Stały adres we własnej domenie', 'A permanent address in your own domain')}</summary>
      {h.tools.includes('Cloudflare') ? <OwnDomain h={h} /> : h.tunnelError !== 'no_tool' && <NoTool h={h} />}
      {!h.domain && !h.joining && (
        <details className="mydom">
          <summary>{L('Tunel uruchamiam samodzielnie', 'I run the tunnel myself')}</summary>
          <p>
            {L(
              'Handy Board daje wtedy linki z Twoim adresem i sprawdza, czy prowadzi do tego programu. Tunel włączasz i wyłączasz po swojemu.',
              'Handy Board then gives out links with your address and checks that it leads to this program. You start and stop the tunnel your own way.',
            )}
          </p>
          <form className="row" onSubmit={f.submit}>
            <input
              value={v}
              onChange={(e) => setV(e.target.value)}
              placeholder="https://board.example.com"
              aria-label={L('Własny adres', 'Own address')}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn" disabled={f.busy || v.trim() === (h.own ?? '')}>
              {L('Zapisz', 'Save')}
            </button>
          </form>
          {f.err && (
            <p className="err" role="alert">
              {L('Podaj adres w postaci https://nazwa.', 'Give the address in the form https://name.')}
            </p>
          )}
        </details>
      )}
    </details>
  );
}

/** Who can come in, whether the way in works, and which company carries the traffic. The way in is one for all boards, so the same part stands on the list of boards and in "Share". */
export function Ways({
  h,
  brief,
}: {
  h: Hosting;
  /** in "Share": once the way in works, the link comes first and the rest stays on the list of boards */ brief?: boolean;
}) {
  const done = !!brief && h.tunnelState === 'ready';
  const [busy, setBusy] = useState(false),
    mode = hostMode(h),
    st = hostState(h),
    by = h.own ? new URL(h.own).host : (mode === 'net' && h.tunnelBy) || (h.next ?? 'Cloudflare');
  const now = h.tunnelBy ?? 'Cloudflare',
    stuck =
      mode === 'net' &&
      !h.own &&
      now !== 'Pinggy' &&
      h.services.includes('Pinggy') &&
      (h.tunnelError === 'late' || h.tunnelState === 'broken');
  const pick = async (m: 'me' | 'lan' | 'net') => {
    if (busy) return;
    setBusy(true);
    await setMode(h, m);
    setBusy(false);
  };
  const WAYS: ['me' | 'lan' | 'net', string, string][] = [
    ['me', L('Tylko ja', 'Only me'), L('Nikt inny nie otworzy tablic.', 'Nobody else can open the boards.')],
    [
      'lan',
      L('Osoby w tej samej sieci', 'People on the same network'),
      h.addresses.length
        ? L(
            'To samo Wi-Fi albo biuro. Nic nie wychodzi poza Twoją sieć.',
            'The same Wi-Fi or office. Nothing leaves your network.',
          )
        : L('Ten komputer nie jest teraz w żadnej sieci', 'This computer is not on a network now'),
    ],
    [
      'net',
      L('Każda osoba z linkiem', 'Anyone with the link'),
      h.own
        ? L(`Z dowolnego miejsca, pod Twoim adresem ${by}.`, `From anywhere, at your own address ${by}.`)
        : L(`Z dowolnego miejsca, przez tunel firmy ${by}.`, `From anywhere, through a tunnel run by ${by}.`),
    ],
  ];
  return (
    <>
      <div className="levels ways" role="radiogroup" aria-label={L('Kto może wejść', 'Who can come in')}>
        {WAYS.map(([k, n, s]) => (
          <button
            type="button"
            role="radio"
            aria-checked={mode === k}
            key={k}
            disabled={busy || (k === 'lan' && !h.addresses.length && mode !== 'lan')}
            className={mode === k ? 'on' : ''}
            onClick={() => pick(k)}
          >
            <b>
              {mode === k && <Check size={15} />}
              {n}
            </b>
            <small>{s}</small>
          </button>
        ))}
      </div>
      {mode !== 'me' && (
        <p className={'hstate t-' + st.tone} role="status">
          <Dot tone={st.tone} />
          <span>{st.text}</span>
          {st.tone === 'bad' && h.tunnelError !== 'no_tool' && (
            <button type="button" className="btn quiet" onClick={() => call(() => host('tunnel', { on: true }))}>
              <RotateCcw size={16} />
              {L('Spróbuj ponownie', 'Try again')}
            </button>
          )}
        </p>
      )}
      {mode !== 'me' && h.tunnelError !== 'no_tool' && <p className="hint">{fits(h)}</p>}
      {mode === 'net' && h.tunnelError === 'no_tool' && <NoTool h={h} />}
      {stuck && (
        <p className="hint">
          {L(
            'Nie chcesz czekać? Pinggy działa bez instalowania, do 60 minut.',
            'Do not want to wait? Pinggy works with nothing to install, for up to 60 minutes.',
          )}{' '}
          <button type="button" className="lk" onClick={() => useTool(h, 'Pinggy')}>
            {L('Użyj Pinggy', 'Use Pinggy')}
          </button>
        </p>
      )}
      {mode === 'net' && !done && h.tunnelBy !== 'own' && (
        <div className="hby">
          <div className="lrow">
            <b>{L('Tunel', 'Tunnel')}</b>
            <Select
              value={now}
              onChange={(e) => {
                if (e.target.value !== now) void useTool(h, e.target.value);
              }}
              aria-label={L('Firma, która prowadzi tunel', 'The company that runs the tunnel')}
            >
              {h.services.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
          <small>{ABOUT(now)}</small>
          {h.until && h.tunnelSeen && (
            <small>{L(`Ten tunel zamknie się o ${clock(h.until)}.`, `This tunnel closes at ${clock(h.until)}.`)}</small>
          )}
          {h.follow && <small>{NEXT(h.follow)}</small>}
        </div>
      )}
      {mode === 'net' && !done && h.tunnelError !== 'no_tool' && (
        <label className="switch">
          <input
            type="checkbox"
            checked={h.auto}
            onChange={(e) => call(() => host('auto', { on: e.target.checked }))}
          />
          <span>
            <b>{L('Łącz od razu po starcie programu', 'Connect as soon as the program starts')}</b>
            <small>
              {L(
                'Adres będzie gotowy, zanim zechcesz coś udostępnić. Goście wejdą tylko na tablice, do których dasz im link.',
                'The address will be ready before you want to share something. Guests only get to boards you give them a link to.',
              )}
            </small>
          </span>
        </label>
      )}
    </>
  );
}
/** What happens in the background while a tunnel with a time limit works. */
const NEXT = (n: string) =>
  L(
    `W tle przygotowuje się tunel ${n}, bez limitu czasu. Gdy będzie gotowy, goście przejdą na niego sami, a tutaj pojawi się nowy link.`,
    `A tunnel by ${n}, with no time limit, is being made ready in the background. When it is ready, your guests move to it by themselves, and a new link appears here.`,
  );
const clock = (t: number) => new Date(t).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
/** On the list of boards: one look tells whether guests can come in, one press changes it. The way in can be made ready here, before any board is shared. */
export function HostPill() {
  const [open, setOpen] = useState(false),
    h = useHosting(true, open);
  if (!h) return null;
  const m = hostMode(h),
    t = hostState(h).tone;
  const say =
    m === 'me'
      ? L('Tylko ja', 'Only me')
      : m === 'lan'
        ? L('Ta sama sieć', 'Same network')
        : t === 'ok'
          ? L('Tunel gotowy', 'Tunnel ready')
          : t === 'wait'
            ? L('Łączę tunel', 'Connecting the tunnel')
            : L('Tunel nie działa', 'The tunnel is not working');
  return (
    <>
      <button
        type="button"
        className="hpill"
        onClick={() => setOpen(true)}
        title={L('Kto może wejść na tablice', 'Who can open the boards')}
      >
        <Dot tone={t} />
        <span>{say}</span>
        {h.guests > 0 && <b>{L(`Gości: ${h.guests}`, `Guests: ${h.guests}`)}</b>}
      </button>
      {open &&
        createPortal(
          <Dialog
            title={L('Kto może wejść na tablice', 'Who can open the boards')}
            cls="hways"
            onClose={() => setOpen(false)}
          >
            <p>
              {L(
                'To ustawienie jest wspólne dla wszystkich tablic. Link do tablicy znajdziesz na niej, w „Udostępnij”.',
                'This setting is one for all boards. The link to a board is on that board, in "Share".',
              )}
            </p>
            <Ways h={h} />
            <OwnAddress h={h} />
          </Dialog>,
          document.body,
        )}
    </>
  );
}

const ROLES: [string, string][] = [
  ['edit', L('Edycja', 'Edit')],
  ['comment', L('Komentowanie', 'Comment')],
  ['view', L('Podgląd', 'View')],
];
/** The program on the owner's own computer: one place to decide who can come in, see whether the way in works, and hand out the link. */
export function HostPart({ E, d, load }: { E: Engine; d: any; load: () => void }) {
  const h = useHosting(true, true);
  const [role, setRole] = useState<string>(
    () => ROLES.find(([r]) => d.links.some((l: any) => l.role === r))?.[0] ?? 'edit',
  );
  const [big, setBig] = useState(false);
  const base = guestBase(h),
    link = d.links.find((l: any) => l.role === role),
    open = !!base,
    url =
      base && link
        ? `${base}/b/${E.id}${h?.tunnelOn && (h.tunnelBy === 'Pinggy' || h.tunnelBy === 'ngrok') ? '?' : '#'}k=${link.token}`
        : '';
  // a board that is opened to guests gets its link at once: without one nobody could come in, and the owner would have to find a second switch
  useEffect(() => {
    if (open && !link) api(`/boards/${E.id}/links`, { body: { role, on: true } }).then(load, (e) => toast(e.message));
  }, [open, role, !!link]);
  if (!h) return null;
  const mode = hostMode(h),
    by = h.own ? new URL(h.own).host : (h.tools[0] ?? 'Cloudflare'),
    others = d.links
      .filter((l: any) => l.role !== role)
      .map((l: any) => ROLES.find(([r]) => r === l.role)?.[1])
      .filter(Boolean) as string[];
  const copy = () => {
    copyText(url);
    if (h.lanNew || h.tunnelNew) call(() => host('told'));
  };
  return (
    <>
      <p>
        {L(
          'Tablice są na Twoim komputerze. Wybierz, kto może wejść, i wyślij link.',
          'Your boards are on this computer. Choose who can come in, then send the link.',
        )}
      </p>
      <Ways h={h} brief />
      {h.moved && h.tunnelNew && open ? (
        <p className="hstate t-wait" role="status">
          <i className="hdot t-ok" aria-hidden="true" />
          <span>
            {h.moved.until
              ? L(
                  `Tablica ma nowy adres, bez limitu czasu. Goście przechodzą na niego sami. Nowym osobom daj nowy link: stary działa jeszcze do ${clock(h.moved.until)}.`,
                  `The board has a new address with no time limit. Your guests move to it by themselves. Give new people the new link: the old one works until ${clock(h.moved.until)}.`,
                )
              : ''}
          </span>
        </p>
      ) : (
        (h.lanNew || h.tunnelNew) &&
        open && (
          <p className="hstate t-bad" role="alert">
            <TriangleAlert size={17} aria-hidden="true" />
            <span>
              {L(
                'Adres się zmienił. Stary link już nie działa: skopiuj nowy i wyślij go gościom.',
                'The address has changed. The old link no longer works: copy the new one and send it to your guests.',
              )}
            </span>
          </p>
        )
      )}
      {open && link && (
        <div className="hlink">
          <div className="lrow">
            <h3>{L('Link dla gości', 'Link for guests')}</h3>
            <Select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              aria-label={L('Goście z tym linkiem mogą', 'Guests with this link can')}
            >
              {ROLES.map(([r, n]) => (
                <option key={r} value={r}>
                  {n}
                </option>
              ))}
            </Select>
          </div>
          <div className="code">
            <code>{url}</code>
          </div>
          <div className="row">
            <button type="button" className="btn" onClick={copy}>
              <Copy size={16} />
              {L('Kopiuj link', 'Copy the link')}
            </button>
            <button type="button" className="btn quiet" onClick={() => setBig(true)}>
              <QrCode size={16} />
              {L('Pokaż kod QR', 'Show a QR code')}
            </button>
          </div>
          {others.length > 0 && (
            <p className="hint">
              {L(
                `Włączone są też inne linki: ${others.join(', ')}.`,
                `Other links are on as well: ${others.join(', ')}.`,
              )}{' '}
              <button
                type="button"
                className="lk"
                onClick={() =>
                  call(async () => {
                    for (const l of d.links)
                      if (l.role !== role) await api(`/boards/${E.id}/links`, { body: { role: l.role, on: false } });
                    load();
                  })
                }
              >
                {L('Wyłącz je', 'Switch them off')}
              </button>
            </p>
          )}
        </div>
      )}
      {open && (
        <>
          <label className="switch">
            <input
              type="checkbox"
              checked={d.door}
              onChange={async (e) => {
                await api(`/boards/${E.id}/door`, { body: { on: e.target.checked } }).catch((x) => toast(x.message));
                load();
              }}
            />
            <span>
              <b>{L('Poczekalnia', 'Waiting room')}</b>
              <small>
                {L(
                  'Nowe osoby czekają, aż je wpuścisz. Kto już był na tablicy, wraca sam.',
                  'New people wait until you let them in. Whoever was on the board before comes back on their own.',
                )}
              </small>
            </span>
          </label>
          <LinkPass id={E.id} on={d.pass} load={load} />
          <ul className="hnotes">
            <li>
              {L(
                'Zostaw ten program włączony. Gdy go zamkniesz, tablice zamkną się też dla gości.',
                'Keep this program running. When you close it, the boards close for your guests too.',
              )}
            </li>
            <li>
              {h.awake
                ? L(
                    'Komputer nie zaśnie, dopóki tablice są otwarte dla gości. Zamknięta klapa laptopa i tak go uśpi.',
                    'The computer stays awake while the boards are open to guests. Closing a laptop lid still puts it to sleep.',
                  )
                : L(
                    'Pilnuj, żeby komputer nie zasnął: uśpiony komputer zamyka tablice dla gości.',
                    'Make sure the computer does not go to sleep: a sleeping computer closes the boards for your guests.',
                  )}
            </li>
            {mode === 'lan' && (
              <li>
                {L(
                  'Goście muszą być w tej samej sieci co ten komputer. Zapora systemu może zapytać o zgodę: zezwól.',
                  'Guests have to be on the same network as this computer. The system firewall may ask for permission: allow it.',
                )}
              </li>
            )}
            {h.until && mode === 'net' && (
              <li>
                {L(`Ten tunel zamknie się o ${clock(h.until)}.`, `This tunnel closes at ${clock(h.until)}.`)}
                {h.follow && ' ' + NEXT(h.follow)}
              </li>
            )}
            {mode === 'net' && !h.own && (
              <li>
                {L(
                  'Adres jest nowy przy każdym otwarciu tunelu. Stare linki przestają wtedy działać.',
                  'The address is new each time the tunnel is opened. Old links stop working then.',
                )}
              </li>
            )}
            {mode === 'net' && (
              <li>
                {L(
                  `Wszystko, co robią goście, przechodzi przez serwery firmy, która prowadzi tunel (${h.tunnelBy === 'own' ? by : (h.tunnelBy ?? by)}).`,
                  `Everything your guests do passes through the servers of the company that runs the tunnel (${h.tunnelBy === 'own' ? by : (h.tunnelBy ?? by)}).`,
                )}
              </li>
            )}
          </ul>
        </>
      )}
      {(mode === 'net' || !!h.own || !!h.joining) && <OwnAddress h={h} />}
      {big && url && (
        <Dialog title={L('Kod QR do tablicy', 'QR code for the board')} cls="qrd" onClose={() => setBig(false)}>
          <div className="qrbig">
            <Code text={url} />
            <p>
              {L(
                'Skieruj aparat telefonu na kod. Otworzy się tablica.',
                'Point the camera of a phone at the code. The board opens.',
              )}
            </p>
            <small>{base}</small>
          </div>
        </Dialog>
      )}
    </>
  );
}
