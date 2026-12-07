/**
 * Drives a throwaway local server through the sample Test, a step per Enter,
 * so the game page can be watched as on the night. Uses sample data only and
 * a temp folder for the event log, so a real night's log is never touched.
 *
 *   npm run demo:over   the order of play, then over 1 up to its card
 *   npm run demo:test   the whole Test: every over and its reveal in batches, Tea and the
 *                       Powerplay, Bad light, an undo, and the result
 *
 * Open the game page from `npm run dev` (it talks to this server on 7777),
 * or from this server itself after `npm run build`.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { startServer, DEFAULTS, type RunningServer } from '../src/server/index';
import type { Command } from '../src/shared/game/commands';
import { currentOver } from '../src/shared/game/reducer';
import { nextAction, stageOf } from '../src/shared/game/scenes';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
/** Vite's dev server picks the first free port from 5173. */
const DEV_ORIGINS = ['127.0.0.1', 'localhost'].flatMap((host) =>
  Array.from({ length: 8 }, (_, i) => `http://${host}:${5173 + i}`),
);

interface Roster {
  entries: { id: string; kind: 'team' | 'solo'; name: string; members: string[] }[];
}

const mode = process.argv[2] ?? 'over';
if (mode !== 'over' && mode !== 'test') {
  console.error(`Unknown demo "${mode}". Try: npm run demo:over or npm run demo:test`);
  process.exit(1);
}

const dataDir = mkdtempSync(join(tmpdir(), 'qui7-demo-'));
let server: RunningServer;
try {
  server = await startServer({ port: DEFAULTS.port, dataDir, setDirs: [SAMPLE_DIR], extraOrigins: DEV_ORIGINS });
} catch (err) {
  rmSync(dataDir, { recursive: true, force: true });
  console.error(`Could not start on port ${DEFAULTS.port} (${err instanceof Error ? err.message : String(err)}).`);
  console.error('Is `npm run serve` or another demo already running?');
  process.exit(1);
}
const session = server.session;

const rl = createInterface({ input: process.stdin });
const enter = () => new Promise<void>((ok) => rl.once('line', () => ok()));

function stop(): never {
  rl.close();
  void server.close().finally(() => rmSync(dataDir, { recursive: true, force: true }));
  process.exit(0);
}
process.on('SIGINT', stop);

/** A press on admin at the current seq. Retries while the room is watching something move. */
async function send(body: Body): Promise<void> {
  for (;;) {
    const outcome = session.command({ ...body, seq: session.state.seq }, 'admin');
    if (outcome.ok) return;
    if (outcome.reason !== 'busy') throw new Error(`${body.type}: ${outcome.reason}`);
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

async function step(say: string, act: () => Promise<void> | void): Promise<void> {
  process.stdout.write(`\n› ${say}  [Enter]`);
  await enter();
  await act();
}

/** Waits for the timeout to reach 0, or for Enter to end it now. */
function untilTimeUp(): Promise<void> {
  return new Promise((ok) => {
    const done = () => {
      off();
      rl.off('line', early);
      ok();
    };
    const off = session.onChange((state) => {
      if (stageOf(state) !== 'question') done();
    });
    const early = () => {
      if (stageOf(session.state) === 'question') void send({ type: 'timeoutEnd' });
    };
    rl.on('line', early);
  });
}

const roster = JSON.parse(readFileSync(join(SAMPLE_DIR, 'roster-sample.json'), 'utf8')) as Roster;
const units = roster.entries.slice(0, 4).map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members }));

console.log(`QUI7 demo: ${mode === 'over' ? 'the order of play and over 1' : 'the whole Test'}, on the sample Test.`);
console.log(`  Server: ${server.url} (sample data; the log is in a temp folder and deleted on exit)`);
console.log('  Open the game page in Chrome:');
console.log('    with `npm run dev` running:  http://127.0.0.1:5173/game/');
console.log(`    or after \`npm run build\`:    ${server.url}/game/`);
console.log('  Press Enter for each step. Ctrl+C stops.');

await send({ type: 'loadSet', setId: SET_ID } as Body);
await send({ type: 'pickUnits', units });

await step('Set the order of play: the flap board settles 1–4 and locks 5–7.', () => send({ type: 'setOrder' }));
await step('Toss: the order of play, standings, still to play, and the bat on who goes first.', () => send({ type: 'toss' }));

type Call = number | null | 'out';
const said = (c: Body) =>
  c.type === 'timeOut' ? `${c.unit}: Timed out` : c.type === 'lockAnswer' ? `${c.unit}: "${c.text}"${c.drs ? ' with DRS' : ''}` : '';

/** Locks each unit's call, a step each; the card follows the last by itself. */
async function lockIns(call: (unit: string) => { c: Call; drs?: boolean }) {
  const over = currentOver(session.state)!;
  const q = session.state.set!.questions[over.theme]!;
  const bodies = over.order.map((unit): Body => {
    const { c, drs = false } = call(unit);
    if (c === 'out') return { type: 'timeOut', unit };
    const text = c === null ? q.nearMisses[0]!.answer : q.ranks[c - 1]!.answer;
    return { type: 'lockAnswer', unit, text, rank: c, drs };
  });
  for (const [i, body] of bodies.entries()) {
    const last = i === bodies.length - 1;
    await step(`Lock ${said(body)}.${last ? ' The last one: the card follows by itself after a beat.' : ''}`, () => send(body));
  }
}

