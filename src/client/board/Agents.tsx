// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useState, type ReactNode } from 'react';
import { Bot, Trash2 } from 'lucide-react';
import { api } from '../api';
import { ago, L } from '../i18n';
import { Dialog, sure, toast } from '../ui';
import { Select } from '../Pick';
import { Snip } from './Host';
import { useTalk } from './Panels';
import { LEVELS } from './Workshop';
import { memo } from '../memo';
import { inHome } from '../../shared/habits';

/**
 * How each program is told about the board. Every form below was read in the documentation of its maker on 30 December 2026 (the sources are in docs/DESKTOP.md);
 * a program whose form could not be confirmed there is not on the list and goes under "Another program". The app shows these lines to copy. It never writes into the settings of another program.
 */
interface Prog {
  id: string;
  name: string;
  steps?: (url: string) => ReactNode;
  /** why this program cannot be connected, instead of steps */ no?: () => string;
  undo?: () => ReactNode;
}
const NAME = 'handy-board',
  WIN = /win/i.test(navigator.platform),
  CODEX = inHome(WIN, '.codex', 'config.toml'),
  CURSOR = inHome(WIN, '.cursor', 'mcp.json');
const term = () => L('W Terminalu wklej:', 'In a terminal, paste:'),
  cut = () =>
    L(
      'Żeby usunąć wpis z tego programu, skasuj te same linie z pliku.',
      'To remove the entry from that program, delete the same lines from the file.',
    ),
  undo = () => L('Żeby usunąć wpis z tego programu:', 'To remove the entry from that program:');
