/**
 * What each page is sent. Admin gets everything. The game, which is
 * screen-shared, gets only what the room may see: no answer key, no rank
 * of a locked answer before its row flips, no aliases or near misses, no
 * themes behind overs 5–7 until the Powerplay is confirmed (only the
 * unordered still-to-play list), and no player names except in the series
 * table on the final when the Test counts towards a series.
 */
import { stillToPlay } from './game/order';
import type { LockedCall, OverState, GameState, SuperBallState } from './game/reducer';
import { currentOver, drsInHand, hasWides, tallies } from './game/reducer';
import { allowedCommands, nextAction, stageOf, undoLabel, unitIn } from './game/scenes';
import { answerSheet, type PastTest } from './past';
import type { ListEntry, Question, Roster } from './schema';
import { runsFor, standings, type SeriesRow } from './scoring';
import { POWERPLAY_FACTOR, RUNS_TAIL, RUNS_TOP, TEA_AFTER, VOLUME_DEFAULT, XI } from './vocab';

// ---------------------------------------------------------------- the store, for admin

/** A question set on disk, as admin lists it: its id and one line, never answers. */
export interface SetSummary {
  id: string;
  ok: boolean;
  notes: string[];
  test?: number;
  /** An uploaded set (data/tests/), which admin may delete; never a sample. */
  removable?: boolean;
  sample?: boolean;
  /** A family plays twice in it, and the host allowed that. */
  repeatAllowed?: boolean;
}

/** One Test already played: which set, when, and the players' names. */
export interface Played {
  set: string;
  date: string;
  players: string[];
}

/** What admin is told about the roster, the question sets and past Tests. */
export interface StoreView {
  roster: Roster;
  sets: SetSummary[];
  played: Played[];
  /** Series already used, for the series name box. */
  seriesNames: string[];
  /** Every Test played, the newest first; listed only while setting up and at Close of play. */
  past: PastTest[];
}

const fold = (name: string) => name.trim().toLowerCase();

/** The players who already played this question set, each with the date they played it. */
export function alreadyPlayed(played: readonly Played[], setId: string, players: readonly string[]) {
  const out: { player: string; date: string }[] = [];
  for (const player of players) {
    const before = played.find((p) => p.set === setId && p.players.some((name) => fold(name) === fold(player)));
    if (before) out.push({ player, date: before.date });
  }
  return out;
}

/** Who won the Super Ball, once it has decided the Test; they lead the table. */
function superBallWinner(state: GameState): string | undefined {
  const r = state.result;
  return r?.kind === 'win' && r.by === 'superBall' ? r.winner : undefined;
}

// ---------------------------------------------------------------- admin

/** Everything, plus the store when the server has one. */
/**
 * `held`: the press the server is holding through a roll, in the host's words (pivot 4).
 * `turnSince`: server time the unit in began its turn, for admin's time at the crease; never on the game.
 */
/**
 * The game window's sound as admin shows it (T13): `none` with no game window connected. `soundWanted`: admin's own switch (T24).
 * `undoable`: false when the last event was carried over from the Test before, so Undo names nothing (T25).
 */
export type GameSound = 'none' | 'off' | 'on' | 'blocked';

/** A card admin puts up on the game while an over is being answered: never by itself, one at a time. */
export type Popup = { kind: 'letters' } | { kind: 'ladder' } | { kind: 'alphabet' } | { kind: 'note'; text: string };

/** A connected game window: its number and when it first opened; `show`: the one that plays the sound, and whose sound is `gameSound`. */
export interface GameWindowView {
  n: number;
  since: number;
  show: boolean;
}

/** A guest host (src/server/guest.ts). `can`: this server may hand over, being keyed; `until`: when the guest hosting now ends, and `name` who it is;
 * `here`: he has admin open now; `link`: changes with every link made, so a page knows when the one it holds is dead; `you`: this admin is his. */
export interface GuestView {
  can: boolean;
  until: number | null;
  name: string | null;
  here: boolean;
  link: string | null;
  you: boolean;
}

