/**
 * The sample over (first-game feedback 7): the host's one real list in the
 * rules, countries by population, so newcomers can guess along. It is public
 * here, so it must never be a question in a real Test. Figures: UN World
 * Population Prospects 2024 for 2026, as on Worldometer, read 2026-12-12.
 *
 * `sampleView` is the game's own view of that over at each step, made by the
 * same `gameView` as a live one, so the rules can't drift from the screens.
 */
import { initialState, TIMEOUT_MS, type GameState, type LockedCall, type OverState } from './game/reducer';
import type { ListEntry, Question } from './schema';
import { gameView, type GameView } from './views';
import { XI } from './vocab';

const entry = (rank: number, answer: string, millions: number): ListEntry =>
  millions >= 1000 ? { rank, answer, aliases: [], figure: (millions / 1000).toFixed(2), unit: 'billion' } : { rank, answer, aliases: [], figure: millions, unit: 'million' };

const COUNTRIES: [string, number][] = [
  ['India', 1477],
  ['China', 1413],
  ['United States', 349],
  ['Indonesia', 288],
  ['Pakistan', 259],
  ['Nigeria', 242],
  ['Brazil', 214],
  ['Bangladesh', 178],
  ['Russia', 143],
  ['Ethiopia', 139],
  ['Mexico', 133],
  // Near misses: Wides.
  ['Japan', 122],
  ['Egypt', 120],
  ['Philippines', 118],
  ['DR Congo', 116],
  ['Vietnam', 102],
];

/** The whole list in order: the XI, then the near misses. */
export const SAMPLE_LIST: ListEntry[] = COUNTRIES.map(([name, millions], i) => entry(i + 1, name, millions));

const THEME = 'A sample over';
export const SAMPLE_QUESTION = {
  text: 'The countries with the most people',
  smallPrint: 'UN estimates for 2026. Countries only, not territories.',
  measure: 'Population',
  source: 'UN World Population Prospects 2024, via Worldometer',
  asOf: '2026',
  ranks: SAMPLE_LIST.slice(0, XI),
  nearMisses: SAMPLE_LIST.slice(XI),
} as unknown as Question;

const call = (text: string, drs = false): LockedCall => {
  const rank = SAMPLE_LIST.find((r) => r.answer === text)!.rank;
  return { text, result: rank <= XI ? { kind: 'rank', rank: rank as 1 }: { kind: 'wide' }, drs };
};
const TEAMS = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER'];
/** One of each: the safe one, a Wide that was close, the Thala, and the tail saved by DRS. */
const CALLS: [string, LockedCall][] = [
  ['GULLIES', call('India')],
  ['YORKERS', call('Japan')],
  ['BOUNCER', call('Brazil')],
  ['SWEEPER', call('Russia', true)],
];

/** What the host can say at each step, shown over the screen. */
export const SAMPLE_WORDS = [
  'One question, eleven right answers. Say one you think is on the list.',
  'You have 77 seconds to think and talk. Then it is one answer a team, in turn.',
  'India is safe, Japan is a risk, and Brazil is a guess at row 7. No answer can be used twice.',
  'SWEEPER say Russia and call DRS: if it costs them, it costs nothing. Once a Test, before the reveal.',
  'The list turns a row at a time. It waits before each row a team called.',
  'India is first: just 1 run. Brazil is the Thala: 10. DRS saved SWEEPER 5. Japan is 12th: a Wide.',
] as const;

/**
 * The game's view of the sample over at this step, 1 to 6. `now`: when the 77
 * started, on the server's clock. `rows`: the reveal's rows have begun to turn.
 */
export function sampleView(step: number, now: number, rows = true): GameView {
  const calls = Object.fromEntries(step < 3 ? [] : step === 3 ? CALLS.slice(0, 3) : CALLS);
  const over: OverState = {
    n: 1,
    theme: THEME,
    powerplay: false,
    order: TEAMS,
    timeout: step === 1 ? { status: 'paused', remainingMs: TIMEOUT_MS, runningSince: null } : step === 2 ? { status: 'running', remainingMs: TIMEOUT_MS, runningSince: now } : { status: 'ended', remainingMs: 0, runningSince: null },
    calls,
    lit: step >= 5,
    revealed: step > 5 || (step === 5 && rows) ? XI : 0,
    wides: step >= 6,
    closed: false,
  };
  const state: GameState = {
    ...initialState(),
    scene: 'over',
    set: { test: 1, date: '2026-12-12', questions: { [THEME]: SAMPLE_QUESTION } },
    units: TEAMS.map((name) => ({ entry: name, name, kind: 'team', players: [] })),
    toss: TEAMS,
    overs: [over],
  };
  const view = gameView(state, null, false);
  // All four have answered at step 4, but the card waits for the host's Next.
  return step === 4 ? { ...view, overStage: 'answers' } : view;
}
