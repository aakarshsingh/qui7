/**
 * The game state and the pure reducer: `(state, event) → state`, with no
 * I/O, timers or randomness. Seeds and times arrive inside events.
 */
import type { QuestionSet } from '../schema';
import { canCallDrs,
  powerplayLeader,
  runsFor,
  testResult,
  type Call,
  type CallResult,
  type ResultOrSuperBall,
  type Tally,
} from '../scoring';
import { OVERS, STRATEGIC_TIMEOUT_S, TEA_AFTER, XI, type Rank } from '../vocab';
import { battingOrder, tossOrder } from './batting';
import type { GameEvent, UnitInfo } from './events';
import { seededRandom, setOrderOfPlay, type OrderOfPlay } from './order';

export type Scene =
  | 'setup'
  | 'order'
  | 'board'
  | 'conditions'
  | 'over'
  | 'tea'
  | 'final'
  | 'superBall'
  | 'closed';

/** A locked answer (or Timed out) and where it landed. */
export interface LockedCall extends Call {
  /** The team's words as the host typed them; empty when Timed out. */
  text: string;
}

export interface Timeout {
  status: 'paused' | 'running' | 'ended';
  remainingMs: number;
  /** Server time the clock last started; null unless running. */
  runningSince: number | null;
}

export interface OverState {
  n: number;
  theme: string;
  powerplay: boolean;
  /** Batting order for this over. */
  order: string[];
  timeout: Timeout;
  calls: Record<string, LockedCall>;
  /** The called rows are lamped: set by itself with the over's last lock (pivot 4). */
  lit: boolean;
  /** Rows turned so far, 0 to 11, a batch at a time. */
  revealed: number;
  wides: boolean;
  closed: boolean;
}

export interface PowerplayState {
  leader: string | null;
  settledBy: 'runs' | 'thalas' | 'toss';
  contenders: string[];
  pick: 5 | 6 | 7 | null;
  confirmed: boolean;
}

export interface SuperBallState {
  contenders: string[];
  order: string[];
  calls: Record<string, LockedCall>;
  revealed: boolean;
}

export interface GameState {
  /** Number of events applied; every command must carry it. */
  seq: number;
  scene: Scene;
  /** Bad light's covers are on the game; only Resume play gets through. */
  covers: boolean;
  /** The rules slide on show in Playing conditions, 1 to 6; null outside it (Phase 14A). */
  slide: number | null;
  /** The closed over on review, on the board, at Tea or at the result; null when none (Phase 14B). */
  review: number | null;
  /** The last event applied, so Undo can say what it will undo; null at the start. */
  last: GameEvent | null;
  setId: string | null;
  set: QuestionSet | null;
  units: UnitInfo[];
  series: { on: boolean; name: string | null };
  order: OrderOfPlay | null;
  /** Over 1's batting order, from the toss. */
  toss: string[] | null;
  overs: OverState[];
  powerplay: PowerplayState | null;
  superBall: SuperBallState | null;
  result: ResultOrSuperBall | null;
}

export const initialState = (): GameState => ({
  seq: 0,
  scene: 'setup',
  covers: false,
  slide: null,
  review: null,
  last: null,
  setId: null,
  set: null,
  units: [],
  series: { on: false, name: null },
  order: null,
  toss: null,
  overs: [],
  powerplay: null,
  superBall: null,
  result: null,
});

export const TIMEOUT_MS = STRATEGIC_TIMEOUT_S * 1000;

export const currentOver = (state: GameState): OverState | null => state.overs.at(-1) ?? null;

/** A rank as entered: 1–11 is on the XI; null or a near miss (12+) is a Wide. */
export function resultOf(rank: number | null): CallResult {
  return rank !== null && rank >= 1 && rank <= XI ? { kind: 'rank', rank: rank as Rank } : { kind: 'wide' };
}

/** Whether anyone's call in this over is a Wide (a near miss counts): only then is there a Wides step. */
export const hasWides = (over: OverState): boolean => Object.values(over.calls).some((c) => c.result.kind === 'wide');

/**
 * Whether a call's runs are on the scoreboard yet: rows as they turn, Wides at
 * the Wides step, and Timed out with the over's last step (the Wides step when
 * there is one, else the last batch).
 */
export function isShown(over: OverState, call: LockedCall): boolean {
  if (over.closed) return true;
  if (call.result.kind === 'rank') return call.result.rank <= over.revealed;
  if (call.result.kind === 'wide') return over.wides;
  return hasWides(over) ? over.wides : over.revealed >= XI;
}

