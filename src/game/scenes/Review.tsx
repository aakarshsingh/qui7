/**
 * Over review: a closed over's card back on the game for a debate,
 * as it ended: every row turned, the Wides, each team's plate with that over's
 * runs and its total as it stood. It is the over's own card, drawn still, with
 * "Review" in the top bar, so the two can't drift apart.
 */
import type { GameView } from '../../shared/views';
import { Over } from './Over';

export function Review({ view }: { view: GameView }) {
  const { over, standings } = view.review!;
  return (
    <div class="scene review" data-scene="review" data-over={over.n}>
      <Over view={{ ...view, overStage: 'card', over, standings }} live={false} review />
    </div>
  );
}
