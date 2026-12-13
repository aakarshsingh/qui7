/**
 * Which commands each scene allows, the over's stage, and the one next
 * action admin's Next button offers. Pure functions of the state.
 */
import type { CommandType } from './commands';
import type { GameEvent } from './events';
import type { GameState, OverState, Scene } from './reducer';
import { currentOver, hasWides } from './reducer';
import { OVERS, TEA_AFTER, TOP_ORDER, XI } from '../vocab';
import { verb } from '../words';

/** The rules as slides (Phase 14A): Playing conditions on the game and /rules show them in this order. */
/** The premise first, then an over, its runs and DRS, then the Test around them (T5). */
export const RULE_SLIDES = ['The game', 'An over', 'Runs', 'DRS', 'A Test', 'Tea and the Powerplay', 'Thalas and ties'] as const;

/** How admin names a slide: "Rules 4 of 7: DRS". */
/**
 * After the rules, on the game: one sample over played through on its real
 * screens, a Next at a time (first-game feedback 7; src/shared/sample.ts). The
 * host can stop before it, or leave from any step. /rules has it to play instead.
 */
export const SAMPLE_STEPS = ['The question', 'The 77', 'The answers', 'A DRS call', 'The reveal', 'The runs'] as const;
/** Every slide the host's Next walks through. */
export const SLIDES = RULE_SLIDES.length + SAMPLE_STEPS.length;

const slideName = (slide: number) => `Rules ${slide} of ${RULE_SLIDES.length}: ${RULE_SLIDES[slide - 1]}`;
export const slideLabel = (slide: number) => {
  const step = slide - RULE_SLIDES.length;
  return step > 0 ? `Sample over ${step} of ${SAMPLE_STEPS.length}: ${SAMPLE_STEPS[step - 1]}` : slideName(slide);
};

export type { Scene };

/** Scenes an over can be reviewed from, and how Next and Undo name the way back (Phase 14B; Close of play from T12). */
const REVIEW_BACK: Partial<Record<Scene, string>> = {
  board: 'Back to the order of play',
  tea: 'Back to Tea',
  final: 'Back to the result',
  closed: 'Back to Close of play',
};

/** Whether a closed over can be put on review from here. */
export const canReview = (state: GameState): boolean => state.scene in REVIEW_BACK && state.overs.some((o) => o.closed);

/**
 * The over builds up in three stages: the question at centre stage while
 * the timeout runs; the answers as units lock in; the full card once
 * every unit has locked or been Timed out.
 */
export type OverStage = 'question' | 'answers' | 'card';

export function overStage(over: OverState): OverStage {
  if (over.timeout.status !== 'ended') return 'question';
  return over.order.every((unit) => over.calls[unit]) ? 'card' : 'answers';
}

// ---------------------------------------------------------------- the reveal in batches (pivot 4)

/**
 * Where the reveal stops: every row in the XI that someone called (once, however
 * many called it), plus 7, so a batch never runs from the top order into the
 * tail, plus 11. E.g. calls on 1, 7 and 11 → 1 · 2–7 · 8–11.
 */
export function batchStops(over: OverState): number[] {
  const called = Object.values(over.calls).flatMap((c) => (c.result.kind === 'rank' ? [c.result.rank as number] : []));
  return [...new Set([...called, TOP_ORDER, XI])].sort((a, b) => a - b);
}

/** The row the next batch runs to. */
export function nextStop(over: OverState): number {
  return batchStops(over).find((stop) => stop > over.revealed) ?? XI;
}

/** The whole over's batches, as [from, to] row pairs, revealed or not. */
export function batches(over: OverState): [number, number][] {
  let from = 1;
  return batchStops(over).map((to) => {
    const batch: [number, number] = [from, to];
    from = to + 1;
    return batch;
  });
}

/** A batch in the host's words: "Reveal 1", "Reveal 2 to 7", "Reveal the tail". */
export function batchLabel(from: number, to: number): string {
  if (from === to) return `Reveal ${to}`;
  if (from === TOP_ORDER + 1 && to === XI) return 'Reveal the tail';
  return `Reveal ${from} to ${to}`;
}

/** The stage of the over on screen, or null outside an over. */
export function stageOf(state: GameState): OverStage | null {
  const over = currentOver(state);
  return state.scene === 'over' && over ? overStage(over) : null;
}

