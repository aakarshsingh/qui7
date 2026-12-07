/**
 * A scorecard row's lamp. Off is a dark plate; on is bulb white, warming up
 * like a lamp; a hit turns gold. Lamps never say whose answer they hold.
 */
import type { ComponentChildren } from 'preact';
import { LAMP_WARM_MS } from '../shared/motion';

export type LampState = 'off' | 'on' | 'hit';

export function Lamp({
  state,
  animate = false,
  delayMs = 0,
  children,
}: {
  state: LampState;
  /** Warm up (on) or turn gold (hit) when this state arrives live. */
  animate?: boolean;
  delayMs?: number;
  children?: ComponentChildren;
}) {
  const tone = state === 'on' ? 'lit' : state === 'hit' ? 'hit' : 'plain';
  const motion = animate ? (state === 'on' ? 'warm' : state === 'hit' ? 'to-gold' : '') : '';
  const style = animate ? { '--dur': `${LAMP_WARM_MS}ms`, '--delay': `${delayMs}ms` } : undefined;
  return (
    <div class={`plate lamp ${tone} ${motion}`} style={style}>
      {children}
    </div>
  );
}
