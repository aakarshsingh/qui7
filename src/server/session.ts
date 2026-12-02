/**
 * The one live Test. Takes commands from admin, checks them (stale seq,
 * double press, busy window, game rules), turns each into one event,
 * appends it to the log, and tells listeners the state changed. Undo drops
 * the last event and replays. Seeds and times are supplied here, so the
 * engine stays pure.
 */
import { decide, type Command, type Env } from '../shared/game/commands';
import type { GameEvent } from '../shared/game/events';
import { currentOver, reduce, replay, type GameState } from '../shared/game/reducer';
import { stageOf } from '../shared/game/scenes';
import {
  CARD_BUSY_MS,
  FLIP_MS,
  LAMP_WARM_MS,
  ROLL_MAX_MS,
  waveBusyMs,
} from '../shared/motion';
import { TimeoutClock } from './clock';
import { EventLog } from './log';
import type { SetLibrary } from './sets';

export type Role = 'admin' | 'game';
export type Outcome = { ok: true } | { ok: false; reason: string };

export interface SessionOptions {
  logPath: string;
  sets: SetLibrary;
  now?: () => number;
  /** Source of seeds for the order of play and tosses. */
  random?: () => number;
}

/** Commands that must work even mid-roll. */
const ALWAYS = new Set(['rainStart', 'rainEnd']);

/** How long the room is watching something move after this event; presses wait it out. */
export function busyMs(before: GameState, after: GameState, event: GameEvent): number {
  switch (event.type) {
    case 'litUp':
      return LAMP_WARM_MS;
    case 'waveRevealed':
      return waveBusyMs(event.wave);
    case 'widesShown':
    case 'superBallRevealed':
      return ROLL_MAX_MS;
    case 'powerplayConfirmed':
      return FLIP_MS;
    case 'answerLocked':
    case 'timedOut':
      // The last lock of an over: the beat, then the card morphs in.
      return stageOf(before) === 'answers' && stageOf(after) === 'card' ? CARD_BUSY_MS : 0;
    default:
      return 0;
  }
}

export class Session {
  state: GameState;
  private busyUntil = 0;
  private readonly log: EventLog;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly clock: TimeoutClock;
  private readonly listeners = new Set<(state: GameState) => void>();

  constructor(private readonly options: SessionOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.log = new EventLog(options.logPath);
    this.state = replay(this.log.events);
    this.clock = new TimeoutClock(this.now, () => this.endTimeout());
    this.clock.sync(this.state);
  }

  onChange(listener: (state: GameState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A command from a page. Only admin may send them. */
  command(raw: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin sends commands' };
    if (!isCommandShape(raw)) return { ok: false, reason: 'bad message' };
    let command = raw as Command;
    if (command.seq !== this.state.seq) return { ok: false, reason: 'stale press' };
    if (this.now() < this.busyUntil && !ALWAYS.has(command.type)) return { ok: false, reason: 'busy' };
    if (command.type === 'loadSet') {
      // The server reads the set from disk; a page never supplies one.
      const set = typeof command.setId === 'string' ? this.options.sets.load(command.setId) : null;
      if (!set) return { ok: false, reason: 'no such question set' };
      command = { ...command, set };
    }
    const decision = decide(this.state, command, this.env());
    if (!decision.ok) return decision;
    this.apply(decision.event);
    return { ok: true };
  }

  /** Drops the last event, if the press is current and nothing is mid-roll. */
  undo(seq: unknown): Outcome {
    if (seq !== this.state.seq) return { ok: false, reason: 'stale press' };
    if (this.now() < this.busyUntil) return { ok: false, reason: 'busy' };
    if (!this.log.dropLast()) return { ok: false, reason: 'nothing to undo' };
    this.state = replay(this.log.events);
    this.busyUntil = 0;
    this.changed();
    return { ok: true };
  }

  close(): void {
    this.clock.stop();
    this.listeners.clear();
  }

  private env(): Env {
    return { seed: Math.floor(this.random() * 2 ** 32), at: this.now() };
  }

  private apply(event: GameEvent): void {
    const before = this.state;
    const at = this.now();
    this.log.append({ at, event });
    this.state = reduce(before, event);
    this.busyUntil = Math.max(this.busyUntil, at + busyMs(before, this.state, event));
    this.changed();
  }

  /** The clock hit 0: end the timeout as if the host had pressed it. */
  private endTimeout(): void {
    const over = currentOver(this.state);
    if (this.state.scene !== 'over' || over?.timeout.status !== 'running') return;
    const decision = decide(this.state, { type: 'timeoutEnd', seq: this.state.seq }, this.env());
    if (decision.ok) this.apply(decision.event);
  }

  private changed(): void {
    this.clock.sync(this.state);
    for (const listener of this.listeners) listener(this.state);
  }
}

function isCommandShape(raw: unknown): raw is { type: string; seq: number } {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    typeof (raw as { type?: unknown }).type === 'string' &&
    typeof (raw as { seq?: unknown }).seq === 'number'
  );
}
