/**
 * The strategic timeout on the server: it waits paused at 77, runs from a
 * stored start time, and ends itself at 0. The state holds the truth
 * (remaining and running-since), so a reload picks up where it was.
 */
import { currentOver, type GameState, type Timeout } from '../shared/game/reducer';

/** Milliseconds left on the clock at `now`. */
export function remainingMs(timeout: Timeout, now: number): number {
  if (timeout.status !== 'running' || timeout.runningSince === null) return timeout.remainingMs;
  return Math.max(0, timeout.remainingMs - (now - timeout.runningSince));
}

export class TimeoutClock {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly now: () => number,
    private readonly onZero: () => void,
  ) {}

  /** Call after every state change: schedules the end of a running timeout, or clears it. */
  sync(state: GameState): void {
    this.stop();
    const over = state.scene === 'over' ? currentOver(state) : null;
    if (!over || over.timeout.status !== 'running') return;
    const left = remainingMs(over.timeout, this.now());
    if (left <= 0) {
      this.onZero();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onZero();
    }, left);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
