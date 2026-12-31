// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy, Download, Languages, Plus, Trash2, Upload } from 'lucide-react';
import { api, type ApiError } from '../api';
import { L, lang, setLang } from '../i18n';
import { copyText, Page, Part, sure } from '../ui';
import { Select } from '../Pick';

interface One {
  code: string;
  name: string;
  own?: boolean;
  done: number;
  all: number;
}
const list = () =>
  api<One[]>('/lang').catch(() => [
    { code: 'pl', name: 'Polski', done: 1, all: 1 },
    { code: 'en', name: 'English', done: 1, all: 1 },
  ]);
function Pick({ l }: { l: One[] }) {
  return (
    <Select value={lang} aria-label="Language" onChange={(e) => setLang(e.target.value)}>
      {l.map((x) => (
        <option key={x.code} value={x.code} lang={x.code}>
          {x.name}
        </option>
      ))}
    </Select>
  );
}
/** A small language choice for pages before signing in. It has to make sense to somebody who cannot read the page, so it is an icon and the names of the languages. */
export function LangPick() {
  const [l, set] = useState<One[]>([]);
  useEffect(() => {
    list().then(set);
  }, []);
  return l.length ? (
    <div className="langpick">
      <Languages size={18} aria-hidden="true" />
      <Pick l={l} />
    </div>
  ) : null;
}

/** What to tell an AI model together with the file. In English on purpose: it goes to a model, not to a person. */
const TASK =
  'Translate the attached JSON file with the texts of a whiteboard app into [YOUR LANGUAGE]. Translate only the values inside "texts" and never change the keys. Keep {1}, {2} and similar marks exactly as they are. A value like "vote|votes" holds the forms of a word: write as many forms as the language has, split with |, in the order one, two, few, many, other. Set "code" to the language code (for example "it" or "uk") and "name" to the name of the language in that language. Use short, plain words, as in buttons and menus, and address the reader informally. Return the whole file as valid JSON.';
