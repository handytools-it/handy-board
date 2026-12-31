// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The picture of a board, wherever boards are listed. The server draws it, so it can take a moment. An empty board has none: then the sheet stays blank instead of the browser's sign for a broken picture. */
import { useEffect, useRef, useState } from 'react';
import { useNight } from './ui';

export function Thumb({ b }: { b: { id: string; updated: number } }) {
  const src = `/api/boards/${b.id}/thumb?${b.updated}${useNight() ? '&night=1' : ''}`;
  return <Pic key={src} src={src} />;
}
/** How long to wait before asking again for a picture the server could not give at once (it was busy drawing others, or told this person to slow down). After the last try the sheet stays blank. */
export const AGAIN = [2000, 5000, 12000];
function Pic({ src }: { src: string }) {
  const [s, set] = useState<'wait' | 'ok' | 'none'>('wait');
  const [own, setOwn] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => () => void (own && URL.revokeObjectURL(own)), [own]);
  // The picture did not come. An empty board has none (204) and never will; a busy server is asked again, a few times, slower each time
  const failed = async (n = 0) => {
    let status = 0,
      blob: Blob | null = null;
    try {
      const r = await fetch(src);
      status = r.status;
      if (status === 200) blob = await r.blob();
    } catch {
      /* no connection: the same as a busy server */
    }
    if (!live.current) return;
    if (blob) return setOwn(URL.createObjectURL(blob));
    if (status === 204 || (status >= 400 && status < 500 && status !== 429) || n >= AGAIN.length) return set('none');
    setTimeout(() => live.current && void failed(n + 1), AGAIN[n]);
  };
  return (
    <div className={'th ' + s}>
      {s === 'wait' && <i className="spin" />}
      {s !== 'none' && (
        <img
          src={own ?? src}
          alt=""
          loading="lazy"
          onLoad={() => set('ok')}
          onError={() => (own ? set('none') : void failed())}
        />
      )}
    </div>
  );
}
