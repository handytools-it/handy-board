// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { shade } from '../../shared/night';
import { night } from '../look';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  Bold,
  Check,
  Maximize2,
  Minimize2,
  Heading1,
  Heading2,
  Heading3,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
} from 'lucide-react';
import type { Engine } from './engine';
import { type El, inkHex } from '../../shared/types';
import { FAMILY, LH, textW } from '../../shared/text';
import {
  DOC_HEAD,
  DOC_PAD,
  docBlocks,
  docMarks,
  docText,
  inline,
  piecesMd,
  type DocBlock,
  type DocKind,
  type Piece,
} from '../../shared/doc';
import { merge3 } from '../../shared/ops';
import { L } from '../i18n';

// The document is edited the way it looks. Every line is one <div data-k="kind" data-l="list depth">, with <b> and <i> inside.
// The stored text keeps its simple marks (# heading, - item, **bold**), so agents and files stay the same.
const kindOf = (b: HTMLElement) => (b.dataset.k as DocKind) || 'p';
const depth = (b: HTMLElement) => Math.max(0, Math.min(3, +(b.dataset.l ?? 0) || 0));
const isList = (b: HTMLElement) => kindOf(b) === 'ul' || kindOf(b) === 'ol';

function blockEl(b: DocBlock): HTMLElement {
  const d = document.createElement('div');
  d.dataset.k = b.k;
  d.dataset.l = String(b.l);
  if (b.c) d.dataset.c = '1';
  for (const p of inline(b.s)) {
    let n: Node = document.createTextNode(p.s);
    if (p.i) {
      const i = document.createElement('i');
      i.append(n);
      n = i;
    }
    if (p.b && b.k[0] !== 'h') {
      const s = document.createElement('b');
      s.append(n);
      n = s;
    }
    d.append(n);
  }
  if (!b.s) d.append(document.createElement('br'));
  return d;
}
function pieces(n: Node, b = false, i = false, out: Piece[] = []): Piece[] {
  for (const c of n.childNodes) {
    if (c.nodeType === 3)
      out.push({ s: (c.textContent ?? '').replace(/[\u00a0\n]/g, ' '), b: b || undefined, i: i || undefined });
    else if (c.nodeType === 1) {
      const t = (c as Element).tagName;
      if (t !== 'BR') pieces(c, b || t === 'B' || t === 'STRONG', i || t === 'I' || t === 'EM', out);
    }
  }
  return out;
}
const blocksOf = (root: HTMLElement) => [...root.children] as HTMLElement[];
const read = (root: HTMLElement): DocBlock[] =>
  blocksOf(root).map((b) => {
    const k = kindOf(b);
    return {
      k,
      l: isList(b) ? depth(b) : 0,
      s: piecesMd(pieces(b).map((p) => (k[0] === 'h' ? { ...p, b: undefined } : p))).trim(),
      c: b.dataset.c && !isList(b) ? true : undefined,
    };
  });

