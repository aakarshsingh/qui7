/**
 * A board. Tones: plain and tail (claret), back (a row not turned yet), done
 * (a played over), now (edged in white), locked, hit (yellow: runs won), lit (a
 * call in the tail). With `animate` it hangs in (drop, small swing, still);
 * without, it is drawn in place, so a reload never replays motion.
 */
import type { ComponentChildren } from 'preact';
import { FLIP_MS } from '../shared/motion';

export type PlateTone = 'plain' | 'back' | 'done' | 'now' | 'locked' | 'lit' | 'hit' | 'tail';

/** How long a plate takes to hang. */
export const HANG_MS = 700;

export interface PlateProps {
  tone?: PlateTone;
  /** Hang in on mount. */
  animate?: boolean;
  /** Wait before hanging, e.g. one plate after another. */
  delayMs?: number;
  class?: string;
  children?: ComponentChildren;
}

export function Plate({ tone = 'plain', animate = false, delayMs = 0, class: cls, children }: PlateProps) {
  const style = animate ? { '--dur': `${HANG_MS}ms`, '--delay': `${delayMs}ms` } : undefined;
  return (
    <div class={`plate ${tone} ${animate ? 'hang' : ''} ${cls ?? ''}`} style={style}>
      {children}
    </div>
  );
}

/**
 * A plate with a back face, for the Powerplay: `flipped` turns it on its
 * horizontal axis, after `delayMs` (so a row can turn one by one). With
 * `animate` false it is drawn already turned. `class` goes on both faces.
 */
export function FlipPlate({
  front,
  back,
  flipped,
  animate = true,
  delayMs = 0,
  frontTone = 'plain',
  backTone = 'plain',
  class: cls,
}: {
  front: ComponentChildren;
  back: ComponentChildren;
  flipped: boolean;
  animate?: boolean;
  delayMs?: number;
  frontTone?: PlateTone;
  backTone?: PlateTone;
  class?: string;
}) {
  const style = animate ? { '--dur': `${FLIP_MS}ms`, '--delay': `${delayMs}ms` } : { '--dur': '0ms', '--delay': '0ms' };
  return (
    <div class="flip">
      <div class={`flip-inner ${flipped ? 'flipped' : ''}`} style={style}>
        <div class={`face plate ${frontTone} ${cls ?? ''}`}>{front}</div>
        <div class={`face back plate ${backTone} ${cls ?? ''}`}>{back}</div>
      </div>
    </div>
  );
}
