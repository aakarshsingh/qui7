/**
 * Rain stops play: covers the whole game screen. The host calls it before
 * fixing anything the room has seen, and the page puts it up by itself for
 * any undo, so the change happens under the covers and no revealed row ever
 * un-flips in view. `leaving` fades it away; `instant` puts it up at once.
 */
import { BadLightIcon } from '../../ui/icons';

export function RainStopsPlay({ leaving = false, instant = false }: { leaving?: boolean; instant?: boolean }) {
  return (
    <div class={`rain-cover ${leaving ? 'leaving' : ''} ${instant ? 'instant' : ''}`} role="status">
      <span class="wm">
        QUI<i>7</i> FOR A REASON
      </span>
      <BadLightIcon class="rain-icon" />
      <span class="rain-title">Rain stops play</span>
      <hr class="ribbon" />
      <span class="rain-line">Covers on. Play resumes shortly.</span>
    </div>
  );
}
