// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { L, two } from './i18n';
import { patient } from './patient';
const MSG: Record<string, () => string> = {
  login: () => L('Zaloguj się, żeby kontynuować.', 'Sign in to continue.'),
  bad_login: () => L('Zły e-mail lub hasło.', 'Wrong email or password.'),
  demo_full: () => L('Demo jest teraz pełne. Spróbuj jutro.', 'The demo is full right now. Try tomorrow.'),
  demo_limit: () =>
    L(
      'Konto demo mieści 12 tablic. Usuń którąś, żeby dodać nową.',
      'A demo account holds 12 boards. Delete one to add another.',
    ),
  demo: () => L('Tego nie da się zrobić na koncie demo.', 'This cannot be done on a demo account.'),
  slow_down: () => L('Za dużo prób. Odczekaj kilka minut.', 'Too many attempts. Wait a few minutes.'),
  bad_lang: () => L('Ten plik nie jest poprawnym słownikiem.', 'This file is not a valid language file.'),
  bad_token: () =>
    L(
      'Ten link instalacyjny jest nieprawidłowy. Aktualny wypisuje serwer przy starcie.',
      'This setup link is not valid. The server prints the current one when it starts.',
    ),
  email_taken: () => L('Ten e-mail ma już konto.', 'This email already has an account.'),
  invite: () =>
    L(
      'Zaproszenie wygasło albo zostało użyte. Poproś o nowe.',
      'The invitation expired or was used. Ask for a new one.',
    ),
  bad_password: () => L('Hasło musi mieć co najmniej 10 znaków.', 'The password needs at least 10 characters.'),
  bad_email: () => L('Sprawdź adres e-mail.', 'Check the email address.'),
  bad_name: () => L('Podaj imię.', 'Enter a name.'),
  no_access: () => L('Nie masz dostępu do tej tablicy.', 'You do not have access to this board.'),
  role: () => L('Twoje uprawnienia na to nie pozwalają.', 'Your access level does not allow this.'),
  leads: () =>
    L(
      'To robi osoba, która prowadzi tablicę: właściciel albo współprowadzący.',
      'This is for people who lead the board: its owner and co-hosts.',
    ),
  agents_off: () =>
    L(
      'Właściciel tej tablicy nie zezwolił innym na używanie własnego AI.',
      'The owner of this board has not allowed others to use their own AI.',
    ),
  demo_rest: () =>
    L(
      'Ta tablica należy do demo, a wizyta jej właściciela się skończyła.',
      'This board belongs to a demo, and the visit of its owner is over.',
    ),
  demo_people: () =>
    L(
      'Na tej tablicy demo nie ma już miejsca dla kolejnej osoby.',
      'There is no place for one more person on this demo board.',
    ),
  demo_agents: () =>
    L(
      'Konto demo może mieć tylko kilku agentów. Usuń któregoś w Ustawieniach albo zdejmij go z tablicy.',
      'A demo account can have only a few agents. Remove one in Settings or take it off the board.',
    ),
  demo_busy: () =>
    L('Demo ma teraz bardzo dużo chętnych. Spróbuj za godzinę.', 'The demo is very busy now. Try again in an hour.'),
  mail_failed: () =>
    L(
      'Nie udało się wysłać wiadomości. Sprawdź adres i spróbuj jeszcze raz.',
      'The message could not be sent. Check the address and try again.',
    ),
  demo_link: () =>
    L('Na koncie demo zapraszasz tylko linkiem.', 'With a demo account you can invite people only with a link.'),
  no_board: () => L('Tej tablicy już nie ma. Wybierz inną.', 'This board is gone. Pick another one.'),
  bad_level: () => L('Wybierz, co agent może robić.', 'Pick what the agent may do.'),
  many_tokens: () =>
    L('Masz już za dużo tokenów. Usuń któryś w Ustawieniach.', 'You have too many tokens. Delete one in Settings.'),
  link_pass: () =>
    L(
      'Ta tablica ma hasło. Zapytaj o nie osobę, która dała Ci link.',
      'This board has a password. Ask the person who gave you the link.',
    ),
  bad_link_pass: () =>
    L(
      'To hasło nie pasuje. Sprawdź je i wpisz jeszcze raz.',
      'This password does not fit. Check it and type it again.',
    ),
  is_host: () =>
    L(
      'Ta osoba współprowadzi tablicę. Najpierw odbierz jej współprowadzenie.',
      'This person is a co-host. Take that away first.',
    ),
  shown_out: () =>
    L('Osoba prowadząca zamknęła Ci dostęp do tej tablicy.', 'The host has closed your access to this board.'),
  waiting: () => L('Czekasz, aż osoba prowadząca Cię wpuści.', 'You are waiting for the host to let you in.'),
  no_user: () =>
    L(
      'Nie ma konta z tym adresem. Wyślij link albo zaproś tę osobę do aplikacji.',
      'No account with this address. Send a link or invite the person to the app.',
    ),
  is_owner: () => L('Ta osoba jest właścicielem tablicy.', 'This person owns the board.'),
  bad_link: () => L('Ten link już nie działa. Poproś o nowy.', 'This link no longer works. Ask for a new one.'),
  files_full: () =>
    L(
      'Nie ma już miejsca na pliki. Usuń tablicę z obrazkami albo użyj mniejszych plików.',
      'There is no room left for files. Delete a board with pictures or use smaller files.',
    ),
  png_big: () =>
    L(
      'Ta tablica jest za duża na jeden obrazek. Pobierz PDF albo SVG.',
      'This board is too big for one picture. Download a PDF or SVG.',
    ),
  history_full: () =>
    L('Ta tablica nie zmieści więcej zapisanych wersji.', 'There is no room for more saved versions of this board.'),
  keys_full: () =>
    L(
      'Masz już 20 kluczy AI. Usuń któryś, żeby dodać nowy.',
      'You already have 20 AI keys. Remove one to add a new one.',
    ),
  too_big: () => L('Plik jest za duży.', 'The file is too large.'),
  file_type: () => L('Obsługiwane obrazy: PNG, JPG, GIF, WebP.', 'Supported images: PNG, JPG, GIF, WebP.'),
  bad_file: () => L('W tym pliku nie ma tablicy.', 'There is no board in this file.'),
  gone: () => L('Tego już nie ma.', 'This is no longer there.'),
  bad_reset: () =>
    L(
      'Ten link do zmiany hasła wygasł albo został użyty. Poproś administratora o nowy.',
      'This reset link expired or was used. Ask the administrator for a new one.',
    ),
  not_member: () => L('Ta osoba musi najpierw mieć dostęp do tablicy.', 'This person needs access to the board first.'),
  bad_code: () =>
    L('Ten kod nie pasuje. Sprawdź go i wpisz jeszcze raz.', 'This code does not fit. Check it and type it again.'),
  step_gone: () => L('Minęło za dużo czasu. Zacznij jeszcze raz.', 'This took too long. Start again.'),
  bad_passkey: () => L('Ten klucz dostępu tu nie działa.', 'This passkey does not work here.'),
  bad_proof: () => L('Hasło albo kod się nie zgadza.', 'The password or the code is wrong.'),
  last_way: () =>
    L(
      'To Twój jedyny sposób logowania. Najpierw ustaw hasło albo dodaj inny sposób.',
      'This is your only way to sign in. Set a password or add another way first.',
    ),
  self: () => L('Tego nie zrobisz na własnym koncie.', 'You cannot do this to your own account.'),
  admin: () => L('Twoja rola na tym serwerze na to nie pozwala.', 'Your role on this server does not allow this.'),
  owner_only: () => L('To może zrobić tylko właściciel serwera.', 'Only the owner of the server can do this.'),
  owner_safe: () =>
    L(
      'To konto właściciela serwera. Nikt inny nie może go zmienić.',
      'This account owns the server. Nobody else can change it.',
    ),
  higher: () =>
    L(
      'Ta osoba też ma rolę na serwerze. Zmienić jej konto może tylko właściciel serwera.',
      'This person has a role on the server too. Only the owner of the server can change their account.',
    ),
  role_name: () => L('Jest już rola o tej nazwie.', 'There is already a role with this name.'),
  not_same: () => L('To nie jest adres tej osoby.', 'This is not the address of this person.'),
  no_way_in: () =>
    L(
      'Ta osoba loguje się tylko przez Google. Najpierw musi ustawić hasło albo klucz dostępu.',
      'This person signs in only with Google. First they have to set a password or a passkey.',
    ),
  owner_google: () =>
    L(
      'Właściciel serwera loguje się tylko przez Google. Najpierw musi ustawić hasło albo klucz dostępu.',
      'The owner of the server signs in only with Google. First they have to set a password or a passkey.',
    ),
  demo_look: () => L('Tablicę gościa demo można tylko oglądać.', 'You can only look at a board of a demo visitor.'),
  fresh: () => L('Najpierw potwierdź, że to Ty.', 'First confirm that it is you.'),
  done: () => L('To już jest zrobione.', 'This is already done.'),
  too_many_keys: () =>
    L('Masz już dwadzieścia kluczy dostępu. Usuń któryś.', 'You already have twenty passkeys. Remove one.'),
  too_many_invites: () =>
    L('Czeka już dwieście zaproszeń. Cofnij któreś.', 'Two hundred invitations are waiting already. Take some back.'),
  no_space: () => L('Tej przestrzeni nie ma albo nie jesteś w niej.', 'There is no such space, or you are not in it.'),
  space_name: () => L('Jest już przestrzeń o tej nazwie.', 'There is already a space with this name.'),
  has_boards: () =>
    L(
      'W tej przestrzeni są tablice. Najpierw opiekun musi je przenieść albo wyrzucić do kosza.',
      'There are boards in this space. First a lead has to move them out or put them in the trash.',
    ),
  ask_lead: () =>
    L(
      'Nie możesz dodać siebie ani zrobić siebie opiekunem. Poproś opiekuna przestrzeni albo właściciela serwera.',
      'You cannot add yourself or make yourself a lead. Ask a lead of the space or the owner of the server.',
    ),
  space_has: () =>
    L(
      'Ta osoba jest w przestrzeni i może już co najmniej tyle.',
      'This person is in the space and can already do at least that much.',
    ),
  last_lead: () =>
    L(
      'To jedyny opiekun tej przestrzeni. Najpierw wyznacz innego.',
      'This is the only lead of this space. Choose another one first.',
    ),
  lead: () => L('Tablicę wyjmuje z przestrzeni tylko opiekun.', 'Only a lead takes a board out of a space.'),
  bad_space: () => L('Wybierz, dokąd przenieść tablicę.', 'Choose where to move the board.'),
  manages: () =>
    L(
      'Ta osoba zarządza tablicą. Najpierw zabierz jej to uprawnienie.',
      'This person manages the board. Take that right away first.',
    ),
  not_in_space: () =>
    L('„Zarządza” można dać tylko osobie z tej przestrzeni.', '"Manages" can be given only to somebody in this space.'),
  space_board: () =>
    L(
      'Ta tablica należy do przestrzeni, nie do osoby. Zamiast własności daj uprawnienie „Zarządza”.',
      'This board belongs to a space, not to a person. Give the "Manages" right instead.',
    ),
  too_many_spaces: () =>
    L(
      'Więcej przestrzeni już nie zrobisz. Usuń którąś albo oddaj komuś rolę opiekuna.',
      'You cannot make more spaces. Delete one or give the lead role to somebody else.',
    ),
  space_full: () => L('W tej przestrzeni nie zmieści się więcej osób.', 'No more people fit into this space.'),
  peek: () =>
    L(
      'Tak zobaczysz tablice cudzej przestrzeni. Wybierz inne miejsce albo poproś właściciela serwera.',
      'This way you would see boards of a space you are not in. Choose another place or ask the owner of the server.',
    ),
  local: () => L('Tego nie ma w programie na jednym komputerze.', 'This is not there in the app on one computer.'),
  limit: () =>
    L(
      'Nie masz już głosów. Cofnij któryś, żeby zagłosować inaczej.',
      'No votes left. Take one back to vote differently.',
    ),
  closed: () => L('Głosowanie jest zakończone.', 'The vote is closed.'),
  not_saved: () =>
    L(
      'Serwer nie może teraz zapisać tej tablicy, więc została na swoim miejscu. Spróbuj za chwilę.',
      'The server cannot save this board right now, so it stayed where it was. Try again in a moment.',
    ),
  ask_closed: () => L('To pytanie nie jest teraz otwarte.', 'This question is not open now.'),
  ask_open: () => L('To pytanie jest już otwarte.', 'This question is already open.'),
  ask_empty: () =>
    L('Pytanie potrzebuje co najmniej dwóch odpowiedzi do wyboru.', 'The question needs at least two options.'),
  covered: () => L('To pytanie jest zakryte.', 'This question is covered.'),
  url_admin_only: () =>
    L('Twoja rola nie pozwala dodać własnego adresu.', 'Your role does not allow a custom address.'),
  bad_board: () =>
    L('Wybierz tablicę, której zmiany chcesz dostawać.', 'Choose the board whose changes you want to get.'),
  bad_plugin: () => L('Ten plik nie jest poprawną wtyczką.', 'This file is not a valid plugin.'),
  bad_url: () => L('Sprawdź adres.', 'Check the address.'),
  no_network: () => L('Ten komputer nie jest teraz w sieci lokalnej.', 'This computer is not on a local network now.'),
  too_many: () => L('Masz już dziesięć powiadomień. Usuń któreś.', 'You already have ten notifications. Remove one.'),
  exists: () => L('Ta rola jest już na tablicy.', 'This role is already on the board.'),
  bad_role: () => L('Wybierz rolę.', 'Choose a role.'),
  bad_key: () => L('Dostawca odrzucił ten klucz.', 'The provider rejected this key.'),
  unreachable: () => L('Serwer nie może połączyć się z tym adresem.', 'The server cannot reach this address.'),
  model: () => L('Podaj model.', 'Choose a model.'),
  expired: () =>
    L(
      'Prośba o połączenie wygasła. Zacznij jeszcze raz w aplikacji agenta.',
      'The connection request expired. Start again in the agent app.',
    ),
  server: () => L('Błąd serwera. Szczegóły są w logach.', 'Server error. Details are in the logs.'),
  no_provider: () => L('Wybierz model AI w ustawieniach.', 'Choose an AI model in settings.'),
};
export class ApiError extends Error {
  /** the request was to change something, not to read */ act = false;
  constructor(
    public code: string,
    public status: number,
    public detail?: string,
  ) {
    super(
      MSG[code]?.() ??
        (code.includes(' ') ? two(code) : L('Coś poszło nie tak', 'Something went wrong') + ` (${code})`),
    );
  }
}
/** Asks the person to prove who they are, when the server wants that before a change. The window lives in pages/Proof.tsx. */
let prover: () => Promise<boolean> = async () => false;
export const setProver = (f: () => Promise<boolean>) => {
  prover = f;
};
/** After everything that was saved the window hears `hb-saved` with the address, so a list that lies under an open window (Home) can follow. */
export async function api<T = any>(
  path: string,
  o: { method?: string; body?: any; raw?: Blob; again?: boolean } = {},
): Promise<T> {
  const method = o.method ?? (o.body !== undefined || o.raw ? 'POST' : 'GET');
  const fail = (e: ApiError) => {
    e.act = method !== 'GET';
    return e;
  };
  let r: Response;
  try {
    r = await patient('/api' + path, {
      method,
      headers: o.body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
    });
  } catch {
    throw fail(new ApiError(L('Brak połączenia z serwerem.', 'No connection to the server.'), 0));
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok && (j as any).error === 'fresh' && !o.again && (await prover())) return api<T>(path, { ...o, again: true });
  if (!r.ok) throw fail(new ApiError((j as any).error ?? 'http_' + r.status, r.status, (j as any).detail));
  if (method !== 'GET') dispatchEvent(new CustomEvent('hb-saved', { detail: path }));
  return j as T;
}
/** A button whose request failed and that has no words of its own for that: the person is told, instead of the button simply doing nothing.
 *  Only for requests that change something. A list that could not be read shows its own empty state. */
