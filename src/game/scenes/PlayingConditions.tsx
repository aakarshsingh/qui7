/**
 * Playing conditions: the rules as slides in the game window (Phase 14A), from
 * the same source as /rules (ui/RulesSlides), so the host never switches the
 * shared window and the two never drift apart. The host steps through them with
 * Next; each slide hangs in as it arrives, and is drawn still on a reload.
 */
import { RulesSlide } from '../../ui/RulesSlides';

export function PlayingConditions({ slide, live }: { slide: number; live: boolean }) {
  return (
    <div class="scene playing-conditions" data-scene="conditions">
      <RulesSlide key={slide} slide={slide} animate={live} />
    </div>
  );
}
