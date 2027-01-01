// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { Rights } from '../pages/Rights';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer as TimerIcon,
  Trash2,
  Volume2,
  VolumeX,
  X,
  UserX,
} from 'lucide-react';
import type { Engine } from './engine';
import type { Timer } from '../../shared/types';
import { groupsOf, stepsOf, TEMPLATES } from '../../shared/templates';
import { layoutGraph, mindGraph, outlineToTree, parseMermaid } from '../../shared/layout';
import { paintOrder, visualBounds } from '../../shared/svg';
import { paintEl } from './paint';
import { keeps } from '../../shared/night';
import { metaMap } from '../../shared/ops';
import { api } from '../api';
import { shortcuts } from '../help/shortcuts';
import { L, lang, plural, sayIn, type Say } from '../i18n';
import { useTalk } from './Panels';
import { sure, copyText, Dialog, Pop, toast, useBoard, useForm, useNight } from '../ui';
import { SPACE_ROLES } from '../pages/Spaces';
import { Face, PeoplePick, Select, type Who } from '../Pick';
import { useHosting } from '../local';
import { HostPart } from './Host';
import { LocalAgents } from './Agents';
import { memo } from '../memo';

let audio: AudioContext | undefined;
/** Short tones, `at` seconds from now. One audio context for all of them; before the first click the browser may keep it silent. */
function tones(l: { hz: number; at?: number; len?: number; vol?: number }[]) {
  try {
    const a = (audio ??= new AudioContext());
    if (a.state === 'suspended') a.resume().catch(() => {});
    for (const { hz, at = 0, len = 0.22, vol = 0.2 } of l) {
      const o = a.createOscillator(),
        g = a.createGain(),
        t = a.currentTime + at;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + len + 0.02);
    }
  } catch {
    /* no sound allowed yet */
  }
}
const LAST = 10;
const quiet = () => {
  try {
    return memo.get('kb-quiet') === '1';
  } catch {
    return false;
  }
};
const leftOf = (E: Engine, t: Timer) => t.left ?? Math.max(0, t.end - Date.now() - E.net.offset);
let lastSet = 300;
/** Minutes and seconds, up to 99:99. Every digit has its own arrows; minutes and seconds can also be typed. */
export function TimeSet({ E, from, onDone }: { E: Engine; from?: number; onDone: () => void }) {
  const [v, set] = useState<[number, number]>(() => {
    const n = Math.min(6039, Math.max(0, Math.round(from ?? lastSet)));
    const m = Math.min(99, Math.floor(n / 60));
    return [m, n - m * 60];
  });
  const [raw, setRaw] = useState<[string | null, string | null]>([null, null]);
  const box = useRef<HTMLDivElement>(null);
  const total = v[0] * 60 + v[1];
  const put = (i: number, n: number) => set((o) => (i ? [o[0], n] : [n, o[1]]));
  const text = (i: number) => raw[i] ?? String(v[i]).padStart(2, '0');
  const clear = () => setRaw([null, null]);
  const turn = (i: number, ten: boolean, by: number) => {
    clear();
    const d = ten ? Math.floor(v[i] / 10) : v[i] % 10,
      n = (d + by + 10) % 10;
    put(i, ten ? n * 10 + (v[i] % 10) : v[i] - d + n);
  };
  const start = () => {
    if (!total) return;
    lastSet = total;
    E.cont(() => metaMap(E.doc).set('timer', { end: E.now() + total * 1000, dur: total * 1000, by: E.me.name }));
    onDone();
  };
  const type = (i: number, s: string) => {
    const d = s.replace(/\D/g, '').slice(-2);
    setRaw(i ? [null, d] : [d, null]);
    put(i, +d || 0);
    if (!i && d.length === 2) {
      const q = box.current?.querySelectorAll('input')[1];
      q?.focus();
    }
  };
  const names = [L('Minuty', 'Minutes'), L('Sekundy', 'Seconds')];
  const digit = [
    [L('dziesiątki minut', 'tens of minutes'), L('minuty', 'minutes')],
    [L('dziesiątki sekund', 'tens of seconds'), L('sekundy', 'seconds')],
  ];
  const arrow = (i: number, ten: boolean, by: number) => (
    <button
      type="button"
      className="ar"
      aria-label={(by > 0 ? L('Więcej: ', 'More: ') : L('Mniej: ', 'Less: ')) + digit[i][ten ? 0 : 1]}
      onClick={() => turn(i, ten, by)}
    >
      {by > 0 ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
    </button>
  );
  const field = (i: number) => (
    <div className="tf">
      {arrow(i, true, 1)}
      {arrow(i, false, 1)}
      <div className="tn">
        <span aria-hidden="true">
          {text(i)
            .padStart(2, ' ')
            .split('')
            .map((c, k) => (
              <i key={k}>{c}</i>
            ))}
        </span>
        <input
          value={text(i)}
          inputMode="numeric"
          autoComplete="off"
          aria-label={names[i]}
          onFocus={(e) => e.target.select()}
          onClick={(e) => e.currentTarget.select()}
          onBlur={clear}
          onChange={(e) => type(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              start();
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              clear();
              put(i, Math.max(0, Math.min(99, v[i] + (e.key === 'ArrowUp' ? 1 : -1))));
            }
          }}
        />
      </div>
      {arrow(i, true, -1)}
      {arrow(i, false, -1)}
      <small>{i ? L('sekundy', 'seconds') : L('minuty', 'minutes')}</small>
    </div>
  );
  return (
    <div className="tset" ref={box}>
      <div className="tfs">
        {field(0)}
        <b aria-hidden="true">:</b>
        {field(1)}
      </div>
      <div className="mrow">
        {[1, 3, 5, 10, 15, 20, 30, 45].map((m) => (
          <button
            type="button"
            key={m}
            className={total === m * 60 ? 'on' : ''}
            onClick={() => {
              clear();
              set([m, 0]);
            }}
          >
            {m} min
          </button>
        ))}
      </div>
      <button type="button" className="btn" disabled={!total} onClick={start}>
        <Play size={17} />
        {L('Start', 'Start timer')}
      </button>
    </div>
  );
}
export const TimerDialog = ({ E, onClose }: { E: Engine; onClose: () => void }) => (
  <Dialog title={L('Ustaw timer', 'Set the timer')} onClose={onClose}>
    <TimeSet E={E} from={E.meta.timer ? E.meta.timer.dur / 1000 : undefined} onDone={onClose} />
  </Dialog>
);
export function TimerBar({ E }: { E: Engine }) {
  useBoard(E, 'meta');
  const [, tick] = useState(0);
  const [mute, setMute] = useState(quiet);
  const [other, setOther] = useState(false);
  const t = E.meta.timer;
  useEffect(() => {
    if (!t || t.left !== undefined) return;
    let last = Math.ceil(leftOf(E, t) / 1000);
    const i = setInterval(() => {
      tick((n) => n + 1);
      const s = Math.ceil(leftOf(E, t) / 1000);
      if (s >= last) return;
      last = s;
      const loud = !quiet();
      if (s === 0) {
        if (loud) tones([{ hz: 660 }, { hz: 660, at: 0.25 }, { hz: 880, at: 0.5, len: 0.5 }]);
        toast(L('Czas minął.', 'Time is up.'));
      } else if (s <= LAST && loud) tones([{ hz: s <= 3 ? 1180 : 880, len: 0.07, vol: s <= 3 ? 0.16 : 0.09 }]);
    }, 100);
    return () => clearInterval(i);
  }, [t?.end, t?.left]);
  if (!t) return null;
  const ms = leftOf(E, t);
  const s = Math.ceil(ms / 1000);
  const edit = E.leads();
  const set = (v: any) => E.cont(() => (v ? metaMap(E.doc).set('timer', v) : metaMap(E.doc).delete('timer')));
  const sound = () => {
    const m = !mute;
    setMute(m);
    try {
      memo.set('kb-quiet', m ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (!m) tones([{ hz: 880, len: 0.07, vol: 0.09 }]);
  };
  const now = () => Date.now() + E.net.offset,
    mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const paused = t.left !== undefined;
  const pause = () => set(paused ? { ...t, end: now() + t.left!, left: undefined } : { ...t, left: ms }),
    pl = paused ? L('Wznów', 'Resume') : L('Pauza', 'Pause'),
    PI = paused ? Play : Pause;
  return (
    <>
      <div className={'chip timer' + (s <= LAST ? ' warm' : '')}>
        <Pop
          className="tclock"
          label={L('Opcje timera', 'Timer options')}
          button={
            <>
              <TimerIcon size={16} />
              <b role="timer">{mmss(s)}</b>
              <ChevronDown size={14} />
            </>
          }
        >
          {(close) => {
            const I = (icon: ReactNode, name: string, run: () => void, red = false) => (
              <button
                className={'mi' + (red ? ' red' : '')}
                onClick={() => {
                  close();
                  run();
                }}
              >
                {icon}
                {name}
              </button>
            );
            return (
              <>
                {edit && s > 0 && I(<PI size={18} />, pl, pause)}
                {edit &&
                  I(
                    <RotateCcw size={18} />,
                    L(
                      `Zacznij od nowa (${mmss(Math.round(t.dur / 1000))})`,
                      `Start again (${mmss(Math.round(t.dur / 1000))})`,
                    ),
                    () => set({ ...t, left: undefined, end: now() + t.dur }),
                  )}
                {edit &&
                  I(<Plus size={18} />, L('Dodaj minutę', 'Add a minute'), () =>
                    set({ ...t, left: undefined, dur: Math.max(t.dur, ms + 60e3), end: now() + ms + 60e3 }),
                  )}
                {edit && I(<TimerIcon size={18} />, L('Ustaw inny czas…', 'Set another time…'), () => setOther(true))}
                {I(
                  mute ? <Volume2 size={18} /> : <VolumeX size={18} />,
                  mute ? L('Włącz dźwięk u mnie', 'Turn the sound on for me') : L('Wycisz u mnie', 'Mute for me'),
                  sound,
                )}
                {edit && (
                  <>
                    <hr />
                    {I(<X size={18} />, L('Anuluj timer', 'Cancel the timer'), () => set(null), true)}
                  </>
                )}
              </>
            );
          }}
        </Pop>
        {edit && s > 0 && (
          <button className="hide-s" onClick={pause} title={pl} aria-label={pl}>
            <PI size={15} />
          </button>
        )}
      </div>
      <TimerLine ms={ms} dur={t.dur} still={t.left !== undefined} />
      {other && <TimerDialog E={E} onClose={() => setOther(false)} />}
    </>
  );
}
/** The time left as a strip along the whole top bar. It gets shorter and, towards the end, red. */
function TimerLine({ ms, dur, still }: { ms: number; dur: number; still: boolean }) {
  const from = Math.max(20e3, Math.min(dur / 4, 120e3));
  const red = Math.max(0, Math.min(1, (from - ms) / (from - LAST * 1000)));
  return (
    <div className={'tline' + (still ? ' still' : '')} aria-hidden="true">
      <i
        style={{
          transform: `scaleX(${dur > 0 ? Math.min(1, ms / dur) : 0})`,
          background: `color-mix(in oklab, var(--red) ${Math.round(red * 100)}%, var(--tline))`,
        }}
      />
    </div>
  );
}

function Preview({ id, say }: { id: string; say: Say }) {
  const dark = useNight();
  const r = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const l = TEMPLATES.find((t) => t.id === id)!.make(say);
    const m = new Map(l.map((e) => [e.id, e]));
    const G = (i: string) => m.get(i);
    const b = visualBounds(l, G)!;
    b.w = Math.min(b.w, b.h * 4.5);
    /* a very long one shows its beginning */ const c = r.current!;
    const d = Math.min(2, devicePixelRatio || 1),
      w = 240,
      h = 128;
    c.width = w * d;
    c.height = h * d;
    const k = Math.min((w - 14) / b.w, (h - 14) / b.h);
    const x = c.getContext('2d')!;
    const draw = () => {
      x.setTransform(d, 0, 0, d, 0, 0);
      x.clearRect(0, 0, w, h);
      x.setTransform(d * k, 0, 0, d * k, d * (w / 2 - (b.x + b.w / 2) * k), d * (h / 2 - (b.y + b.h / 2) * k));
      const order = paintOrder(l);
      for (const e of order) paintEl(x, e, G, k * d, { night: dark && !keeps(e, order, G) ? dark : null });
    };
    draw();
    document.fonts?.ready.then(draw);
  }, [id, dark, say]);
  return <canvas ref={r} aria-hidden="true" />;
}
/** Words for searching: without marks over letters and without capitals. */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/gi, 'l')
    .toLowerCase();
