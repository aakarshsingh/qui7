/**
 * The answer sheet on the game, when admin asks for it between overs: every
 * over played so far, each answer and its runs. Closed overs only. The type is
 * set by how many overs and teams there are, so a full night fits one screen.
 */
import type { GameView } from '../../shared/views';
import { AnswerSheet } from '../../ui/AnswerSheet';
import { Header } from './SetOrder';

export function Sheet({ view }: { view: GameView }) {
  const { overs, units } = view.sheet!;
  return (
    <div class="scene sheet-scene" data-scene="sheet" data-teams={units.length}>
      <Header right="The answer sheet" />
      <div class="sheet-fit">
        <AnswerSheet overs={overs} units={units} />
      </div>
    </div>
  );
}
