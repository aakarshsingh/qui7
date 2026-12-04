/**
 * Animation timings shared by the server's busy window and the pages, so a
 * press can't land in the middle of a roll. Tune here; both sides follow.
 * Values are starting points, settled in the Phase 5–7 checks.
 */

/** Rows flip one at a time within a wave. */
export const ROW_INTERVAL_MS = 650;
/** The automatic hold before row 7 (the Thala beat) and before row 8 (the tail). */
export const HOLD_BEFORE_SEVEN_MS = 3_000;
export const HOLD_BEFORE_EIGHT_MS = 3_000;
/** A runs counter rolls one step at a time; this caps a whole roll. */
export const ROLL_STEP_MS = 55;
export const ROLL_MAX_MS = 1_200;
/** Lamps warm up like bulbs. */
export const LAMP_WARM_MS = 900;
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
/** Stage 2 → 3: the beat after the last lock, then the morph into the card. */
export const CARD_BEAT_MS = 1_500;
export const CARD_MORPH_MS = 1_200;
export const CARD_BUSY_MS = CARD_BEAT_MS + CARD_MORPH_MS;

const ROWS_IN_WAVE = { 1: 3, 2: 4, 3: 4 } as const;

/** How long a reveal wave takes on screen, holds and the last roll included. */
export function waveBusyMs(wave: 1 | 2 | 3): number {
  const hold = wave === 2 ? HOLD_BEFORE_SEVEN_MS : wave === 3 ? HOLD_BEFORE_EIGHT_MS : 0;
  return ROWS_IN_WAVE[wave] * ROW_INTERVAL_MS + hold + ROLL_MAX_MS;
}