export function adminView(
  state: GameState,
  store: StoreView | null = null,
  held: string | null = null,
  turnSince: number | null = null,
  gameSound: GameSound = 'none',
  soundWanted = true,
  undoable = true,
  volume: number = VOLUME_DEFAULT,
  gameWindows: readonly GameWindowView[] = [],
  popup: Popup | null = null,
  sheet = false,
  guest: GuestView = { can: false, until: null, name: null, here: false, link: null, you: false },
) {
  return {
    ...state,
    guest,
    held,
    turnSince,
    gameSound,
    soundWanted,
    volume,
    gameWindows,
    /** The pop-up on the game now. */
    popup,
    /** The answer sheet is up on the game. */
    sheet,
    // The last event stays on the server (it can be a whole question set); Undo gets its name instead.
    last: null,
    store,
    undoLabel: undoable ? undoLabel(state) : null,
    overStage: stageOf(state),
    next: nextAction(state),
    allowed: allowedCommands(state),
    /** The true scoreboard, including rows not yet revealed. */
    standings: standings(tallies(state), superBallWinner(state)),
    /** What the room sees right now. */
    shownStandings: standings(tallies(state, { shownOnly: true }), superBallWinner(state)),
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
  /** When DRS turned a negative into 0: what it would have cost (F4). */
  cost?: number;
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
  runs: number;
  /** When DRS turned a negative into 0: what it would have cost, shown struck through (F4). */
  cost?: number;
}

/** A Timed out call: on its team's plate only, never the Wides line (F16); its runs land with the over's last step. */
export interface TimedOutView {
  unit: string;
  runs: number;
}

/** What a DRS call would have cost without DRS, when DRS saved it; else undefined. */
function saved(call: LockedCall, powerplay: boolean): number | undefined {
  if (!call.drs) return undefined;
  const raw = runsFor({ ...call, drs: false }, { powerplay });
  return raw < 0 ? raw : undefined;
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
      row.hits = here.map(([unit, c]) => {
        const cost = saved(c, powerplay);
        return { unit, runs: runsFor(c, { powerplay }), drs: c.drs, ...(cost === undefined ? {} : { cost }) };
      });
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
        .filter(([, c]) => c.result.kind === 'wide')
        .map(([unit, c]) => {
          const cost = saved(c, over.powerplay);
          return { unit, text: c.text, runs: runsFor(c, over), ...(cost === undefined ? {} : { cost }) };
        })
    : [];
  const timedOut: TimedOutView[] = Object.entries(over.calls)
    .filter(([, c]) => c.result.kind === 'timedOut')
    .map(([unit, c]) => ({ unit, runs: runsFor(c, over) }));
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
    /** The over has Wides: the Wides line lamps with the rows, and there will be a Wides step (F9). */
    widesLit: over.lit && hasWides(over),
    timedOut,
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
    // Once revealed, why the winner won (T18): each contender's runs on the ball, and the Wides with their words.
    runs: sb.revealed ? Object.fromEntries(Object.entries(sb.calls).map(([unit, c]) => [unit, runsFor(c)])) : {},
    wides: sb.revealed
      ? Object.entries(sb.calls)
          .filter(([, c]) => c.result.kind === 'wide')
          .map(([unit, c]): WideView => ({ unit, text: c.text, runs: runsFor(c) }))
      : [],
  };
}

/** A closed over's card for review (Phase 14B): all it revealed, with every team's total as it stood after it. */
function reviewView(state: GameState, n: number) {
  const after = { ...state, overs: state.overs.slice(0, n) };
  return { over: overView(state, state.overs[n - 1]!), standings: standings(tallies(after)) };
}

/**
 * The series table by player, given only on the final and close of play while
 * the Test counts towards a series: the one place player names reach the game.
 */
export function gameView(state: GameState, seriesRows: readonly SeriesRow[] | null = null, sound = true, volume: number = VOLUME_DEFAULT, popup: Popup | null = null, sheet = false) {
  const confirmed = state.powerplay?.confirmed === true;
  const atEnd = state.scene === 'final' || state.scene === 'closed';
  const over = state.scene === 'over' ? currentOver(state) : null;
  const pp = state.powerplay;
  return {
    seq: state.seq,
    scene: state.scene,
    /** This window plays the sounds: admin's switch is on (T24) and it is the show window. */
    sound,
    /** 0 to 100, from admin. */
    volume,
    /** The pop-up admin has put up. */
    popup,
    /** The answer sheet, when admin has it up: closed overs only, all of it already seen by the room. */
    sheet: sheet ? answerSheet(state) : null,
    /** The teams with their DRS still in hand (first-game feedback 6). */
    drsInHand: drsInHand(state),
    /** Bad light's covers are on. (Rain stops play, a lost connection, is the page's own business.) */
    covers: state.covers,
    /** The rules slide on show in Playing conditions (Phase 14A); null elsewhere. */
    slide: state.scene === 'conditions' ? state.slide : null,
    units: state.units.map(({ name, kind }) => ({ name, kind })),
    series: { ...state.series, table: state.series.on && atEnd ? [...(seriesRows ?? [])] : null },
    order: state.order
      ? {
          overs: state.order.overs.map((theme, i) => (i >= TEA_AFTER && !confirmed ? null : theme)),
          played: state.overs.filter((o) => o.closed).length,
          current: over ? over.n : null,
        }
      : null,
    /** The set's seven themes while setting up, alphabetical: before the order of play nothing ties one to an over. */
    themes: state.scene === 'setup' && state.set ? stillToPlay(Object.keys(state.set.questions)) : null,
    /** The locked themes, alphabetical, so the list says nothing of their overs; gone once the Powerplay is confirmed. */
    stillToPlay: state.order && !confirmed ? stillToPlay(state.order.overs.slice(TEA_AFTER)) : null,
    toss: state.toss,
    standings: standings(tallies(state, { shownOnly: true }), superBallWinner(state)),
    overStage: stageOf(state),
    over: over ? overView(state, over) : null,
    /** A closed over back on the game, read-only (Phase 14B). */
    review: state.review !== null ? reviewView(state, state.review) : null,
    powerplay: pp
      ? { leader: pp.leader, settledBy: pp.settledBy, contenders: pp.contenders, pick: pp.pick, confirmed: pp.confirmed }
      : null,
    superBall: state.superBall ? superBallView(state, state.superBall) : null,
    result: state.scene === 'final' || state.scene === 'closed' ? state.result : null,
  };
}

export type GameView = ReturnType<typeof gameView>;
