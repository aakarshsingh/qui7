/**
 * Events: what happened, as appended to a Test's log. The reducer turns a
 * list of events into the game state; undo drops the last one and replays.
 * Anything random or timed arrives here as data (a seed, a time), so the
 * reducer stays pure.
 */
import type { QuestionSet } from '../schema';
import type { UnitKind } from '../vocab';

/** A unit as picked for a Test. Player names stay on admin. */
export interface UnitInfo {
  /** Roster entry id. */
  entry: string;
  /** Up to 16 characters; also the unit's key within a Test. */
  name: string;
  kind: UnitKind;
  players: string[];
}

export type GameEvent =
  // setting up
  | { type: 'setLoaded'; setId: string; set: QuestionSet }
  | { type: 'unitsPicked'; units: UnitInfo[] }
  | { type: 'seriesSet'; on: boolean; name: string | null }
  | { type: 'orderSet'; seed: number }
  | { type: 'tossed'; seed: number }
  | { type: 'conditionsShown' }
  | { type: 'conditionsHidden' }
  /** Playing conditions moved on to this slide (Phase 14A). */
  | { type: 'slideShown'; slide: number }
  // an over
  | { type: 'overOpened' }
  | { type: 'timeoutPlayed'; at: number }
  | { type: 'timeoutPaused'; at: number }
  | { type: 'timeoutEnded'; at: number }
  | { type: 'answerLocked'; unit: string; text: string; rank: number | null; drs: boolean }
  | { type: 'timedOut'; unit: string }
  | { type: 'lockFixed'; unit: string; text: string; rank: number | null; drs: boolean }
  /** Rows `from` to `to` turned, one batch (pivot 4). */
  | { type: 'rowsRevealed'; from: number; to: number }
  /** Older logs only: Light up was a press, and the reveal ran in three waves. */
  | { type: 'litUp' }
  | { type: 'waveRevealed'; wave: 1 | 2 | 3 }
  | { type: 'widesShown' }
  | { type: 'overClosed' }
  // Tea and the Powerplay
  | { type: 'teaTossed'; seed: number }
  | { type: 'powerplayPicked'; over: 5 | 6 | 7 }
  | { type: 'powerplayConfirmed' }
  // the final
  | { type: 'superBallStarted' }
  | { type: 'superBallRevealed' }
  | { type: 'playClosed' }
  // over review (Phase 14B): a closed over's card back on the game
  | { type: 'reviewShown'; over: number }
  | { type: 'reviewClosed' }
  /** One call of the over on review put right, after the over closed (v3). */
  | { type: 'callCorrected'; over: number; unit: string; text: string; rank: number | null; drs: boolean }
  // safety
  /** Bad light outside the clock: the covers go on (Phase 13C). */
  | { type: 'badLightCalled' }
  | { type: 'playResumed' }
  /** Older logs only: the host's Rain stops play, replayed as the covers. */
  | { type: 'rainStarted' }
  | { type: 'rainEnded' };

export type EventType = GameEvent['type'];
