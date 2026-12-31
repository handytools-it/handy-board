// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Engine } from './engine';
import { L } from '../i18n';
import { Dialog, toast } from '../ui';
import { pdf } from './pdf';
import { memo } from '../memo';

/** What goes into the PDF and how sharp it is. The last choice of quality is remembered in this browser. */
export function PdfDialog({ E, onClose }: { E: Engine; onClose: () => void }) {
  const frames = E.frames().length;
  const [what, setWhat] = useState<'frames' | 'all'>(frames ? 'frames' : 'all');
  const [how, setHow] = useState<'a4' | 'full'>(() => {
    try {
      return memo.get('kb-pdf') === 'a4' ? 'a4' : 'full';
    } catch {
      return 'full';
    }
  });
  const [part, setPart] = useState<number | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const go = async () => {
    try {
      memo.set('kb-pdf', how);
    } catch {
      /* a private window */
    }
    setPart(0);
    try {
      const r = await pdf(E, {
        what,
        how,
        tell: (n) => {
          if (!gone.current) setPart(n);
        },
        stop: () => gone.current,
      });
      if (gone.current) return;
      if (!r) {
        toast(L('Tablica jest pusta.', 'The board is empty.'));
        return onClose();
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.file);
      a.download = (E.meta.title || 'board') + '.pdf';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      if (how === 'full' && r.scale < 1)
        toast(
          L(
            'Tablica jest bardzo duża, więc drobny tekst może być nieostry. Ramki na osobnych stronach będą ostrzejsze.',
            'The board is very large, so small text may be blurred. Frames on separate pages will be sharper.',
          ),
        );
      onClose();
    } catch {
      if (!gone.current) {
        setPart(null);
        toast(
          L('Nie udało się zrobić pliku PDF. Spróbuj jakości A4.', 'The PDF could not be made. Try the A4 quality.'),
        );
      }
    }
  };
  const pick = <T extends string>(v: T, now: T, set: (v: T) => void, t: string) => (
    <button
      key={v}
      type="button"
      disabled={part !== null}
      className={v === now ? 'on' : ''}
      aria-pressed={v === now}
      onClick={() => set(v)}
    >
      {t}
    </button>
  );
  return (
    <Dialog title={L('Pobierz PDF', 'Download a PDF')} onClose={onClose}>
      <div className="form pdfout">
        {frames > 0 && (
          <div className="fld">
            <b>{L('Co ma być w pliku', 'What goes into the file')}</b>
            <div className="seg wide">
              {pick('frames', what, setWhat, L('Tylko ramki', 'Only frames'))}
              {pick('all', what, setWhat, L('Cała tablica', 'The whole board'))}
            </div>
            <small>
              {what === 'frames'
                ? L(
                    `Każda ramka na osobnej stronie. Stron: ${frames}.`,
                    `Every frame on its own page. Pages: ${frames}.`,
                  )
                : L('Wszystko, co jest na tablicy, na jednej stronie.', 'Everything on the board, on one page.')}
            </small>
          </div>
        )}
        <div className="fld">
          <b>{L('Jakość', 'Quality')}</b>
          <div className="seg wide">
            {pick('full', how, setHow, L('Pełna', 'Full'))}
            {pick('a4', how, setHow, L('Do druku, A4', 'For printing, A4'))}
          </div>
          <small>
            {how === 'full'
              ? L(
                  'Duże strony. Po przybliżeniu przeczytasz każdy element. Plik jest większy.',
                  'Large pages. Come closer and you can read every element. The file is larger.',
                )
              : L(
                  'Strony A4 i mniejszy plik. Przy dużej tablicy drobny tekst będzie nieczytelny.',
                  'A4 pages and a smaller file. On a large board small text cannot be read.',
                )}
          </small>
        </div>
        <button className="btn" disabled={part !== null} onClick={go}>
          <Download size={17} />
          {part === null
            ? L('Pobierz', 'Download')
            : L(`Przygotowuję… ${Math.round(part * 100)}%`, `Preparing… ${Math.round(part * 100)}%`)}
        </button>
      </div>
    </Dialog>
  );
}