export function LangTab({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [l, set] = useState<One[] | null>(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState<{ code: string; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = () => list().then(set);
  useEffect(() => {
    load();
  }, []);
  const add = async (f?: File) => {
    setErr('');
    setOk(null);
    if (!f) return;
    let j: unknown;
    try {
      j = JSON.parse(await f.text());
    } catch {
      return setErr(L('Ten plik nie jest w formacie JSON.', 'This file is not JSON.'));
    }
    try {
      const r = await api('/lang', { body: j });
      await load();
      setOk({
        code: r.code,
        text:
          L(
            `Dodano: ${r.name}. Przetłumaczone teksty: ${r.done} z ${r.all}.`,
            `Added: ${r.name}. Translated texts: ${r.done} of ${r.all}.`,
          ) +
          (r.left_out
            ? ' ' +
              L(
                `Pominięte, bo zgubiły znaczniki jak {1}: ${r.left_out}.`,
                `Left out, because they lost marks like {1}: ${r.left_out}.`,
              )
            : '') +
          (r.done < r.all ? ' ' + L('Reszta jest po angielsku.', 'The rest is in English.') : ''),
      });
    } catch (e) {
      setErr((e as Error).message + ((e as ApiError).detail ? ` ${(e as ApiError).detail}` : ''));
    }
  };
  if (!l) return null;
  const own = l.filter((x) => x.own);
  const now = l.find((x) => x.code === lang);
  const show = open || !!err || !!ok;
  return (
    <Page
      title={L('Język', 'Language')}
      lead={L('Zmienia się tylko u Ciebie, w tej przeglądarce.', 'It changes only for you, in this browser.')}
    >
      <div className="langs" role="radiogroup" aria-label={L('Język programu', 'Language of the app')}>
        {l.map((x) => (
          <button
            key={x.code}
            role="radio"
            aria-checked={x.code === lang}
            lang={x.code}
            className={x.code === lang ? 'on' : ''}
            onClick={() => x.code !== lang && setLang(x.code)}
          >
            <span>{x.name}</span>
            {x.code === lang && <Check size={18} aria-hidden="true" />}
          </button>
        ))}
      </div>
      {now && !now.own && !['pl', 'en'].includes(lang) && (
        <p className="hint">
          {L(
            'To tłumaczenie zrobił program i nie sprawdził go jeszcze nikt, kto mówi tym językiem na co dzień.',
            'This translation was made by a machine and no native speaker has checked it yet.',
          )}
        </p>
      )}
      {admin && (
        <Part
          title={L('Inne języki na tym serwerze', 'Other languages on this server')}
          text={L(
            'Przetłumacz program sam albo z pomocą AI. Nowy język zobaczą wszyscy na tym serwerze.',
            'Translate the app yourself or with AI. Everyone on this server will see the new language.',
          )}
        >
          {own.length > 0 && (
            <ul className="plain rows">
              {own.map((x) => (
                <li key={x.code}>
                  <i className="ic">
                    <Languages size={18} />
                  </i>
                  <span>
                    <b>{x.name}</b>
                    <small>{L(`przetłumaczone: ${x.done} z ${x.all}`, `translated: ${x.done} of ${x.all}`)}</small>
                  </span>
                  <a
                    className="ib"
                    href={`/api/lang/${x.code}?file`}
                    download={`handyboard-${x.code}.json`}
                    title={L('Pobierz do poprawy', 'Download to correct')}
                    aria-label={L('Pobierz do poprawy: ', 'Download to correct: ') + x.name}
                  >
                    <Download size={16} />
                  </a>
                  <button
                    className="ib"
                    title={L('Usuń', 'Delete')}
                    aria-label={L('Usuń język: ', 'Delete the language: ') + x.name}
                    onClick={async () => {
                      if (
                        await sure(
                          L(
                            'Kto go używa, zobaczy program po angielsku.',
                            'People who use it will see the app in English.',
                          ),
                          {
                            title: L(`Usunąć język ${x.name}?`, `Delete the language ${x.name}?`),
                            ok: L('Usuń', 'Delete'),
                            danger: true,
                          },
                        )
                      ) {
                        await api('/lang/' + x.code, { method: 'DELETE' });
                        if (x.code === lang) setLang(lang);
                        else load();
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {show ? (
            <ol className="todo">
              <li>
                <span>
                  {L('Pobierz plik z tekstami po angielsku.', 'Download the file with the texts in English.')}
                </span>
                <a className="btn quiet" href="/api/lang/en?file" download="handyboard-en.json">
                  <Download size={17} />
                  {L('Pobierz wzór', 'Download the pattern')}
                </a>
              </li>
              <li>
                <span>
                  {L(
                    'Daj go AI razem z tym poleceniem albo przetłumacz sam.',
                    'Give it to AI with this instruction, or translate it yourself.',
                  )}
                </span>
                <button className="btn quiet" onClick={() => copyText(TASK)}>
                  <ClipboardCopy size={17} />
                  {L('Skopiuj polecenie', 'Copy the instruction')}
                </button>
              </li>
              <li>
                <span>{L('Wgraj gotowy plik.', 'Upload the finished file.')}</span>
                <button className="btn" onClick={() => file.current?.click()}>
                  <Upload size={17} />
                  {L('Wgraj plik', 'Upload the file')}
                </button>
              </li>
            </ol>
          ) : (
            <button className="btn quiet" onClick={() => setOpen(true)}>
              <Plus size={17} />
              {L('Dodaj język', 'Add a language')}
            </button>
          )}
          <input
            ref={file}
            type="file"
            name="language"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              add(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {err && (
            <p className="err" role="alert">
              {err}
            </p>
          )}
          {ok && (
            <p className="tipbox" role="status">
              {ok.text}{' '}
              {ok.code !== lang && (
                <button className="lk" onClick={() => setLang(ok.code)}>
                  {L('Przełącz na ten język', 'Switch to this language')}
                </button>
              )}
            </p>
          )}
        </Part>
      )}
    </Page>
  );
}