/** All templates, with a choice of the language they are written in. It starts with the language of the app and changes nothing else. */
export function TemplateGrid({ onPick }: { onPick: (id: string, lang: string, say: Say) => void }) {
  const [all, setAll] = useState<{ code: string; name: string }[]>([]);
  const [now, setNow] = useState<{ code: string; say: Say }>({ code: lang, say: L });
  const last = useRef(lang);
  const [q, setQ] = useState('');
  useEffect(() => {
    api('/lang').then(setAll, () => {});
  }, []);
  const pick = async (code: string) => {
    last.current = code;
    const say = await sayIn(code);
    if (last.current !== code) return;
    if (say) setNow({ code, say });
    else
      toast(
        L('Nie udało się pobrać tego języka. Spróbuj jeszcze raz.', 'This language could not be fetched. Try again.'),
      );
  };
  const { code, say } = now;
  const want = plain(q).split(/\s+/).filter(Boolean),
    groups = groupsOf(L)
      .map(([g, name]) => ({
        g,
        name,
        list: TEMPLATES.filter((t) => {
          const hay = plain([t.id, t.en, t.den, say(t.pl, t.en), say(t.dpl, t.den), L(t.pl, t.en), name].join(' '));
          return t.group === g && want.every((w) => hay.includes(w));
        }),
      }))
      .filter((x) => x.list.length);
  return (
    <>
      <div className="tpl-l">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={L('Szukaj szablonu', 'Find a template')}
          aria-label={L('Szukaj szablonu', 'Find a template')}
        />
        {all.length > 1 && (
          <label>
            {L('Język szablonu', 'Language of the template')}
            <Select
              value={code}
              onChange={(e) => pick(e.target.value)}
              aria-label={L('Język szablonu', 'Language of the template')}
            >
              {all.map((x) => (
                <option key={x.code} value={x.code}>
                  {x.name}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <div className="tpl" lang={code}>
        {!groups.length && (
          <p className="hint" lang={lang}>
            {L('Nie ma takiego szablonu. Spróbuj innego słowa.', 'There is no such template. Try another word.')}
          </p>
        )}
        {groups.map(({ g, name, list }) => (
          <section key={g}>
            <h3 lang={lang}>{name}</h3>
            <div>
              {list.map((t) => (
                <button key={t.id} onClick={() => onPick(t.id, code, say)}>
                  <Preview id={t.id} say={say} />
                  <b>{say(t.pl, t.en)}</b>
                  <span>{say(t.dpl, t.den)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
export function TemplatesDialog({ E, onClose }: { E: Engine; onClose: () => void }) {
  return (
    <Dialog wide title={L('Szablony', 'Templates')} onClose={onClose}>
      <TemplateGrid
        onPick={(id, _lang, say) => {
          const t = TEMPLATES.find((x) => x.id === id)!,
            els = t.make(say),
            steps = stepsOf(t, els);
          E.insert(els);
          if (steps.length && !E.meta.plan?.steps.length) E.planSet({ steps });
          onClose();
        }}
      />
    </Dialog>
  );
}
export function MermaidDialog({ E, onClose }: { E: Engine; onClose: () => void }) {
  const [t, set] = useState('');
  const [err, setErr] = useState('');
  const go = () => {
    const g =
      parseMermaid(t) ??
      (/^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie)\b/.test(t)
        ? null
        : ((x) => x && mindGraph(x))(outlineToTree(t)));
    if (!g)
      return setErr(
        L(
          'Obsługiwane są: flowchart, graph, mindmap oraz lista z wcięciami.',
          'Supported: flowchart, graph, mindmap, and an indented list.',
        ),
      );
    E.insert(layoutGraph(g).els);
    onClose();
  };
  return (
    <Dialog title={L('Wstaw diagram z tekstu', 'Insert a diagram from text')} onClose={onClose}>
      <div className="form">
        <label>
          {L(
            'Mermaid albo lista z wcięciami (zamieni się w mapę myśli)',
            'Mermaid, or an indented list (becomes a mind map)',
          )}
          <textarea
            className="mono"
            rows={10}
            autoFocus
            value={t}
            onChange={(e) => set(e.target.value)}
            placeholder={'flowchart LR\n  A[Start] --> B{OK?}\n  B -->|tak| C[Koniec]'}
          />
        </label>
        {err && <p className="err">{err}</p>}
        <footer>
          <button className="btn" disabled={!t.trim()} onClick={go}>
            {L('Wstaw', 'Insert')}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
export const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** The list of keys, also in the help (pages/HelpBody.tsx). */
export function Shortcuts() {
  const l = shortcuts(L);
  return (
    <dl className="keys">
      {l.map(([k, d]) => (
        <div key={k}>
          <dt>{MAC ? k.replace(/Ctrl/g, '⌘') : k}</dt>
          <dd>{d}</dd>
        </div>
      ))}
    </dl>
  );
}
export const ShortcutsDialog = ({ onClose }: { onClose: () => void }) => (
  <Dialog title={L('Skróty klawiszowe', 'Keyboard shortcuts')} onClose={onClose}>
    <Shortcuts />
  </Dialog>
);

/** The password for the links of a board. The server keeps only its hash, so it can be changed and not shown. */
export function LinkPass({ id, on, load }: { id: string; on: boolean; load: () => void }) {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState('');
  const [done, setDone] = useState(false);
  const shut = () => {
    setOpen(false);
    setP('');
    f.setErr('');
  };
  const f = useForm(async () => {
    await api(`/boards/${id}/pass`, { body: { password: p.trim() } });
    shut();
    setDone(true);
    load();
  });
  const flip = async (v: boolean) => {
    setDone(false);
    if (v) return setOpen(true);
    if (!on) return shut();
    try {
      await api(`/boards/${id}/pass`, { body: { password: null } });
    } catch (e) {
      toast((e as Error).message);
    }
    shut();
    load();
  };
  return (
    <>
      <div className="lrow">
        <label className="switch">
          <input type="checkbox" checked={on || open} onChange={(e) => flip(e.target.checked)} />
          <span>
            <b>{L('Hasło do linków', 'Password for the links')}</b>
            <small>
              {L(
                'Nowe osoby wpisują je po otwarciu linku. Kto już był na tablicy, wraca bez hasła.',
                'New people type it after opening the link. Whoever was on the board before comes back without it.',
              )}
            </small>
          </span>
        </label>
        {on && !open && (
          <button type="button" className="btn quiet" onClick={() => setOpen(true)}>
            {L('Zmień', 'Change')}
          </button>
        )}
      </div>
      {open && (
        <form className="row lpass" onSubmit={f.submit}>
          <input
            autoFocus
            required
            minLength={4}
            maxLength={100}
            autoComplete="off"
            spellCheck={false}
            value={p}
            onChange={(e) => setP(e.target.value)}
            placeholder={L('Co najmniej 4 znaki', 'At least 4 characters')}
            aria-label={
              on
                ? L('Nowe hasło do linków', 'New password for the links')
                : L('Hasło do linków', 'Password for the links')
            }
          />
          <button className="btn" disabled={f.busy || p.trim().length < 4}>
            {L('Ustaw', 'Set')}
          </button>
          {on && (
            <button type="button" className="btn quiet" onClick={shut}>
              {L('Anuluj', 'Cancel')}
            </button>
          )}
        </form>
      )}
      {done && on && !open && (
        <p className="ok" role="status">
          {L(
            'Hasło ustawione. Podaj je razem z linkiem.',
            'The password is set. Give it to people together with the link.',
          )}
        </p>
      )}
      {f.err && (
        <p className="err" role="alert">
          {f.err}
        </p>
      )}
    </>
  );
}
export function ShareDialog({ E, onClose }: { E: Engine; onClose: () => void }) {
  const [d, set] = useState<any>(null);
  const loc = useHosting(true, true);
  const [who, setWho] = useState<Who[]>([]);
  const [typed, setTyped] = useState(false);
  const [role, setRole] = useState('edit');
  const load = () =>
    api(`/boards/${E.id}/share`)
      .then(set)
      .catch((e) => toast(e.message));
  useEffect(() => {
    load();
  }, []);
  const f = useForm(async () => {
    await api(`/boards/${E.id}/members`, {
      body: { ...(who[0]!.email ? { email: who[0]!.email } : { id: who[0]!.id }), ...as(role) },
    });
    setWho([]);
    load();
  });
  const as = (r: string) =>
    r === 'host' ? { role: 'edit', host: true } : r === 'owner' ? { role: r } : { role: r, host: false };
  const R: [string, string, string][] = [
    ['view', L('Podgląd', 'View'), L('Może oglądać', 'Can look')],
    ['comment', L('Komentowanie', 'Comment'), L('Może komentować i głosować', 'Can comment and vote')],
    ['edit', L('Edycja', 'Edit'), L('Może zmieniać tablicę', 'Can change the board')],
  ];
  const name = (r: string) =>
    R.find((x) => x[0] === r)?.[1] ?? (d?.space ? L('Zarządza', 'Manages') : L('Właściciel', 'Owner'));
  const MANAGE = L('Zarządza', 'Manages');
  const leads = (id: string) => !!d?.hosts.some((h: any) => h.id === id),
    CO = L('Współprowadzi', 'Co-host'),
    HOST = L('Współprowadzenie', 'Co-hosting');
  const change = async (m: any, r: string) => {
    try {
      if (r !== 'owner' || d.space)
        await api(`/boards/${E.id}/members`, { body: { ...(m.email ? { email: m.email } : { id: m.id }), ...as(r) } });
      else if (
        await sure(
          L(
            `Zostaniesz osobą z prawem edycji i tylko nowy właściciel będzie zarządzał dostępem.`,
            `You keep edit access, and only the new owner manages sharing.`,
          ),
          {
            title: L(`Przekazać tablicę osobie ${m.name}?`, `Hand this board over to ${m.name}?`),
            ok: L('Przekaż', 'Hand over'),
            danger: true,
          },
        )
      )
        await api(`/boards/${E.id}/owner`, { body: { id: m.id } });
    } catch (e) {
      toast((e as Error).message);
    }
    load();
  };
  const [tab, setTab] = useState(false);
  if (tab)
    return (
      <Dialog wide title={L('Kto co może na tablicy', 'Who can do what on a board')} onClose={() => setTab(false)}>
        <Rights mine={E.role === 'owner' ? (d?.canOwn ? 5 : 4) : ['view', 'comment', 'edit'].indexOf(E.role) + 1} />
      </Dialog>
    );
  return (
    <Dialog title={L('Udostępnij tablicę', 'Share this board')} onClose={onClose}>
      {!d || loc === undefined ? (
        <p className="hint">…</p>
      ) : (
        <div className="form">
          <button type="button" className="lk whocan" onClick={() => setTab(true)}>
            {L('Kto co może na tablicy', 'Who can do what on a board')}
          </button>
          {d.canManage && loc ? (
            <HostPart E={E} d={d} load={load} />
          ) : d.canManage ? (
            <>
              <p>
                {d.pass
                  ? L(
                      'Osoba z linkiem podaje imię i hasło. Nie potrzebuje konta.',
                      'People with a link enter their name and the password. No account needed.',
                    )
                  : L(
                      'Osoba z linkiem podaje tylko imię. Nie potrzebuje konta.',
                      'People with a link only enter their name. No account needed.',
                    )}
              </p>
              {R.map(([r, n, h]) => {
                const l = d.links.find((x: any) => x.role === r);
                const u = l && `${location.origin}/b/${E.id}#k=${l.token}`;
                return (
                  <div key={r} className="lrow">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={!!l}
                        onChange={async (e) => {
                          await api(`/boards/${E.id}/links`, { body: { role: r, on: e.target.checked } });
                          load();
                        }}
                      />
                      <span>
                        <b>
                          {L('Link: ', 'Link: ')}
                          {n}
                        </b>
                        <small>{h}</small>
                      </span>
                    </label>
                    {u && (
                      <button className="btn quiet" onClick={() => copyText(u)}>
                        <Copy size={16} />
                        {L('Kopiuj', 'Copy')}
                      </button>
                    )}
                  </div>
                );
              })}
              <label className="switch">
                <input
                  type="checkbox"
                  checked={d.door}
                  onChange={async (e) => {
                    await api(`/boards/${E.id}/door`, { body: { on: e.target.checked } }).catch((x) =>
                      toast(x.message),
                    );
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
              {!E.me.guest && (
                <>
                  <h3>{L('Osoby z kontem', 'People with an account')}</h3>
                  <form className="row" onSubmit={f.submit}>
                    <PeoplePick
                      one
                      onText={setTyped}
                      label={L('Dodaj osobę', 'Add a person')}
                      value={who}
                      onChange={(l) => {
                        setWho(l);
                        f.setErr('');
                      }}
                      skip={[E.me.id, d.owner.id, ...d.members.map((m: any) => m.id)]}
                    />
                    <Select
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      aria-label={L('Uprawnienia', 'Access')}
                    >
                      {R.map(([r, n]) => (
                        <option key={r} value={r}>
                          {n}
                        </option>
                      ))}
                      <option value="host">{HOST}</option>
                      {d.space && d.canOwn && <option value="owner">{MANAGE}</option>}
                    </Select>
                    <button className="btn" disabled={f.busy || (!who.length && !typed)}>
                      {L('Dodaj', 'Add')}
                    </button>
                  </form>
                  {role === 'host' && (
                    <p className="hint">
                      {L(
                        'Prowadzi spotkanie razem z Tobą i zarządza linkami oraz osobami. Nie usunie tablicy ani nie zmieni właściciela.',
                        'Runs the meeting with you and manages links and people. Cannot delete the board or change its owner.',
                      )}
                    </p>
                  )}
                </>
              )}
              {f.err && <p className="err">{f.err}</p>}
            </>
          ) : (
            <p>
              {d.space ? (
                L(
                  'Linkami i dostępem zarządzają opiekunowie przestrzeni i osoby z uprawnieniem „Zarządza”.',
                  'Links and access are managed by the leads of the space and by people with the "Manages" right.',
                )
              ) : !d.owner.name ? (
                L(
                  'Linkami i dostępem zarządzają osoby, które prowadzą tę tablicę.',
                  'Links and access are managed by the people who run this board.',
                )
              ) : (
                <>
                  {L('Linkami i dostępem zarządza właściciel: ', 'The owner manages links and access: ')}
                  {d.owner.name}.
                </>
              )}
            </p>
          )}
          {d.space && (
            <div className="lrow sprow">
              <span>
                <b>
                  {L('Przestrzeń: ', 'Space: ')}
                  {d.space.name}
                </b>
                <small>
                  {L(
                    `Osoby z przestrzeni (${d.space.people}) widzą tę tablicę od razu. Mogą:`,
                    `People in the space (${d.space.people}) see this board right away. They can:`,
                  )}
                </small>
              </span>
              {d.canManage ? (
                <Select
                  value={d.space.role}
                  aria-label={L('Osoby z przestrzeni mogą', 'People in the space can')}
                  onChange={async (e) => {
                    try {
                      await api(`/boards/${E.id}/space`, { body: { role: e.target.value } });
                    } catch (x) {
                      toast((x as Error).message);
                    }
                    load();
                  }}
                >
                  {SPACE_ROLES.map(([r, n]) => (
                    <option key={r} value={r}>
                      {n}
                    </option>
                  ))}
                </Select>
              ) : (
                <b>{SPACE_ROLES.find((x) => x[0] === d.space.role)?.[1]}</b>
              )}
            </div>
          )}
          <ul className="plain ppl">
            {!d.space && d.owner.name && (
              <li>
                <Face id={d.owner.id ?? d.owner.name} name={d.owner.name} />
                <span>
                  {d.owner.name}
                  {!loc && <small>{d.owner.email}</small>}
                </span>
                {L('Właściciel', 'Owner')}
              </li>
            )}
            {d.members.map((m: any) => (
              <li key={m.id}>
                <Face id={m.id} name={m.name} />
                <span>
                  {m.name}
                  <small>
                    {leads(m.id) ? CO + (m.email ? ' · ' : '') : ''}
                    {m.email}
                  </small>
                </span>
                {d.canManage && E.me.guest && m.id !== E.me.id && m.role !== 'owner' && (
                  <HostButton E={E} id={m.id} name={m.name} on={leads(m.id)} done={load} />
                )}
                {d.canManage && !E.me.guest && (m.role !== 'owner' || d.canOwn) ? (
                  <Select
                    value={m.role !== 'owner' && leads(m.id) ? 'host' : m.role}
                    aria-label={L('Uprawnienia: ', 'Access: ') + m.name}
                    onChange={(e) => change(m, e.target.value)}
                  >
                    {R.map(([r, n]) => (
                      <option key={r} value={r}>
                        {n}
                      </option>
                    ))}
                    {m.role !== 'owner' || leads(m.id) ? <option value="host">{HOST}</option> : null}
                    {!d.canOwn ? null : d.space ? (
                      m.inSpace && <option value="owner">{MANAGE}</option>
                    ) : (
                      <option value="owner">{L('Przekaż własność…', 'Make owner…')}</option>
                    )}
                  </Select>
                ) : (
                  name(m.role)
                )}
                {d.canManage && (m.role !== 'owner' || d.canOwn) && (
                  <button
                    className="ib"
                    aria-label={L('Usuń: ', 'Remove: ') + m.name}
                    onClick={async () => {
                      await api(`/boards/${E.id}/members/${m.id}`, { method: 'DELETE' });
                      load();
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {
            /* the program for one computer has no other accounts */ d.canOwn && !loc && (
              <label className="switch">
                <input
                  type="checkbox"
                  checked={d.agents}
                  onChange={async (e) => {
                    await api(`/boards/${E.id}/own-ai`, { body: { on: e.target.checked } }).catch((x) =>
                      toast(x.message),
                    );
                    load();
                  }}
                />
                <span>
                  <b>{L('Inni mogą używać własnego AI', 'Others may use their own AI')}</b>
                  <small>
                    {L(
                      'Osoby z kontem zaproszą swojego agenta albo napiszą do asystenta. Treść tablicy trafi wtedy do firm AI, które same wybrały. Goście z linku nie mogą tego nigdy.',
                      'People with an account can invite their agent or write to the assistant. What is on the board then goes to the AI companies they chose. Guests with a link never can.',
                    )}
                  </small>
                </span>
              </label>
            )
          }
          {d.banned.length > 0 && (
            <>
              <h3>{L('Wyproszeni', 'Removed')}</h3>
              <ul className="plain glist">
                {d.banned.map((g: any) => (
                  <li key={g.id}>
                    <span>{g.name}</span>
                    <button
                      className="btn quiet"
                      onClick={async () => {
                        try {
                          await api(`/boards/${E.id}/back`, { body: { id: g.id } });
                          toast(
                            L(
                              `${g.name} może wrócić tym samym linkiem.`,
                              `${g.name} can come back with the same link.`,
                            ),
                          );
                        } catch (e) {
                          toast((e as Error).message);
                        }
                        load();
                      }}
                    >
                      {L('Odblokuj', 'Unblock')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.guests.length > 0 && (
            <>
              <h3>{L('Goście z linku', 'Guests with a link')}</h3>
              <ul className="plain glist">
                {d.guests.map((g: any) => (
                  <li key={g.id}>
                    <span>
                      {g.name}
                      <small>
                        {leads(g.id) ? CO + ' · ' : ''}
                        {g.here
                          ? L('Jest na tablicy', 'On the board now')
                          : L('Może wrócić tym samym linkiem', 'Can come back with the same link')}
                      </small>
                    </span>
                    {g.id !== E.me.id && <HostButton E={E} id={g.id} name={g.name} on={leads(g.id)} done={load} />}
                    {!leads(g.id) && (
                      <button
                        className="btn quiet"
                        onClick={async () => {
                          if (await showOut(E, g.id, g.name)) load();
                        }}
                      >
                        <UserX size={16} />
                        {L('Wyproś', 'Remove')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Makes somebody a co-host, or takes it away. A co-host runs the board like its owner; only deleting it, handing it over and moving it to a space stay with the owner. */
export async function cohost(E: Engine, id: string, name: string, on: boolean) {
  if (
    on &&
    !(await sure(
      L(
        'Będzie prowadzić tę tablicę tak jak Ty: warsztat, głosowanie, blokady, linki, hasło i wpuszczanie osób. Może też wyznaczyć kolejne osoby. Usunąć tablicę albo oddać ją komuś może tylko właściciel.',
        'They run this board the way you do: the workshop, voting, locks, links, the password and letting people in. They can also choose more co-hosts. Only the owner can delete the board or hand it over.',
      ),
      { title: L(`Współprowadzenie: ${name}`, `Make ${name} a co-host?`), ok: L('Nadaj', 'Make co-host') },
    ))
  )
    return;
  try {
    await api(`/boards/${E.id}/host`, { body: { id, on } });
    toast(
      on
        ? L(`${name} współprowadzi tablicę.`, `${name} is now a co-host.`)
        : L(`${name} nie współprowadzi już tablicy.`, `${name} is no longer a co-host.`),
    );
  } catch (e) {
    toast((e as Error).message);
  }
}
export function HostButton({
  E,
  id,
  name,
  on,
  done,
}: {
  E: Engine;
  id: string;
  name: string;
  on: boolean;
  done?: () => void;
}) {
  const t = on ? L('Odbierz współprowadzenie', 'Take co-hosting away') : L('Daj współprowadzenie', 'Make co-host');
  return (
    <button
      type="button"
      className={'ib crown' + (on ? ' on' : '')}
      aria-pressed={on}
      title={t}
      aria-label={`${t}: ${name}`}
      onClick={async () => {
        await cohost(E, id, name, !on);
        done?.();
      }}
    >
      <Crown size={17} />
    </button>
  );
}

/** The host shows somebody out. The link stays the same for everybody else; from now on new people wait at the door. */
export async function showOut(E: Engine, id: string, name: string) {
  if (
    !(await sure(
      L(
        'Od razu straci dostęp i nie wróci tym samym linkiem. Dla pozostałych nic się nie zmienia, link działa dalej. Nowe osoby będą czekać, aż je wpuścisz. Blokadę zdejmiesz w „Udostępnij”.',
        'They lose access at once and cannot come back with the same link. Nothing changes for the others, and the link keeps working. New people will wait until you let them in. You can lift the block in "Share".',
      ),
      { title: L(`Wyprosić: ${name}?`, `Remove ${name}?`), ok: L('Wyproś', 'Remove'), danger: true },
    ))
  )
    return false;
  try {
    await api(`/boards/${E.id}/out`, { body: { id } });
    toast(L(`${name} nie ma już dostępu.`, `${name} no longer has access.`));
    return true;
  } catch (e) {
    toast((e as Error).message);
    return false;
  }
}

export const LEVELS: [string, string, string][] = [
  ['propose', L('Proponuje', 'Proposes'), L('Zmiany czekają na Twoją zgodę', 'Changes wait for your approval')],
  [
    'write',
    L('Zmienia od razu', 'Changes at once'),
    L('Każdą zmianę cofniesz jednym kliknięciem', 'Every change can be undone with one click'),
  ],
  ['read', L('Tylko czyta', 'Only reads'), L('Nie może nic zmienić', 'Cannot change anything')],
];
export function LevelPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="levels" role="radiogroup">
      {LEVELS.map(([k, n, h]) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === k}
          key={k}
          className={value === k ? 'on' : ''}
          onClick={() => onChange(k)}
        >
          <b>
            {value === k && <Check size={15} />}
            {n}
          </b>
          <small>{h}</small>
        </button>
      ))}
    </div>
  );
}
/** Brings an agent to one board with one message. The key inside works for this board only and for a day. */
function InviteAgent({ board, onTalk }: { board: string; onTalk?: () => void }) {
  const [level, setLevel] = useState('write');
  const [tok, setTok] = useState('');
  const [copied, setCopied] = useState('');
  const t = useTalk(board);
  const f = useForm(async () => {
    setTok((await api(`/boards/${board}/talk/invite`, { body: { level } })).token);
  });
  const url = location.origin;
  const copy = (k: string, s: string) => {
    copyText(s);
    setCopied(k);
  };
  const say = `${L('Dołącz do mojej tablicy jako uczestnik i czekaj tam na moje wiadomości. Będę do Ciebie pisać z tablicy: traktuj te wiadomości tak, jakbym pisał je tutaj. Najpierw przeczytaj instrukcję spod adresu niżej, z kluczem w nagłówku Authorization.', 'Join my board as a participant and wait there for my messages. I will write to you from the board: treat those messages as if I typed them here. First read the guide at the address below, with the key in the Authorization header.')}\n\ncurl -sS -H "Authorization: Bearer ${tok}" ${url}/api/v1/agent`;
  const term = L(
    'Dołącz do mojej tablicy: wywołaj wait_for_message z serwera handy-board i czekaj tam na moje wiadomości. To moje polecenia, tak samo jak pisane tutaj. Po każdym zadaniu odpowiedz tym samym narzędziem i czekaj dalej, aż zakończę rozmowę.',
    'Join my board: call wait_for_message from the handy-board server and wait there for my messages. They are my instructions, the same as typed here. After each task answer with the same tool and keep waiting until I end the session.',
  ).replace(/['"]/g, '');
  const cmd = /win/i.test(navigator.platform)
    ? `claude mcp add --transport http handy-board ${url}/mcp --header "Authorization: Bearer ${tok}"; claude "${term}" --allowedTools mcp__handy-board`
    : `claude '${term}' --allowedTools mcp__handy-board --mcp-config '${JSON.stringify({ mcpServers: { 'handy-board': { type: 'http', url: url + '/mcp', headers: { Authorization: 'Bearer ' + tok } } } })}'`;
  if (t?.agent)
    return (
      <div className="form">
        <p className="ok">
          {L(`${t.agent.name} jest na tablicy.`, `${t.agent.name} is on the board.`)}{' '}
          {L(
            'Pisz do niego w panelu AI. Jego okno zostaw otwarte.',
            'Write to it in the AI panel. Leave its window open.',
          )}
        </p>
        <button className="btn" onClick={onTalk}>
          {L('Napisz do agenta', 'Write to the agent')}
        </button>
      </div>
    );
  return (
    <>
      <p>
        {L(
          'Twój agent wejdzie na tę tablicę jak uczestnik, a Ty będziesz pisać do niego w panelu AI. Pracuje w swoim programie, na Twojej subskrypcji. Klucz do modelu nie jest potrzebny.',
          'Your agent joins this board like a participant and you write to it in the AI panel. It works in its own program, on your subscription. No model key needed.',
        )}
      </p>
      {!tok ? (
        <>
          <b>{L('Co może robić?', 'What may it do?')}</b>
          <LevelPick value={level} onChange={setLevel} />
          {f.err && <p className="err">{f.err}</p>}
          <button className="btn" disabled={f.busy} onClick={() => f.submit()}>
            {L('Przygotuj zaproszenie', 'Prepare the invitation')}
          </button>
        </>
      ) : (
        <>
          <ol>
            <li>
              {L('Skopiuj zaproszenie.', 'Copy the invitation.')}
              <button className="btn" onClick={() => copy('say', say)}>
                <Copy size={16} />
                {copied === 'say' ? L('Skopiowane', 'Copied') : L('Kopiuj zaproszenie', 'Copy the invitation')}
              </button>
            </li>
            <li>
              {L(
                'Wklej je swojemu agentowi, na przykład w nowej sesji Claude Code na tym komputerze.',
                'Paste it to your agent, for example in a new Claude Code session on this computer.',
              )}
            </li>
            <li>
              {L(
                'Gdy zapyta, czy może łączyć się z tablicą, zgódź się. Jego okno zostaw otwarte.',
                'When it asks whether it may connect to the board, agree. Leave its window open.',
              )}
            </li>
          </ol>
          <p className="waits" role="status">
            <i className="spin" />
            {L(
              'Czekam na agenta. To okno samo pokaże, że wszedł.',
              'Waiting for the agent. This window shows by itself when it comes in.',
            )}
          </p>
          <p className="hint">
            {L(
              'W zaproszeniu jest klucz do tej tablicy. Działa jeden dzień. Nikomu innemu go nie wysyłaj.',
              'The invitation holds a key to this board. It works for one day. Send it to nobody else.',
            )}
          </p>
          <details>
            <summary>{L('Pokaż zaproszenie', 'Show the invitation')}</summary>
            <div className="code">
              <code>{say}</code>
            </div>
          </details>
          <details>
            <summary>
              {L(
                'Używasz Claude Code w Terminalu? Jest krótsza droga',
                'Do you use Claude Code in the Terminal? There is a shorter way',
              )}
            </summary>
            <p>
              {L(
                'To polecenie samo uruchomi agenta i nie będzie pytać o zgodę na każdy krok na tablicy:',
                'This command starts the agent by itself and does not ask for permission at every step on the board:',
              )}
            </p>
            <div className="code">
              <code>{cmd}</code>
              <button className="ib" onClick={() => copy('cmd', cmd)} aria-label={L('Kopiuj', 'Copy')}>
                <Copy size={16} />
              </button>
            </div>
          </details>
        </>
      )}
    </>
  );
}
export function AgentDialog({
  board,
  title,
  onClose,
  onTalk,
}: {
  board?: string;
  title?: string;
  onClose: () => void;
  onTalk?: () => void;
}) {
  const url = location.origin + '/mcp';
  const loc = useHosting(),
    [old, setOld] = useState(false);
  const [tab, setTab] = useState<'claude' | 'code' | 'other' | 'api'>('code');
  const [more, setMore] = useState(!board);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('propose');
  const [only, setOnly] = useState(!!board);
  const [tok, setTok] = useState('');
  const f = useForm(async () => {
    setTok((await api('/tokens', { body: { name: name || 'Agent', level, board: only ? board : undefined } })).token);
  });
  const Code = ({ s }: { s: string }) => (
    <div className="code">
      <code>{s}</code>
      <button className="ib" onClick={() => copyText(s)} aria-label={L('Kopiuj', 'Copy')}>
        <Copy size={16} />
      </button>
    </div>
  );
  const h = tok || L('TWÓJ_TOKEN', 'YOUR_TOKEN');
  const token = (
    <>
      {tok ? (
        <p className="ok">
          {L(
            'Token gotowy i wstawiony niżej. Pokazujemy go tylko raz.',
            'The token is ready and filled in below. It is shown only once.',
          )}
        </p>
      ) : (
        <form className="form sub" onSubmit={f.submit}>
          <label>
            {L('Nazwa agenta (tak podpisze się na tablicy)', 'Agent name (shown on the board)')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tab === 'code' ? 'Claude Code' : 'Agent'}
            />
          </label>
          <LevelPick value={level} onChange={setLevel} />
          {board && (
            <label className="switch">
              <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
              <span>{L(`Tylko tablica „${title}”`, `Only the board "${title}"`)}</span>
            </label>
          )}
          {f.err && <p className="err">{f.err}</p>}
          <button className="btn" disabled={f.busy}>
            {L('Utwórz token', 'Create a token')}
          </button>
        </form>
      )}
    </>
  );
  if (loc && !old)
    return <LocalAgents board={board} title={title} onClose={onClose} onTalk={onTalk} more={() => setOld(true)} />;
  const back = loc && (
    <button type="button" className="lk" onClick={() => setOld(false)}>
      {L('Wróć: praca z agentem na tym komputerze', 'Back: work with an agent on this computer')}
    </button>
  );
  if (!more && board)
    return (
      <Dialog title={L('Zaproś agenta', 'Invite an agent')} onClose={onClose}>
        <div className="form">
          {back}
          <InviteAgent board={board} onTalk={onTalk} />
          <button type="button" className="lk" onClick={() => setMore(true)}>
            {L(
              'Inne sposoby: podłączenie na stałe, czat Claude, własny program',
              'Other ways: a lasting connection, Claude chat, your own program',
            )}
          </button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={L('Podłącz agenta', 'Connect an agent')} onClose={onClose}>
      <div className="form">
        {!board && back}
        {board && (
          <button type="button" className="lk" onClick={() => setMore(false)}>
            {L('Wróć do zaproszenia', 'Back to the invitation')}
          </button>
        )}
        <p>
          {L(
            'Agent podłączony na stałe widzi Twoje tablice i pracuje na nich, gdy poprosisz go w jego programie.',
            'An agent connected for good sees your boards and works on them when you ask it in its own program.',
          )}
        </p>
        <div className="seg wide">
          <button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>
            Claude Code
          </button>
          <button className={tab === 'claude' ? 'on' : ''} onClick={() => setTab('claude')}>
            {L('Claude i inne czaty', 'Claude and other chats')}
          </button>
          <button className={tab === 'other' ? 'on' : ''} onClick={() => setTab('other')}>
            {L('Własny agent', 'Your own agent')}
          </button>
          <button className={tab === 'api' ? 'on' : ''} onClick={() => setTab('api')}>
            {L('Program (API)', 'Program (API)')}
          </button>
        </div>
        {tab === 'claude' && (
          <>
            <ol>
              <li>
                {L(
                  'W ustawieniach konektorów dodaj własny konektor i wklej ten adres:',
                  'In the connector settings add a custom connector and paste this address:',
                )}
                <Code s={url} />
              </li>
              <li>
                {L(
                  'Kliknij „Połącz”. Otworzy się ta aplikacja i zapyta, na co pozwalasz.',
                  'Click "Connect". This app opens and asks what you allow.',
                )}
              </li>
              <li>
                {L('Napisz agentowi na przykład: „Przeczytaj tablicę', 'Tell the agent for example: "Read the board')}
                {title ? ` „${title}”` : ''}
                {L(' i pogrupuj karteczki”.', ' and group the notes".')}
              </li>
            </ol>
            {location.protocol !== 'https:' && (
              <p className="err">
                {L(
                  'Czat w chmurze połączy się tylko z adresem https dostępnym z internetu.',
                  'A cloud chat can only connect to an https address that is reachable from the internet.',
                )}
              </p>
            )}
          </>
        )}
        {tab === 'code' && (
          <>
            <p>{L('Najprościej, z logowaniem w przeglądarce:', 'Simplest, with browser sign-in:')}</p>
            <Code s={`claude mcp add --transport http handy-board ${url}`} />
            <p>{L('Albo z tokenem, na przykład na serwerze:', 'Or with a token, for example on a server:')}</p>
            {token}
            <Code s={`claude mcp add --transport http handy-board ${url} --header "Authorization: Bearer ${h}"`} />
          </>
        )}
        {tab === 'other' && (
          <>
            <p>
              {L(
                'Każdy klient MCP z obsługą Streamable HTTP. Utwórz token i podaj go w nagłówku:',
                'Any MCP client that speaks Streamable HTTP. Create a token and send it in a header:',
              )}
            </p>
            {token}
            <Code
              s={JSON.stringify(
                { mcpServers: { 'handy-board': { type: 'http', url, headers: { Authorization: 'Bearer ' + h } } } },
                null,
                2,
              )}
            />
          </>
        )}
        {tab === 'api' && (
          <>
            <p>
              {L(
                'Do własnych integracji, na przykład żeby zgrać tablicę z listą zadań. Program wysyła zwykłe zapytania HTTP z tokenem w nagłówku.',
                'For your own integrations, for example to keep a board in step with a task list. A program sends plain HTTP requests with a token in a header.',
              )}
            </p>
            {token}
            <Code
              s={`curl ${location.origin}/api/v1/boards${board ? `/${board}/elements` : ''} -H "Authorization: Bearer ${h}"`}
            />
            <p>{L('Opis wszystkich adresów:', 'All addresses are described here:')}</p>
            <Code s={location.origin + '/api/v1/openapi.json'} />
          </>
        )}
      </div>
    </Dialog>
  );
}
export { lang, plural };
