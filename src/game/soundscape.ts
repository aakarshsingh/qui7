/**
 * What the ground sounds like (first-game feedback 2): the crowd's murmur
 * while the 77 runs, and nowhere else, rising through its last seven seconds
 * with a tick each. Everywhere else the murmur is silent, so it never plays
 * under the moments (a row turning, a lock, DRS), which play where they are
 * drawn, in the scenes (the architect, 2026-12-15: two crowds at once clashed).
 * Driven by the view and the server's clock alone, so a reload comes back to
 * the right level.
 */
import { effect, type ReadonlySignal } from '@preact/signals';
import { serverNow } from '../client/socket';
import type { GameView } from '../shared/views';
import { leftMs } from '../ui/Timeout';
import { bed, tick } from './sound';

/** The murmur, 1 being the recording as it is: soft while the 77 runs, at its peak on the last second, else off. */
export const BED = { timeout: 0.3, peak: 2, off: 0 } as const;
/** The seconds at the end of the 77 that tick. */
export const TICKS = 7;
/** The murmur comes up over this as the 77 starts, in seconds. */
export const FADE_IN_S = 2;
/** And goes this fast when it ends or is paused, so what comes next starts on quiet. */
export const CUT_S = 0.3;

/** The 77 is running on this view, nothing over it. */
function running(v: GameView): boolean {
  return !v.covers && !v.sheet && !v.review && v.scene === 'over' && v.overStage === 'question' && v.over!.timeout.status === 'running';
}

/** The murmur's level for a view, the 77's rise aside. */
export function bedFor(v: GameView): number {
  return running(v) ? BED.timeout : BED.off;
}

/** Follows the view; while the 77 runs it also watches the clock. */
export function startSoundscape(view: ReadonlySignal<GameView | null>, covered: ReadonlySignal<boolean>): void {
  let clock: ReturnType<typeof setInterval> | undefined;
  effect(() => {
    clearInterval(clock);
    const v = view.value;
    if (!v || covered.value || !running(v)) return bed(BED.off, CUT_S);
    bed(bedFor(v), FADE_IN_S);
    const timeout = v.over!.timeout;
    let last = Infinity;
    const beat = () => {
      const s = Math.ceil(leftMs(timeout, serverNow()) / 1000);
      if (s === last) return;
      // Drawn mid-second (a reload): wait for the next whole one.
      const first = last === Infinity;
      last = s;
      if (s > TICKS || s < 1) return;
      bed(BED.timeout + ((BED.peak - BED.timeout) * (TICKS + 1 - s)) / TICKS, 1);
      if (!first) tick(s === 1);
    };
    beat();
    clock = setInterval(beat, 50);
  });
}
