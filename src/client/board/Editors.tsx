// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Engine } from './engine';
import { type El, FILLS, inkHex } from '../../shared/types';
import { bounds, route } from '../../shared/geometry';
import { tableLayout, textBox } from '../../shared/draw';
import { FAMILY, LH } from '../../shared/text';
import { DocEditor } from './DocEditor';
import { L } from '../i18n';
import { Dialog, useBoard } from '../ui';
import { Swatches } from './Rail';
import { keeps, shade } from '../../shared/night';
import { merge3 } from '../../shared/ops';
import { night } from '../look';

/** Whether the browser has a field for plain text only. Older ones (Firefox before 2025) do not know the word and would leave the field dead; there the field takes anything and `plainOnly` keeps it plain. */
const PLAIN = (() => {
  try {
    const d = document.createElement('div');
    d.contentEditable = 'plaintext-only';
    return d.contentEditable === 'plaintext-only';
  } catch {
    return false;
  }
})();
/** Puts plain text where the cursor is. Lines are parted the way the field itself parts them, so reading the text back gives the same. */
function insertPlain(t: string) {
  if (PLAIN) return void document.execCommand('insertText', false, t);
  t.split(/\r\n|\r|\n/).forEach((line, i) => {
    if (i && !document.execCommand('insertLineBreak')) document.execCommand('insertHTML', false, '<br>');
    if (line) document.execCommand('insertText', false, line);
  });
}
/** Makes a field that takes anything behave like one for plain text: Enter is a line break and not a new block, nothing can be made bold or slanted by a shortcut, and what is dropped or pasted comes in as text only. */
function plainOnly(d: HTMLElement) {
  const put = (e: Event, t: string) => {
    e.preventDefault();
    insertPlain(t);
  };
  const before = (e: InputEvent) => {
    const k = e.inputType;
    if (k === 'insertParagraph') put(e, '\n');
    else if (
      k.startsWith('format') ||
      k === 'insertHorizontalRule' ||
      k === 'insertOrderedList' ||
      k === 'insertUnorderedList'
    )
      e.preventDefault();
    else if (k === 'insertFromPaste' || k === 'insertFromYank' || k === 'insertReplacementText') {
      const t = e.dataTransfer?.getData('text/plain');
      if (t != null && e.dataTransfer?.types.includes('text/html')) put(e, t);
    }
  };
  // text dragged in from elsewhere: only its words, at the place it was dropped. Dragging inside the field moves plain text and stays as it is.
  let own = false;
  const start = () => {
    own = true;
  };
  const end = () => {
    own = false;
  };
  const drop = (e: DragEvent) => {
    if (own || !e.dataTransfer) return;
    const t = e.dataTransfer.getData('text/plain');
    e.preventDefault();
    if (!t) return;
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    const at = doc.caretPositionFromPoint?.(e.clientX, e.clientY),
      old = at ? null : doc.caretRangeFromPoint?.(e.clientX, e.clientY),
      g = document.createRange();
    if (at) g.setStart(at.offsetNode, at.offset);
    else if (old) g.setStart(old.startContainer, old.startOffset);
    const found = !!(at || old) && d.contains(g.startContainer);
    if (!found) g.selectNodeContents(d); /* then at the end */
    g.collapse(found);
    d.focus({ preventScroll: true });
    const s = getSelection();
    s?.removeAllRanges();
    s?.addRange(g);
    insertPlain(t);
  };
  const key = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) e.preventDefault();
  };
  d.addEventListener('beforeinput', before);
  d.addEventListener('dragstart', start);
  d.addEventListener('dragend', end);
  d.addEventListener('drop', drop);
  d.addEventListener('keydown', key);
  return () => {
    d.removeEventListener('beforeinput', before);
    d.removeEventListener('dragstart', start);
    d.removeEventListener('dragend', end);
    d.removeEventListener('drop', drop);
    d.removeEventListener('keydown', key);
  };
}

