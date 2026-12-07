/**
 * Over review (Phase 14B): a closed over's card back on the game for a debate,
 * as it ended: every row turned, the Wides, each team's plate with that over's
 * runs and its total as it stood. It is the over's own card, drawn still, with
 * a "Review" tag, so the two can't drift apart.
 */
import type { GameView } from '../../shared/views';
import { Over } from './Over';

const CSS = `
.review-tag { z-index: 1; top: 3.5%; right: 2.5%; min-height: 43px; display: flex; align-items: center;
  padding: 0 16px; font: 700 18px/1 var(--plate-font); letter-spacing: .24em; text-transform: uppercase;
  color: var(--gold); border: 1px solid var(--gold-dim); border-radius: 2px; background: var(--plate); }
`;

export function Review({ view }: { view: GameView }) {
  const { over, standings } = view.review!;
  return (
    <div class="scene review" data-scene="review" data-over={over.n}>
      <style>{CSS}</style>
      <Over view={{ ...view, overStage: 'card', over, standings }} live={false} />
      <span class="review-tag">Review</span>
    </div>
  );
}
