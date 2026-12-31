# Languages

The app speaks Polish, English, German, Spanish, French and Brazilian Portuguese. It starts in the language of the browser. Everybody changes it for themselves in Settings, **Language**, or on the sign-in page.

Polish and English sit side by side in the code. The other four were translated by an AI model and **no native speaker has checked them yet**. Corrections are welcome.

## Add a language on your own server

Only the owner of the server, or somebody whose role allows it, can do it.

1. Settings, **Language**, **Add a language**, **Download the pattern**.
2. Translate the file. You can give it to an AI model together with the text from **Copy the instruction**. Tell it which language you want.
3. **Upload the file**. Everybody on this server can pick the new language.

The file looks like this:

```json
{
  "handyboard_lang": 1,
  "code": "it",
  "name": "Italiano",
  "texts": {
    "Save": "Salva",
    "You have {1} left. Use the plus on elements.": "Te ne restano {1}. Usa il più sugli elementi.",
    "vote|votes": "voto|voti"
  }
}
```

- Translate the values, never the keys.
- Keep `{1}`, `{2}`. The app puts names and numbers there. A line that lost them is left out.
- `vote|votes` holds the forms of a word. Write as many forms as your language has, in the order zero, one, two, few, many, other (English has two of them: one and other). Two forms always work: one and many.
- What you leave out stays in English. After an update of the app, download your language again: new texts are in it in English.
- The file holds only text. HTML in it is shown as plain letters.
- A file with the code `de`, `es`, `fr` or `pt-BR` takes the place of the one that comes with the app.
- Buttons are narrow. Short words fit better.

## For developers

- In the code a text is `L('po polsku', 'in English')`. The English text is the key.
- `npm run lang` reads the code, writes `src/lang/en.json` and lists what the other files lack. Run it after changing any text. `npm test` fails when something is missing.
- `scripts/texts.mjs` also runs during the build. It adds the key and the values to texts with something inside, like `` L(`Zostało ${n}`, `${n} left`) ``.
