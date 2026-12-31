// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { useEffect, useState } from 'react';
import { ExternalLink, Play, UserRound, X } from 'lucide-react';
import type { Engine } from './engine';
import { linkLayout, videoEmbed, videoOf } from '../../shared/link';
import { L } from '../i18n';
import { useBoard } from '../ui';
import { memo } from '../memo';

/** What sits on top of link cards: the button that plays a film or opens the page, and the player itself. */
export function Links({ E }: { E: Engine }) {
  // Films play without cookies, so YouTube does not know who watches. When it wants a sign-in first, that player never sees one: only the usual address does, and only if the person asks for it
  const [own, setOwn] = useState(() => memo.get('kb-yt') === '1');
  const swap = () => {
    memo.set('kb-yt', own ? '0' : '1');
    setOwn(!own);
  };
  const app = / Electron\//.test(navigator.userAgent);
  useBoard(E, 'cam', 'els', 'ui');
  const z = E.cam.z;
  const cards = E.order.filter((e) => e.t === 'link' && e.href && E.vis(e.id) && !E.covered(e));
  // a card without its picture asks for it once; whoever can edit and sees it first does that for everyone
  const want = cards
    .filter((e) => !e.got)
    .map((e) => e.id)
    .join(',');
  useEffect(() => {
    if (want) for (const id of want.split(',').slice(0, 12)) void E.fillLink(id);
  }, [want]);
  const on = E.playing ? E.els.get(E.playing) : undefined;
  const film = on && E.vis(on.id) && !E.covered(on) ? videoOf(on.href) : null;
  const stop = () => {
    E.playing = null;
    E.emit('ui');
  };
  useEffect(() => {
    if (E.playing && !film) stop();
  }, [E.playing, !!film]);
  useEffect(() => {
    if (!film) return;
    const k = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') stop();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [!!film]);
  let player = null;
  if (on && film) {
    // never smaller than a film can be watched in: a small card gets a bigger player laid over its middle
    const w = Math.min(Math.max(on.w * z, Math.min(480, E.size.w - 24)), E.size.w - 24),
      h = Math.max(200, (w * 9) / 16);
    const c = E.toScreen({ x: on.x + on.w / 2, y: on.y + linkLayout(on).pic / 2 });
    player = (
      <div
        className="film"
        style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h }}
        onPointerDown={(q) => q.stopPropagation()}
      >
        <iframe
          key={on.id + own}
          src={videoEmbed(film, own && !app)}
          title={on.text || L('Film', 'Film')}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <div className="film-b">
          {!app && (
            <button
              className={'say' + (own ? ' on' : '')}
              aria-pressed={own}
              onClick={swap}
              title={
                own
                  ? L(
                      'YouTube widzi, że oglądasz ze swojego konta. Kliknij, żeby oglądać bez konta.',
                      'YouTube sees that you watch with your account. Click to watch without it.',
                    )
                  : L(
                      'Zaloguj się w YouTube w tej przeglądarce, a potem kliknij tutaj. YouTube zobaczy, że oglądasz ze swojego konta.',
                      'Sign in to YouTube in this browser, then click here. YouTube will see that you watch with your account.',
                    )
              }
            >
              <UserRound size={16} />
              {own ? L('Z moim kontem', 'With my account') : L('Prosi o logowanie?', 'Asks to sign in?')}
            </button>
          )}
          <a
            href={on.href}
            target="_blank"
            rel="noopener noreferrer"
            title={L('Otwórz w YouTube', 'Open in YouTube')}
            aria-label={L('Otwórz w YouTube', 'Open in YouTube')}
          >
            <ExternalLink size={17} />
          </a>
          <button
            onClick={stop}
            title={L('Zamknij film', 'Close the film') + ' (Esc)'}
            aria-label={L('Zamknij film', 'Close the film')}
          >
            <X size={18} />
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="votes">
      {cards.map((e) => {
        if (e.id === E.playing || e.w * z < 110) return null;
        const H = linkLayout(e).pic;
        const s = E.toScreen({ x: e.x, y: e.y });
        if (s.x > E.size.w || s.y > E.size.h || s.x + e.w * z < 0 || s.y + e.h * z < 0) return null;
        if (!__TRY__ && videoOf(e.href)) {
          const r = Math.max(10, Math.min(e.w, H) * 0.14) * z;
          return (
            <button
              key={e.id}
              className="film-go"
              style={{ left: s.x + (e.w / 2) * z - r, top: s.y + (H / 2) * z - r, width: 2 * r, height: 2 * r }}
              onPointerDown={(q) => q.stopPropagation()}
              onClick={() => E.openLink(e.id)}
              title={L('Odtwórz film', 'Play the film')}
              aria-label={L('Odtwórz film', 'Play the film') + (e.text ? ': ' + e.text : '')}
            >
              <Play size={1} />
            </button>
          );
        }
        return (
          <a
            key={e.id}
            className="link-go"
            style={{ left: s.x + e.w * z - 40, top: s.y + 8 }}
            href={e.href}
            target="_blank"
            rel="noopener noreferrer"
            onPointerDown={(q) => q.stopPropagation()}
            title={L('Otwórz w nowej karcie', 'Open in a new tab')}
            aria-label={L('Otwórz w nowej karcie', 'Open in a new tab') + (e.text ? ': ' + e.text : '')}
          >
            <ExternalLink size={17} />
          </a>
        );
      })}
      {player}
    </div>
  );
}
