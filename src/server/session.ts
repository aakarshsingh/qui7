/**
 * The one live Test. Takes commands from admin, checks them (stale seq,
 * double press, busy window, game rules), turns each into one event,
 * appends it to the log, and tells listeners the state changed. Undo drops
 * the last event and replays. Seeds and times are supplied here, so the
 * engine stays pure.
 *
 * With a store, it also takes roster edits (outside the event log, so Undo
 * never touches them), writes the Test to history at close of play (and takes
 * it back if close of play is undone), and works out the series table.
 */
import { decide, type Command, type Env } from '../shared/game/commands';
import type { GameEvent } from '../shared/game/events';
import { currentOver, reduce, replay, tallies, type GameState } from '../shared/game/reducer';
import { stageOf } from '../shared/game/scenes';
import {
  CARD_BUSY_MS,
  FLIP_MS,
  LAMP_WARM_MS,
  ROLL_MAX_MS,
  waveBusyMs,
} from '../shared/motion';
import type { SeriesRow } from '../shared/scoring';
import type { StoreView } from '../shared/views';
import { TimeoutClock } from './clock';
import { EventLog } from './log';
import type { SetLibrary } from './sets';
import type { HistoryTest, Store } from './store';

export type Role = 'admin' | 'game';
export type Outcome = { ok: true } | { ok: false; reason: string };

export interface SessionOptions {
  logPath: string;
  sets: SetLibrary;
  now?: () => number;
  /** Source of seeds for the order of play and tosses. */
  random?: () => number;
  /** The roster and history; without one, roster edits are refused and no history is kept. */
  store?: Store;
}

/** `storeOnly`: only the roster or history changed, so only admin needs telling. */
export type Listener = (state: GameState, change: { storeOnly: boolean }) => void;

/** YYYY-MM-DD in the laptop's own time zone. */
const localDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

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
  private readonly listeners = new Set<Listener>();

  constructor(private readonly options: SessionOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.log = new EventLog(options.logPath);
    this.state = replay(this.log.events);
    this.clock = new TimeoutClock(this.now, () => this.endTimeout());
    this.clock.sync(this.state);
  }

  onChange(listener: Listener): () => void {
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
    const wasClosed = this.state.scene === 'closed';
    const id = this.testId();
    if (!this.log.dropLast()) return { ok: false, reason: 'nothing to undo' };
    this.state = replay(this.log.events);
    this.busyUntil = 0;
    if (wasClosed && this.state.scene !== 'closed' && id) this.options.store?.dropTest(id);
    this.changed();
    return { ok: true };
  }

  /** A roster edit from admin. */
  roster(edit: unknown, role: Role): Outcome {
    if (role !== 'admin') return { ok: false, reason: 'only admin sends commands' };
    const store = this.options.store;
    if (!store) return { ok: false, reason: 'no roster on this server' };
    const outcome = store.edit(edit);
    if (outcome.ok) this.changed(true);
    return outcome;
  }

  /** The roster, question sets (listed only while setting up) and past Tests, for admin; null without a store. */
  storeView(): StoreView | null {
    const store = this.options.store;
    if (!store) return null;
    return store.view(this.state.scene === 'setup' ? this.options.sets.list() : []);
  }

  /** The series table for the final, counting this Test; null unless it's on and the Test is over. */
  seriesRows(): SeriesRow[] | null {
    const { series, scene } = this.state;
    const store = this.options.store;
    if (!store || !series.on || !series.name || (scene !== 'final' && scene !== 'closed')) return null;
    const current = this.testRecord(this.log.entries.at(-1)?.at ?? this.now());
    return store.seriesRows(series.name, current ?? undefined);
  }

  /** One Test's history id: when its log began. */
  private testId(): string | null {
    const first = this.log.entries[0];
    return first ? `t-${first.at}` : null;
  }

  /** This Test as history keeps it; null before it has a set and units. */
  private testRecord(at: number): HistoryTest | null {
    const { set, setId, units, result, series } = this.state;
    const id = this.testId();
    if (!set || !setId || units.length === 0 || !id) return null;
    const store = this.options.store;
    const byName = new Map(tallies(this.state).map((t) => [t.name, t]));
    return {
      id,
      test: set.test,
      set: setId,
      date: localDate(at),
      series: series.on ? series.name : null,
      units: units.map((u) => ({
        entry: u.entry,
        name: u.name,
        // Names are copied, so past results outlive the roster.
        players: u.players.map((p) => store?.playerName(p) ?? p),
        runs: byName.get(u.name)?.runs ?? 0,
        thalas: byName.get(u.name)?.thalas ?? 0,
      })),
      // Before the Super Ball is played there is no winner yet.
      outcome: result && result.kind !== 'superBall' ? result : { kind: 'tied' },
    };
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
    if (event.type === 'playClosed') {
      const record = this.testRecord(at);
      if (record) this.options.store?.recordTest(record);
    }
    this.changed();
  }

  /** The clock hit 0: end the timeout as if the host had pressed it. */
  private endTimeout(): void {
    const over = currentOver(this.state);
    if (this.state.scene !== 'over' || over?.timeout.status !== 'running') return;
    const decision = decide(this.state, { type: 'timeoutEnd', seq: this.state.seq }, this.env());
    if (decision.ok) this.apply(decision.event);
  }

  private changed(storeOnly = false): void {
    if (!storeOnly) this.clock.sync(this.state);
    for (const listener of this.listeners) listener(this.state, { storeOnly });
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