/** Keeps the simple shape after the browser has had its way: only line blocks at the top, only bold and italic inside. */
function tidy(root: HTMLElement) {
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && (n as Element).tagName === 'DIV') continue;
    const d = document.createElement('div');
    d.dataset.k = 'p';
    d.dataset.l = '0';
    root.insertBefore(d, n);
    d.append(n);
  }
  root.querySelectorAll(':scope > div div').forEach((d) => d.replaceWith(...d.childNodes));
  root.querySelectorAll('span, font, u, a').forEach((s) => s.replaceWith(...s.childNodes));
  if (!root.children.length) {
    const d = blockEl({ k: 'p', l: 0, s: '' });
    root.append(d);
    getSelection()?.collapse(d, 0);
  }
  for (const b of blocksOf(root)) {
    if (!b.dataset.k) b.dataset.k = 'p';
    if (!b.childNodes.length) b.append(document.createElement('br'));
  }
}
/** Sizes and spacing follow the same numbers as the drawing in shared/doc.ts, so the page does not jump when editing ends. */
function dress(root: HTMLElement, z: number) {
  const bl = blocksOf(root);
  const now = bl.length === 1 ? bl : chosen(root);
  const marks = docMarks(bl.map((b) => ({ k: kindOf(b), l: depth(b) })));
  let first = true;
  bl.forEach((b, n) => {
    const k = kindOf(b),
      h = k[0] === 'h' ? DOC_HEAD[+k[1] - 1] : null,
      fs = h ? h.fs : 15,
      st = b.style,
      mark = marks[n];
    st.fontSize = fs * z + 'px';
    st.fontWeight = h ? '700' : '400';
    st.textAlign = b.dataset.c && !isList(b) ? 'center' : '';
    if (k === 'p' && !b.textContent && now.includes(b)) {
      st.lineHeight = String(LH);
      st.padding = '0';
      delete b.dataset.m;
      return;
    } // the line with the caret is as tall as the text that will come
    if (k === 'p' && !b.textContent) {
      st.lineHeight = 9 * z + 'px';
      st.padding = '0';
      delete b.dataset.m;
      return;
    }
    const ind = mark ? 6 + depth(b) * 24 : 0,
      mw = mark ? Math.max(16, textW(mark, fs) + 7) : 0,
      before = h && !first ? h.before : 0;
    first = false;
    st.lineHeight = String(LH);
    st.padding = `${before * z}px 0 ${(h ? h.after : mark ? 4 : 6) * z}px ${(ind + mw) * z}px`;
    st.setProperty('--ml', ind * z + 'px');
    st.setProperty('--mt', before * z + 'px');
    if (mark) b.dataset.m = mark;
    else delete b.dataset.m;
  });
  root.classList.toggle('blank', bl.length === 1 && kindOf(bl[0]) === 'p' && !bl[0].textContent);
}
function chosen(root: HTMLElement): HTMLElement[] {
  const s = getSelection();
  if (!s?.rangeCount) return [];
  const r = s.getRangeAt(0);
  if (!root.contains(r.startContainer)) return [];
  const all = blocksOf(root);
  const at = (n: Node, o: number) => {
    if (n === root) return all[Math.min(o, all.length - 1)];
    let x: Node | null = n;
    while (x && x.parentNode !== root) x = x.parentNode;
    return x as HTMLElement | null;
  };
  const a = at(r.startContainer, r.startOffset),
    b = at(r.endContainer, r.endOffset);
  if (!a || !b) return [];
  return all.slice(all.indexOf(a), all.indexOf(b) + 1);
}
function atStart(b: HTMLElement) {
  const s = getSelection();
  if (!s?.rangeCount || !s.isCollapsed) return false;
  const r = document.createRange();
  r.selectNodeContents(b);
  r.setEnd(s.anchorNode!, s.anchorOffset);
  return r.toString() === '';
}
function caretEnd(b: HTMLElement) {
  const g = document.createRange();
  g.selectNodeContents(b);
  g.collapse(!!b.textContent ? false : true);
  const s = getSelection();
  s?.removeAllRanges();
  s?.addRange(g);
}

