/**
 * The themes left for overs 5 to 7, as a loose handful rather than a list: the
 * room took the old one for the order (game 2 feedback). They sit across the
 * run of the numbers, never beside them one for one, say "in no order", and
 * change places every few seconds where the page may move. The view gives them
 * alphabetically, so nothing here can hint at the real order either.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { shuffle } from '../shared/game/order';
import { prefersReducedMotion, useMorph } from './morph';

/** They change places this often, and take this long over it. */
export const RESHUFFLE_MS = 4_000;
const MOVE_MS = 700;

export function StillToPlay({ themes, class: cls = '' }: { themes: string[]; class?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [order, setOrder] = useState(themes);
  const key = themes.join('|');
  useEffect(() => {
    setOrder(themes);
    if (themes.length < 2 || prefersReducedMotion()) return;
    const t = setInterval(
      () =>
        setOrder((now) => {
          // Never the same again, or the room would see nothing move.
          for (let i = 0; i < 20; i += 1) {
            const next = shuffle(now, Math.random);
            if (next.join('|') !== now.join('|')) return next;
          }
          return now;
        }),
      RESHUFFLE_MS,
    );
    return () => clearInterval(t);
  }, [key]);
  useMorph(root, order.join('|'), !prefersReducedMotion(), MOVE_MS);
  return (
    <div class={`still-to-play ${cls}`} ref={root}>
      <span class="k">Still to play, in no order</span>
      <div class="still-tiles">
        {order.map((theme) => (
          <span class="still" key={theme} data-morph={`still-${theme}`}>
            {theme}
          </span>
        ))}
      </div>
    </div>
  );
}
