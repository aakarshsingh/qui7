/**
 * The 77-second strategic timeout as a line under the question: the stripe,
 * eaten from the right as it runs, two small tins at its end with the seconds,
 * and a play mark before it until the first Play. Down to 8 the figure changes
 * in place; for the last 7 the tins are yellow, and swap and swing. Its
 * sound, a murmur that rises with a tick for each of the last 7, is the game page's (src/game/soundscape.ts). Bad light (paused after it has run) dims the line and says so,
 * with the bad-light mark; Play lights it back up. The server
 * holds the truth (remaining and running-since); this only draws it, ticking
 * locally between views on the server's clock (`serverNow()`), so a page on
 * another device shows the same seconds even if its own clock is off.
 */
import { useEffect, useState } from 'preact/hooks';
import { serverNow } from '../client/socket';
import type { Timeout as TimeoutState } from '../shared/game/reducer';
import { STRATEGIC_TIMEOUT_S } from '../shared/vocab';
import { BadLightIcon, PlayIcon } from './icons';
import { Tins } from './Tins';

/** How often the line is redrawn while it runs; its clip-path eases between ticks. */
const TICK_MS = 100;
/** The last seconds: yellow tins, swinging. */
const LAST_S = 7;

/** Never more than was left when it last started: a page's `now` can be older than that for a moment after Play. */
export function leftMs(timeout: TimeoutState, now: number): number {
  if (timeout.status !== 'running' || timeout.runningSince === null) return timeout.remainingMs;
  return Math.max(0, timeout.remainingMs - Math.max(0, now - timeout.runningSince));
}

export function Timeout({ timeout }: { timeout: TimeoutState }) {
  const [now, setNow] = useState(() => serverNow());
  const runs = timeout.status === 'running';
  // Paused after the clock has run: the host called Bad light.
  const badLight = timeout.status === 'paused' && timeout.remainingMs < STRATEGIC_TIMEOUT_S * 1000;

  useEffect(() => {
    setNow(serverNow());
    if (!runs) return;
    const tick = setInterval(() => setNow(serverNow()), TICK_MS);
    return () => clearInterval(tick);
  }, [runs, timeout.runningSince, timeout.remainingMs]);

  const left = leftMs(timeout, now) / 1000;
  const secs = Math.ceil(left);
  const eaten = 100 * (1 - left / STRATEGIC_TIMEOUT_S);
  return (
    <div
      class={`timeout ${secs <= LAST_S ? 'last' : ''} ${badLight ? 'bad-light' : ''}`}
      role="timer"
      aria-label={badLight ? `Bad light, ${secs} seconds left` : `${secs} seconds left`}
    >
      <span class="timeout-mark">
        {runs || timeout.status === 'ended' ? null : badLight ? <BadLightIcon title="Bad light" /> : <PlayIcon title="Paused until Play" />}
      </span>
      <span class="timeout-bar">
        {badLight ? (
          <span class="timeout-label" aria-hidden="true">
            Bad light
          </span>
        ) : null}
        <span
          class="timeout-fill"
          style={{ clipPath: `inset(0 ${eaten.toFixed(2)}% 0 0)`, '--tick': runs ? `${TICK_MS}ms` : '0ms' }}
        />
      </span>
      <span class="timeout-n">
        {/* drawn anew when time is up, so the question fades away with one figure, not one dropping off another */}
        <Tins key={timeout.status === 'ended' ? 'up' : 'on'} value={secs} pegs={2} tone={secs <= LAST_S ? 'yellow' : 'claret'} animate={secs <= LAST_S} class="count" />
      </span>
    </div>
  );
}
