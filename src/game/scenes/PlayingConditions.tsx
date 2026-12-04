/**
 * Playing conditions: the rules card in the game window, from the same
 * source as /rules (ui/Rules), so the host never switches the shared window
 * and the two never drift apart. It scrolls within the screen.
 */
import { Rules } from '../../ui/Rules';

export function PlayingConditions() {
  return (
    <div class="scene playing-conditions" data-scene="conditions">
      <div class="pc-scroll">
        <Rules />
      </div>
    </div>
  );
}