if (mode === 'over') {
  await step('Start over 1. Stage 1: the question at centre stage, the timeout paused at 77.', () => send({ type: 'openOver' }));
  await step('Play: the timeout runs.', () => send({ type: 'timeoutPlay' }));
  await step('Bad light: the timeout holds.', () => send({ type: 'timeoutPause' }));
  await step('Play again and let it run to 0 (the last 7 seconds turn gold). Enter during the run ends it early.', async () => {
    await send({ type: 'timeoutPlay' });
    process.stdout.write('\n  …running');
    await untilTimeUp();
    process.stdout.write('\n  Time up. Stage 2: the teams hang in one by one.');
  });
  const order = currentOver(session.state)!.order;
  const plan: Record<number, { c: Call; drs?: boolean }> = { 0: { c: 2, drs: true }, 1: { c: null }, 2: { c: 'out' }, 3: { c: 9 } };
  await lockIns((unit) => plan[order.indexOf(unit)] ?? { c: 1 });
  process.stdout.write('\n\nAll answers in, and the called rows light up by themselves. Admin\'s Next reads "' + nextAction(session.state)!.label + '". Enter or Ctrl+C to stop.');
  await enter();
  stop();
}

// The whole Test. What each unit calls, over by over (a rank, null for a Wide, 'out' for Timed out).
const PLAN: Record<string, Call[]> = {
  GULLIES: [7, 2, 11, null, 5, 3, 6],
  YORKERS: [3, 7, 4, 6, 8, null, 1],
  BOUNCER: [9, 'out', 1, 10, 7, 2, 'out'],
  SWEEPER: [null, 5, 7, 2, 3, 9, 7],
};
/** One DRS each, at most: BOUNCER in over 4 (rank 10 → 0), SWEEPER in over 6 (rank 9 → 0). */
const DRS: Record<string, number> = { BOUNCER: 4, SWEEPER: 6 };

await step('Playing conditions: the first of the six rules slides, the same as /rules.', () => send({ type: 'showConditions' }));
await step('Back to the order of play.', () => send({ type: 'hideConditions' }));

for (let n = 1; n <= 7; n += 1) {
  if (n === 5) {
    if (session.state.powerplay!.leader === null) await step('Tea: the leaders are level. Toss for the Powerplay.', () => send({ type: 'teaToss' }));
    await step(`${session.state.powerplay!.leader} pick over 6: the plate turns gold.`, () => send({ type: 'pickPowerplay', over: 6 }));
    await step('Confirm the Powerplay: all three themes turn over, then the order of play.', () => send({ type: 'confirmPowerplay' }));
  }
  await step(`Start over ${n}${n === 6 ? ' (the Powerplay: everything counts double)' : ''}.`, () => send({ type: 'openOver' }));
  await step('Play. Enter again ends the timeout.', async () => {
    await send({ type: 'timeoutPlay' });
    await untilTimeUp();
  });
  await lockIns((unit) => ({ c: PLAN[unit]?.[n - 1] ?? 1, drs: DRS[unit] === n }));
  // The card comes in and lights up by itself (no names); then a batch per press, to each called row, the tail apart.
  let batch = 0;
  while (nextAction(session.state)?.command === 'revealBatch') {
    const label = nextAction(session.state)!.label;
    await step(`${label}.`, () => send({ type: 'revealBatch' }));
    batch += 1;
    if (n === 2 && batch === 1) {
      await step('Undo that batch: the Third umpire covers the screen, and nothing turns back in view.', async () => {
        while (!session.undo(session.state.seq).ok) await new Promise((ok) => setTimeout(ok, 200));
      });
      await step(`${label} again.`, () => send({ type: 'revealBatch' }));
    }
    if (n === 3 && batch === 2) {
      await step('Bad light (the host calls it): the covers go on.', () => send({ type: 'coversOn' }));
      await step('Resume play.', () => send({ type: 'coversOff' }));
    }
  }
  if (nextAction(session.state)?.command === 'showWides') {
    await step('Show the Wides: the off-list answers.', () => send({ type: 'showWides' }));
  }
  await step(n === 4 ? 'Take Tea.' : n === 7 ? 'To the result.' : `Close over ${n}.`, () => send({ type: 'closeOver' }));
}

if (session.state.result?.kind === 'superBall') {
  await step('Level: start the Super Ball.', () => send({ type: 'startSuperBall' }));
  for (const unit of session.state.superBall!.order) await step(`${unit}: Timed out.`, () => send({ type: 'timeOut', unit }));
  await step('Reveal the Super Ball.', () => send({ type: 'revealSuperBall' }));
}
await step('Close of play.', () => send({ type: 'closePlay' }));
process.stdout.write('\n\nThat was the whole Test. Enter or Ctrl+C to stop.');
await enter();
stop();