/** Runs and Thalas per unit, in pick order. `shownOnly` counts only what the room has seen. */
export function tallies(state: GameState, { shownOnly = false } = {}): Tally[] {
  return state.units.map(({ name }) => {
    let runs = 0;
    let thalas = 0;
    for (const over of state.overs) {
      const call = over.calls[name];
      if (!call || (shownOnly && !isShown(over, call))) continue;
      runs += runsFor(call, { powerplay: over.powerplay });
      if (call.result.kind === 'rank' && call.result.rank === 7) thalas += 1;
    }
    return { name, runs, thalas };
  });
}

/** Every call a unit has made this Test, Super Ball aside. */
export const callsOf = (state: GameState, unit: string): LockedCall[] =>
  state.overs.flatMap((o) => (o.calls[unit] ? [o.calls[unit]] : []));

/** The teams that haven't called DRS yet, in pick order. */
export const drsInHand = (state: GameState): string[] => state.units.map((u) => u.name).filter((name) => canCallDrs(callsOf(state, name)));

const REVEALED = [3, 7, 11] as const;

function updateOver(state: GameState, change: (over: OverState) => Partial<OverState>): GameState {
  const over = currentOver(state);
  if (!over) throw new Error('no over is open');
  return { ...state, overs: [...state.overs.slice(0, -1), { ...over, ...change(over) }] };
}

/**
 * What a corrected call changes beyond its over. At Tea, who leads, until they have picked: a pick
 * already made stands. At the result, the result: the runs decide it, so a Super Ball played for a
 * level that never was no longer counts; level teams who didn't all play it are tied, since its list
 * has been seen.
 */
function resettled(state: GameState): GameState {
  const now = tallies(state);
  const pp = state.powerplay;
  if (state.scene === 'tea' && pp && pp.pick === null) {
    const lead = powerplayLeader(now);
    const thalas = (name: string | null) => now.find((t) => t.name === name)?.thalas ?? -1;
    // A toss already held still holds while the same teams are level and its winner with them.
    const holds = lead.settledBy === 'toss' && pp.settledBy === 'toss' && lead.contenders.join() === pp.contenders.join() && thalas(pp.leader) === Math.max(...lead.contenders.map(thalas));
    return holds ? state : { ...state, powerplay: { ...lead, pick: null, confirmed: false } };
  }
  if (state.scene === 'final') {
    const list = !!state.set!.superBall;
    const result = testResult(now, { superBallList: list });
    const sb = state.superBall;
    if (result.kind !== 'superBall' || !sb?.revealed) return { ...state, result };
    if (!result.contenders.every((name) => sb.calls[name])) return { ...state, result: { kind: 'tied' } };
    return { ...state, result: testResult(now, { superBallList: list, superBallRuns: superBallRuns(sb) }) };
  }
  return state;
}

/** Each contender's runs on the Super Ball. */
const superBallRuns = (sb: SuperBallState): Record<string, number> => Object.fromEntries(sb.contenders.map((u) => [u, sb.calls[u] ? runsFor(sb.calls[u]) : 0]));

