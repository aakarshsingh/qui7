/**
 * Animation timings shared by the server's busy window and the pages, so a
 * press can't land in the middle of a roll. Tune here; both sides follow.
 * Values are starting points, settled in the Phase 5–7 checks.
 */

/** Rows flip one at a time within a wave. */
export const ROW_INTERVAL_MS = 650;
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
export const CARD_MORPH_MS = 1_200;
/** From the card's arrival until its last row has hung (the scorecard: 500 ms, then 12 rows 70 ms apart, each 700 ms). */
export const CARD_SETTLE_MS = 2_100;
/** The last lock to the last lamp: the beat, the card settling, then the lamps top to bottom. */
export const CARD_BUSY_MS = CARD_BEAT_MS + CARD_SETTLE_MS + LAMPS_MS;

/** How long a reveal batch takes on screen: its rows one at a time, then the last roll. */
export function batchBusyMs(rows: number): number {
  return rows * ROW_INTERVAL_MS + ROLL_MAX_MS;
}

/** Older logs only: a fixed wave's time (the server can still meet one in a log, never live). */
export function waveBusyMs(wave: 1 | 2 | 3): number {
  return batchBusyMs(wave === 1 ? 3 : 4);
}
