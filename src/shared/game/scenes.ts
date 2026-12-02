/**
 * Which commands each scene allows, the over's stage, and the one next
 * action admin's Next button offers. Pure functions of the state.
 */
import type { CommandType } from './commands';
import type { GameState, OverState, Scene } from './reducer';
import { currentOver } from './reducer';
import { OVERS, TEA_AFTER } from '../vocab';

export type { Scene };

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

/** The stage of the over on screen, or null outside an over. */
export function stageOf(state: GameState): OverStage | null {
  const over = currentOver(state);
  return state.scene === 'over' && over ? overStage(over) : null;
}

/** The next unit to answer, in batting order. */
export const unitIn = (order: readonly string[], calls: Record<string, unknown>): string | null =>
  order.find((unit) => !calls[unit]) ?? null;

export function allowedCommands(state: GameState): CommandType[] {
  if (state.rain) return ['rainEnd'];
  return [...sceneCommands(state), 'rainStart'];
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
      return ['hideConditions'];
    case 'over': {
      const over = currentOver(state)!;
      const stage = overStage(over);
      if (stage === 'question') {
        return over.timeout.status === 'running' ? ['timeoutPause', 'timeoutEnd'] : ['timeoutPlay', 'timeoutEnd'];
      }
      if (stage === 'answers') return ['lockAnswer', 'timeOut', 'fixLock'];
      if (!over.lit) return ['fixLock', 'lightUp'];
      if (over.revealed < 11) return ['fixLock', 'revealWave'];
      return over.wides ? ['closeOver'] : ['fixLock', 'showWides'];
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
  /** The command Next sends, or that the host must complete (e.g. lock an answer). */
  command: CommandType;
  label: string;
  /** For lockAnswer: the unit in. */
  unit?: string;
  /** For revealWave: which wave. */
  wave?: 1 | 2 | 3;
}

/** Admin's one Next action, in plain words. */
export function nextAction(state: GameState): NextAction | null {
  if (state.rain) return { command: 'rainEnd', label: 'Resume play' };
  switch (state.scene) {
    case 'setup':
      if (!state.set) return { command: 'loadSet', label: 'Load a question set' };
      if (state.units.length === 0) return { command: 'pickUnits', label: 'Pick the teams' };
      return { command: 'setOrder', label: 'Set the order of play' };
    case 'order':
      return { command: 'toss', label: 'Toss for the batting order' };
    case 'board':
      return { command: 'openOver', label: `Start over ${state.overs.length + 1}` };
    case 'conditions':
      return { command: 'hideConditions', label: 'Back to the order of play' };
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
      if (!over.lit) return { command: 'lightUp', label: 'Light up' };
      if (over.revealed === 0) return { command: 'revealWave', label: 'Reveal 1 to 3', wave: 1 };
      if (over.revealed === 3) return { command: 'revealWave', label: 'Reveal 4 to 7', wave: 2 };
      if (over.revealed === 7) return { command: 'revealWave', label: 'Reveal the tail', wave: 3 };
      if (!over.wides) return { command: 'showWides', label: 'Show the Wides' };
      if (over.n === TEA_AFTER) return { command: 'closeOver', label: 'Take Tea' };
      if (over.n === OVERS) return { command: 'closeOver', label: 'To the result' };
      return { command: 'closeOver', label: `Close over ${over.n}` };
    }
    case 'tea': {
      const pp = state.powerplay!;
      if (pp.leader === null) return { command: 'teaToss', label: 'Toss for the Powerplay' };
      if (pp.pick === null) return { command: 'pickPowerplay', label: `${pp.leader} pick 5, 6 or 7` };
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
      return null;
  }
}