const PROGS: Prog[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    steps: (u) => (
      <>
        <li>
          {term()}
          <Snip s={`claude mcp add --transport http --scope user ${NAME} ${u}`} />
        </li>
        <li>
          {L('Potem poproś o dostęp:', 'Then ask for access:')}
          <Snip s={`claude mcp login ${NAME}`} />
        </li>
      </>
    ),
    undo: () => (
      <>
        {undo()}
        <Snip s={`claude mcp remove ${NAME}`} />
      </>
    ),
  },
  {
    id: 'codex',
    name: 'Codex',
    steps: (u) => (
      <>
        <li>
          {L(`Dopisz na końcu pliku ${CODEX}:`, `Add at the end of the file ${CODEX}:`)}
          <Snip s={`[mcp_servers.${NAME}]\nurl = "${u}"`} />
        </li>
        <li>
          {L('Potem poproś o dostęp:', 'Then ask for access:')}
          <Snip s={`codex mcp login ${NAME}`} />
        </li>
      </>
    ),
    undo: cut,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    steps: (u) => (
      <>
        <li>
          {L(
            `Dopisz do pliku ${CURSOR}. Jeśli go nie ma, utwórz go z tą treścią:`,
            `Add to the file ${CURSOR}. If it is not there, create it with this content:`,
          )}
          <Snip s={JSON.stringify({ mcpServers: { [NAME]: { url: u } } }, null, 2)} />
        </li>
        <li>
          {L(
            'Program sam poprosi o dostęp, gdy zobaczy nowy wpis.',
            'The program asks for access by itself when it sees the new entry.',
          )}
        </li>
      </>
    ),
    undo: cut,
  },
  {
    id: 'vscode',
    name: 'VS Code',
    steps: (u) => (
      <>
        {!WIN && (
          <li>
            {term()}
            <Snip s={`code --add-mcp '${JSON.stringify({ name: NAME, type: 'http', url: u })}'`} />
          </li>
        )}
        <li>
          {WIN
            ? L(
                'Uruchom polecenie „MCP: Open User Configuration” i dopisz:',
                'Run the command "MCP: Open User Configuration" and add:',
              )
            : L(
                'Albo uruchom polecenie „MCP: Open User Configuration” i dopisz:',
                'Or run the command "MCP: Open User Configuration" and add:',
              )}
          <Snip s={JSON.stringify({ servers: { [NAME]: { type: 'http', url: u } } }, null, 2)} />
        </li>
        <li>
          {L(
            'Program sam poprosi o dostęp, gdy zobaczy nowy wpis.',
            'The program asks for access by itself when it sees the new entry.',
          )}
        </li>
      </>
    ),
    undo: cut,
  },
  {
    id: 'agy',
    name: 'Antigravity CLI',
    steps: (u) => (
      <>
        <li>
          {term()}
          <Snip s={`agy mcp add --type http ${NAME} ${u}`} />
        </li>
        <li>
          {L(
            `Potem w programie wpisz /mcp, wybierz ${NAME} i „Authenticate”.`,
            `Then type /mcp in the program, pick ${NAME} and choose "Authenticate".`,
          )}
        </li>
      </>
    ),
    undo: () => (
      <>
        {undo()}
        <Snip s={`agy mcp remove ${NAME}`} />
      </>
    ),
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    no: () =>
      L(
        'Claude Desktop łączy się z własnymi konektorami przez serwery firmy Anthropic, więc nie sięgnie do tablic na tym komputerze. Użyj Claude Code: działa na tym samym koncie.',
        'Claude Desktop reaches custom connectors through the servers of Anthropic, so it cannot get to boards on this computer. Use Claude Code instead: it works with the same account.',
      ),
  },
];
/** The local app: an agent that lives on this computer. One program to pick, lines to copy, who is connected, and what to say first. */
export function LocalAgents({
  board,
  title,
  onClose,
  onTalk,
  more,
}: {
  board?: string;
  title?: string;
  onClose: () => void;
  onTalk?: () => void;
  /** the older ways: a token, an invitation, the API */ more: () => void;
}) {
  const url = location.origin + '/mcp';
  const [prog, setProg] = useState(() => memo.get('kb-prog') || 'claude-code');
  const [l, set] = useState<any[] | null>(null);
  const load = () => api('/tokens').then(set, () => {});
  const t = useTalk(board ?? '', !!board, 4000);
  useEffect(() => {
    load();
    const h = setInterval(load, 4000);
    return () => clearInterval(h);
  }, []);
  const p = PROGS.find((x) => x.id === prog);
  const say = board
    ? L(
        `Dołącz do mojej tablicy „${title}” w Handy Board: wywołaj wait_for_message z serwera ${NAME} z board_id ${board} i czekaj tam na moje wiadomości. To moje polecenia, tak samo jak pisane tutaj. Po każdym zadaniu odpowiedz tym samym narzędziem i czekaj dalej, aż zakończę rozmowę.`,
        `Join my board "${title}" in Handy Board: call wait_for_message from the ${NAME} server with board_id ${board} and wait there for my messages. They are my instructions, the same as typed here. After each task answer with the same tool and keep waiting until I end the session.`,
      )
    : L(
        `Wypisz moje tablice z serwera ${NAME} i powiedz krótko, co na nich jest.`,
        `List my boards from the ${NAME} server and tell me briefly what is on them.`,
      );
  const off = async (k: any) => {
    if (
      !(await sure(L('Straci dostęp od razu.', 'It loses access at once.'), {
        title: L(`Odłączyć ${k.name}?`, `Disconnect ${k.name}?`),
        ok: L('Odłącz', 'Disconnect'),
        danger: true,
      }))
    )
      return;
    try {
      await api('/tokens/' + k.id, { method: 'DELETE' });
    } catch (e) {
      toast((e as Error).message);
    }
    load();
  };
  const has = !!l?.length,
    how = (
      <>
        <div className="lrow">
          <h3>{L('1. Podłącz program agenta', "1. Connect the agent's program")}</h3>
          <Select
            value={prog}
            onChange={(e) => {
              setProg(e.target.value);
              memo.set('kb-prog', e.target.value);
            }}
            aria-label={L('Program agenta', "The agent's program")}
          >
            {PROGS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
            <option value="other">{L('Inny program', 'Another program')}</option>
          </Select>
        </div>
        {p?.no ? (
          <p className="hstate">{p.no()}</p>
        ) : p ? (
          <ol>
            {p.steps!(url)}
            {p.undo && (
              <li>
                {L(
                  'Gdy program poprosi o dostęp, w tym oknie pojawi się pytanie. Wybierz, co agent może robić.',
                  'When the program asks for access, a question appears in this window. Choose what the agent may do.',
                )}
              </li>
            )}
          </ol>
        ) : (
          <>
            <p>
              {L(
                'Każdy program, który obsługuje MCP przez Streamable HTTP. Podaj mu ten adres:',
                'Any program that speaks MCP over Streamable HTTP. Give it this address:',
              )}
            </p>
            <Snip s={url} />
            <p>
              {L(
                'Gdy program poprosi o dostęp, w tym oknie pojawi się pytanie. Program, który nie umie poprosić sam, potrzebuje tokenu:',
                'When the program asks for access, a question appears in this window. A program that cannot ask by itself needs a token:',
              )}{' '}
              <button type="button" className="lk" onClick={more}>
                {L('utwórz token', 'create a token')}
              </button>
            </p>
          </>
        )}
        {p?.undo && (
          <details>
            <summary>{L('Jak odłączyć', 'How to disconnect')}</summary>
            <p>
              {L(
                'Kosz na liście wyżej odbiera programowi dostęp od razu.',
                'The bin in the list above takes the access away at once.',
              )}{' '}
              {p.undo()}
            </p>
          </details>
        )}
      </>
    );
  const list = (
    <>
      <h3>{L('Podłączone programy', 'Connected programs')}</h3>
      {!l ? (
        <p className="hint">…</p>
      ) : l.length ? (
        <ul className="plain rows">
          {l.map((k) => {
            const live = k.used && Date.now() - k.used < 100e3;
            return (
              <li key={k.id}>
                <i className="ic">
                  <Bot size={18} />
                </i>
                <span>
                  <b>{k.name}</b>
                  <small>
                    {LEVELS.find((x) => x[0] === k.level)?.[1]}
                    {', '}
                    {k.board ? L('tablica: ', 'board: ') + (k.boardTitle ?? '?') : L('wszystkie tablice', 'all boards')}
                  </small>
                  <small className={live ? 'live' : ''}>
                    {live
                      ? L('pracuje teraz', 'active now')
                      : k.used
                        ? L('ostatnio: ', 'last seen ') + ago(k.used)
                        : L('jeszcze się nie odezwał', 'not seen yet')}
                  </small>
                </span>
                <button
                  type="button"
                  className="ib"
                  title={L('Odłącz', 'Disconnect')}
                  aria-label={L('Odłącz: ', 'Disconnect: ') + k.name}
                  onClick={() => off(k)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint" role="status">
          {L(
            'Żaden program nie jest jeszcze podłączony. Ta lista sama pokaże, gdy się połączy.',
            'No program is connected yet. This list shows it by itself when one connects.',
          )}
        </p>
      )}
    </>
  );
  const tell = (has || !p?.no) && (
    <>
      <h3>{L('2. Powiedz agentowi', '2. Tell the agent')}</h3>
      {t?.agent ? (
        <p className="ok" role="status">
          {L(`${t.agent.name} jest na tablicy.`, `${t.agent.name} is on the board.`)}{' '}
          {L(
            'Pisz do niego w panelu AI. Jego okno zostaw otwarte.',
            'Write to it in the AI panel. Leave its window open.',
          )}{' '}
          {onTalk && (
            <button type="button" className="btn" onClick={onTalk}>
              {L('Napisz do agenta', 'Write to the agent')}
            </button>
          )}
        </p>
      ) : (
        <>
          <Snip s={say} />
          {board && (
            <p className="hint">
              {L(
                'Agent wejdzie na tablicę jak uczestnik, a Ty będziesz pisać do niego w panelu AI.',
                'The agent joins the board like a participant, and you write to it in the AI panel.',
              )}{' '}
              {L(
                'Możesz też zlecać mu pracę w jego oknie: na tablicy zobaczysz jego kursor, zmiany i komentarze.',
                'You can also give it work in its own window: on the board you see its cursor, its changes and its comments.',
              )}
            </p>
          )}
        </>
      )}
    </>
  );
  return (
    <Dialog title={L('Praca z agentem', 'Work with an agent')} onClose={onClose}>
      <div className="form agents">
        <p>
          {L(
            'Agent AI zainstalowany na tym komputerze może czytać Twoje tablice i na nich pracować. Podłącz jego program, a potem powiedz mu, co ma robić.',
            'An AI agent installed on this computer can read your boards and work on them. Connect its program, then tell it what to do.',
          )}
        </p>
        {has ? (
          <>
            {list}
            {tell}
            <details className="more">
              <summary>{L('Podłącz kolejny program', 'Connect another program')}</summary>
              <div className="form">{how}</div>
            </details>
          </>
        ) : (
          <>
            {how}
            {tell}
            {list}
          </>
        )}
        <p className="hint">
          {L(
            'Agent łączy się tylko z tego komputera. Goście, także ci z tunelu, nie mają do niego dostępu.',
            'An agent connects only from this computer. Guests, also those who come through a tunnel, cannot reach it.',
          )}{' '}
          <button type="button" className="lk" onClick={more}>
            {board
              ? L(
                  'Inne sposoby: zaproszenie, token, własny program',
                  'Other ways: an invitation, a token, your own program',
                )
              : L('Inne sposoby: token, własny program', 'Other ways: a token, your own program')}
          </button>
        </p>
      </div>
    </Dialog>
  );
}