export function DocEditor({ E, e }: { E: Engine; e: El }) {
  const r = useRef<HTMLDivElement>(null);
  /** `typed`: the text as this editor last had it; `kept`: the text of the element after that; `apart`: somebody else has changed it since, so the two differ. */
  const had = useRef({ typed: '', kept: '', apart: false });
  const ed = E.editing!;
  const big = E.docBig;
  const z = big ? Math.max(0.6, Math.min(1.7, Math.min(innerWidth - 24, 1000) / e.w)) : E.cam.z;
  const zr = useRef(z);
  zr.current = z;
  const line = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState({ k: 'p' as DocKind, b: false, i: false, c: false });
  const look = () => {
    const d = r.current;
    if (!d) return;
    const b = chosen(d)[0];
    if (!b) return;
    if (line.current !== b) {
      line.current = b;
      dress(d, zr.current);
    }
    const n = {
      c: !!b.dataset.c,
      k: kindOf(b),
      b: b.dataset.k![0] !== 'h' && document.queryCommandState('bold'),
      i: document.queryCommandState('italic'),
    };
    setAt((o) => (o.k === n.k && o.b === n.b && o.i === n.i && o.c === n.c ? o : n));
  };
  const write = () => {
    const d = r.current;
    if (!d || E.editing !== ed) return;
    const s = getSelection();
    const keep =
      s?.anchorNode && s.focusNode && d.contains(s.anchorNode)
        ? ([s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] as const)
        : null;
    tidy(d);
    if (
      keep &&
      s &&
      keep[0].isConnected &&
      keep[2].isConnected &&
      (s.anchorNode !== keep[0] || s.anchorOffset !== keep[1])
    ) {
      try {
        s.setBaseAndExtent(...keep);
      } catch {
        /* the place is gone, the browser keeps its own */
      }
    }
    dress(d, zr.current);
    E.typing();
    // what somebody else wrote here meanwhile (after a break in the network) stays: then only the difference since the last key goes in
    const now = docText(read(d)),
      cur = E.els.get(ed.id)?.text ?? '',
      h = had.current;
    if (now === h.typed) return look();
    if (cur !== h.kept) h.apart = true;
    const text = h.apart ? merge3(h.typed, now, cur) : now;
    E.patch([ed.id], { text }, false);
    had.current = { typed: now, kept: E.els.get(ed.id)?.text ?? text, apart: h.apart };
    look();
  };
  useLayoutEffect(() => {
    const d = r.current!;
    d.replaceChildren(...docBlocks(e.text ?? '').map(blockEl));
    tidy(d);
    dress(d, zr.current);
    had.current = { typed: docText(read(d)), kept: e.text ?? '', apart: false };
    d.focus({ preventScroll: true });
    caretEnd(d.lastElementChild as HTMLElement);
    try {
      document.execCommand('styleWithCSS', false, 'false');
    } catch {
      /* an old browser keeps its default */
    }
    if (E.typed) {
      document.execCommand('insertText', false, E.typed);
      E.typed = '';
    }
    look();
    document.addEventListener('selectionchange', look);
    return () => document.removeEventListener('selectionchange', look);
  }, []);
  useLayoutEffect(() => {
    if (r.current) dress(r.current, z);
  }, [z]);
  const seen = E.size.h + ':' + e.h;
  useEffect(() => {
    if (big) return;
    const d = r.current?.parentElement,
      s = d?.closest('.stage');
    if (!d || !s) return;
    const a = d.getBoundingClientRect(),
      b = s.getBoundingClientRect();
    E.keepClear({ x: a.left - b.left, y: a.top - b.top, w: a.width, h: Math.min(a.height, 200) });
  }, [seen]);

  const done = () => {
    write();
    r.current?.blur();
    E.stopEdit();
  };
  const lower = (b: HTMLElement) => {
    if (isList(b) && depth(b) > 0) b.dataset.l = String(depth(b) - 1);
    else {
      b.dataset.k = 'p';
      b.dataset.l = '0';
    }
  };
  const kind = (k: DocKind) => {
    const d = r.current!;
    const bl = chosen(d);
    if (!bl.length) return;
    const off = bl.every((b) => kindOf(b) === k);
    for (const b of bl) {
      b.dataset.k = off ? 'p' : k;
      if (off || (k !== 'ul' && k !== 'ol')) b.dataset.l = '0';
    }
    write();
  };
  const middle = () => {
    const bl = chosen(r.current!).filter((b) => !isList(b));
    if (!bl.length) return;
    const off = bl.every((b) => b.dataset.c);
    for (const b of bl) {
      if (off) delete b.dataset.c;
      else b.dataset.c = '1';
    }
    write();
  };
  const size = (on: boolean) => {
    E.docBig = on;
    E.emit('ui');
    r.current?.focus({ preventScroll: true });
  };
  /** A press beside the text puts the caret at the end of the nearest line instead of doing nothing. */
  const beside = (q: React.PointerEvent) => {
    q.stopPropagation();
    const d = r.current!;
    if (d.contains(q.target as Node) && q.target !== d) return;
    q.preventDefault();
    d.focus({ preventScroll: true });
    const bl = blocksOf(d);
    caretEnd(bl.find((b) => b.getBoundingClientRect().bottom >= q.clientY) ?? bl[bl.length - 1]);
    look();
  };
  const indent = (by: number) => {
    const bl = chosen(r.current!).filter(isList);
    if (!bl.length) return;
    for (const b of bl) b.dataset.l = String(Math.max(0, Math.min(3, depth(b) + by)));
    write();
  };
  const input = (ev: React.FormEvent) => {
    const d = r.current!;
    const t = (ev.nativeEvent as InputEvent).inputType;
    const b = chosen(d)[0];
    if (b && t === 'insertParagraph' && kindOf(b)[0] === 'h' && !b.textContent) {
      b.dataset.k = 'p';
    } else if (b && t === 'insertText' && kindOf(b) === 'p') {
      // "# ", "- " or "1. " typed at the start of a line turns it into a heading or a list, for people who are used to it
      const m = (b.textContent ?? '').match(/^(#{1,3}|[-*•]|\d{1,3}[.)])[ \u00a0]$/);
      if (m) {
        b.dataset.k = m[1][0] === '#' ? 'h' + m[1].length : /\d/.test(m[1]) ? 'ol' : 'ul';
        b.dataset.l = '0';
        b.replaceChildren(document.createElement('br'));
        getSelection()?.collapse(b, 0);
      }
    }
    write();
  };
  const key = (k: React.KeyboardEvent) => {
    k.stopPropagation();
    const d = r.current!;
    const mod = k.metaKey || k.ctrlKey;
    const b = chosen(d)[0];
    const c = k.key.toLowerCase();
    if (k.key === 'Escape' || (k.key === 'Enter' && mod)) {
      k.preventDefault();
      done();
    } else if (k.key === 'Enter' && k.shiftKey) {
      k.preventDefault();
      document.execCommand('insertParagraph');
    } else if (k.key === 'Enter' && b && !b.textContent && kindOf(b) !== 'p') {
      k.preventDefault();
      lower(b);
      write();
    } else if (k.key === 'Backspace' && b && kindOf(b) !== 'p' && atStart(b)) {
      k.preventDefault();
      lower(b);
      write();
    } else if (k.key === 'Tab') {
      k.preventDefault();
      indent(k.shiftKey ? -1 : 1);
    } else if (mod && (c === 'b' || c === 'i')) {
      k.preventDefault();
      document.execCommand(c === 'b' ? 'bold' : 'italic');
      write();
    }
  };
  const paste = (p: React.ClipboardEvent) => {
    p.stopPropagation();
    p.preventDefault();
    const t = p.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n+$/, '');
    const d = r.current!;
    const cur = chosen(d).pop();
    if (!t.includes('\n') || !cur) {
      document.execCommand('insertText', false, t);
      return;
    }
    // several lines come in as lines of the document, with their headings and lists
    const fresh = docBlocks(t).map(blockEl);
    if (cur.textContent) cur.after(...fresh);
    else cur.replaceWith(...fresh);
    caretEnd(fresh[fresh.length - 1]);
    write();
  };
  const T = (icon: any, label: string, on: boolean, f: () => void) => (
    <button
      className={'ib' + (on ? ' on' : '')}
      aria-label={label}
      title={label}
      aria-pressed={on}
      onMouseDown={(q) => q.preventDefault()}
      onClick={() => {
        r.current?.focus({ preventScroll: true });
        f();
      }}
    >
      {icon}
    </button>
  );
  const top = E.toScreen({ x: e.x, y: e.y });
  return (
    <div
      className={big ? 'docbig' : 'docin'}
      onPointerDown={(q) => {
        if (big && q.target === q.currentTarget) {
          q.preventDefault();
          done();
        }
      }}
    >
      <div
        className="ctx docbar"
        role="toolbar"
        aria-label={L('Formatowanie dokumentu', 'Document formatting')}
        style={big ? undefined : { left: Math.max(8, Math.min(top.x, E.size.w - 580)), top: Math.max(8, top.y - 50) }}
        onPointerDown={(q) => q.stopPropagation()}
      >
        {T(<Pilcrow size={18} />, L('Zwykły tekst', 'Plain text'), at.k === 'p', () => kind('p'))}
        {T(<Heading1 size={18} />, L('Tytuł', 'Title'), at.k === 'h1', () => kind('h1'))}
        {T(<Heading2 size={18} />, L('Nagłówek', 'Heading'), at.k === 'h2', () => kind('h2'))}
        {T(<Heading3 size={18} />, L('Mały nagłówek', 'Small heading'), at.k === 'h3', () => kind('h3'))}
        <span className="sep" />
        {T(<Bold size={18} />, L('Pogrubienie', 'Bold') + ' (Ctrl+B)', at.b, () => {
          document.execCommand('bold');
          write();
        })}
        {T(<Italic size={18} />, L('Kursywa', 'Italic') + ' (Ctrl+I)', at.i, () => {
          document.execCommand('italic');
          write();
        })}
        <span className="sep" />
        {T(<List size={18} />, L('Lista z punktami', 'Bullet list'), at.k === 'ul', () => kind('ul'))}
        {T(<ListOrdered size={18} />, L('Lista z numerami', 'Numbered list'), at.k === 'ol', () => kind('ol'))}
        {T(<AlignCenter size={18} />, L('Na środku', 'Centred'), at.c, middle)}
        {T(<IndentDecrease size={18} />, L('Mniejsze wcięcie', 'Less indent') + ' (Shift+Tab)', false, () =>
          indent(-1),
        )}
        {T(<IndentIncrease size={18} />, L('Większe wcięcie', 'More indent') + ' (Tab)', false, () => indent(1))}
        <span className="sep" />
        {T(
          big ? <Minimize2 size={18} /> : <Maximize2 size={18} />,
          big ? L('Wróć na tablicę, pisz dalej', 'Back to the board, keep writing') : L('Duży ekran', 'Big screen'),
          false,
          () => size(!big),
        )}
        {T(<Check size={18} />, L('Gotowe', 'Done') + ' (Esc)', false, done)}
      </div>
      <div
        className="te docpage"
        style={{
          ...(big ? {} : { left: top.x, top: top.y }),
          width: e.w * z,
          minHeight: e.h * z,
          padding: DOC_PAD * z,
          background: night() ? shade('#FFFFFF') : '#fff',
          display: 'block',
        }}
        onPointerDown={beside}
      >
        <div
          ref={r}
          className="doced"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={L('Dokument', 'Document')}
          data-ph={L('Pisz…', 'Type…')}
          onInput={input}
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
            minHeight: (e.h - 2 * DOC_PAD) * z,
            fontFamily: `"${FAMILY.sans}",sans-serif`,
            color: night() ? shade('#16231F') : '#16231F',
            whiteSpace: 'pre-wrap',
            caretColor: night() ? shade('#16231F') : inkHex('blue'),
          }}
        />
      </div>
    </div>
  );
}
