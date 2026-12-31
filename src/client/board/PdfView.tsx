// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Download, LayoutGrid, Minus, Pin, Plus, StickyNote, X } from 'lucide-react';
import type { Engine } from './engine';
import { openDoc, TextLayer, type Doc } from './pdfdoc';
import { L } from '../i18n';
import { ask, toast, useBoard, useHold } from '../ui';

/** Reading view of a PDF over the board. Everyone turns pages here for themselves; the page on the board stays put until somebody pins another one. */
export default function PdfView({ E }: { E: Engine }) {
  useBoard(E, 'ui', 'els');
  const id = E.pdfOpen!.id;
  const e = E.els.get(id);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [err, setErr] = useState('');
  const [sizes, setSizes] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [cur, setCur] = useState(E.pdfOpen!.page);
  const [sel, setSel] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const close = () => {
    E.pdfOpen = null;
    E.emit('ui');
  };
  // the view covers the board: the keyboard stays here, and goes back to where it was when the view closes
  useHold(root, { whole: true, shut: close });
  useEffect(() => {
    let on = true;
    if (!e?.src) return;
    openDoc(e.src)
      .then(async (d) => {
        const v = (await d.getPage(1)).getViewport({ scale: 1 });
        if (on) {
          setSizes({ w: v.width, h: v.height });
          setDoc(d);
        }
      })
      .catch(() => on && setErr(L('Nie udało się wczytać dokumentu.', 'The document could not be loaded.')));
    return () => {
      on = false;
    };
  }, [e?.src]);
  useEffect(() => {
    root.current?.focus();
    const b = box.current!;
    const ro = new ResizeObserver(() => setWidth(b.clientWidth));
    ro.observe(b);
    const s = () => {
      const t = getSelection();
      setSel(t && !t.isCollapsed && b.contains(t.anchorNode) ? t.toString().replace(/\s+/g, ' ').trim() : '');
    };
    document.addEventListener('selectionchange', s);
    return () => {
      ro.disconnect();
      document.removeEventListener('selectionchange', s);
    };
  }, []);
  const fit = sizes && width ? Math.min((width - (width < 700 ? 16 : 64)) / sizes.w, 1.6) : 1;
  const scale = fit * zoom;
  const jump = (n: number, smooth = true) =>
    box.current?.querySelector(`[data-p="${n}"]`)?.scrollIntoView({
      block: 'start',
      behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto',
    });
  const first = useRef(false);
  useEffect(() => {
    if (doc && width && !first.current) {
      first.current = true;
      requestAnimationFrame(() => jump(E.pdfOpen?.page ?? 1, false));
    }
  }, [doc, width]);
  // zoom keeps the page you are reading in place
  const at = useRef(1);
  at.current = cur;
  const zoomBy = (k: number) => {
    const b = box.current!;
    const p = b.querySelector(`[data-p="${at.current}"]`) as HTMLElement | null;
    const off = p ? (b.scrollTop - p.offsetTop) / p.offsetHeight : 0;
    setZoom((z) => Math.max(0.4, Math.min(5, z * k)));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (p) b.scrollTop = p.offsetTop + off * p.offsetHeight;
      }),
    );
  };
  useEffect(() => {
    const b = box.current!;
    const w = (x: WheelEvent) => {
      if (x.ctrlKey || x.metaKey) {
        x.preventDefault();
        zoomBy(Math.exp(-Math.max(-40, Math.min(40, x.deltaY)) * 0.01));
      }
    };
    let d0 = 0,
      k = 1;
    const dist = (t: TouchEvent) =>
      Math.hypot(t.touches[0].clientX - t.touches[1].clientX, t.touches[0].clientY - t.touches[1].clientY);
    const inner = () => b.firstElementChild as HTMLElement;
    const ts = (t: TouchEvent) => {
      if (t.touches.length === 2) {
        d0 = dist(t);
        k = 1;
      }
    };
    const tm = (t: TouchEvent) => {
      if (t.touches.length === 2 && d0) {
        t.preventDefault();
        k = dist(t) / d0;
        inner().style.transform = `scale(${k})`;
        inner().style.transformOrigin = `50% ${b.scrollTop + b.clientHeight / 2}px`;
      }
    };
    const te = () => {
      if (d0) {
        d0 = 0;
        inner().style.transform = '';
        if (Math.abs(k - 1) > 0.04) zoomBy(k);
      }
    };
    b.addEventListener('wheel', w, { passive: false });
    b.addEventListener('touchstart', ts, { passive: true });
    b.addEventListener('touchmove', tm, { passive: false });
    b.addEventListener('touchend', te);
    return () => {
      b.removeEventListener('wheel', w);
      b.removeEventListener('touchstart', ts);
      b.removeEventListener('touchmove', tm);
      b.removeEventListener('touchend', te);
    };
  }, []);
  if (!e?.src) return null;
  const N = e.pages ?? 1;
  const edit = E.can('edit') && !E.fixed(e);
  const note = () => {
    const s = E.make('sticky', { text: sel.slice(0, 600), w: 200, h: 200, color: 'yellow' });
    const n = E.all.filter(
      (x) => x.t === 'sticky' && x.x >= e.x + e.w && x.x < e.x + e.w + 260 && x.y >= e.y - 10,
    ).length;
    E.add([{ ...s, x: e.x + e.w + 40, y: e.y + n * 216 }], false);
    getSelection()?.removeAllRanges();
    toast(L('Karteczka leży obok dokumentu na tablicy.', 'The note is next to the document on the board.'));
  };
  const unfold = async () => {
    let a = 1,
      b = N;
    if (N > 20) {
      const r = await ask(L('Które strony rozłożyć?', 'Which pages to lay out?'), `1-${Math.min(N, 20)}`, {
        text: L(`Najwyżej 60 naraz, dokument ma ${N}.`, `Up to 60 at once, the document has ${N}.`),
        ok: L('Rozłóż', 'Lay out'),
      });
      const m = r?.match(/^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/);
      if (!m) return;
      a = Math.max(1, Math.min(N, +m[1]));
      b = Math.max(a, Math.min(N, +(m[2] ?? m[1]), a + 59));
    }
    close();
    E.unfold(id, a, b);
  };
  return (
    <div
      className="pdfv"
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={e.text?.trim() || 'PDF'}
      onKeyDown={(k) => {
        k.stopPropagation();
        if (k.key === 'Escape') close();
        else if ((k.target as HTMLElement).tagName === 'INPUT') return;
        else if (k.key === 'PageDown' || k.key === 'ArrowRight') {
          k.preventDefault();
          jump(Math.min(N, cur + 1));
        } else if (k.key === 'PageUp' || k.key === 'ArrowLeft') {
          k.preventDefault();
          jump(Math.max(1, cur - 1));
        } else if (k.key === '+' || k.key === '=') zoomBy(1.2);
        else if (k.key === '-') zoomBy(1 / 1.2);
      }}
    >
      <header>
        <strong>{e.text}</strong>
        <span className="nav">
          <button
            className="ib"
            onClick={() => jump(Math.max(1, cur - 1))}
            disabled={cur <= 1}
            aria-label={L('Poprzednia strona', 'Previous page')}
          >
            <ChevronUp size={20} />
          </button>
          <input
            inputMode="numeric"
            aria-label={L('Strona', 'Page')}
            key={cur}
            defaultValue={cur}
            onKeyDown={(k) => {
              if (k.key === 'Enter') {
                const n = parseInt(k.currentTarget.value);
                if (n >= 1 && n <= N) jump(n);
              }
            }}
          />
          <span>/ {N}</span>
          <button
            className="ib"
            onClick={() => jump(Math.min(N, cur + 1))}
            disabled={cur >= N}
            aria-label={L('Następna strona', 'Next page')}
          >
            <ChevronDown size={20} />
          </button>
        </span>
        <span className="nav hide-s">
          <button className="ib" onClick={() => zoomBy(1 / 1.25)} aria-label={L('Pomniejsz', 'Zoom out')}>
            <Minus size={18} />
          </button>
          <button
            className="pct"
            onClick={() => setZoom(1)}
            title={L('Dopasuj do okna', 'Fit to the window')}
            aria-label={`${Math.round(scale * 100)}%. ${L('Dopasuj do okna', 'Fit to the window')}`}
          >
            {Math.round(scale * 100)}%
          </button>
          <button className="ib" onClick={() => zoomBy(1.25)} aria-label={L('Powiększ', 'Zoom in')}>
            <Plus size={18} />
          </button>
        </span>
        <span className="sp" />
        {edit && !e.solo && N > 1 && (
          <button
            className="ib"
            title={L('Pokaż tę stronę na tablicy', 'Show this page on the board')}
            aria-label={L('Pokaż tę stronę na tablicy', 'Show this page on the board')}
            disabled={E.pageOf(e) === cur}
            onClick={() => {
              E.flip(id, cur, true);
              toast(L(`Na tablicy jest teraz strona ${cur}.`, `The board now shows page ${cur}.`));
            }}
          >
            <Pin size={19} />
          </button>
        )}
        {edit && N > 1 && (
          <button
            className="ib"
            title={L('Rozłóż strony na tablicy', 'Lay pages out on the board')}
            aria-label={L('Rozłóż strony na tablicy', 'Lay pages out on the board')}
            onClick={unfold}
          >
            <LayoutGrid size={19} />
          </button>
        )}
        <a
          className="ib"
          href={e.src}
          download={(e.text || L('dokument', 'document')) + '.pdf'}
          title={L('Pobierz', 'Download')}
          aria-label={L('Pobierz', 'Download')}
        >
          <Download size={19} />
        </a>
        <button className="ib" onClick={close} aria-label={L('Zamknij', 'Close')}>
          <X size={21} />
        </button>
      </header>
      <div className="pages" ref={box}>
        <div>
          {err && (
            <p className="err" role="alert">
              {err}
            </p>
          )}
          {!doc && !err && <p className="hint">{L('Otwieram dokument…', 'Opening the document…')}</p>}
          {doc &&
            sizes &&
            width > 0 &&
            Array.from({ length: N }, (_, i) => (
              <Page key={i} doc={doc} n={i + 1} scale={scale} guess={sizes} root={box.current!} onSee={setCur} />
            ))}
        </div>
      </div>
      {sel && edit && (
        <button className="btn pick" onPointerDown={(x) => x.preventDefault()} onClick={note}>
          <StickyNote size={17} />
          {L('Zrób karteczkę z zaznaczenia', 'Make a note from the selection')}
        </button>
      )}
    </div>
  );
}

