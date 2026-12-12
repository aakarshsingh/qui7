/**
 * A scorecard row's lamp. Off is the slot's grey back; on is white,
 * warming up like a bulb; a hit turns yellow. Lamps never say whose answer they hold.
 */
import type { ComponentChildren } from 'preact';
import { LAMP_WARM_MS } from '../shared/motion';

export type LampState = 'off' | 'on' | 'hit';

export function Lamp({
  state,
  animate = false,
  delayMs = 0,
  about = false,
  children,
}: {
  state: LampState;
  /** Warm up (on) or turn yellow (hit) when this state arrives live. */
  animate?: boolean;
  delayMs?: number;
  /** The next row to turn. */
  about?: boolean;
  children?: ComponentChildren;
}) {
  const tone = state === 'on' ? 'lit' : state === 'hit' ? 'hit' : 'plain';
  const motion = animate ? (state === 'on' ? 'warm' : state === 'hit' ? 'to-gold' : '') : '';
  const style = animate ? { '--dur': `${LAMP_WARM_MS}ms`, '--delay': `${delayMs}ms` } : undefined;
  return (
    <div class={`plate lamp ${tone} ${about ? 'about' : motion}`} style={style}>
      {children}
    </div>
  );
}