/** Edits text right on the board. The element changes while you type, so everyone sees it live. */
export function TextEditor({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'els', 'ui');
  const r = useRef<HTMLDivElement>(null);
  const ed = E.editing;
  const e = ed ? E.els.get(ed.id) : undefined;
  const read = (x: El) => (ed?.cell ? x.cells?.[ed.cell[0]]?.[ed.cell[1]] : x.text) ?? '';
  const had = useRef('');
  const typed = () => {
    const t = r.current!.innerText.replace(/\u00a0/g, ' ');
    return t.endsWith('\n') ? t.slice(0, -1) : t;
  };
  useLayoutEffect(() => {
    const d = r.current;
    if (!d || !e || e.t === 'doc') return;
    d.innerText = read(e);
    had.current = typed();
    d.focus({ preventScroll: true });
    const s = getSelection(),
      g = document.createRange();
    g.selectNodeContents(d);
    if (e.t !== 'frame' && !ed!.cell) g.collapse(false);
    s?.removeAllRanges();
    s?.addRange(g);
    if (E.typed) {
      insertPlain(E.typed);
      E.typed = '';
    }
    if (!PLAIN) return plainOnly(d);
  }, []);
  const seen = E.size.h + ':' + (e ? e.h : 0);
  useEffect(() => {
    const d = r.current?.parentElement,
      s = d?.closest('.stage');
    if (!d || !s) return;
    const a = d.getBoundingClientRect(),
      b = s.getBoundingClientRect();
    E.keepClear({ x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height });
  }, [seen]);
  if (!ed || !e) return null;
  if (e.t === 'doc') return <DocEditor E={E} e={e} />;
  const z = E.cam.z;
  const c = ed.cell;
  // what somebody else wrote here meanwhile (after a break in the network) stays: only the difference since the last key goes in
  const write = () => {
    if (E.editing !== ed) return;
    const cur = E.els.get(ed.id);
    if (!cur) return;
    const now = typed();
    if (now === had.current) return;
    const t = merge3(had.current, now, read(cur));
    had.current = now;
    E.typing();
    if (c) {
      const cells = (cur.cells ?? []).map((x) => [...x]);
      while (cells.length <= c[0]) cells.push([]);
      while (cells[c[0]].length <= c[1]) cells[c[0]].push('');
      cells[c[0]][c[1]] = t;
      E.patch([ed.id], { cells }, false);
    } else E.patch([ed.id], { text: t }, false);
  };
  const go = (dr: number, dc: number) => {
    const n = e.cells?.length ?? 1,
      m = Math.max(...(e.cells ?? [['']]).map((x) => x.length));
    let R = c![0] + dr,
      C = c![1] + dc;
    if (C >= m) {
      C = 0;
      R++;
    }
    if (C < 0) {
      C = m - 1;
      R--;
    }
    if (R < 0) return;
    if (R >= n) E.patch([e.id], { cells: [...(e.cells ?? []), Array(m).fill('')] }, false);
    E.edit(e.id, [R, C]);
  };
  // the field lets go of the keyboard at once, so the next key is not typed into a note that is already closed
  const done = () => {
    write();
    r.current?.blur();
    E.stopEdit();
  };
  const key = (k: React.KeyboardEvent) => {
    k.stopPropagation();
    if (k.key === 'Escape') {
      k.preventDefault();
      done();
    } else if (k.key === 'Enter' && (k.metaKey || k.ctrlKey || e.t === 'frame' || (e.t === 'line' && !k.shiftKey))) {
      k.preventDefault();
      done();
    } else if (k.key === 'Tab') {
      k.preventDefault();
      if (c) go(0, k.shiftKey ? -1 : 1);
      else {
        done();
        E.branch(k.shiftKey);
      }
    } else if (c && k.key === 'Enter' && !k.shiftKey) {
      k.preventDefault();
      go(1, 0);
    } else if ((k.metaKey || k.ctrlKey) && k.key.toLowerCase() === 'b' && !c) {
      k.preventDefault();
      E.patch([e.id], { bold: e.bold ? undefined : true }, false);
    }
  };
  const paste = (p: React.ClipboardEvent) => {
    p.stopPropagation();
    p.preventDefault();
    insertPlain(p.clipboardData.getData('text/plain'));
  };
  let box: { x: number; y: number; w: number; h: number },
    fs = 16,
    font = FAMILY.sans,
    color = '#16231F',
    align: any = 'left',
    v = 'flex-start',
    bold = false,
    bg = 'transparent',
    nowrap = false;
  if (e.t === 'line') {
    const m = route(e, E.get).mid;
    box = { x: m.x - 100, y: m.y - 14, w: 200, h: 28 };
    fs = e.fs || 14;
    align = 'center';
    v = 'center';
    bg = '#F4F7F5';
  } else if (e.t === 'frame') {
    box = { x: e.x, y: e.y - 30, w: Math.max(200, e.w), h: 26 };
    fs = 18;
    bold = true;
    bg = '#F4F7F5';
    nowrap = true;
  } else if (c) {
    const l = tableLayout(e);
    const x = e.x + l.cols.slice(0, c[1]).reduce((a, b) => a + b, 0),
      y = e.y + l.rows.slice(0, c[0]).reduce((a, b) => a + b, 0);
    box = { x, y, w: l.cols[c[1]] ?? 100, h: l.rows[c[0]] ?? 34 };
    fs = l.fs;
    bold = c[0] === 0 && e.head !== false;
    bg = '#fff';
  } else {
    const b = textBox(e);
    box = { x: e.x + b.x, y: e.y + b.y, w: b.w, h: b.h };
    fs = b.fs;
    color = b.color;
    font = FAMILY[e.font ?? 'sans'];
    align = e.align ?? (e.t === 'text' ? 'left' : 'center');
    v = e.t === 'text' || e.valign === 'top' ? 'flex-start' : e.valign === 'bottom' ? 'flex-end' : 'center';
    bold = !!e.bold;
    nowrap = e.t === 'text' && !!e.aw;
  }
  const dark = night();
  if (dark && !(e.t !== 'line' && keeps(e, E.order, E.get))) {
    color = shade(color, dark, true);
    if (bg !== 'transparent') bg = shade(bg === '#fff' ? '#FFFFFF' : bg, dark);
  }
  const p = E.toScreen({ x: box.x, y: box.y });
  const cen = e.r && !c ? E.toScreen({ x: e.x + e.w / 2, y: e.y + e.h / 2 }) : null;
  return (
    <div
      className={'te' + (c ? ' cell' : '')}
      style={{
        left: p.x,
        top: p.y,
        width: nowrap ? 'max-content' : box.w * z,
        minWidth: nowrap ? Math.max(40, box.w * z) : undefined,
        height: box.h * z,
        justifyContent: v,
        transform: cen ? `rotate(${e.r}deg)` : undefined,
        transformOrigin: cen ? `${cen.x - p.x}px ${cen.y - p.y}px` : undefined,
        background: bg,
        padding: c ? `${8 * z}px ${10 * z}px` : 0,
      }}
      onPointerDown={(q) => q.stopPropagation()}
    >
      <div
        ref={r}
        contentEditable={PLAIN ? 'plaintext-only' : true}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={L('Tekst', 'Text')}
        data-ph={e.t === 'text' ? L('Pisz…', 'Type…') : ''}
        onInput={write}
        onKeyDown={key}
        onPaste={paste}
        onBlur={() =>
          setTimeout(() => {
            if (
              E.editing === ed &&
              !document.hidden &&
              !r.current?.contains(document.activeElement) &&
              !(document.activeElement as HTMLElement)?.closest?.('.ctx')
            )
              E.stopEdit();
          }, 120)
        }
        style={{
          fontSize: fs * z,
          lineHeight: LH,
          fontFamily: `"${font}",sans-serif`,
          fontWeight: bold ? 700 : 400,
          fontStyle: e.italic ? 'italic' : undefined,
          color,
          textAlign: align,
          whiteSpace: nowrap ? 'pre' : 'pre-wrap',
          caretColor: dark ? color : inkHex('blue'),
        }}
      />
    </div>
  );
}