export const tellFailures = (say: (s: string) => void) =>
  addEventListener('unhandledrejection', (e) => {
    if (!(e.reason instanceof ApiError) || !e.reason.act) return;
    e.preventDefault();
    say(e.reason.message);
  });
export type Perm = 'invite' | 'help' | 'remove' | 'spaces' | 'signin' | 'extend' | 'network' | 'demo';
export interface Me {
  /** the demo that runs in the browser alone, see src/client/try; `mem`: the browser keeps nothing, `newer`: its data comes from a newer version */ try?: boolean;
  mem?: boolean;
  newer?: boolean;
  /** the server can send letters; told to people who invite */ mail?: boolean;
  app: string;
  setup: boolean;
  signin?: boolean;
  /** this browser has just opened the secret address of the sign-in page */ inside?: boolean;
  signup: boolean;
  /** the website this server belongs to */ site?: string;
  second?: boolean;
  passkey?: boolean;
  google?: boolean;
  local?: boolean;
  /** does this server open a pasted web address for its title and picture */ previews?: boolean;
  demo?: boolean;
  demoDays?: number;
  /** where to go on from a demo */ ways?: import('./Ways').Ways;
  demoMail?: { minutes: number; week: number; people: number; agents: number };
  over?: { why: 'time' | 'idle' | 'left'; at: number | null };
  version?: string;
  source?: string;
  soon?: boolean;
  operator?: { name: string; contact: string; info?: string; terms?: string };
  user: {
    id: string;
    name: string;
    email: string;
    /** owns this server */ owner: boolean;
    /** what this person may do on the whole server */ can: Perm[];
    demo?: boolean;
    days?: number;
  } | null;
}