/** The next unit to answer, in batting order. */
export const unitIn = (order: readonly string[], calls: Record<string, unknown>): string | null =>
  order.find((unit) => !calls[unit]) ?? null;

/**
 * Bad light is the host's one pause: on a running clock it is the clock's own
 * pause (`timeoutPause`); anywhere else it puts the covers on (`coversOn`), and
 * then only Resume play (`coversOff`) gets through.
 */
export function allowedCommands(state: GameState): CommandType[] {
  if (state.covers) return ['coversOff'];
  // On review: another over, or back, or one of its calls put right (Phase 14B, v3); not once play is closed, when the result is kept.
  if (state.review !== null) return ['showReview', 'closeReview', ...(state.scene === 'closed' ? [] : (['correctCall'] as const)), 'coversOn'];
  const here: CommandType[] = canReview(state) ? [...sceneCommands(state), 'showReview'] : sceneCommands(state);
  return here.includes('timeoutPause') ? here : [...here, 'coversOn'];
}

function sceneCommands(state: GameState): CommandType[] {
  switch (state.scene) {
    case 'setup':
      return state.set && state.units.length > 0
        ? ['loadSet', 'pickUnits', 'setSeries', 'setOrder']
        : ['loadSet', 'pickUnits', 'setSeries'];
    case 'order':
      return ['toss'];
    case 'board': {
      const n = state.overs.length + 1;
      const canOpen = n <= OVERS && (n <= TEA_AFTER || state.powerplay?.confirmed === true);
      return canOpen ? ['openOver', 'showConditions'] : ['showConditions'];
    }
    case 'conditions':
      return (state.slide ?? 1) < SLIDES ? ['nextSlide', 'hideConditions'] : ['hideConditions'];
    case 'over': {
      const over = currentOver(state)!;
      const stage = overStage(over);
      if (stage === 'question') {
        return over.timeout.status === 'running' ? ['timeoutPause', 'timeoutEnd'] : ['timeoutPlay', 'timeoutEnd'];
      }
      if (stage === 'answers') return ['lockAnswer', 'timeOut', 'fixLock'];
      // The card: it came in lit by itself; then the batches, the Wides if any, and close.
      if (over.revealed < XI) return ['fixLock', 'revealBatch'];
      if (hasWides(over) && !over.wides) return ['fixLock', 'showWides'];
      return ['closeOver'];
    }
    case 'tea': {
      const pp = state.powerplay!;
      if (pp.leader === null) return ['teaToss'];
      return pp.pick === null ? ['pickPowerplay'] : ['pickPowerplay', 'confirmPowerplay'];
    }
    case 'final':
      return state.result?.kind === 'superBall' ? ['startSuperBall'] : ['closePlay'];
    case 'superBall': {
      const sb = state.superBall!;
      return unitIn(sb.order, sb.calls) ? ['lockAnswer', 'timeOut'] : ['revealSuperBall'];
    }
    case 'closed':
      return [];
  }
}

export interface NextAction {
  /**
   * The command Next sends, or that the host must complete (e.g. lock an answer);
   * at Close of play, `newTest`, the server's own step outside the log (T25).
   */
  command: CommandType | 'newTest';
  label: string;
  /** For lockAnswer: the unit in. */
  unit?: string;
  /** For revealWave: which wave. */
  wave?: 1 | 2 | 3;
}

