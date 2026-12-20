/**
 * The game's cricket vocabulary as constants and types, shared by the
 * schema, the rules, the server and both pages.
 *
 * A Test is one night of 7 overs (questions), with Tea after over 4.
 * Each over's scorecard is the XI: ranks 1–7 score runs, ranks 8–11 are
 * the tail and cost runs. Answers not on the list are Wides.
 */

/** Overs in a Test. */
export const OVERS = 7;
/** Tea (and the Powerplay pick) comes after this over. */
export const TEA_AFTER = 4;

/** Ranks on the scorecard: the XI. */
export const XI = 11;
/** The top ranks that score runs: 1–7. */
export const TOP_ORDER = 7;
/** Ranks 8–11, the tail. */
export const TAIL = [8, 9, 10, 11] as const;
/** Fewest near misses (ranks 12+) a question must list. */
export const MIN_NEAR_MISSES = 3;

/** Runs for ranks 1–7, in rank order. */
export const RUNS_TOP = [1, 2, 3, 5, 6, 8, 10] as const;
/** Runs for ranks 8–11 (the tail), in rank order. */
export const RUNS_TAIL = [-5, -5, -3, -3] as const;
/** Runs for a Wide (not on the list) and for Timed out (silence or away). */
export const WIDE_RUNS = -2;
/** The Powerplay over counts everything this many times. */
export const POWERPLAY_FACTOR = 2;
/** The rank that earns a Thala (the No. 7 jersey). */
export const THALA_RANK = 7;

/** Units in a Test: 1 to 5 teams or solo players (4 is the sweet spot). */
export const MIN_UNITS = 1;
export const MAX_UNITS = 5;
/** Team and solo names: any length up to this; the game cuts a long one cleanly. */
export const UNIT_NAME_MAX = 16;

/** A unit name as a Test uses it: no spaces at either end, 1 to 16 characters. */
export const isUnitName = (name: unknown): name is string =>
  typeof name === 'string' && name.length > 0 && name.length <= UNIT_NAME_MAX && name === name.trim();

/** The strategic timeout, in seconds. */
export const STRATEGIC_TIMEOUT_S = 77;

/**
 * The 7 shape families (quiz-creator `05-shape-catalogue.md`), each with
 * the letter its shape codes start with (M1, K3, L2…).
 */
export const FAMILY_CODES = {
  Measure: 'M',
  Clock: 'K',
  Alphabet: 'L',
  'Letter Play': 'P',
  'Word Maths': 'W',
  Pool: 'O',
  'Answer Flip': 'F',
} as const;

export type Family = keyof typeof FAMILY_CODES;
export const FAMILIES = Object.keys(FAMILY_CODES) as Family[];

/** A rank on the XI: 1 to 11. */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type UnitKind = 'team' | 'solo';

/** One team or solo player as it appears in a Test. */
export interface Unit {
  kind: UnitKind;
  /** Up to 16 characters, shown on the game. */
  name: string;
}

/** The longest question and small print the game's screens were checked with. Longer is set smaller, down to a limit. */
export const QUESTION_FITS = 100;
export const SMALL_PRINT_FITS = 150;
/** The longest theme name that stands at full size on every board. An older file's longer one is set smaller. */
export const THEME_FITS = 20;

/** A series' name, as admin takes it for a past Test. */
export const SERIES_NAME_MAX = 40;
/** A guest host's name, as the host types it at the handover. */
export const GUEST_NAME_MAX = 30;

/** The host's own note on the game: a line or two. */
export const NOTE_MAX = 100;
/** A note as the game shows it: one space between words, cut to NOTE_MAX. Admin compares its box with this too. */
export const noteLine = (text: string): string => text.trim().replace(/\s+/g, ' ').slice(0, NOTE_MAX);

/**
 * The Scrabble letters admin can put up (first-game feedback 4): rare ones
 * score 4 or more, common ones less. Only the two groups, never the points.
 */
export const RARE_LETTERS = 'FHJKQVWXYZ';
export const COMMON_LETTERS = 'ABCDEGILMNOPRSTU';

/** The game's volume out of 100 until admin changes it: each sound at its designed loudness, with room to go louder. */
export const VOLUME_DEFAULT = 60;