export function CardDialog({ E }: { E: Engine }) {
  const id = E.cardOpen!;
  const e = E.els.get(id);
  const [f, setF] = useState(() => ({
    text: e?.text ?? '',
    desc: e?.desc ?? '',
    who: e?.who ?? '',
    due: e?.due ?? '',
    tags: (e?.tags ?? []).join(', '),
    status: e?.status ?? 'todo',
    color: e?.color ?? 'white',
  }));
  const was = useRef(f);
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus(), []);
  if (!e) return null;
  // only what was changed here is written, so nothing another person did meanwhile gets lost
  const store = () => {
    const all: any = {
      text: f.text.trim(),
      desc: f.desc.trim() || undefined,
      who: f.who.trim().replace(/^@/, '') || undefined,
      due: f.due.trim() || undefined,
      tags: f.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12),
      status: f.status,
      color: f.color,
    };
    const p: any = {};
    for (const k in all) if ((f as any)[k] !== (was.current as any)[k]) p[k] = all[k];
    if (Object.keys(p).length) E.patch([id], p);
  };
  E.saveCard = store;
  const save = () => {
    store();
    E.closeCard();
  };
  const set = (k: string) => (x: { target: { value: string } }) => {
    E.typing();
    setF({ ...f, [k]: x.target.value });
  };
  return (
    <Dialog title={L('Karta zadania', 'Task card')} onClose={save}>
      <form
        className="form"
        onSubmit={(x) => {
          x.preventDefault();
          save();
        }}
      >
        <label>
          {L('Co jest do zrobienia?', 'What needs doing?')}
          <textarea
            ref={first}
            rows={2}
            value={f.text}
            onChange={set('text')}
            onKeyDown={(k) => {
              if (k.key === 'Enter' && !k.shiftKey) {
                k.preventDefault();
                save();
              }
            }}
          />
        </label>
        <label>
          {L('Szczegóły', 'Details')}
          <textarea rows={4} value={f.desc} onChange={set('desc')} />
        </label>
        <div className="row">
          <label>
            {L('Kto', 'Who')}
            <input value={f.who} onChange={set('who')} />
          </label>
          <label>
            {L('Termin', 'Due')}
            <input type="date" value={f.due} onChange={set('due')} />
          </label>
        </div>
        <label>
          {L('Etykiety, po przecinku', 'Tags, comma separated')}
          <input value={f.tags} onChange={set('tags')} />
        </label>
        <div className="seg wide">
          {(
            [
              ['todo', L('Do zrobienia', 'To do')],
              ['doing', L('W toku', 'Doing')],
              ['done', L('Gotowe', 'Done')],
            ] as const
          ).map(([k, l]) => (
            <button
              type="button"
              key={k}
              className={f.status === k ? 'on' : ''}
              onClick={() => setF({ ...f, status: k })}
            >
              {l}
            </button>
          ))}
        </div>
        <Swatches of={FILLS} value={f.color} onPick={(color) => setF({ ...f, color })} />
        <footer>
          <button className="btn">{L('Zapisz', 'Save')}</button>
        </footer>
      </form>
    </Dialog>
  );
}
export { bounds };
