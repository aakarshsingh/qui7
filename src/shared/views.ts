/**
 * What each page is sent. Admin gets everything. The game, which is
 * screen-shared, gets only what the room may see: no answer key, no rank
 * of a locked answer before its row flips, no aliases or near misses, no
 * themes behind overs 5–7 until the Powerplay is confirmed (only the
 * unordered still-to-play list), no player names.
 */
import { stillToPlay } from './game/order';
import type { LockedCall, OverState, GameState, SuperBallState } from './game/reducer';
import { currentOver, tallies } from './game/reducer';
import { allowedCommands, nextAction, stageOf, unitIn } from './game/scenes';
import type { ListEntry, Question } from './schema';
import { runsFor, standings } from './scoring';
import { POWERPLAY_FACTOR, RUNS_TAIL, RUNS_TOP, TEA_AFTER, XI } from './vocab';

// ---------------------------------------------------------------- admin

export function adminView(state: GameState) {
  return {
    ...state,
    overStage: stageOf(state),
    next: nextAction(state),
    allowed: allowedCommands(state),
    /** The true scoreboard, including rows not yet revealed. */
    standings: standings(tallies(state)),
    /** What the room sees right now. */
    shownStandings: standings(tallies(state, { shownOnly: true })),
  };
}

export type AdminView = ReturnType<typeof adminView>;

// ---------------------------------------------------------------- game

export interface CallView {
  text: string;
  drs: boolean;
  timedOut: boolean;
}

export interface Hit {
  unit: string;
  runs: number;
  drs: boolean;
}

/** One row of the XI. `answer`, `figure`, `unit` and `hits` exist only once the row is revealed. */
export interface RowView {
  rank: number;
  /** Runs on offer for this row (×2 in the Powerplay). */
  runs: number;
  lit: boolean;
  revealed: boolean;
  answer?: string;
  figure?: number | string;
  unit?: string;
  hits?: Hit[];
}

export interface WideView {
  unit: string;
  text: string;
  timedOut: boolean;
  runs: number;
}

const ladder = (rank: number) => (rank <= RUNS_TOP.length ? RUNS_TOP[rank - 1]! : RUNS_TAIL[rank - RUNS_TOP.length - 1]!);

const callView = (call: LockedCall): CallView => ({
  text: call.text,
  drs: call.drs,
  timedOut: call.result.kind === 'timedOut',
});

const callViews = (calls: Record<string, LockedCall>) =>
  Object.fromEntries(Object.entries(calls).map(([unit, call]) => [unit, callView(call)]));

function rows(
  ranks: readonly ListEntry[],
  calls: Record<string, LockedCall>,
  { lit, revealed, powerplay }: { lit: boolean; revealed: number; powerplay: boolean },
): RowView[] {
  const factor = powerplay ? POWERPLAY_FACTOR : 1;
  return ranks.slice(0, XI).map((entry) => {
    const here = Object.entries(calls).filter(([, c]) => c.result.kind === 'rank' && c.result.rank === entry.rank);
    const row: RowView = {
      rank: entry.rank,
      runs: ladder(entry.rank) * factor,
      lit: lit && here.length > 0,
      revealed: entry.rank <= revealed,
    };
    if (row.revealed) {
      row.answer = entry.answer;
      row.figure = entry.figure;
      row.unit = entry.unit;
      row.hits = here.map(([unit, c]) => ({ unit, runs: runsFor(c, { powerplay }), drs: c.drs }));
    }
    return row;
  });
}

const questionView = (q: Pick<Question, 'text' | 'smallPrint' | 'measure' | 'source' | 'asOf'>) => ({
  text: q.text,
  smallPrint: q.smallPrint,
  measure: q.measure,
  source: q.source,
  asOf: q.asOf,
});

function overView(state: GameState, over: OverState) {
  const q = state.set!.questions[over.theme]!;
  const wides: WideView[] = over.wides
    ? Object.entries(over.calls)
        .filter(([, c]) => c.result.kind !== 'rank')
        .map(([unit, c]) => ({ unit, text: c.text, timedOut: c.result.kind === 'timedOut', runs: runsFor(c, over) }))
    : [];
  return {
    n: over.n,
    theme: over.theme,
    powerplay: over.powerplay,
    question: questionView(q),
    order: over.order,
    unitIn: unitIn(over.order, over.calls),
    timeout: over.timeout,
    calls: callViews(over.calls),
    lit: over.lit,
    revealed: over.revealed,
    wides,
    widesShown: over.wides,
    rows: rows(q.ranks, over.calls, { lit: over.lit, revealed: over.revealed, powerplay: over.powerplay }),
  };
}

function superBallView(state: GameState, sb: SuperBallState) {
  const list = state.set!.superBall!;
  return {
    theme: list.theme,
    question: questionView(list),
    order: sb.order,
    unitIn: unitIn(sb.order, sb.calls),
    calls: callViews(sb.calls),
    revealed: sb.revealed,
    rows: rows(list.ranks, sb.calls, { lit: sb.revealed, revealed: sb.revealed ? XI : 0, powerplay: false }),
  };
}

export function gameView(state: GameState) {
  const confirmed = state.powerplay?.confirmed === true;
  const over = state.scene === 'over' ? currentOver(state) : null;
  const pp = state.powerplay;
  return {
    seq: state.seq,
    scene: state.scene,
    rain: state.rain,
    units: state.units.map(({ name, kind }) => ({ name, kind })),
    series: state.series,
    order: state.order
      ? {
          overs: state.order.overs.map((theme, i) => (i >= TEA_AFTER && !confirmed ? null : theme)),
          played: state.overs.filter((o) => o.closed).length,
          current: over ? over.n : null,
        }
      : null,
    /** The locked themes, shuffled so none lines up with its over; gone once the Powerplay is confirmed. */
    stillToPlay: state.order && !confirmed ? stillToPlay(state.order.overs.slice(TEA_AFTER), state.stillSeed) : null,
    toss: state.toss,
    standings: standings(tallies(state, { shownOnly: true })),
    overStage: stageOf(state),
    over: over ? overView(state, over) : null,
    powerplay: pp
      ? { leader: pp.leader, settledBy: pp.settledBy, contenders: pp.contenders, pick: pp.pick, confirmed: pp.confirmed }
      : null,
    superBall: state.superBall ? superBallView(state, state.superBall) : null,
    result: state.scene === 'final' || state.scene === 'closed' ? state.result : null,
  };
}

export type GameView = ReturnType<typeof gameView>;