/** Admin's one Next action, in plain words. */
export function nextAction(state: GameState): NextAction | null {
  if (state.covers) return { command: 'coversOff', label: 'Resume play' };
  if (state.review !== null) return { command: 'closeReview', label: REVIEW_BACK[state.scene]! };
  switch (state.scene) {
    case 'setup':
      if (!state.set) return { command: 'loadSet', label: 'Load a question set' };
      if (state.units.length === 0) return { command: 'pickUnits', label: 'Pick the teams' };
      return { command: 'setOrder', label: 'Set the order of play' };
    case 'order':
      return { command: 'toss', label: 'Toss for the batting order' };
    case 'board':
      return { command: 'openOver', label: `Start over ${state.overs.length + 1}` };
    case 'conditions': {
      const slide = state.slide ?? 1;
      return slide < SLIDES
        ? { command: 'nextSlide', label: slideLabel(slide + 1) }
        : { command: 'hideConditions', label: 'Back to the order of play' };
    }
    case 'over': {
      const over = currentOver(state)!;
      const stage = overStage(over);
      if (stage === 'question') {
        return over.timeout.status === 'running'
          ? { command: 'timeoutEnd', label: 'End the timeout' }
          : { command: 'timeoutPlay', label: 'Play' };
      }
      if (stage === 'answers') {
        const unit = unitIn(over.order, over.calls)!;
        return { command: 'lockAnswer', label: `Lock ${unit}'s answer`, unit };
      }
      if (over.revealed < XI) {
        const to = nextStop(over);
        return { command: 'revealBatch', label: batchLabel(over.revealed + 1, to) };
      }
      if (hasWides(over) && !over.wides) return { command: 'showWides', label: 'Show the Wides' };
      if (over.n === TEA_AFTER) return { command: 'closeOver', label: 'Take Tea' };
      if (over.n === OVERS) return { command: 'closeOver', label: 'To the result' };
      return { command: 'closeOver', label: `Close over ${over.n}` };
    }
    case 'tea': {
      const pp = state.powerplay!;
      if (pp.leader === null) return { command: 'teaToss', label: 'Toss for the Powerplay' };
      if (pp.pick === null) return { command: 'pickPowerplay', label: `${pp.leader} ${verb('pick', pp.leader, state.units)} 5, 6 or 7` };
      return { command: 'confirmPowerplay', label: 'Confirm the Powerplay' };
    }
    case 'final':
      return state.result?.kind === 'superBall'
        ? { command: 'startSuperBall', label: 'Start the Super Ball' }
        : { command: 'closePlay', label: 'Close of play' };
    case 'superBall': {
      const sb = state.superBall!;
      const unit = unitIn(sb.order, sb.calls);
      return unit
        ? { command: 'lockAnswer', label: `Lock ${unit}'s answer`, unit }
        : { command: 'revealSuperBall', label: 'Reveal the Super Ball' };
    }
    case 'closed':
      return { command: 'newTest', label: 'Start the next Test' };
  }
}

const WAVE_LABEL = { 1: 'Reveal 1 to 3', 2: 'Reveal 4 to 7', 3: 'Reveal the tail' } as const;

/** What Undo would take back, in the host's words; null when there is nothing to undo. */
export function undoLabel(state: GameState): string | null {
  const e: GameEvent | null = state.last;
  if (!e) return null;
  const n = state.overs.length;
  switch (e.type) {
    case 'setLoaded':
      return 'The question set';
    case 'unitsPicked':
      return 'The teams';
    case 'seriesSet':
      return 'The series switch';
    case 'orderSet':
      return 'The order of play';
    case 'tossed':
      return 'The toss';
    case 'conditionsShown':
      return 'Playing conditions';
    case 'slideShown':
      return slideLabel(e.slide);
    case 'conditionsHidden':
      return 'Back to the order of play';
    case 'overOpened':
      return `Start over ${n}`;
    case 'timeoutPlayed':
      return 'Play';
    case 'timeoutPaused':
    case 'badLightCalled':
    case 'rainStarted':
      return 'Bad light';
    case 'timeoutEnded':
      return 'The end of the timeout';
    case 'answerLocked':
      return `${e.unit}'s answer`;
    case 'timedOut':
      return `${e.unit} Timed out`;
    case 'lockFixed':
      return `The fix to ${e.unit}'s answer`;
    case 'litUp':
      return 'Light up';
    case 'rowsRevealed':
      return batchLabel(e.from, e.to);
    case 'waveRevealed':
      return WAVE_LABEL[e.wave];
    case 'widesShown':
      return 'Show the Wides';
    case 'overClosed':
      return n === TEA_AFTER ? 'Take Tea' : n === OVERS ? 'To the result' : `Close over ${n}`;
    case 'teaTossed':
      return 'The toss at Tea';
    case 'powerplayPicked':
      return 'The Powerplay pick';
    case 'powerplayConfirmed':
      return 'Confirm the Powerplay';
    case 'superBallStarted':
      return 'Start the Super Ball';
    case 'superBallRevealed':
      return 'The Super Ball reveal';
    case 'playClosed':
      return 'Close of play';
    case 'reviewShown':
      return `Review over ${e.over}`;
    case 'reviewClosed':
      return REVIEW_BACK[state.scene]!;
    case 'callCorrected':
      return `The correction to ${e.unit}'s answer in over ${e.over}`;
    case 'playResumed':
    case 'rainEnded':
      return 'Resume play';
  }
}
