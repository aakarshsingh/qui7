/**
 * Runs maths, pure: no I/O, timers or randomness.
 *
 * Ranks 1–7 score 1/2/3/5/6/8/10, the tail (8–11) costs 5/5/3/3, a Wide or
 * Timed out costs 2. The Powerplay over doubles everything. DRS turns any
 * negative on its answer into 0, and is spent once called. A rank-7 hit is a
 * Thala, which breaks ties.
 */
import type { Outcome, TestResult } from './schema';
import {
  POWERPLAY_FACTOR,
  RUNS_TAIL,
  RUNS_TOP,
  THALA_RANK,
  TOP_ORDER,
  WIDE_RUNS,
  type Rank,
} from './vocab';

/** Where a locked answer landed. */
export type CallResult = { kind: 'rank'; rank: Rank } | { kind: 'wide' } | { kind: 'timedOut' };

/** One unit's turn in an over: where it landed, and whether DRS was called with it. */
export interface Call {
  result: CallResult;
  drs: boolean;
}

/** Runs for one call. Timed out has no answer, so DRS can't apply to it. */
export function runsFor(call: Call, { powerplay = false } = {}): number {
  const { result } = call;
  let runs: number;
  if (result.kind === 'rank') {
    runs = result.rank <= TOP_ORDER ? RUNS_TOP[result.rank - 1]! : RUNS_TAIL[result.rank - TOP_ORDER - 1]!;
  } else {
    runs = WIDE_RUNS;
  }
  if (call.drs && result.kind !== 'timedOut' && runs < 0) runs = 0;
  // `|| 0` keeps a DRS-saved Powerplay answer at 0 rather than -0.
  return powerplay ? runs * POWERPLAY_FACTOR || 0 : runs;
}

export const isThala = (call: Call): boolean =>
  call.result.kind === 'rank' && call.result.rank === THALA_RANK;

/** A unit may call DRS only if none of its earlier calls this Test used it. */
export const canCallDrs = (earlier: readonly Call[]): boolean => !earlier.some((c) => c.drs);

/** A unit's runs and Thalas so far. */
export interface Tally {
  name: string;
  runs: number;
  thalas: number;
}

/** Adds up a unit's calls across the Test. */
export function tally(calls: readonly { call: Call; powerplay?: boolean }[]): Omit<Tally, 'name'> {
  let runs = 0;
  let thalas = 0;
  for (const { call, powerplay = false } of calls) {
    runs += runsFor(call, { powerplay });
    if (isThala(call)) thalas += 1;
  }
  return { runs, thalas };
}

/**
 * Sorts by `keys` (all descending) and gives standard competition positions:
 * rows level on every key share a position (1, 2, 2, 4). Level rows keep
 * their input order.
 */
function ranked<T>(rows: readonly T[], keys: ((row: T) => number)[]): (T & { position: number })[] {
  const compare = (a: T, b: T) => {
    for (const key of keys) {
      const d = key(b) - key(a);
      if (d !== 0) return d;
    }
    return 0;
  };
  const sorted = [...rows].sort(compare);
  return sorted.map((row, i) => {
    let first = i;
    while (first > 0 && compare(sorted[first - 1]!, row) === 0) first -= 1;
    return { ...row, position: first + 1 };
  });
}

/**
 * The scoreboard: runs, then Thalas. A Super Ball winner (level with others
 * on both) goes first, alone on 1; the rest follow from 2.
 */
export function standings<T extends Tally>(tallies: readonly T[], superBallWinner?: string): (T & { position: number })[] {
  const byRuns = (rows: readonly T[]) => ranked(rows, [(t) => t.runs, (t) => t.thalas]);
  const winner = superBallWinner === undefined ? undefined : tallies.find((t) => t.name === superBallWinner);
  if (!winner) return byRuns(tallies);
  const rest = byRuns(tallies.filter((t) => t !== winner)).map((row) => ({ ...row, position: row.position + 1 }));
  return [{ ...winner, position: 1 }, ...rest];
}

