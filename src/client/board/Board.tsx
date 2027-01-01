// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { Caught } from '../Caught';
import { leavingNow, onLeave } from '../leave';
import { flushSync } from 'react-dom';
import { follow, type MoveNews } from '../moving';
import { HostBadge } from './Host';
import { CustomDialog } from './Custom';
import { PlanPanel, StepBar } from './Plan';
import { openWheel, WheelBox } from './Wheel';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChartPie,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleQuestionMark,
  ClipboardPaste,
  CloudOff,
  RefreshCw,
  Download,
  Eye,
  EyeOff,
  GalleryHorizontalEnd,
  History,
  Info,
  Keyboard,
  LayoutTemplate,
  ListChecks,
  ListTree,
  Map as MapIcon,
  Maximize,
  Maximize2,
  Megaphone,
  MessageSquare,
  Minus,
  PenLine,
  Pencil,
  Plug,
  Plus,
  Pointer,
  Presentation,
  Redo2,
  Route,
  Search,
  Share2,
  Smile,
  SmilePlus,
  Sparkles,
  TextCursorInput,
  Timer,
  Undo2,
  Users,
  VenetianMask,
  Vote,
  X,
  UserX,
} from 'lucide-react';
import { Engine, type Peer, type Tool } from './engine';
import { type Box, bounds, union } from '../../shared/geometry';
import { frameDue, linkEnds, minimap, pageRatio, paint } from './paint';
import { onImage } from './pics';
import { FramesPanel } from './Frames';
import { DemoClock } from '../pages/Try';
import { ListPanel, describe } from './List';
import { PDF_BAR } from '../../shared/draw';
import { Rail } from './Rail';
import { ContextBar } from './ContextBar';
import { TextEditor, CardDialog } from './Editors';
import { AskBar, AskDialog, AskLayer } from './Ask';
import { Links } from './Links';
import { AgentDot, AiPanel, ChangesPanel, CommentsPanel, HistoryPanel, Threads, type AskAi, type Seed } from './Panels';
import {
  MAC,
  AgentDialog,
  MermaidDialog,
  ShareDialog,
  ShortcutsDialog,
  TemplatesDialog,
  TimeSet,
  TimerBar,
  TimerDialog,
  HostButton,
  showOut,
} from './Workshop';
import { VoteBar, VotePanel, VoteWindow } from './Votes';
import { Door, HandButton, Hands } from './Hands';
import { Settings } from '../pages/Settings';
import { AboutDialog } from '../pages/About';
import { HelpDialog } from '../pages/Help';
import { api } from '../api';
import { L, plural } from '../i18n';
import { clearToasts, Mark, Pop, sure, toast, useBoard, useNight, initials } from '../ui';
import { onLook } from '../look';
import { pasteFromMenu } from './clip';
import { type El, newId, NOTE_REACTIONS } from '../../shared/types';
import { metaMap } from '../../shared/ops';
import { NameCard } from '../NameCard';
import { PdfDialog } from './PdfOut';
import { take, TryAi, TryChip, TryShare } from '../try/ui';
import { memo } from '../memo';

const KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  n: 'sticky',
  t: 'text',
  s: 'shape',
  l: 'line',
  p: 'pen',
  m: 'marker',
  e: 'eraser',
  f: 'frame',
  k: 'card',
  d: 'doc',
};
/** With one of these selected, typing goes straight into it. */
const WRITE = ['sticky', 'text', 'shape', 'doc'];
const kept = (k: string) => {
  try {
    return memo.get(k);
  } catch {
    return null;
  }
};
const keep = (k: string, v: string) => {
  try {
    memo.set(k, v);
  } catch {
    /* private mode */
  }
};
const PdfView = lazy(() => import('./PdfView'));
export type Panel = 'list' | 'frames' | 'plan' | 'vote' | 'ai' | 'comments' | 'changes' | 'history' | null;
export type Dlg =
  | 'about'
  | 'help'
  | 'name'
  | 'pdf'
  | 'timer'
  | 'share'
  | 'templates'
  | 'agent'
  | 'keys'
  | 'mermaid'
  | 'settings'
  | null;

export function Board({
  id,
  me,
  onHome,
  demo,
}: {
  demo?: boolean;
  id: string;
  me: { id: string; name: string; guest: boolean; host?: boolean };
  onHome: () => void;
}) {
  const [E, setE] = useState<Engine | null>(null);
  useEffect(() => {
    const e = new Engine(id, me);
    e.toast = toast;
    e.hush = clearToasts;
    e.routeOf = linkEnds(e);
    e.ratio = pageRatio;
    if (import.meta.env.DEV || location.hash === '#debug' || (__TRY__ && location.hash.endsWith('?debug')))
      (window as any).engine = e;
    setE(e);
    // The app with its own window asks before it closes (handyLeave in main.tsx). While a board is open, the same question first says when something here has not reached the program yet
    const w = window as any,
      before = w.handyLeave;
    const lose = (title: string, ok: string) =>
      sure(
        L(
          'Zmiany z ostatniej chwili są tylko w tym oknie. Poczekaj, aż wróci połączenie, a nic nie zginie.',
          'The changes of the last moment are only in this window. Wait until the connection is back and nothing is lost.',
        ),
        { title, ok, danger: true },
      );
    const mine = async () => {
      if (
        e.net.owes &&
        !(await lose(
          L('Nie wszystko jest zapisane. Zamknąć?', 'Not everything is saved. Close?'),
          L('Zamknij mimo to', 'Close anyway'),
        ))
      )
        return false;
      return before ? before() : true;
    };
    w.handyLeave = mine;
    // the same when the board is left inside the program. With a connection the last change needs only a moment, so there is a question only when it does not get through
    const left = onLeave(() => {
      if (!e.net.owes) return true;
      return (async () => {
        for (let i = 0; i < 50 && e.net.owes && e.net.status === 'on'; i++) await new Promise((r) => setTimeout(r, 30));
        return (
          !e.net.owes ||
          lose(
            L('Nie wszystko jest zapisane. Wyjść z tablicy?', 'Not everything is saved. Leave the board?'),
            L('Wyjdź mimo to', 'Leave anyway'),
          )
        );
      })();
    });
    return () => {
      left();
      if (w.handyLeave === mine) w.handyLeave = before;
      clearToasts();
      e.destroy();
    };
  }, [id, me.id]);
  // an error while the board is drawn leaves the board itself open under a calm message: what was not sent yet still goes out
  return E ? (
    <Caught board={E}>
      <Stage E={E} demo={demo} onHome={onHome} />
    </Caught>
  ) : null;
}

