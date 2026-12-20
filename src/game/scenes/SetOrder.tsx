/**
 * Setting the order of play: a split-flap board. Overs 1–4 settle face up;
 * 5–7 tick plain letters and settle on a shutter, never showing a theme. Tea
 * sits between 4 and 5. Seen live, the board ticks, with the clatter of its
 * flaps (16F1); on arrival it is still and silent.
 */
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { GameView } from '../../shared/views';
import { FLAP_SETTLE_MS, FLAP_STILL_MS } from '../../shared/motion';
import { TEA_AFTER, THEME_FITS } from '../../shared/vocab';
import { prefersReducedMotion } from '../../ui/morph';
import { SplitFlap } from '../../ui/SplitFlap';
import { clatter } from '../sound';

/** One row starts after the one above. */
const ROW_DELAY_MS = 180;
/** The board is at least this many cells wide. */
const MIN_CELLS = 16;
/** The 1280px board without its margins and numbers, and a cell's gap: a theme past THEME_FITS gets narrower cells, so no letter leaves the screen. */
const BOARD_PX = 1160;
const GAP_PX = 4;

/** `covered`: any covers are up (Bad light, the Third umpire, Rain stops play): the board makes no sound. */
export function SetOrder({ view, live, covered }: { view: GameView; live: boolean; covered: boolean }) {
  // Whether the board was set while the page watched; fixed for this showing.
  const animate = useRef(live && !prefersReducedMotion()).current;
  const overs = view.order?.overs ?? [];
  // Width from the face-up themes only, so the board says nothing about the locked ones.
  const cells = Math.max(MIN_CELLS, ...overs.map((t) => t?.length ?? 0));
  const w = Math.floor(BOARD_PX / cells) - GAP_PX;
  const cellPx = cells > THEME_FITS ? { w, h: 2 * Math.round(w * 0.8) } : undefined;
  // One clatter for the whole board, from the first row ticking to the last cell settling. None from under the
  // covers: Bad light cuts it short, as does leaving the board early (the toss, an undo).
  const stopClatter = useRef(() => {});
  useEffect(() => {
    if (live && !covered) stopClatter.current = clatter(animate ? (overs.length - 1) * ROW_DELAY_MS + FLAP_SETTLE_MS : FLAP_STILL_MS);
    return () => stopClatter.current();
  }, []);
  useEffect(() => {
    if (covered) stopClatter.current();
  }, [covered]);
  return (
    <div class="scene set-order" data-scene="order">
      <Header right="Setting the order of play" />
      <div class="so-board">
        {overs.map((theme, i) => (
          <Fragment key={i}>
            {i === TEA_AFTER ? <div class="tea-line">Tea</div> : null}
            <div class="flap-row" data-over={i + 1}>
              <span class="flap-n">{i + 1}</span>
              <SplitFlap text={theme ?? ''} locked={theme === null} cells={cells} animate={animate} delayMs={i * ROW_DELAY_MS} cellPx={cellPx} />
            </div>
          </Fragment>
        ))}
      </div>
      <p class="credit">
        Inspired by <i>TENS10N</i>, Ian Leighfield's YouTube quiz
      </p>
    </div>
  );
}

export const Wordmark = ({ class: cls }: { class?: string }) => (
  <span class={`wm ${cls ?? ''}`}>
    QUI<i>7</i> FOR A REASON
  </span>
);

/** The top bar of the between-overs screens, with the wordmark. */
export function Header({ right }: { right?: string }) {
  return (
    <div class="hd">
      <Wordmark />
      {right ? <span>{right}</span> : null}
    </div>
  );
}
