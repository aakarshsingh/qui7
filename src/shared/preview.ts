/**
 * One question as the game would show it, for the /write page's Preview: the
 * question up with the 77 waiting, then its card with all 11 turned. Made by the
 * real `gameView`, as the sample over's is, and drawn by the game page itself
 * (`/game/#preview`, which then never connects to the server).
 */
import { initialState, TIMEOUT_MS, type GameState, type OverState } from './game/reducer';
import type { Question } from './schema';
import { gameView, type GameView } from './views';
import { XI } from './vocab';

/** What the /write page posts to its preview frame, and the frame's word that it is listening. */
export const PREVIEW = 'qui7-preview';
export const PREVIEW_HASH = '#preview';
export type PreviewStage = 'question' | 'card';

/** Made-up teams, so the board is as full as on the night. */
const TEAMS = ['GULLIES', 'YORKERS', 'BOUNCER'];

export function previewView(theme: string, question: Question, stage: PreviewStage): GameView {
  const up = stage === 'question';
  const over: OverState = {
    n: 1,
    theme,
    powerplay: false,
    order: TEAMS,
    timeout: up ? { status: 'paused', remainingMs: TIMEOUT_MS, runningSince: null } : { status: 'ended', remainingMs: 0, runningSince: null },
    calls: {},
    lit: false,
    revealed: up ? 0 : XI,
    wides: false,
    closed: false,
  };
  const state: GameState = {
    ...initialState(),
    scene: 'over',
    set: { test: 1, date: '2026-01-01', questions: { [theme]: question } },
    units: TEAMS.map((name) => ({ entry: name, name, kind: 'team', players: [] })),
    toss: TEAMS,
    overs: [over],
  };
  const view = gameView(state, null, false);
  // Nobody has answered, so the state would still be waiting for them: the card is asked for.
  return up ? view : { ...view, overStage: 'card' };
}