function Stage({ E, demo, onHome }: { E: Engine; demo?: boolean; onHome: () => void }) {
  useBoard(E, 'ui', 'meta');
  useNight();
  const cv = useRef<HTMLCanvasElement>(null),
    keys = useRef<HTMLTextAreaElement>(null);
  const wrap = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [find, setFind] = useState(false);
  const [map, setMap] = useState(() => innerWidth > 1000);
  const [wide, setWide] = useState(() => kept('kb-rail') === '1');
  const [pw, setPw] = useState(() => Math.max(300, Math.min(900, +(kept('kb-panel') ?? 0) || 400)));
  // when a vote ends, only the person who ended it gets the results; that person decides when and how the others see them
  const vote = E.meta.vote,
    lastVote = useRef(vote),
    shown = E.meta.show,
    lastShown = useRef(shown);
  useEffect(() => {
    const was = lastVote.current;
    lastVote.current = vote;
    const old = lastShown.current;
    lastShown.current = shown;
    if (shown && shown.at !== old?.at && shown.how === 'board' && !E.isMine('show')) {
      const v = E.rounds().find((x) => x.id === shown.id);
      if (v)
        toast(
          L(
            `${shown.by} pokazuje wyniki głosowania na tablicy.`,
            `${shown.by} shows the results of the vote on the board.`,
          ),
          { label: L('Zobacz', 'See'), run: () => E.toVoted(v) },
        );
    }
    if (!vote || vote.on || !was?.on || was.id !== vote.id || E.present !== null) return;
    const open = () => {
      E.round = vote.id;
      setPanel('vote');
      E.emit('meta');
    };
    if (E.isMine('vote')) open();
    else if (E.leads())
      toast(L('Głosowanie zakończone.', 'The vote has ended.'), { label: L('Wyniki', 'Results'), run: open });
    else
      toast(
        L(
          'Głosowanie zakończone. Wyniki pokaże prowadzący.',
          'The vote has ended. The facilitator will show the results.',
        ),
      );
  });
  // somebody who stops being a co-host while a window for leading is open: the window closes, nothing is left that would do nothing
  const leading = E.leads();
  useEffect(() => {
    if (leading) return;
    setPanel((p) => (p === 'plan' ? null : p));
    setDlg((d) => (d === 'timer' || d === 'name' ? null : d));
  }, [leading]);
  const [aiSeed, setAiSeed] = useState<Seed | null>(null);
  const askAi: AskAi = (text, show) => {
    setPanel('ai');
    setAiSeed({ text, show, n: Date.now() });
  };
  useEffect(() => {
    const c = cv.current!,
      w = wrap.current!;
    const x = c.getContext('2d', { alpha: false })!;
    let raf = 0;
    let dpr = 1;
    let gif = 0;
    const draw = () => {
      raf = 0;
      clearTimeout(gif);
      paint(x, E, dpr);
      const due = frameDue();
      if (due < Infinity && !document.hidden) gif = window.setTimeout(req, Math.max(8, due - performance.now()));
    };
    const req = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    onImage(req, () => E.leads());
    const offLook = onLook(req);
    document.addEventListener('visibilitychange', req);
    const fit = () => {
      const r = w.getBoundingClientRect();
      dpr = Math.min(3, devicePixelRatio || 1);
      E.size = { w: r.width, h: r.height };
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      E.refit(false);
      draw();
      E.emit('cam');
    };
    const ro = new ResizeObserver(fit);
    ro.observe(w);
    fit();
    const off = E.on(['ui', 'cam', 'els', 'aware', 'meta'], req);
    document.fonts?.ready.then(req);
    for (const f of [
      '400 16px "Atkinson Hyperlegible Next"',
      '700 16px "Atkinson Hyperlegible Next"',
      'italic 400 16px "Atkinson Hyperlegible Next"',
      '400 16px "Patrick Hand"',
      '400 16px "JetBrains Mono"',
    ])
      document.fonts?.load(f, 'ąż').then(req);
    const pos = (e: PointerEvent | WheelEvent | DragEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      (document.activeElement as HTMLElement)?.blur?.();
      if (e.pointerType !== 'mouse' || e.button !== 2) c.setPointerCapture(e.pointerId);
      E.down({
        id: e.pointerId,
        ...pos(e),
        button: e.button,
        touch: e.pointerType === 'touch',
        pen: e.pointerType === 'pen',
        shift: e.shiftKey,
        alt: e.altKey,
        meta: e.metaKey || e.ctrlKey,
      });
    };
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      const more =
        E.g?.k === 'draw'
          ? e.getCoalescedEvents?.().map((q) => ({ x: q.clientX - r.left, y: q.clientY - r.top }))
          : undefined;
      E.move({
        id: e.pointerId,
        ...pos(e),
        shift: e.shiftKey,
        alt: e.altKey,
        meta: e.metaKey || e.ctrlKey,
        touch: e.pointerType === 'touch',
        more,
      });
      if (!E.g) {
        c.style.cursor = cursor(E, pos(e));
        if (e.pointerType !== 'touch') E.pointAt(pos(e));
      }
    };
    const up = (e: PointerEvent) =>
      E.up({ id: e.pointerId, ...pos(e), touch: e.pointerType === 'touch', shift: e.shiftKey });
    const lost = (e: PointerEvent) => E.lost(e.pointerId);
    const leave = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') E.cursor(null);
    };
    /** Safari on an iPhone follows a tap with mouse events that take the cursor away from an editor the tap has just opened, and shows the keyboard only for a field focused during the touch. */
    const kb = keys.current!;
    E.keys = () => {
      if (matchMedia('(pointer: coarse)').matches) {
        kb.value = '';
        kb.focus({ preventScroll: true });
        /* the editor has to be on the screen before this touch ends: focused a moment later it gets no keyboard */ if (
          E.editing
        )
          flushSync(() => E.flush());
      }
    };
    const lift = (e: TouchEvent) => {
      if (!E.editing) return;
      e.preventDefault();
      const d = w.querySelector<HTMLElement>('[contenteditable][role=textbox]'),
        s = getSelection(),
        at = d && s?.rangeCount && d.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
      E.keys?.();
      if (d) {
        d.focus({ preventScroll: true });
        if (at) {
          s!.removeAllRanges();
          s!.addRange(at);
        }
      }
    };
    /** Whether something under the pointer scrolls by itself, like a long comment: then the board stays where it is. */
    const own = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return false;
      for (let x = e.target as Element | null; x && x !== w; x = x.parentElement)
        if (x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return true;
      return false;
    };
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest?.('.docbig, .wheelbox')) return;
      if (!e.ctrlKey && !e.metaKey && own(e)) return;
      e.preventDefault();
      if ((e.target as Element).closest?.('.tbox') && !e.ctrlKey && !e.metaKey) return;
      if (E.present !== null || E.watching !== null) return;
      const k = e.deltaMode === 1 ? 18 : 1;
      if (e.ctrlKey || e.metaKey)
        E.zoomAt(
          pos(e),
          Math.exp(
            -Math.max(-60, Math.min(60, e.deltaY * k)) * (e.deltaMode === 0 && Math.abs(e.deltaY) < 40 ? 0.01 : 0.004),
          ),
        );
      else
        E.setCam(
          E.cam.x + ((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k) / E.cam.z,
          E.cam.y + (e.shiftKey && !e.deltaX ? 0 : e.deltaY * k) / E.cam.z,
          E.cam.z,
        );
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const p = E.toWorld(pos(e));
      E.files([...(e.dataTransfer?.files ?? [])], p);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const menu = (e: Event) => e.preventDefault();
    const gest = (e: Event) => e.preventDefault();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('touchend', lift, { passive: false });
    c.addEventListener('pointercancel', lost);
    c.addEventListener('pointerleave', leave);
    w.addEventListener('wheel', wheel, { passive: false });
    w.addEventListener('drop', drop);
    w.addEventListener('dragover', over);
    c.addEventListener('contextmenu', menu);
    document.addEventListener('gesturestart', gest);
    return () => {
      E.keys = null;
      cancelAnimationFrame(raf);
      clearTimeout(gif);
      document.removeEventListener('visibilitychange', req);
      ro.disconnect();
      off();
      offLook();
      w.removeEventListener('wheel', wheel);
      w.removeEventListener('drop', drop);
      w.removeEventListener('dragover', over);
      document.removeEventListener('gesturestart', gest);
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('touchend', lift);
      c.removeEventListener('pointercancel', lost);
      c.removeEventListener('pointerleave', leave);
      c.removeEventListener('contextmenu', menu);
    };
  }, [E]);
  useEffect(() => {
    if (!E.net.crowd) E.net.aware.setLocalState({ ...E.net.aware.getLocalState(), sel: [...E.sel].slice(0, 60) });
  }, [E, [...E.sel].join()]);

  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open], .pdfv')) return;
      const m = e.metaKey || (e.ctrlKey && !e.getModifierState('AltGraph'));
      const k = e.key.toLowerCase();
      const stop = () => e.preventDefault();
      if (E.editing) {
        if (e.key === 'Escape') E.stopEdit();
        else if (e.key.length === 1 && !m) {
          stop();
          E.typed += e.key;
        }
        return;
      }
      if (E.watching !== null) {
        if (e.key === 'Escape') E.watch(null);
        return;
      }
      if (E.present !== null) {
        if (k === 'l') {
          if (E.leads()) {
            E.laser = !E.laser;
            E.emit('ui');
          }
          return;
        }
        if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) {
          stop();
          E.slide(E.present + 1);
        } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
          stop();
          E.slide(E.present - 1);
        } else if (e.key === 'Escape') E.slide(null);
        return;
      }
      if (e.key === ' ') {
        stop();
        if (!E.space) {
          E.space = true;
          E.emit('ui');
          if (cv.current) cv.current.style.cursor = 'grab';
        }
        return;
      }
      if (m) {
        if (k === 'z') {
          stop();
          E.step(e.shiftKey);
        } else if (k === 'y') {
          stop();
          E.step(true);
        } else if (k === 'a') {
          stop();
          E.select(E.order.filter((x) => !E.fixed(x)).map((x) => x.id));
        } else if (k === 'd') {
          stop();
          E.sel.size && E.duplicate();
        } else if (k === 'g') {
          stop();
          e.shiftKey ? E.ungroup() : E.sel.size > 1 && E.group();
        } else if (k === 'f') {
          stop();
          setFind(true);
        } else if (k === '0') {
          stop();
          E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 1 / E.cam.z);
        } else if (k === '=' || k === '+') {
          stop();
          E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 1.25);
        } else if (k === '-') {
          stop();
          E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 0.8);
        }
        return;
      }
      if (e.key === 'Escape') {
        E.cancel();
        E.pending = null;
        E.thread = null;
        if (E.tool !== 'select') E.setTool(E.meta.vote?.on && E.tool !== 'vote' ? 'vote' : 'select');
        else E.select([]);
        return;
      }
      if (k === 'c' && !m && E.sel.size === 1 && E.can('comment')) {
        stop();
        E.commentOn(E.selected()[0]);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        stop();
        if (E.sel.size) {
          if (!E.can('edit') || E.selected().every((x) => E.fixed(x))) E.idleKey();
          else E.remove();
        }
        return;
      }
      if (e.key === 'Tab' && E.sel.size === 1 && E.can('edit') && document.activeElement === document.body) {
        stop();
        E.branch(e.shiftKey);
        return;
      }
      if (e.key === 'Enter' && E.here()) {
        stop();
        return;
      }
      if (e.key === 'Enter' && E.sel.size === 1) {
        stop();
        E.edit([...E.sel][0]);
        return;
      }
      if (e.key.startsWith('Arrow') && E.sel.size) {
        stop();
        if (!E.can('edit') || E.selected().every((x) => E.fixed(x))) return E.idleKey();
        const d = e.shiftKey ? 20 : 2;
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0,
          dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
        E.patch(
          E.withKids(E.sel)
            .filter((x) => x.t !== 'line' && !E.fixed(x))
            .map((x) => x.id),
          (x) => ({ x: x.x + dx, y: x.y + dy }),
        );
        return;
      }
      if (e.key === ']') return E.setZ(true);
      if (e.key === '[') return E.setZ(false);
      if (e.key === '/') {
        stop();
        if (E.me.guest || E.me.host)
          E.toast(
            L('Z AI korzystają na tej tablicy osoby z kontem.', 'On this board AI is for people with an account.'),
          );
        else setPanel('ai');
        return;
      }
      if (e.key.length === 1 && (!e.altKey || e.key > '~') && E.tool === 'select' && E.sel.size === 1) {
        const x = E.selected()[0];
        if (WRITE.includes(x.t) && !E.fixed(x) && !E.covered(x) && E.can('edit') && !E.masked(x)) {
          stop();
          E.edit(x.id);
          if (E.editing) E.typed += e.key;
          return;
        }
      }
      if (e.code === 'Digit1' && e.shiftKey) {
        stop();
        E.fitAll();
        return;
      }
      if (e.code === 'Digit2' && e.shiftKey) {
        stop();
        E.fitSel();
        return;
      }
      if (e.key === '?') {
        stop();
        setDlg('keys');
        return;
      }
      if (k === 'o' && !e.altKey) {
        stop();
        setPanel((p) => (p === 'list' ? null : 'list'));
        return;
      }
      if (e.altKey) return;
      const t = k === 'r' ? 'line' : KEYS[k];
      if (t) {
        stop();
        if (t === 'line') E.opt.loose = k === 'r';
        E.setTool(t);
      }
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        E.space = false;
        E.emit('ui');
        if (cv.current) cv.current.style.cursor = '';
      }
    };
    const copy = (e: ClipboardEvent) => {
      if (typing(e.target) || !E.sel.size || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', e.type === 'cut' ? E.cut() : E.copy());
    };
    const paste = (e: ClipboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open]')) return;
      const f = [...(e.clipboardData?.files ?? [])];
      if (f.length) {
        e.preventDefault();
        E.files(f);
        return;
      }
      const t = e.clipboardData?.getData('text/plain') ?? '';
      if (E.paste(t)) e.preventDefault();
    };
    addEventListener('keydown', key);
    addEventListener('keyup', ku);
    document.addEventListener('copy', copy);
    document.addEventListener('cut', copy);
    document.addEventListener('paste', paste);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('keyup', ku);
      document.removeEventListener('copy', copy);
      document.removeEventListener('cut', copy);
      document.removeEventListener('paste', paste);
    };
  }, [E]);
  // On an iPhone the on-screen keyboard covers the page instead of shrinking it, so the board shrinks itself
  useEffect(() => {
    const v = window.visualViewport,
      d = root.current;
    if (!v || !d) return;
    const f = () => {
      const up = v.scale < 1.05 && innerHeight - v.height > 120;
      d.style.height = up ? v.height + 'px' : '';
      d.style.top = up ? v.offsetTop + 'px' : '';
      d.style.bottom = up ? 'auto' : '';
    };
    v.addEventListener('resize', f);
    v.addEventListener('scroll', f);
    return () => {
      v.removeEventListener('resize', f);
      v.removeEventListener('scroll', f);
    };
  }, []);
  useEffect(() => {
    document.title = E.meta.title || L('Tablica', 'Board');
  }, [E.meta.title]);
  // Leaving somebody's presentation brings the bars and the panel back, so the board is smaller than it was when the view was chosen: fit it again, once the new size is known
  // the board gets a new address while people work on it: the page goes there when nothing is under way, see moving.ts
  useEffect(() => {
    let on = true;
    const go = (ev: Event) => {
      void follow(E.id, (ev as CustomEvent<MoveNews>).detail, {
        on: () => on,
        busy: () =>
          !!E.g ||
          !!E.editing ||
          !!E.cardOpen ||
          E.docBig ||
          E.net.owes ||
          !!document.querySelector('dialog[open], [role=dialog]'),
        last: () => E.net.sentAll(),
        cam: () => [E.cam.x, E.cam.y, E.cam.z],
      });
    };
    addEventListener('hb-move', go);
    return () => {
      on = false;
      removeEventListener('hb-move', go);
    };
  }, [E]);
  useEffect(() => {
    if (sessionStorage.getItem('kb-moved')) {
      sessionStorage.removeItem('kb-moved');
      toast(
        L(
          'Tablica ma teraz nowy adres. Możesz pracować dalej.',
          'The board has a new address now. You can go on working.',
        ),
      );
    }
  }, []);
  useEffect(() => {
    if (sessionStorage.getItem('kb-lost')) {
      sessionStorage.removeItem('kb-lost');
      toast(
        L(
          'Tablica została odświeżona na serwerze, gdy nie było połączenia. Zmiany zrobione w tym czasie mogły się nie zapisać. Sprawdź je, proszę.',
          'The board was renewed on the server while you had no connection. Changes made in that time may not have been saved. Please check them.',
        ),
      );
    }
  }, []);
  useEffect(() => {
    if (sessionStorage.getItem('kb-full')) {
      sessionStorage.removeItem('kb-full');
      toast(
        L(
          'Ta tablica jest pełna, więc ostatnia zmiana się nie zapisała. Usuń coś dużego albo zacznij nową tablicę.',
          'This board is full, so the last change was not saved. Delete something big or start a new board.',
        ),
      );
    }
  }, []);
  const watched = useRef(false),
    watching = E.watching !== null;
  useEffect(() => {
    const was = watched.current;
    watched.current = watching;
    if (!was || watching || E.present !== null) return;
    let t = requestAnimationFrame(() => {
      t = requestAnimationFrame(() => E.fitAll());
    });
    return () => cancelAnimationFrame(t);
  }, [E, watching]);

  const present = E.present !== null || E.watching !== null;
  const gone = E.net.status === 'gone';
  return (
    <div
      ref={root}
      className={
        'board' +
        (present ? ' present' : '') +
        (panel ? ' has-panel' : '') +
        (wide ? ' wide' : '') +
        (E.editing ? ' typing' : '')
      }
      style={{ '--pw': pw + 'px' } as React.CSSProperties}
    >
      {!present && (
        <TopBar
          E={E}
          demo={demo}
          onHome={onHome}
          panel={panel}
          setPanel={setPanel}
          setDlg={setDlg}
          find={find}
          setFind={setFind}
        />
      )}
      {!present && (
        <Rail
          E={E}
          setDlg={setDlg}
          wide={wide}
          setWide={(b) => {
            setWide(b);
            keep('kb-rail', b ? '1' : '0');
          }}
        />
      )}
      <main className="stage" ref={wrap}>
        <canvas
          ref={cv}
          role="img"
          aria-label={L('Tablica. Klawisz O otwiera listę elementów.', 'Board. Press O for a list of its elements.')}
        />
        <textarea
          ref={keys}
          className="catch"
          aria-hidden="true"
          tabIndex={-1}
          onInput={(e) => {
            const t = e.currentTarget;
            if (E.editing) E.typed += t.value;
            t.value = '';
          }}
        />
        <div className="sr" role="status">
          {describe(E)}
        </div>
        <Reactions E={E} />
        <Links E={E} />
        <StepBar E={E} askAi={askAi} />
        <WheelBox E={E} />
        <VoteWindow E={E} />
        <div className="rstack">
          <Door E={E} />
          <Hands E={E} />
        </div>
        {!present && <Cursors E={E} />}
        {!present && (
          <>
            <PdfBars E={E} />
            <Holds E={E} />
            <Threads E={E} />
            {E.editing && <TextEditor key={E.editing.id + (E.editing.cell ?? '')} E={E} />}
            <ContextBar E={E} vote={() => setPanel('vote')} />
            <div className="bars">
              <OldPageBar E={E} />
              <DraftBar E={E} onList={() => setPanel('changes')} />
              <VoteBar E={E} open={panel === 'vote' ? undefined : () => setPanel('vote')} />
              <AskBar E={E} />
            </div>
            {map && <Mini E={E} />}
            <AskLayer E={E} />
            <NoteReactions E={E} />
            <VoteBadges E={E} />
            <Invite E={E} />
          </>
        )}
        {!E.ready && !gone && <div className="wait">{L('Otwieram tablicę…', 'Opening the board…')}</div>}
        {E.ready && !present && <Empty E={E} setDlg={setDlg} onAi={() => setPanel('ai')} />}
        {present && <Slides E={E} />}
        {E.follow && !present && (
          <button
            className="follow"
            onClick={() => {
              E.follow = null;
              E.emit('ui');
            }}
          >
            {L('Podążasz za: ', 'Following: ')}
            {E.peers().find((p) => p.id === E.follow)?.name ?? '…'}
            <X size={16} />
          </button>
        )}
      </main>
      {!present && (
        <div className="zoom">
          {E.can('edit') && (
            <span className="undo only-m">
              <UndoButtons E={E} />
              <i />
            </span>
          )}
          <button
            className="ib hide-s"
            aria-label={L('Pomniejsz', 'Zoom out')}
            onClick={() => E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 0.8)}
          >
            <Minus size={18} />
          </button>
          <ZoomPct E={E} />
          <button
            className="ib hide-s"
            aria-label={L('Powiększ', 'Zoom in')}
            onClick={() => E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 1.25)}
          >
            <Plus size={18} />
          </button>
          <button
            className="ib"
            title={L('Pokaż całość', 'Show everything') + ' (Shift+1)'}
            aria-label={L('Pokaż całość', 'Show everything')}
            onClick={() => E.fitAll()}
          >
            <Maximize size={17} />
          </button>
          <button
            className={'ib hide-s' + (map ? ' on' : '')}
            title={L('Mapa', 'Map')}
            aria-label={L('Mapa', 'Map')}
            onClick={() => setMap(!map)}
          >
            <MapIcon size={17} />
          </button>
        </div>
      )}
      {panel && !present && (
        <aside className="panel">
          <Grip pw={pw} set={setPw} />
          {!__TRY__ && (panel === 'ai' || panel === 'changes') && (
            <AiTabs E={E} panel={panel} setPanel={setPanel} onAgent={() => setDlg('agent')} />
          )}
          {panel === 'list' ? (
            <ListPanel E={E} onClose={() => setPanel(null)} />
          ) : panel === 'frames' ? (
            <FramesPanel E={E} onClose={() => setPanel(null)} />
          ) : panel === 'plan' ? (
            <PlanPanel E={E} onClose={() => setPanel(null)} askAi={askAi} />
          ) : panel === 'vote' ? (
            <VotePanel E={E} onClose={() => setPanel(null)} />
          ) : panel === 'ai' ? (
            __TRY__ ? (
              <TryAi onClose={() => setPanel(null)} />
            ) : (
              <AiPanel
                key={String(E.mayAi())}
                E={E}
                seed={aiSeed}
                onClose={() => setPanel(null)}
                onAgent={() => setDlg('agent')}
              />
            )
          ) : panel === 'comments' ? (
            <CommentsPanel E={E} onClose={() => setPanel(null)} />
          ) : panel === 'changes' ? (
            <ChangesPanel E={E} onClose={() => setPanel(null)} onAgent={() => setDlg('agent')} />
          ) : (
            <HistoryPanel E={E} onClose={() => setPanel(null)} />
          )}
        </aside>
      )}
      {E.cardOpen &&
        (E.els.get(E.cardOpen)?.t === 'custom' ? (
          <CustomDialog key={E.cardOpen} E={E} />
        ) : E.els.get(E.cardOpen)?.t === 'ask' ? (
          <AskDialog key={E.cardOpen} E={E} />
        ) : (
          <CardDialog key={E.cardOpen} E={E} />
        ))}
      {E.pdfOpen && (
        <Suspense
          fallback={
            <div className="pdfv">
              <p className="hint">{L('Otwieram dokument…', 'Opening the document…')}</p>
            </div>
          }
        >
          <PdfView key={E.pdfOpen.id} E={E} />
        </Suspense>
      )}
      {dlg === 'timer' && <TimerDialog E={E} onClose={() => setDlg(null)} />}
      {dlg === 'share' &&
        (__TRY__ ? (
          <TryShare id={E.id} onClose={() => setDlg(null)} />
        ) : (
          <ShareDialog E={E} onClose={() => setDlg(null)} />
        ))}
      {dlg === 'templates' && <TemplatesDialog E={E} onClose={() => setDlg(null)} />}
      {dlg === 'agent' && (
        <AgentDialog
          board={E.id}
          title={E.meta.title}
          onClose={() => setDlg(null)}
          onTalk={() => {
            setDlg(null);
            setPanel('ai');
          }}
        />
      )}
      {dlg === 'name' && <NameCard id={E.id} title={E.meta.title} view={() => E.view()} onClose={() => setDlg(null)} />}
      {dlg === 'pdf' && <PdfDialog E={E} onClose={() => setDlg(null)} />}
      {dlg === 'keys' && <ShortcutsDialog onClose={() => setDlg(null)} />}
      {dlg === 'help' && <HelpDialog role={E.role} onClose={() => setDlg(null)} />}
      {dlg === 'about' && <AboutDialog onClose={() => setDlg(null)} />}
      {dlg === 'settings' && (
        <Settings
          onClose={() => {
            setDlg(null);
            dispatchEvent(new Event('kb-models'));
          }}
        />
      )}
      {dlg === 'mermaid' && <MermaidDialog E={E} onClose={() => setDlg(null)} />}
      {gone && (
        <div className="cover">
          <p>
            {__TRY__
              ? L(
                  'Tej tablicy już tu nie ma. Trafiła do kosza albo została usunięta w innej karcie.',
                  'This board is no longer here. It was moved to the trash or removed in another tab.',
                )
              : demo
                ? L('Wizyta w demo się skończyła.', 'The demo visit is over.')
                : L(
                    'Nie masz już dostępu do tej tablicy albo została usunięta. Zapytaj osobę, która ją prowadzi.',
                    'You no longer have access to this board, or it was deleted. Ask the person who runs it.',
                  )}
          </p>
          <button className="btn" onClick={onHome}>
            {L('Wróć', 'Go back')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The left edge of the side panel. Drag it, or use the arrow keys, to make the panel wider. */
function Grip({ pw, set }: { pw: number; set: (n: number) => void }) {
  const lim = (n: number) => Math.round(Math.max(300, Math.min(900, innerWidth * 0.7, n)));
  return (
    <div
      className="grip"
      role="separator"
      aria-orientation="vertical"
      aria-label={L('Szerokość panelu', 'Panel width')}
      aria-valuenow={pw}
      aria-valuemin={300}
      aria-valuemax={900}
      tabIndex={0}
      title={L('Przeciągnij, żeby zmienić szerokość', 'Drag to change the width')}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) set(lim(innerWidth - e.clientX));
      }}
      onPointerUp={() => keep('kb-panel', String(pw))}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        const n = lim(pw + d);
        set(n);
        keep('kb-panel', String(n));
      }}
    />
  );
}

