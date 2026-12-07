/**
 * Setting the order of play: a split-flap board. Overs 1–4 settle face up;
 * 5–7 tick plain letters and settle on a shutter, never showing a theme. Tea
 * sits between 4 and 5. Seen live, the board ticks; on arrival it is still.
 */
import { Fragment } from 'preact';
import { useRef } from 'preact/hooks';
import type { GameView } from '../../shared/views';
import { TEA_AFTER } from '../../shared/vocab';
import { prefersReducedMotion } from '../../ui/morph';
import { SplitFlap } from '../../ui/SplitFlap';

/** One row starts after the one above. */
const ROW_DELAY_MS = 180;
/** The board is at least this many cells wide. */
const MIN_CELLS = 16;

export function SetOrder({ view, live }: { view: GameView; live: boolean }) {
  // Whether the board was set while the page watched; fixed for this showing.
  const animate = useRef(live && !prefersReducedMotion()).current;
  const overs = view.order?.overs ?? [];
  // Width from the face-up themes only, so the board says nothing about the locked ones.
  const cells = Math.max(MIN_CELLS, ...overs.map((t) => t?.length ?? 0));
  return (
    <div class="scene set-order" data-scene="order">
      <Header right="Setting the order of play" />
      <div class="so-board">
        {overs.map((theme, i) => (
          <Fragment key={i}>
            {i === TEA_AFTER ? <div class="tea-line">Tea</div> : null}
            <div class="flap-row" data-over={i + 1}>
              <span class="flap-n">{i + 1}</span>
              <SplitFlap text={theme ?? ''} locked={theme === null} cells={cells} animate={animate} delayMs={i * ROW_DELAY_MS} />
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