/** Draws itself only near the screen and lets go of its picture afterwards, so long documents stay light. */
function Page({
  doc,
  n,
  scale,
  guess,
  root,
  onSee,
}: {
  doc: Doc;
  n: number;
  scale: number;
  guess: { w: number; h: number };
  root: HTMLElement;
  onSee: (n: number) => void;
}) {
  const r = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [size, setSize] = useState(guess);
  useEffect(() => {
    const a = new IntersectionObserver(([x]) => setNear(x.isIntersecting), { root, rootMargin: '900px 0px' });
    const b = new IntersectionObserver(([x]) => x.isIntersecting && onSee(n), {
      root,
      rootMargin: '-45% 0px -54% 0px',
    });
    a.observe(r.current!);
    b.observe(r.current!);
    return () => {
      a.disconnect();
      b.disconnect();
    };
  }, [root]);
  useEffect(() => {
    if (!near) return;
    let stop = false;
    let task: any, tl: any;
    const el = r.current!;
    const t = setTimeout(async () => {
      const p = await doc.getPage(n);
      if (stop) return;
      const v1 = p.getViewport({ scale: 1 });
      if (Math.abs(v1.width - size.w) > 0.5 || Math.abs(v1.height - size.h) > 0.5)
        setSize({ w: v1.width, h: v1.height });
      const v = p.getViewport({ scale });
      const d = Math.min(2, devicePixelRatio || 1, Math.sqrt(12e6 / (v.width * v.height)));
      const c = document.createElement('canvas');
      c.width = Math.round(v.width * d);
      c.height = Math.round(v.height * d);
      task = p.render({ canvas: c, viewport: p.getViewport({ scale: scale * d }), background: '#fff' } as any);
      try {
        await task.promise;
      } catch {
        return;
      }
      if (stop) return;
      const old = el.querySelector('canvas');
      old ? old.replaceWith(c) : el.prepend(c);
      const div = document.createElement('div');
      div.className = 'textLayer';
      div.style.setProperty('--total-scale-factor', String(scale));
      el.querySelector('.textLayer')?.remove();
      el.append(div);
      tl = new TextLayer({ textContentSource: p.streamTextContent(), container: div, viewport: v });
      tl.render().catch(() => {});
    }, 60);
    return () => {
      stop = true;
      clearTimeout(t);
      task?.cancel?.();
      tl?.cancel?.();
    };
  }, [near, scale]);
  useEffect(() => {
    if (near) return;
    const t = setTimeout(() => {
      r.current?.replaceChildren();
    }, 1500);
    return () => clearTimeout(t);
  }, [near]);
  return <div className="pg" data-p={n} ref={r} style={{ width: size.w * scale, height: size.h * scale }} />;
}
