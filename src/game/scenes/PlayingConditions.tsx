/**
 * Playing conditions: the rules as slides in the game window, from
 * the same source as /rules (ui/RulesSlides), so the host never switches the
 * shared window and the two never drift apart. The host steps through them with
 * Next; each slide hangs in as it arrives, and is drawn still on a reload.
 */
import { RULE_SLIDES } from '../../shared/game/scenes';
import { RulesSlide } from '../../ui/RulesSlides';
import { Header } from './SetOrder';

export function PlayingConditions({ slide, live }: { slide: number; live: boolean }) {
  return (
    <div class="scene playing-conditions" data-scene="conditions">
      <Header right={`Playing conditions ${slide} of ${RULE_SLIDES.length}`} />
      <RulesSlide key={slide} slide={slide} animate={live} />
    </div>
  );
}
