<img src="public/icon.svg" width="72" alt="">

# Handy Board po polsku

*[In English](README.md)*

Wspólna tablica na Twoim serwerze. Ludzie i agenci AI pracują na niej jednocześnie.

**[Wypróbuj w przeglądarce](https://handytools-it.github.io/handy-board/?lang=pl)**: bez konta, nic nie jest nigdzie wysyłane.

![Tablica z retrospektywą: ramki z karteczkami, narzędzia po lewej, pasek warsztatu na górze](docs/pictures/board-pl.png)

**Instalacja z własnego komputera, przez SSH:**

```bash
./deploy/push.sh uzytkownik@serwer tablica.twojadomena.pl
```

Na serwerze potrzebny jest Docker, a domena musi już na niego wskazywać. Serwer WWW może być dowolny: Caddy, nginx, Apache, Traefik. Skrypt wypisze, co do niego dodać. Gdy nie ma żadnego, dopisz `--https`. Instalacja bez Dockera i bez domeny: [docs/INSTALL.md](docs/INSTALL.md). Skrypt pokaże jednorazowy link, pod którym założysz konto właściciela serwera. Ta sama komenda aktualizuje aplikację, a jeśli tablica działa, wcześniej robi kopię.

Najpierw możesz sprawdzić serwer: `./deploy/check.sh uzytkownik@serwer tablica.twojadomena.pl`. Niczego nie zmienia.

**Aplikacja na własny komputer:** program z własnym oknem na Maca (procesor Apple) i Windows jest [do pobrania](https://github.com/handytools-it/handy-board/releases/latest). Nie ma płatnego podpisu Apple ani Microsoftu, więc przy pierwszym otwarciu system ostrzeże, że nie zna autora. Na Macu: Ustawienia systemowe → Prywatność i ochrona → „Otwórz mimo to”. W Windows: „Więcej informacji” → „Uruchom mimo to”. Program działa bez konta i bez internetu. W oknie „Udostępnij” włączasz sieć lokalną albo tunel do internetu i wysyłasz link.

**Stały agent:** w panelu AI dodaj skrybę, adwokata diabła albo porządkowego. Odpowiada tylko wtedy, gdy ktoś napisze w komentarzu `@skryba`, `@adwokat` albo `@porządkowy`.

**Agent:** na tablicy naciśnij AI, a potem „Zaproś agenta”. Skopiuj zaproszenie i wklej je swojemu agentowi, na przykład w nowej sesji Claude Code. Agent wejdzie na tablicę jak uczestnik, a Ty piszesz do niego w panelu AI, bez klucza do modelu. Przy zaproszeniu wybierasz, czy agent zmienia tablicę od razu, czy tylko proponuje. Podłączenie na stałe jest pod „Inne sposoby”, adres to `https://twoja-domena/mcp`. Propozycje przyjmujesz albo odrzucasz, a ostatnie zmiany cofasz jednym kliknięciem.

**Asystent na własnym kluczu:** przycisk AI, potem „Dodaj klucz lub model”. Zadziała też Ollama na tym samym serwerze.

**Prowadzenie warsztatu:** ramkę można zakryć i odsłonić w odpowiedniej chwili (menu ramki, „Zakryj ramkę”). Panel „Ramki” układa slajdy i uruchamia prezentację. Uczestnicy dołączają do niej na swoich ekranach.

**Zapomniane hasło:** administrator kopiuje link w Ustawieniach, w zakładce Osoby (kluczyk przy imieniu). Sam administrator uruchamia na serwerze `./deploy/reset-password.sh adres@e-mail`. Link działa raz, przez 24 godziny.

**Konta:** serwer ma jednego właściciela, a innym osobom nadaje on role (Ustawienia, zakładka Role). Nowe konto zakłada się z zaproszenia. Administrator kopiuje jednorazowy link w Ustawieniach, w zakładce Osoby. Rejestrację dla wszystkich włącza w zakładce Logowanie. Każdy może dodać klucz dostępu i drugi krok z aplikacją uwierzytelniającą. Zgubiony drugi krok wyłącza administrator, a u siebie: `./deploy/reset-password.sh adres@e-mail --no-second-step`. Logowanie przez Google jest wyłączone; pojawia się po wpisaniu kluczy do `.env`. Opis: [docs/ACCOUNTS.md](docs/ACCOUNTS.md).

**Tablica z pliku:** eksport JSON zabiera obrazki i pliki PDF z tablicy, razem do 40 MB. Nie ma w nim komentarzy ani głosów. Wczytasz go przyciskiem „Wczytaj plik” na stronie głównej albo na serwerze: `./deploy/import-board.sh tablica.handyboard.json [adres@e-mail]`.

**Dokument:** dłuższy tekst (instrukcja, agenda, podsumowanie) piszesz w jednym elemencie, narzędzie Dokument (D). Piszesz jak w edytorze tekstu: pasek z nagłówkami, pogrubieniem, kursywą i listami, Tab wcina punkt. Agent dodaje go jako `doc` i pisze tekst ze znakami `# Tytuł`, `- punkt`, `**pogrubienie**`.

**Odnośniki i filmy:** wklej adres na tablicę. Strona pojawia się jako karta z tytułem, opisem i miniaturą (ze znaczników strony) i otwiera się w nowej karcie. Film z YouTube odtwarza się na tablicy po kliknięciu. Podgląd pobiera serwer i tylko z publicznych adresów; `LINK_PREVIEWS=off` to wyłącza.

**Demo:** pod adresem znanym wszystkim użyj `DEMO=mail` (wejście przez e-mail, krótkie wizyty, kolejka: [docs/DEMO.md](docs/DEMO.md)). `DEMO=on` w `.env` dodaje na stronie logowania przycisk „Wypróbuj bez konta” i adres `/demo`, który możesz wysłać znajomym. Każdy dostaje własne konto na `DEMO_DAYS` dni (domyślnie 7); potem znika razem z tablicami. Konto demo nie widzi cudzych tablic, nie używa wspólnego klucza AI, nie ustawia webhooków, mieści 12 tablic i pliki do 5 MB. Może podpiąć własnego agenta przez MCP i własny klucz AI. Gość najpierw widzi, co dzieje się z danymi. Ustaw `OPERATOR_NAME` i `OPERATOR_CONTACT`, żeby widział też, kto prowadzi serwer i gdzie pisać; w UE wymaga tego prawo. Prowadząc publiczne demo, odpowiadasz za te dane i za wgrane treści. Przeczytaj tekst na `/about` i sprawdź, czy jest prawdziwy dla Twojego serwera.

**Bez myszy i na telefonie:** klawisz O otwiera listę wszystkich elementów w kolejności czytania. Z wybranym narzędziem Enter stawia element na środku ekranu. Kopiowanie jest też w menu zaznaczonego elementu, a wklejanie w menu przy nazwie tablicy.

**Warto wiedzieć:** „pisanie prywatne” i zakrywanie chowają treść na ekranach uczestników, ale dociera ona do przeglądarek innych osób. Nie używaj go do prawdziwych tajemnic. Głosy zostają na serwerze do końca głosowania.

## Jak pomóc

- **Coś nie działa albo masz pomysł:** [napisz zgłoszenie](https://github.com/handytools-it/handy-board/issues/new/choose), po polsku albo po angielsku.
- **Chcesz coś zmienić w kodzie:** przeczytaj [CONTRIBUTING.md](CONTRIBUTING.md) (po angielsku) i przyślij propozycję zmiany (pull request). Każdą zmianę sprawdza i zatwierdza prowadzący projekt.
- **Znalazłeś lub znalazłaś lukę w zabezpieczeniach:** [zgłoś ją prywatnie](SECURITY.md).

Licencja: AGPL-3.0-or-later z dodatkowym zezwoleniem. Co wolno, prostymi słowami: [docs/WHAT-YOU-MAY-DO.md](docs/WHAT-YOU-MAY-DO.md#co-wolno).