function cursor(E: Engine, p: { x: number; y: number }) {
  if (E.space || E.tool === 'hand') return 'grab';
  if (E.tool === 'vote') {
    const e = E.at(E.toWorld(p));
    return e && E.votable(e) ? 'pointer' : 'default';
  }
  if (E.tool !== 'select') return E.tool === 'text' ? 'text' : 'crosshair';
  for (const { h, p: q } of E.handles())
    if (Math.hypot(q.x - p.x, q.y - p.y) < 9)
      return h === 'rot'
        ? 'grab'
        : h.startsWith('p-') || h.startsWith('m-')
          ? 'move'
          : h.startsWith('c-') || h === 'from' || h === 'to'
            ? 'crosshair'
            : h === 'n' || h === 's'
              ? 'ns-resize'
              : h === 'e' || h === 'w'
                ? 'ew-resize'
                : h === 'nw' || h === 'se'
                  ? 'nwse-resize'
                  : 'nesw-resize';
  const edge = E.edgeAt(p);
  if (edge) return edge.row ? 'row-resize' : 'col-resize';
  const e = E.at(E.toWorld(p));
  return e ? (E.can('edit') ? 'move' : 'default') : 'default';
}
/** The board as a file that can be read back. What did not fit in it is said out loud. */
async function saveBoard(E: Engine) {
  try {
    const r = await fetch(`/api/boards/${E.id}/export/json`);
    if (!r.ok) throw 0;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = (E.meta.title || 'board').replace(/[\\/:*?"<>|]/g, '').trim() + '.handyboard.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    const left = +(r.headers.get('X-HandyBoard-Left') ?? 0),
      priv = +(r.headers.get('X-HandyBoard-Private') ?? 0);
    if (left)
      toast(
        L(
          `Plik nie zawiera wszystkich obrazków i plików PDF: razem były za duże. Pominięte: ${left}.`,
          `The file does not hold all pictures and PDF files: together they were too large. Left out: ${left}.`,
        ),
      );
    if (priv)
      toast(
        L(
          `Trwa prywatne pisanie, więc w pliku nie ma treści karteczek: ${priv}. Zakończ je i pobierz plik jeszcze raz.`,
          `Private writing is on, so the words of ${priv} notes are not in the file. End it and download the file again.`,
        ),
      );
  } catch {
    toast(L('Nie udało się pobrać pliku. Spróbuj jeszcze raz.', 'The file could not be downloaded. Try again.'));
  }
}
function ZoomPct({ E }: { E: Engine }) {
  useBoard(E, 'cam');
  return (
    <button
      className="pct"
      title={L('Ustaw 100%', 'Set to 100%')}
      onClick={() => E.zoomAt({ x: E.size.w / 2, y: E.size.h / 2 }, 1 / E.cam.z)}
    >
      {Math.round(E.cam.z * 100)}%
    </button>
  );
}

/** The top bar, in three groups: the board itself on the left, running a workshop in the middle, people and showing the board on the right.
 *  Every function has one place here, and an icon means one thing. */
function TopBar({
  E,
  demo,
  onHome,
  panel,
  setPanel,
  setDlg,
  find,
  setFind,
}: {
  E: Engine;
  demo?: boolean;
  onHome: () => void;
  panel: Panel;
  setPanel: (p: Panel) => void;
  setDlg: (d: Dlg) => void;
  find: boolean;
  setFind: (b: boolean) => void;
}) {
  useBoard(E, 'ui', 'meta', 'aware');
  const open = E.threads.filter((t) => !t.done).length;
  const fresh = E.threads.filter((t) => E.unread(t)).length;
  const dr = E.drafts().length;
  const tg = (p: Panel) => setPanel(panel === p ? null : p);
  const edit = E.can('edit'),
    guest = E.me.guest;
  const save = (fmt: string) => {
    if (fmt === 'png' && E.all.length > 10000)
      return toast(
        L(
          'Ta tablica jest za duża na jeden obrazek. Pobierz PDF albo SVG.',
          'This board is too big for one picture. Download a PDF or SVG.',
        ),
      );
    if (__TRY__) return void take(`/api/boards/${E.id}/export/${fmt}`);
    if (fmt === 'json') return void saveBoard(E);
    leavingNow(); // a download, the page stays
    location.href = `/api/boards/${E.id}/export/${fmt}`;
  };
  const rename = () => setDlg('name');
  const lead = E.leads();
  /* somebody with a link who takes part: no windows about access and versions, which they could only look at */ const visitor =
    guest && !lead;
  /* slides of somebody who does not lead stay on their own screen, and the button says so */ const show = lead
    ? L('Prezentuj', 'Present')
    : L('Pokaz slajdów u mnie', 'Slides on my screen');
  const priv = () => {
    const m = metaMap(E.doc);
    if (E.meta.priv) {
      E.cont(() => m.delete('priv'));
      toast(L('Karteczki odsłonięte.', 'Notes revealed.'));
    } else {
      E.cont(() => m.set('priv', { id: newId(), by: E.me.name, host: E.me.id }));
      toast(
        L(
          'Od teraz nowe karteczki widzi tylko ich autor, aż je odsłonisz.',
          'From now on only the author sees a new note, until you reveal them.',
        ),
      );
    }
  };
  const present = () => {
    if (!E.slides().length) {
      setPanel('frames');
      return toast(
        L('Dodaj najpierw ramkę. Każda ramka to jeden slajd.', 'Add a frame first. Each frame is one slide.'),
      );
    }
    E.slide(0);
  };
  const item =
    (close: () => void) =>
    (icon: React.ReactNode, label: string, f: () => void, cls = '') => (
      <button
        className={'mi ' + cls}
        onClick={() => {
          close();
          f();
        }}
      >
        {icon}
        {label}
      </button>
    );
  const rx = (
    <div className="rx-pick">
      {REACTIONS.map((x) => (
        <button key={x} className="ib" aria-label={L('Reakcja ', 'Reaction ') + x} onClick={() => E.react(x)}>
          {x}
        </button>
      ))}
    </div>
  );
  return (
    <header className={'top' + (E.meta.timer || E.meta.priv ? ' busy' : '')}>
      {guest ? (
        /* a guest has no list of boards to go to */ <span className="home">
          <Mark size={26} />
        </span>
      ) : (
        <button
          className="home"
          onClick={onHome}
          aria-label={L('Wszystkie tablice', 'All boards')}
          title={L('Wszystkie tablice', 'All boards')}
        >
          <ArrowLeft size={18} />
          <Mark size={26} />
        </button>
      )}
      <button
        className="title"
        disabled={!lead}
        title={lead ? L('Nazwa i miniatura', 'Name and picture') : undefined}
        onClick={rename}
      >
        {E.meta.title}
      </button>
      {demo && <DemoClock />}
      {__TRY__ && <TryChip id={E.id} />}
      <Pop className="ib drop" left label={L('Menu tablicy', 'Board menu')} button={<ChevronDown size={18} />}>
        {(close) => {
          const I = item(close);
          return (
            <>
              {E.role !== 'edit' && E.role !== 'owner' && (
                <div className="mh only-s">
                  {E.role === 'view' ? L('Tylko podgląd', 'View only') : L('Możesz komentować', 'You can comment')}
                </div>
              )}
              {!find && I(<Search size={18} />, L('Szukaj', 'Search'), () => setFind(true), 'only-s')}
              {I(<Presentation size={18} />, show, present, 'only-s')}
              {I(
                <GalleryHorizontalEnd size={18} />,
                L('Ramki i kolejność slajdów', 'Frames and slide order'),
                () => setPanel('frames'),
                'only-s',
              )}
              {edit && !visitor && I(<Share2 size={18} />, L('Udostępnij', 'Share'), () => setDlg('share'), 'only-s')}
              <hr className="only-s" />
              {lead && I(<TextCursorInput size={18} />, L('Nazwa i miniatura', 'Name and picture'), rename)}
              {edit &&
                !visitor &&
                I(<History size={18} />, L('Historia wersji', 'Version history'), () => setPanel('history'))}
              {I(<ListTree size={18} />, L('Lista elementów', 'List of elements'), () => setPanel('list'))}
              {edit && I(<ClipboardPaste size={18} />, L('Wklej', 'Paste'), () => pasteFromMenu(E))}
              {lead &&
                (E.showHidden || E.hiddenCount() > 0) &&
                I(
                  E.showHidden ? <EyeOff size={18} /> : <Eye size={18} />,
                  E.showHidden
                    ? L('Wróć do zasłon', 'Stop looking under covers')
                    : L(`Zajrzyj pod zasłony (${E.hiddenCount()})`, `Look under covers (${E.hiddenCount()})`),
                  () => E.toggleHidden(),
                )}
              {guest && E.decides() && I(<Bot size={18} />, L('Zmiany AI', 'AI changes'), () => setPanel('changes'))}
              <hr />
              <div className="mh">{L('Pobierz', 'Download')}</div>
              <div className="mrow">
                <button
                  onClick={() => {
                    close();
                    setDlg('pdf');
                  }}
                >
                  PDF
                </button>
                <button
                  onClick={() => {
                    close();
                    save('png');
                  }}
                >
                  PNG
                </button>
                <button
                  onClick={() => {
                    close();
                    save('svg');
                  }}
                >
                  SVG
                </button>
                <button
                  onClick={() => {
                    close();
                    save('md');
                  }}
                >
                  Markdown
                </button>
                <button
                  onClick={() => {
                    close();
                    save('json');
                  }}
                >
                  JSON
                </button>
              </div>
              {lead && (
                <>
                  <div className="mh">{L('Tło', 'Background')}</div>
                  <div className="mrow">
                    <button onClick={() => E.cont(() => metaMap(E.doc).set('bg', 'dots'))}>
                      {L('Kropki', 'Dots')}
                    </button>
                    <button onClick={() => E.cont(() => metaMap(E.doc).set('bg', 'grid'))}>
                      {L('Siatka', 'Grid')}
                    </button>
                    <button onClick={() => E.cont(() => metaMap(E.doc).set('bg', 'none'))}>
                      {L('Gładkie', 'Plain')}
                    </button>
                  </div>
                </>
              )}
              <hr />
              {I(<Keyboard size={18} />, L('Skróty klawiszowe', 'Keyboard shortcuts'), () => setDlg('keys'), 'hide-s')}
              {I(<CircleQuestionMark size={18} />, L('Pomoc', 'Help'), () => setDlg('help'))}
              {I(<Info size={18} />, L('O programie', 'About'), () => setDlg('about'))}
            </>
          );
        }}
      </Pop>
      {edit && (
        <span className="undo hide-m">
          <UndoButtons E={E} />
        </span>
      )}
      {E.net.status === 'wait' && E.ready && (
        <span
          className="off"
          title={L(
            'Zmiany czekają w tej karcie i wyślą się same.',
            'Changes wait in this tab and will be sent on their own.',
          )}
        >
          <CloudOff size={16} /> {L('Brak połączenia, łączę ponownie…', 'Offline, reconnecting…')}
        </span>
      )}
      {E.net.unsaved && E.net.status === 'on' && (
        <span
          className="off"
          role="alert"
          title={L(
            'Dysk serwera może być pełny. Nie zamykaj tej karty: ma całą tablicę i odda ją serwerowi, gdy zapis znów zadziała. Daj znać osobie, która prowadzi serwer.',
            'The disk of the server may be full. Keep this tab open: it holds the whole board and gives it back to the server when saving works again. Tell the person who runs the server.',
          )}
        >
          <CloudOff size={16} />{' '}
          {L(
            'Serwer nie może zapisać tablicy. Nie zamykaj karty.',
            'The server cannot save the board. Keep this tab open.',
          )}
        </span>
      )}
      {E.role !== 'edit' && E.role !== 'owner' && (
        <span className="ro">
          {E.role === 'view' ? L('Tylko podgląd', 'View only') : L('Możesz komentować', 'You can comment')}
        </span>
      )}
      <span className="sp" />
      <div className="grp" role="group" aria-label={L('Praca w grupie', 'Working together')}>
        {lead && (
          <Pop
            className="ib word"
            left
            label={L('Warsztat', 'Workshop')}
            button={
              <>
                <ListChecks size={20} />
                <span>{L('Warsztat', 'Workshop')}</span>
                <ChevronDown size={15} className="hide-s" />
              </>
            }
          >
            {(close) => {
              const I = item(close);
              return (
                <>
                  {I(<Route size={18} />, L('Plan warsztatu', 'Workshop plan'), () => setPanel('plan'))}
                  {I(<Timer size={18} />, L('Ustaw timer…', 'Set a timer…'), () => setDlg('timer'))}
                  {I(<Vote size={18} />, L('Głosowanie i wyniki', 'Voting and results'), () => setPanel('vote'))}
                  {I(<ChartPie size={18} />, L('Koło losowania', 'Picker wheel'), () => openWheel(E))}
                  {I(
                    E.meta.priv ? <Eye size={18} /> : <VenetianMask size={18} />,
                    E.meta.priv ? L('Odsłoń karteczki', 'Reveal notes') : L('Pisanie prywatne', 'Private writing'),
                    priv,
                  )}
                  {I(<Megaphone size={18} />, L('Przywołaj wszystkich do mnie', 'Bring everyone to me'), () =>
                    E.gather(),
                  )}
                  <hr className="only-m" />
                  <div className="only-m">{rx}</div>
                  <div className="only-m handrow">
                    <HandButton E={E} />
                    <span>{L('Podnieś albo opuść rękę', 'Raise or lower your hand')}</span>
                  </div>
                </>
              );
            }}
          </Pop>
        )}
        {E.meta.timer ? (
          <TimerBar E={E} />
        ) : (
          lead && (
            <Pop className="ib hide-s" label={L('Timer', 'Timer')} button={<Timer size={20} />}>
              {(close) => <TimeSet E={E} onDone={close} />}
            </Pop>
          )
        )}
        <button
          className={'ib' + (lead ? ' hide-m' : '') + (panel === 'vote' ? ' on' : '')}
          title={L('Głosowanie i wyniki', 'Voting and results')}
          aria-label={L('Głosowanie i wyniki', 'Voting and results')}
          onClick={() => tg('vote')}
        >
          <Vote size={20} />
        </button>
        <Pop
          className={'ib react' + (lead ? ' hide-m' : '')}
          label={L('Reakcja', 'Reaction')}
          button={<Smile size={20} />}
        >
          {() => rx}
        </Pop>
        <HandButton E={E} className={'ib' + (lead ? ' hide-m' : '')} />
      </div>
      {E.meta.priv && (
        <button
          className="chip warm"
          disabled={!lead}
          onClick={priv}
          title={L(
            'Pisanie prywatne: nowe karteczki widzi tylko ich autor',
            'Private writing: only the author sees a new note',
          )}
          aria-label={lead ? L('Odsłoń karteczki', 'Reveal notes') : L('Pisanie prywatne', 'Private writing')}
        >
          <VenetianMask size={17} />
          {lead ? (
            <b>{L('Odsłoń', 'Reveal')}</b>
          ) : (
            <span className="hide-s">{L('Pisanie prywatne', 'Private writing')}</span>
          )}
        </button>
      )}
      <span className="sp" />
      <People E={E} />
      {find ? (
        <FindBox
          E={E}
          close={() => {
            E.search('');
            setFind(false);
          }}
        />
      ) : (
        <button
          className="ib hide-s"
          title={L('Szukaj', 'Search') + ' (Ctrl+F)'}
          aria-label={L('Szukaj', 'Search')}
          onClick={() => setFind(true)}
        >
          <Search size={20} />
        </button>
      )}
      <button
        className={'ib' + (panel === 'comments' ? ' on' : '')}
        title={L('Komentarze', 'Comments')}
        aria-label={L('Komentarze', 'Comments')}
        onClick={() => tg('comments')}
      >
        <MessageSquare size={20} />
        {fresh > 0 ? <sup>{fresh}</sup> : open > 0 && <sup className="calm">{open}</sup>}
      </button>
      <div className="split hide-s">
        <button className="btn quiet" onClick={present} title={show} aria-label={show}>
          <Presentation size={18} />
          <span>{lead ? L('Prezentuj', 'Present') : L('Slajdy', 'Slides')}</span>
        </button>
        <button
          className={'btn quiet' + (panel === 'frames' ? ' on' : '')}
          title={L('Ramki i kolejność slajdów', 'Frames and slide order')}
          aria-label={L('Ramki i kolejność slajdów', 'Frames and slide order')}
          onClick={() => tg('frames')}
        >
          <GalleryHorizontalEnd size={18} />
        </button>
      </div>
      {edit && !visitor && (
        <button
          className="btn quiet share"
          title={L('Udostępnij', 'Share')}
          aria-label={L('Udostępnij', 'Share')}
          onClick={() => setDlg('share')}
        >
          <Share2 size={18} />
          <span>{L('Udostępnij', 'Share')}</span>
          {!guest && <HostBadge />}
        </button>
      )}
      {!guest && !E.me.host && (
        <button
          className={'btn ai' + (panel === 'ai' || panel === 'changes' ? ' on' : '')}
          onClick={() =>
            setPanel(
              panel === 'ai' || panel === 'changes'
                ? null
                : (dr > 0 && edit) || (edit && !E.mayAi())
                  ? 'changes'
                  : 'ai',
            )
          }
          title={dr > 0 ? L(`AI: propozycje do przejrzenia: ${dr}`, `AI: proposals to look at: ${dr}`) : 'AI (/)'}
          aria-label={dr > 0 ? L(`AI: propozycje do przejrzenia: ${dr}`, `AI: proposals to look at: ${dr}`) : 'AI'}
        >
          <Sparkles size={18} />
          <span>{L('AI', 'AI')}</span>
          {dr > 0 && <sup>{dr}</sup>}
          {!__TRY__ && E.mayAi() && <AgentDot id={E.id} open={panel === 'ai'} />}
        </button>
      )}
    </header>
  );
}
/** Everything about AI in one panel: the talk with the assistant, what agents have changed, and connecting an agent of one's own. */
function AiTabs({
  E,
  panel,
  setPanel,
  onAgent,
}: {
  E: Engine;
  panel: Panel;
  setPanel: (p: Panel) => void;
  onAgent: () => void;
}) {
  useBoard(E, 'meta');
  const dr = E.drafts().length;
  if (E.me.guest) return null;
  return (
    <div className="aitabs">
      <div className="seg">
        <button className={panel === 'ai' ? 'on' : ''} aria-pressed={panel === 'ai'} onClick={() => setPanel('ai')}>
          {L('Rozmowa', 'Talk')}
        </button>
        <button
          className={panel === 'changes' ? 'on' : ''}
          aria-pressed={panel === 'changes'}
          onClick={() => setPanel('changes')}
        >
          {L('Zmiany AI', 'AI changes')}
          {dr > 0 ? ` (${dr})` : ''}
        </button>
      </div>
      {E.mayAi() && (
        <button
          className="ib"
          title={L('Zaproś albo podłącz agenta', 'Invite or connect an agent')}
          aria-label={L('Zaproś albo podłącz agenta', 'Invite or connect an agent')}
          onClick={onAgent}
        >
          <Plug size={18} />
        </button>
      )}
    </div>
  );
}
function FindBox({ E, close }: { E: Engine; close: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const r = E.found;
  const go = (n: number) => {
    const l = E.found;
    if (!l.length) return;
    const k = ((n % l.length) + l.length) % l.length;
    setI(k);
    E.select([l[k]]);
    E.fitSel();
  };
  useBoard(E, 'cam');
  return (
    <div className="find">
      <input
        autoFocus
        value={q}
        placeholder={L('Szukaj na tablicy', 'Search this board')}
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
          E.search(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go(e.shiftKey ? i - 1 : E.sel.has(r[i]) ? i + 1 : i);
          if (e.key === 'Escape') close();
        }}
      />
      <span>{q ? (r.length ? `${Math.min(i + 1, r.length)}/${r.length}` : '0') : ''}</span>
      <button className="ib" onClick={close} aria-label={L('Zamknij', 'Close')}>
        <X size={17} />
      </button>
    </div>
  );
}
function People({ E }: { E: Engine }) {
  useBoard(E, 'aware', 'ui');
  const uniq = new Map<string, ReturnType<Engine['peers']>[0]>();
  for (const p of E.peers()) uniq.set((p.uid ?? '') + p.name, p);
  const l = [...uniq.values()];
  if (!l.length) return null;
  const follow = (p: (typeof l)[0]) => {
    E.follow = E.follow === p.id ? null : p.id;
    if (E.follow && p.view) E.zoomTo(p.view, { pad: 0, max: 8, own: false });
    E.emit('ui');
  };
  return (
    <Pop
      className="people"
      label={L('Osoby na tablicy', 'People on the board')}
      button={
        <>
          {l.slice(0, 3).map((p) => (
            <span key={p.id} className={'av' + (p.agent ? ' bot' : '')} style={{ background: p.color }}>
              {p.agent ? <Bot size={15} /> : initials(p.name)}
            </span>
          ))}
          {l.length > 3 && <span className="av more">+{l.length - 3}</span>}
        </>
      }
    >
      {(close) => (
        <>
          <div className="mh">{L('Kliknij, żeby podążać', 'Click to follow')}</div>
          <div className="plist">
            {l.map((p) => (
              <div key={p.id} className="prow">
                <button
                  className="mi"
                  onClick={() => {
                    follow(p);
                    close();
                  }}
                >
                  <span className={'av' + (p.agent ? ' bot' : '')} style={{ background: p.color }}>
                    {p.agent ? <Bot size={14} /> : initials(p.name)}
                  </span>
                  <span className="pn">
                    {p.name}
                    {p.uid && E.net.hosts.includes(p.uid) && <small>{L('Współprowadzi', 'Co-host')}</small>}
                  </span>
                </button>
                {E.role === 'owner' && !p.agent && p.uid && p.uid !== E.me.id && (
                  <HostButton E={E} id={p.uid} name={p.name} on={E.net.hosts.includes(p.uid)} />
                )}
                {E.role === 'owner' && !p.agent && p.uid && p.uid !== E.me.id && !E.net.hosts.includes(p.uid) && (
                  <button
                    className="ib"
                    title={L('Wyproś z tablicy', 'Remove from the board')}
                    aria-label={L('Wyproś: ', 'Remove: ') + p.name}
                    onClick={() => {
                      close();
                      showOut(E, p.uid!, p.name);
                    }}
                  >
                    <UserX size={17} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <hr />
          {E.leads() && (
            <button
              className="mi"
              onClick={() => {
                close();
                E.gather();
              }}
            >
              <Megaphone size={18} />
              {L('Przywołaj wszystkich do mnie', 'Bring everyone to me')}
            </button>
          )}
          {E.net.crowd ? (
            <p className="note">
              {L(
                'Jest Was tu ponad 40, więc kursory są ukryte. Kursor osoby, która prezentuje, widać dalej.',
                'There are more than 40 of you, so cursors are hidden. The cursor of the person who presents stays.',
              )}
            </p>
          ) : (
            <button className="mi" onClick={() => E.showCursors(!E.cursors)}>
              {E.cursors ? <EyeOff size={18} /> : <Eye size={18} />}
              {E.cursors
                ? L('Ukryj kursory innych u mnie', 'Hide other cursors for me')
                : L('Pokaż kursory innych u mnie', 'Show other cursors for me')}
            </button>
          )}
        </>
      )}
    </Pop>
  );
}
/** Beside the name of the board; on a small screen at the bottom, next to the zoom. */
function UndoButtons({ E }: { E: Engine }) {
  useBoard(E, 'els', 'ui', 'meta');
  return (
    <>
      <button
        className="ib"
        disabled={!E.undo.canUndo()}
        title={L('Cofnij', 'Undo') + (MAC ? ' (⌘Z)' : ' (Ctrl+Z)')}
        aria-label={L('Cofnij', 'Undo')}
        onClick={() => E.step(false)}
      >
        <Undo2 size={18} />
      </button>
      <button
        className="ib"
        disabled={!E.undo.canRedo()}
        title={L('Ponów', 'Redo') + (MAC ? ' (⇧⌘Z)' : ' (Ctrl+Shift+Z)')}
        aria-label={L('Ponów', 'Redo')}
        onClick={() => E.step(true)}
      >
        <Redo2 size={18} />
      </button>
    </>
  );
}
const REACTIONS = ['👍', '👏', '❤️', '🎉', '😂', '🤔', '👀', '👎'];
/** Reactions float up the screen with the name of who sent them. They are seen in a presentation too. */
function Reactions({ E }: { E: Engine }) {
  useBoard(E, 'ui');
  return (
    <div className="rx" aria-live="polite">
      {E.bursts.map((b) => (
        <div key={b.k} style={{ left: b.x + '%' }}>
          <b>{b.e}</b>
          <span style={{ background: b.color }}>{b.name}</span>
        </div>
      ))}
    </div>
  );
}
function Cursors({ E }: { E: Engine }) {
  useBoard(E, 'aware', 'cam', 'ui', 'cur');
  if (!E.cursors) return null;
  return (
    <div className="cursors">
      {E.peers()
        .filter((p) => !E.net.crowd || p.agent || p.pres || p.lead)
        .map((p) => {
          const at = E.pointer(p);
          if (!at) return null;
          const s = E.toScreen(at);
          if (s.x < -20 || s.y < -20 || s.x > E.size.w + 20 || s.y > E.size.h + 20) return null;
          return (
            <div
              key={p.id}
              className={'cur' + (p.agent ? ' bot' : '')}
              style={{ transform: `translate(${s.x}px,${s.y}px)`, color: p.color }}
            >
              {p.agent ? (
                <PenLine size={20} fill="#fff" />
              ) : (
                <svg width="16" height="18" viewBox="0 0 16 18">
                  <path
                    d="M1 1l13 8.2-6 1.2-3 6z"
                    fill="currentColor"
                    stroke="#fff"
                    strokeWidth="1.3"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              <span style={{ background: p.color }}>
                {p.name}
                {p.doing && p.agent && p.doing !== 'waiting'
                  ? `: ${p.doing === 'reading' ? L('czyta', 'reading') : p.doing === 'working' ? L('pracuje', 'working') : p.doing}`
                  : ''}
              </span>
            </div>
          );
        })}
    </div>
  );
}
/** The program on the server was updated while this page was open (src/shared/proto.ts). The page works on and nothing is taken away: what is being written is put down and sent first, and only then the page loads again. */
function OldPageBar({ E }: { E: Engine }) {
  useBoard(E, 'ui');
  const [busy, setBusy] = useState(false);
  if (!E.net.old) return null;
  const again = async () => {
    setBusy(true);
    E.stopEdit();
    if (await E.net.sentAll()) {
      leavingNow();
      return location.reload();
    }
    setBusy(false);
    toast(
      L(
        'Ostatnie zmiany jeszcze się zapisują. Spróbuj za chwilę.',
        'The last changes are still being saved. Try again in a moment.',
      ),
    );
  };
  return (
    <div className="draft" role="status">
      <RefreshCw size={18} />
      <div>
        <b>{L('Program na serwerze został zmieniony.', 'The program on the server has changed.')}</b>
        {L(
          'Odśwież stronę, żeby wszystko działało. Najpierw zapiszę Twoją pracę.',
          'Refresh the page so that everything works. Your work is saved first.',
        )}
      </div>
      <div className="bact">
        <button className="btn" disabled={busy} onClick={() => void again()}>
          {L('Odśwież', 'Refresh')}
        </button>
      </div>
    </div>
  );
}
function DraftBar({ E, onList }: { E: Engine; onList: () => void }) {
  useBoard(E, 'meta', 'ui');
  const d = E.drafts();
  const [i, setI] = useState(0);
  if (!d.length || !E.decides()) return null;
  const c = d[Math.min(i, d.length - 1)];
  const show = () => {
    const b = E.changeBox(c);
    if (b) E.zoomTo(b);
  };
  return (
    <div className="draft">
      <PenLine size={18} />
      <div>
        <b>
          {c.by} {L('proponuje', 'proposes')}
        </b>
        <button className="lk" onClick={show}>
          {c.note ? c.note + ', ' : ''}
          {plural(c.ops.length, 'zmiana', 'zmiany', 'zmian', 'change', 'changes')}
        </button>
      </div>
      <div className="bact">
        {d.length > 1 && (
          <button
            className="ib"
            onClick={() => setI((Math.min(i, d.length - 1) + 1) % d.length)}
            aria-label={L('Następna propozycja', 'Next proposal')}
          >
            {Math.min(i, d.length - 1) + 1}/{d.length}
            <ChevronRight size={15} />
          </button>
        )}
        <button className="btn quiet" onClick={() => E.decide(c, false)}>
          {L('Odrzuć', 'Reject')}
        </button>
        <button
          className="btn"
          onClick={() => {
            E.decide(c, true);
            toast(L('Przyjęto propozycję.', 'Proposal accepted.'), {
              label: L('Cofnij', 'Undo'),
              run: () => {
                const n = E.changes.find((x) => x.id === c.id);
                if (n) E.revert(n);
              },
            });
          }}
        >
          {L('Przyjmij', 'Accept')}
        </button>
        <button className="ib hide-s" onClick={onList} aria-label={L('Wszystkie zmiany', 'All changes')}>
          <ChevronDown size={17} />
        </button>
      </div>
    </div>
  );
}
/** Votes on the elements. While a vote runs, everything that can be voted on has a minus, this person's own votes and a plus; others' votes stay secret until the end. */
function VoteBadges({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'meta', 'els', 'ui');
  const v = E.meta.vote?.on ? E.meta.vote : E.onBoard();
  if (!v) return null;
  const src: Record<string, number> = v.on ? E.myVotes : (v.results ?? {});
  const act = v.on && E.can('comment'),
    left = E.votesLeft();
  const ids = act ? E.order.filter((e) => E.votable(e)).map((e) => e.id) : Object.keys(src);
  return (
    <div className="votes">
      {ids.map((id) => {
        const n = src[id] ?? 0;
        const e = E.els.get(id);
        if (!e || !E.vis(id)) return null;
        const s = E.toScreen({ x: e.x + e.w, y: e.y });
        const w = e.w * E.cam.z;
        if (s.x < 0 || s.y < -20 || s.x - w > E.size.w || s.y > E.size.h) return null;
        const at = { transform: `translate(${s.x}px,${s.y}px)` };
        if (!act || w < 92)
          return n ? (
            <div key={id} className="vb" style={at}>
              {n}
            </div>
          ) : null;
        const full = left <= 0 || (!!v.max && n >= v.max);
        return (
          <div
            key={id}
            className={'vb act' + (n ? ' mine' : '') + (w < 140 ? ' small' : '')}
            style={at}
            role="group"
            aria-label={L(`Twoje głosy: ${n}`, `Your votes: ${n}`)}
          >
            <button
              className={n ? '' : 'dim'}
              onClick={() => n && E.cast(id, -1)}
              aria-disabled={!n}
              aria-label={L('Zdejmij głos', 'Take a vote back')}
              title={L('Zdejmij głos', 'Take a vote back')}
            >
              <Minus size={16} />
            </button>
            <b>{n}</b>
            <button
              className={full ? 'dim' : ''}
              onClick={() => E.cast(id, 1)}
              aria-disabled={full}
              aria-label={L('Oddaj głos', 'Give a vote')}
              title={L('Oddaj głos', 'Give a vote')}
            >
              <Plus size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
/** Reactions under sticky notes. Everyone sees them; people who may comment can add their own, also without the right to edit. */
function NoteReactions({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'els', 'ui', 'over', 'meta');
  const [open, setOpen] = useState<string | null>(null);
  const can = E.can('comment');
  const touch = matchMedia('(hover: none)').matches;
  useEffect(() => {
    if (!open) return;
    const f = (e: Event) => {
      if (!(e.target as Element).closest?.('.nrx.open')) setOpen(null);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(null);
      }
    };
    document.addEventListener('pointerdown', f, true);
    document.addEventListener('keydown', k, true);
    return () => {
      document.removeEventListener('pointerdown', f, true);
      document.removeEventListener('keydown', k, true);
    };
  }, [open]);
  return (
    <div className="votes">
      {E.order.map((e) => {
        if (e.t !== 'sticky' || E.editing?.id === e.id || E.covered(e) || E.masked(e) || !E.vis(e.id)) return null;
        const near =
          can &&
          E.tool !== 'vote' &&
          e.w * E.cam.z >= 84 &&
          (open === e.id || E.over === e.id || (E.sel.size === 1 && E.sel.has(e.id)) || (touch && !E.can('edit')));
        if ((!e.rx && !near) || e.w * E.cam.z < (E.tool === 'vote' ? 140 : 44)) return null;
        const s = E.toScreen({ x: e.x, y: e.y + e.h });
        if (s.x + e.w * E.cam.z < 0 || s.y < 0 || s.x > E.size.w || s.y > E.size.h + 20) return null;
        const by = NOTE_REACTIONS.flatMap((r) => {
          const l = (e.rx ?? []).filter((x) => x.e === r);
          return l.length ? [{ r, l, me: l.some((x) => x.u === E.me.id) }] : [];
        });
        return (
          <div
            key={e.id}
            className={'nrx' + (open === e.id ? ' open' : '')}
            style={{ transform: `translate(${s.x}px,${s.y}px)`, maxWidth: Math.max(60, e.w * E.cam.z - 8) }}
          >
            {by.map(({ r, l, me }) => (
              <button
                key={r}
                className={me ? 'me' : ''}
                disabled={!can}
                aria-pressed={me}
                aria-label={`${r} ${l.length}`}
                title={
                  l
                    .slice(0, 12)
                    .map((x) => x.n)
                    .join(', ') + (l.length > 12 ? ` +${l.length - 12}` : '')
                }
                onClick={() => E.like(e.id, r)}
              >
                <span>{r}</span>
                {l.length}
              </button>
            ))}
            {near && (
              <button
                className="add"
                aria-label={L('Dodaj reakcję', 'Add a reaction')}
                title={L('Dodaj reakcję', 'Add a reaction')}
                aria-expanded={open === e.id}
                onClick={() => setOpen(open === e.id ? null : e.id)}
              >
                <SmilePlus size={16} />
              </button>
            )}
            {open === e.id && (
              <div className="nrx-pick" role="group" aria-label={L('Dodaj reakcję', 'Add a reaction')}>
                {NOTE_REACTIONS.map((r) => (
                  <button
                    key={r}
                    aria-label={r}
                    aria-pressed={by.some((x) => x.r === r && x.me)}
                    onClick={() => {
                      setOpen(null);
                      E.like(e.id, r);
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Mini({ E }: { E: Engine }) {
  const dark = useNight();
  const r = useRef<HTMLCanvasElement>(null);
  const k = useRef({ k: 1, ox: 0, oy: 0 });
  useEffect(() => {
    const c = r.current!;
    const d = Math.min(2, devicePixelRatio);
    c.width = 200 * d;
    c.height = 130 * d;
    const x = c.getContext('2d')!;
    let t = 0;
    const f = () => {
      if (!t)
        t = window.setTimeout(() => {
          t = 0;
          k.current = minimap(x, E, 200, 130, d);
        }, 60);
    };
    f();
    const off = E.on(['cam', 'els'], f);
    return () => {
      off();
      clearTimeout(t);
    };
  }, [E, dark]);
  const go = (e: React.PointerEvent) => {
    const q = r.current!.getBoundingClientRect();
    const { k: s, ox, oy } = k.current;
    E.setCam(
      (e.clientX - q.left - ox) / s - E.size.w / 2 / E.cam.z,
      (e.clientY - q.top - oy) / s - E.size.h / 2 / E.cam.z,
      E.cam.z,
    );
  };
  return (
    <canvas
      ref={r}
      className="mini"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        go(e);
      }}
      onPointerMove={(e) => e.buttons && go(e)}
    />
  );
}
/** Name tags on elements somebody else is editing. They stay locked until that person is done. */
function Holds({ E }: { E: Engine }) {
  useBoard(E, 'aware', 'cam', 'els');
  const box = (k: string, p: Peer, b: Box, r?: number) => {
    const s = E.toScreen(b),
      w = b.w * E.cam.z,
      h = b.h * E.cam.z;
    if (s.x + w < 0 || s.y + h < 0 || s.x > E.size.w || s.y > E.size.h) return null;
    return (
      <div
        key={k}
        className="held"
        style={{
          transform: `translate(${s.x - 4}px,${s.y - 4}px)${r ? ` rotate(${r}deg)` : ''}`,
          width: w + 8,
          height: h + 8,
          color: p.color,
        }}
      >
        <span style={{ background: p.color }}>
          <Pencil size={12} />
          {p.name} {L('edytuje…', 'is editing…')}
        </span>
      </div>
    );
  };
  return (
    <div className="votes">
      {E.order.length > 0 &&
        E.peers().flatMap((p) => {
          const e = p.ed && E.busy(p.ed.id)?.id === p.id ? E.els.get(p.ed.id) : undefined,
            l = E.net.still
              ? (p.mv ?? [])
                  .filter((i) => E.busy(i)?.id === p.id && E.vis(i))
                  .map((i) => E.els.get(i))
                  .filter((x): x is El => !!x)
              : [];
          const b = l.length > 0 ? union(l.map((x) => bounds(x, E.get))) : null;
          return [
            e && e.t !== 'line' && E.vis(e.id) ? box(p.id + 'ed', p, e, e.r) : null,
            b ? box(p.id + 'mv', p, b) : null,
          ];
        })}
    </div>
  );
}
/** Page buttons on PDFs. Everybody can open the document; editors turn the page for all. */
function PdfBars({ E }: { E: Engine }) {
  useBoard(E, 'cam', 'els', 'ui');
  const z = E.cam.z;
  const edit = E.can('edit');
  return (
    <div className="votes">
      {E.order.map((e) => {
        if (e.t !== 'pdf' || E.covered(e) || e.w * z < 190) return null;
        const s = E.toScreen({ x: e.x + e.w, y: e.y + e.h - PDF_BAR });
        if (s.x < 0 || s.y < -40 || s.x - e.w * z > E.size.w || s.y > E.size.h) return null;
        const many = !e.solo && (e.pages ?? 1) > 1;
        return (
          <div
            key={e.id}
            className="pbar"
            style={{ transform: `translate(${s.x}px,${s.y}px) scale(${z}) translateX(-100%)` }}
          >
            {many && edit && (
              <button
                onClick={() => E.flip(e.id, -1)}
                disabled={E.pageOf(e) <= 1}
                aria-label={L('Poprzednia strona', 'Previous page')}
              >
                <ChevronLeft size={20} />
              </button>
            )}
            {many && (
              <span>
                {E.pageOf(e)} / {e.pages}
              </span>
            )}
            {many && edit && (
              <button
                onClick={() => E.flip(e.id, 1)}
                disabled={E.pageOf(e) >= (e.pages ?? 1)}
                aria-label={L('Następna strona', 'Next page')}
              >
                <ChevronRight size={20} />
              </button>
            )}
            {e.src && (
              <a
                href={e.src}
                download={(e.text || 'PDF') + '.pdf'}
                title={L('Pobierz', 'Download')}
                aria-label={L('Pobierz', 'Download')}
              >
                <Download size={17} />
              </a>
            )}
            <button
              onClick={() => {
                E.pdfOpen = { id: e.id, page: E.pageOf(e) };
                E.emit('ui');
              }}
              title={L('Otwórz dokument', 'Open the document')}
              aria-label={L('Otwórz dokument', 'Open the document')}
            >
              <Maximize2 size={17} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
function Invite({ E }: { E: Engine }) {
  useBoard(E, 'aware', 'ui');
  const p = E.peers().find((x) => x.pres && !x.agent);
  return p ? (
    <button className="follow" onClick={() => E.watch(p.id)}>
      <Presentation size={17} />
      {L(`${p.name} prezentuje. Dołącz`, `${p.name} is presenting. Join`)}
    </button>
  ) : null;
}
function Slides({ E }: { E: Engine }) {
  useBoard(E, 'aware', 'ui', 'meta');
  const mine = E.present !== null;
  const n = E.slides().length;
  const [idle, setIdle] = useState(false);
  const people = E.peers().filter((p) => !p.agent).length;
  const host = E.peers().find((p) => p.id === E.watching);
  useEffect(() => {
    if (mine) document.documentElement.requestFullscreen?.().catch(() => {});
    const f = () => {
      if (!document.fullscreenElement && E.present !== null) E.slide(null);
    };
    document.addEventListener('fullscreenchange', f);
    let t = window.setTimeout(() => setIdle(true), 3500);
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 2500);
    };
    addEventListener('pointermove', wake);
    addEventListener('pointerdown', wake);
    return () => {
      clearTimeout(t);
      removeEventListener('pointermove', wake);
      removeEventListener('pointerdown', wake);
      document.removeEventListener('fullscreenchange', f);
      if (document.fullscreenElement) document.exitFullscreen();
    };
  }, [E, mine]);
  return (
    <>
      <div className={'slides' + (idle && !E.laser ? ' idle' : '')}>
        {mine ? (
          <>
            <button
              className="ib"
              onClick={() => E.slide(E.present! - 1)}
              disabled={E.present === 0}
              aria-label={L('Poprzednia', 'Previous')}
            >
              <ChevronLeft size={20} />
            </button>
            <span>
              {E.present! + 1}&nbsp;/&nbsp;{n}
            </span>
            <button
              className="ib"
              onClick={() => E.slide(E.present! + 1)}
              disabled={E.present === n - 1}
              aria-label={L('Następna', 'Next')}
            >
              <ChevronRight size={20} />
            </button>
            {E.leads() && (
              <>
                <i />
                <button
                  className={'ib' + (E.laser ? ' on' : '')}
                  aria-pressed={E.laser}
                  onClick={() => {
                    E.laser = !E.laser;
                    E.emit('ui');
                  }}
                  title={L('Wskaźnik', 'Pointer') + ' (L)'}
                  aria-label={L('Wskaźnik', 'Pointer')}
                >
                  <Pointer size={18} />
                </button>
              </>
            )}
            {people > 0 && E.leads() && (
              <button
                className="ib"
                onClick={() => E.lead()}
                title={L('Pokaż moje slajdy wszystkim', 'Show my slides to everyone')}
              >
                <Users size={18} />
                {L('Prowadź', 'Lead')}
              </button>
            )}
          </>
        ) : (
          <span className="wh">
            {L('Prezentuje: ', 'Presenting: ')}
            {host?.name ?? '…'}
          </span>
        )}
        <HandButton E={E} />
        <button
          className="ib"
          onClick={() => (mine ? E.slide(null) : (E.watch(null), E.fitAll()))}
          aria-label={L('Zakończ', 'Exit')}
        >
          {!mine && L('Wyjdź', 'Leave')}
          <X size={19} />
        </button>
      </div>
      <div className="ptimer">
        <TimerBar E={E} />
      </div>
    </>
  );
}
function Empty({ E, setDlg, onAi }: { E: Engine; setDlg: (d: Dlg) => void; onAi: () => void }) {
  useBoard(E, 'els', 'ui', 'meta');
  if (E.all.length || E.editing || E.drafts().length) return null;
  if (!E.can('edit'))
    return (
      <div className="empty">
        <p>{L('Na tej tablicy nic jeszcze nie ma.', 'There is nothing on this board yet.')}</p>
      </div>
    );
  return (
    <div className="empty">
      <p>
        {L(
          'Kliknij dwukrotnie, żeby dodać karteczkę, wklej listę, albo zacznij od:',
          'Double-click to add a note, paste a list, or start with:',
        )}
      </p>
      <div>
        <button className="btn" onClick={() => setDlg('templates')}>
          <LayoutTemplate size={17} />
          {L('Szablonu', 'A template')}
        </button>
        {E.mayAi() && !__TRY__ && (
          <button className="btn quiet" onClick={onAi}>
            <Sparkles size={17} />
            {L('Polecenia dla AI', 'An AI prompt')}
          </button>
        )}
      </div>
    </div>
  );
}
