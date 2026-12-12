/**
 * Animation timings shared by the server's busy window and the pages, so a
 * press can't land in the middle of a roll. Tune here; both sides follow.
 * Values are starting points, settled in the Phase 5–7 checks.
 */

/** Rows turn one at a time: each this long after the one before (first-game feedback 5). */
export const ROW_INTERVAL_MS = 1_200;
/** A called row waits this much longer before it turns. */
export const MARK_PAUSE_MS = 1_000;
/** The last row of a step has turned and been read: what comes next may start. */
export const ROW_SETTLE_MS = 650;
/** A runs counter rolls one step at a time; this caps a whole roll. */
export const ROLL_STEP_MS = 55;
export const ROLL_MAX_MS = 1_200;
/** Lamps warm up like bulbs. */
export const LAMP_WARM_MS = 900;
/** The lamps light top to bottom: the last one starts this share of a warm-up after the first. */
export const LAMP_SPREAD = 0.3;
/** All of an over's lamps, from the first warming to the last lit. */
export const LAMPS_MS = Math.round(LAMP_WARM_MS * (1 + LAMP_SPREAD));
/** Powerplay plates flip to show their themes. */
export const FLIP_MS = 700;
/** Split-flap board when setting the order of play. */
export const FLAP_TICK_MS = 70;
export const FLAP_SETTLE_MS = 2_400;
/** With reduced motion the board is set at once, with a short clatter in place of the long one. */
export const FLAP_STILL_MS = 500;
/** One flap board row starts this long after the one above: the order of play, and the toss's names. */
export const FLAP_ROW_MS = 180;
/** The toss on the flap board (16F3): every name started, every cell settled; Next waits for it. */
export const tossMs = (units: number): number => Math.max(0, units - 1) * FLAP_ROW_MS + FLAP_SETTLE_MS;

// The over's three stages (.state/design/over-flow.md)
/** Stage 1 → 2: the clock gives way and the question's pieces scatter. */
export const SCATTER_MS = 900;
/** Stage 2: each unit plate hangs in after the one before. */
export const HANG_IN_MS = 420;
/**
 * Stage 2 → 3: the beat after the last lock (about 1 s, the host's call), the
 * morph into the card, then the called rows light up by themselves (pivot 4).
 */
export const CARD_BEAT_MS = 1_000;
/** A team calls DRS: it takes the whole screen for this long (first-game feedback 6). */
export const DRS_MOMENT_MS = 2_200;
/** The last lock to the card: the beat, after the DRS moment if that call has one. */
export const cardBeatMs = (drs: boolean): number => CARD_BEAT_MS + (drs ? DRS_MOMENT_MS : 0);
export const CARD_MORPH_MS = 1_200;
/** From the card's arrival until its last row has hung (the scorecard: 500 ms, then 12 rows 70 ms apart, each 700 ms). */
export const CARD_SETTLE_MS = 2_100;
/** The last lock to the last lamp: the beat, the card settling, then the lamps top to bottom. */
export const CARD_BUSY_MS = CARD_BEAT_MS + CARD_SETTLE_MS + LAMPS_MS;

// How a score goes up: the row turns and this over's runs go up, a pause, then the tins
/** From the runs going up to the totals changing. */
export const SCORE_PAUSE_MS = 900;
/** The tins that change: the old ones off, the new ones on and still (motion.css). */
export const TIN_SWAP_MS = 780;
/** The new tins meet their pegs this long after the swap starts: the clank. */
export const TIN_LANDS_MS = 330;
export const SCORE_MS = SCORE_PAUSE_MS + TIN_SWAP_MS;
// Then, once every score of the over is in, the board sorts, one board at a time
/** A beat before the first board moves. */
export const SORT_BEAT_MS = 920;
export const SORT_MOVE_MS = 700;
/** Each board starts this long after the last one did. */
export const SORT_STEP_MS = 950;

/** The beat and the sort, for this many boards moving. */
export const sortMs = (moves: number): number => (moves > 0 ? SORT_BEAT_MS + (moves - 1) * SORT_STEP_MS + SORT_MOVE_MS : 0);

/** This many rows turning one at a time, `marked` of them called. */
export const rowsMs = (rows: number, marked = 0): number => (rows > 0 ? (rows - 1) * ROW_INTERVAL_MS + ROW_SETTLE_MS : 0) + marked * MARK_PAUSE_MS;

/**
 * How long a reveal step takes on screen: its rows one at a time (the Wides
 * line counts as one), a pause before each called one, the pause and the tins
 * when someone's runs change, and the sort for the boards that move.
 */
export function batchBusyMs(rows: number, { scores = true, moves = 0, marked = 0 }: { scores?: boolean; moves?: number; marked?: number } = {}): number {
  return rowsMs(rows, marked) + (scores ? SCORE_MS : 0) + sortMs(moves);
}

/** The Super Ball's reveal: its lamps, all the rows, then the Wides if there are any. */
export const superBallMs = (rows: number, marked: number, wides: boolean): number => LAMPS_MS + rowsMs(rows, marked) + (wides ? ROW_INTERVAL_MS : 0);

/** Older logs only: a fixed wave's time (the server can still meet one in a log, never live). */
export function waveBusyMs(wave: 1 | 2 | 3): number {
  return batchBusyMs(wave === 1 ? 3 : 4);
}