function apply(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'setLoaded':
      return { ...state, setId: event.setId, set: event.set };
    case 'unitsPicked':
      return { ...state, units: event.units };
    case 'seriesSet':
      return { ...state, series: { on: event.on, name: event.on ? event.name : null } };
    case 'orderSet':
      return { ...state, scene: 'order', order: setOrderOfPlay(Object.keys(state.set!.questions), event.seed) };
    case 'tossed':
      return { ...state, scene: 'board', toss: tossOrder(state.units.map((u) => u.name), event.seed) };
    case 'conditionsShown':
      return { ...state, scene: 'conditions', slide: 1 };
    case 'slideShown':
      return { ...state, slide: event.slide };
    case 'conditionsHidden':
      return { ...state, scene: 'board', slide: null };

    case 'overOpened': {
      const n = state.overs.length + 1;
      const over: OverState = {
        n,
        theme: state.order!.overs[n - 1]!,
        powerplay: state.powerplay?.pick === n,
        order: battingOrder(state.toss!, n),
        timeout: { status: 'paused', remainingMs: TIMEOUT_MS, runningSince: null },
        calls: {},
        lit: false,
        revealed: 0,
        wides: false,
        closed: false,
      };
      return { ...state, scene: 'over', overs: [...state.overs, over] };
    }
    case 'timeoutPlayed':
      return updateOver(state, (o) => ({ timeout: { ...o.timeout, status: 'running', runningSince: event.at } }));
    case 'timeoutPaused':
      return updateOver(state, (o) => ({
        timeout: {
          status: 'paused',
          remainingMs: Math.max(0, o.timeout.remainingMs - (event.at - (o.timeout.runningSince ?? event.at))),
          runningSince: null,
        },
      }));
    case 'timeoutEnded':
      return updateOver(state, () => ({ timeout: { status: 'ended', remainingMs: 0, runningSince: null } }));

    case 'answerLocked':
    case 'lockFixed':
    case 'timedOut': {
      const call: LockedCall =
        event.type === 'timedOut'
          ? { text: '', result: { kind: 'timedOut' }, drs: false }
          : { text: event.text, result: resultOf(event.rank), drs: event.drs };
      if (state.scene === 'superBall') {
        const sb = state.superBall!;
        return { ...state, superBall: { ...sb, calls: { ...sb.calls, [event.unit]: call } } };
      }
      return updateOver(state, (o) => {
        const calls = { ...o.calls, [event.unit]: call };
        // The last unit in: the card comes in lit (pivot 4). A Fix changes nothing here.
        const allIn = event.type !== 'lockFixed' && o.order.every((unit) => calls[unit]);
        return allIn ? { calls, lit: true } : { calls };
      });
    }
    case 'litUp':
      return updateOver(state, () => ({ lit: true }));
    case 'rowsRevealed':
      return updateOver(state, () => ({ revealed: event.to }));
    case 'waveRevealed':
      return updateOver(state, () => ({ revealed: REVEALED[event.wave - 1]! }));
    case 'widesShown':
      return updateOver(state, () => ({ wides: true }));
    case 'overClosed': {
      const closed = updateOver(state, () => ({ closed: true }));
      const n = currentOver(closed)!.n;
      if (n === TEA_AFTER) {
        return { ...closed, scene: 'tea', powerplay: { ...powerplayLeader(tallies(closed)), pick: null, confirmed: false } };
      }
      if (n === OVERS) {
        return { ...closed, scene: 'final', result: testResult(tallies(closed), { superBallList: !!closed.set!.superBall }) };
      }
      return { ...closed, scene: 'board' };
    }

    case 'teaTossed': {
      const pp = state.powerplay!;
      const level = tallies(state).filter((t) => pp.contenders.includes(t.name));
      const most = Math.max(...level.map((t) => t.thalas));
      const between = level.filter((t) => t.thalas === most).map((t) => t.name);
      const leader = between[Math.floor(seededRandom(event.seed)() * between.length)]!;
      return { ...state, powerplay: { ...pp, leader } };
    }
    case 'powerplayPicked':
      return { ...state, powerplay: { ...state.powerplay!, pick: event.over } };
    case 'powerplayConfirmed':
      return { ...state, scene: 'board', powerplay: { ...state.powerplay!, confirmed: true } };

    case 'superBallStarted': {
      const contenders = state.result?.kind === 'superBall' ? state.result.contenders : [];
      const order = state.toss!.filter((name) => contenders.includes(name));
      return { ...state, scene: 'superBall', superBall: { contenders, order, calls: {}, revealed: false } };
    }
    case 'superBallRevealed': {
      const sb = { ...state.superBall!, revealed: true };
      const result = testResult(tallies(state), { superBallList: true, superBallRuns: superBallRuns(sb) });
      return { ...state, scene: 'final', superBall: sb, result };
    }
    case 'playClosed':
      return { ...state, scene: 'closed' };

    case 'reviewShown':
      return { ...state, review: event.over };
    case 'reviewClosed':
      return { ...state, review: null };
    case 'callCorrected': {
      const overs = state.overs.map((o) => {
        if (o.n !== event.over) return o;
        const fixed = { ...o, calls: { ...o.calls, [event.unit]: { text: event.text, result: resultOf(event.rank), drs: event.drs } } };
        // The card shows its Wides line when there is a Wide, as it would have on the night.
        return { ...fixed, wides: hasWides(fixed) };
      });
      return resettled({ ...state, overs });
    }

    case 'badLightCalled':
    case 'rainStarted':
      return { ...state, covers: true };
    case 'playResumed':
    case 'rainEnded':
      return { ...state, covers: false };
  }
}

export function reduce(state: GameState, event: GameEvent): GameState {
  const next = apply(state, event);
  const seq = state.seq + 1;
  return { ...next, seq, last: event };
}

export const replay = (events: readonly GameEvent[]): GameState => events.reduce(reduce, initialState());
