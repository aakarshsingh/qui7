/**
 * What the ground sounds like (first-game feedback 2): the crowd's murmur
 * under everything, at a level for each moment, and the 77's last seven
 * seconds, rising with a tick each. Driven by the view and the server's
 * clock alone, so a reload comes back to the right level. The moments (a row
 * turning, a lock, DRS) play where they are drawn, in the scenes.
 */
import { effect, type ReadonlySignal } from '@preact/signals';
import { serverNow } from '../client/socket';
import type { GameView } from '../shared/views';
import { leftMs } from '../ui/Timeout';
import { bed, tick } from './sound';

/** The murmur at each moment, 1 being the recording as it is: a crowd between overs, a hush while teams answer. */
export const BED = { before: 0.3, between: 0.55, rules: 0.15, question: 0.2, timeout: 0.3, peak: 2, answers: 0.12, card: 0.2, result: 0.4, off: 0 } as const;
/** The seconds at the end of the 77 that tick. */
export const TICKS = 7;

/** The murmur's level for a view, the 77's rise aside. */
export function bedFor(v: GameView): number {
  if (v.covers) return BED.off;
  if (v.sheet || v.review) return BED.rules;
  switch (v.scene) {
    case 'setup':
      return BED.before;
    case 'order':
    case 'conditions':
      return BED.rules;
    case 'board':
    case 'tea':
      return BED.between;
    case 'over':
      return v.overStage === 'question' ? (v.over!.timeout.status === 'running' ? BED.timeout : BED.question) : v.overStage === 'answers' ? BED.answers : BED.card;
    case 'superBall':
      return BED.answers;
    case 'final':
      return BED.result;
    case 'closed':
      return BED.before;
  }
}

/** Follows the view; while the 77 runs it also watches the clock. */
export function startSoundscape(view: ReadonlySignal<GameView | null>, covered: ReadonlySignal<boolean>): void {
  let clock: ReturnType<typeof setInterval> | undefined;
  effect(() => {
    clearInterval(clock);
    const v = view.value;
    if (!v || covered.value) return bed(BED.off);
    bed(bedFor(v));
    const timeout = v.scene === 'over' && v.overStage === 'question' && !v.sheet && !v.review ? v.over!.timeout : null;
    if (timeout?.status !== 'running') return;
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
