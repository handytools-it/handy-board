// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Everything that needs the PDF engine. Loaded only when somebody adds or opens a PDF. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { api } from '../api';
import { L } from '../i18n';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export type Doc = pdfjs.PDFDocumentProxy;
export const TextLayer = pdfjs.TextLayer;
const docs = new Map<string, Promise<Doc>>();
/* the build without a server lies in a folder nobody knows in advance */ const A = __TRY__
  ? new URL('pdfjs/', location.href.split(/[?#]/)[0]).href
  : '/pdfjs/';
const load = (o: object) =>
  pdfjs.getDocument({
    ...o,
    cMapUrl: A + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: A + 'standard_fonts/',
    wasmUrl: A + 'wasm/',
    iccUrl: A + 'iccs/',
  }).promise;
export function openDoc(src: string): Promise<Doc> {
  let d = docs.get(src);
  if (!d) {
    d = load({ url: src });
    d.catch(() => docs.delete(src));
    docs.set(src, d);
    for (const [k, v] of docs) {
      if (docs.size <= 4) break;
      docs.delete(k);
      v.then((x) => x.loadingTask.destroy()).catch(() => {});
    }
  }
  return d;
}

export async function pagePicture(d: Doc, n: number, width = 1400): Promise<{ canvas: HTMLCanvasElement; ar: number }> {
  const p = await d.getPage(n);
  const v1 = p.getViewport({ scale: 1 });
  const v = p.getViewport({ scale: Math.min(4, width / v1.width) });
  const c = document.createElement('canvas');
  c.width = Math.round(v.width);
  c.height = Math.round(v.height);
  await p.render({ canvas: c, viewport: v, background: '#fff' } as any).promise;
  return { canvas: c, ar: v1.height / v1.width };
}
const jpeg = (c: HTMLCanvasElement) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.86));
const parts = (src: string) => src.match(/^\/f\/([\w-]+)\/([\w-]+\.pdf)$/)!;
const wait = new Map<string, Promise<HTMLCanvasElement>>();
/** The files this browser added. The server takes pictures of pages only from who added the file and from somebody who leads the board. */
const own = new Set<string>();
export const added = (src: string) => own.has(src);
/** Draws a page that nobody has opened on this board yet, and leaves the picture on the server for the others. */
export function missingPage(src: string, n: number, save: boolean): Promise<HTMLCanvasElement> {
  const k = src + '#' + n;
  let w = wait.get(k);
  if (!w) {
    w = (async () => {
      const { canvas } = await pagePicture(await openDoc(src), n);
      if (save) {
        const [, b, f] = parts(src);
        api(`/boards/${b}/files/${f}/page/${n}`, { raw: await jpeg(canvas) }).catch(() => {});
      }
      return canvas;
    })();
    wait.set(k, w);
    w.finally(() => wait.delete(k)).catch(() => {});
  }
  return w;
}
export async function pageRatio(src: string, n: number) {
  const p = await (await openDoc(src)).getPage(n);
  const v = p.getViewport({ scale: 1 });
  return v.height / v.width;
}

export async function addPdf(board: string, file: Blob): Promise<{ src: string; pages: number; ar: number }> {
  const buf = await file.arrayBuffer();
  let d: Doc;
  try {
    d = await load({ data: new Uint8Array(buf.slice(0)) });
  } catch (e) {
    const n = (e as Error).name;
    throw new Error(
      n === 'PasswordException'
        ? L(
            'Ten PDF jest chroniony hasłem. Zapisz kopię bez hasła i dodaj ją.',
            'This PDF is protected by a password. Save a copy without it and add that.',
          )
        : L(
            'Nie da się otworzyć tego PDF-a. Plik może być uszkodzony.',
            'This PDF cannot be opened. The file may be damaged.',
          ),
    );
  }
  const { src } = await api(`/boards/${board}/files`, { raw: file });
  own.add(src);
  const first = await pagePicture(d, 1);
  const [, b, f] = parts(src);
  const { leaveSmall } = await import('./pics');
  await api(`/boards/${b}/files/${f}/page/1`, { raw: await jpeg(first.canvas) });
  await leaveSmall(src.replace(/\.pdf$/, '.p1.jpg'), first.canvas).catch(() => {});
  docs.set(src, Promise.resolve(d));
  (async () => {
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(d.numPages, 1500); i++) {
      const t = await (await d.getPage(i)).getTextContent();
      let s = '';
      for (const it of t.items as any[]) if ('str' in it) s += it.str + (it.hasEOL ? '\n' : '');
      pages.push(
        s
          .replace(/[ \t]+/g, ' ')
          .trim()
          .slice(0, 100000),
      );
    }
    await api(`/boards/${b}/files/${f}/text`, { body: { pages } });
  })().catch(() => {});
  return { src, pages: d.numPages, ar: first.ar };
}
