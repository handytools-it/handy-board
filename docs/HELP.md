# The help in the app

The help for people who use the board. It opens from the question mark on the home page, from Settings → Help, and from the menu of a board, also for guests. It is part of the app: nothing is fetched from other addresses. Once it is open, reading and searching need no connection.

- `src/client/help/topics.ts`: the texts and who sees them. Data only.
- `src/client/help/search.ts`: searching.
- `src/client/pages/Help.tsx`: the window. `HelpBody.tsx`: the list, the search and a topic. This part and the texts are loaded only when somebody opens the help.

**A change to a feature changes its topic.** Do both in one commit.

## Adding a topic

Add an object to one of the groups in `topics.ts`:

```ts
{ id: 'timer', for: edits, title: L('Włączanie timera', 'Start a timer'), lead: L('Wszyscy na tablicy widzą to samo odliczanie.', 'Everyone sees the same countdown.'),
  steps: [L('Otwórz [Warsztat] i wybierz [Ustaw timer…].', 'Open [Workshop] and choose [Set a timer…].')],
  tip: L('…', '…'), words: L('minutnik stoper zegar', 'countdown stopwatch clock'), see: ['plan'] },
```

- `title` says what a person wants to do, in the form that is natural for help in that language: a noun in Polish ("Dodawanie karteczki", never a bare "Dodać karteczkę"), "Add a sticky note" in English. Read every text aloud: it has to sound like a person who grew up with the language, not like a translation. Whole sentences, few dashes. `lead` is one or two short sentences.
- `steps` are numbered, `points` are not. At most five of each. `tip` is optional.
- `words` are not shown. They are what people would type: other names, everyday words, names from other programs. Do not use names of other whiteboards.
- `see` holds the ids of related topics.
- `[Label]` is a label of the interface, exactly as on the screen, in both languages. `` `Ctrl+D` `` is a key.
- `for` says who sees the topic. Ready ones: `all`, `account`, `guest`, `comments` and `edits` (guests by their link, accounts always), `full` (not a demo account and not the local app), `desk` (the owner of the local app), `hosted` (an account on a server, not the local app), `runs('invite')` (people with that right on the server).

A guest must not read anything about accounts or signing in, because a server can hide that page.

The demo in the browser (`docs/TRY.md`) has no server. A topic about something that needs one goes onto the `SERVER` list in `topics.ts`, so that demo does not show it.

Write only what you have seen working. Short sentences, plain words, "you". In Polish avoid forms that need a gender ("kliknij", not "kliknąłeś").

Then run `npm run lang` and translate the new lines in `src/lang/*.json`. Inside `[ ]` write the label exactly as that file already translates it.

## What the tests check

`npm test`: ids, links between topics, both languages, every `[label]` against the source and against each language file, who sees what, and searching. When you rename a button, this test tells you which topic to change. It cannot tell whether a step still works: read the topic when you change the feature.

`tests/e2e-help.ts`: the three ways in, searching, guests, a demo account, a phone, the dark look, and axe.