/** The units level at the top on every key, in input order. */
function top<T>(rows: readonly T[], key: (row: T) => number): T[] {
  const best = Math.max(...rows.map(key));
  return rows.filter((r) => key(r) === best);
}

export interface PowerplayLead {
  /** Who picks the Powerplay over; null until a toss settles it. */
  leader: string | null;
  settledBy: 'runs' | 'thalas' | 'toss';
  /** Units level at the top on runs. */
  contenders: string[];
}

/**
 * The leaders at Tea pick the Powerplay: most runs, then most Thalas, then a
 * toss. Pass the toss winner once the toss is done.
 */
export function powerplayLeader(tallies: readonly Tally[], tossWinner?: string): PowerplayLead {
  if (tallies.length === 0) throw new Error('powerplayLeader needs at least one unit');
  const onRuns = top(tallies, (t) => t.runs);
  const contenders = onRuns.map((t) => t.name);
  if (onRuns.length === 1) return { leader: onRuns[0]!.name, settledBy: 'runs', contenders };
  const onThalas = top(onRuns, (t) => t.thalas);
  if (onThalas.length === 1) return { leader: onThalas[0]!.name, settledBy: 'thalas', contenders };
  if (tossWinner !== undefined && !onThalas.some((t) => t.name === tossWinner)) {
    throw new Error('the toss winner must be one of the units level at the top');
  }
  return { leader: tossWinner ?? null, settledBy: 'toss', contenders };
}

/** A finished Test's outcome, or a call for the Super Ball between the contenders. */
export type ResultOrSuperBall = Outcome | { kind: 'superBall'; contenders: string[] };

/**
 * Most runs wins ("TEAM win by N runs"). Level on runs → most Thalas →
 * the Super Ball (if the set has a backup list) → a Tied Test.
 */
export function testResult(
  tallies: readonly Tally[],
  { superBallList = false, superBallRuns }: { superBallList?: boolean; superBallRuns?: Record<string, number> } = {},
): ResultOrSuperBall {
  if (tallies.length === 0) throw new Error('testResult needs at least one unit');
  const [first, second] = standings(tallies);
  const onRuns = top(tallies, (t) => t.runs);
  if (onRuns.length === 1) {
    return { kind: 'win', winner: first!.name, margin: second ? first!.runs - second.runs : 0, by: 'runs' };
  }
  const onThalas = top(onRuns, (t) => t.thalas);
  if (onThalas.length === 1) return { kind: 'win', winner: onThalas[0]!.name, margin: 0, by: 'thalas' };
  const contenders = onThalas.map((t) => t.name);
  if (!superBallList) return { kind: 'tied' };
  if (superBallRuns === undefined) return { kind: 'superBall', contenders };
  const onSuperBall = top(contenders, (name) => {
    const runs = superBallRuns[name];
    if (runs === undefined) throw new Error('every contender needs a Super Ball score');
    return runs;
  });
  return onSuperBall.length === 1
    ? { kind: 'win', winner: onSuperBall[0]!, margin: 0, by: 'superBall' }
    : { kind: 'tied' };
}

export interface SeriesRow {
  player: string;
  /** The unit names the player played under, shown lightly beside them. */
  teams: string[];
  tests: number;
  runs: number;
  won: number;
  position: number;
}

/**
 * The series table by player: each player is credited with their unit's runs
 * for every Test they played; ranked by runs, then Tests won.
 */
export function seriesTable(tests: readonly TestResult[]): SeriesRow[] {
  const rows = new Map<string, Omit<SeriesRow, 'position'>>();
  for (const t of tests) {
    const winner = t.outcome.kind === 'win' ? t.outcome.winner : null;
    for (const unit of t.units) {
      for (const player of unit.players) {
        const row = rows.get(player) ?? { player, teams: [], tests: 0, runs: 0, won: 0 };
        if (!row.teams.includes(unit.name)) row.teams.push(unit.name);
        row.tests += 1;
        row.runs += unit.runs;
        if (unit.name === winner) row.won += 1;
        rows.set(player, row);
      }
    }
  }
  return ranked([...rows.values()], [(r) => r.runs, (r) => r.won]);
}
