/**
 * Drives a throwaway local server through the sample Test, a step per Enter,
 * so the game page can be watched as on the night. Uses sample data only and
 * a temp folder for the event log, so a real night's log is never touched.
 *
 *   npm run demo:over   the order of play, then over 1 up to its card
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
import { stageOf } from '../src/shared/game/scenes';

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
if (mode !== 'over') {
  console.error(`Unknown demo "${mode}". Try: npm run demo:over`);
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

console.log('QUI7 demo: the order of play and over 1, on the sample Test.');
console.log(`  Server: ${server.url} (sample data; the log is in a temp folder and deleted on exit)`);
console.log('  Open the game page in Chrome:');
console.log('    with `npm run dev` running:  http://127.0.0.1:5173/game/');
console.log(`    or after \`npm run build\`:    ${server.url}/game/`);
console.log('  Press Enter for each step. Ctrl+C stops.');

await send({ type: 'loadSet', setId: SET_ID } as Body);
await send({ type: 'pickUnits', units });

await step('Set the order of play: the flap board settles 1–4 and locks 5–7.', () => send({ type: 'setOrder' }));
await step('Toss: the order of play, standings, still to play, and the bat on who goes first.', () => send({ type: 'toss' }));
await step('Start over 1. Stage 1: the question at centre stage, the timeout paused at 77.', () => send({ type: 'openOver' }));
await step('Play: the timeout runs.', () => send({ type: 'timeoutPlay' }));
await step('Bad light: the timeout holds.', () => send({ type: 'timeoutPause' }));
await step('Play again and let it run to 0 (the last 7 seconds turn gold). Enter during the run ends it early.', async () => {
  await send({ type: 'timeoutPlay' });
  process.stdout.write('\n  …running');
  await untilTimeUp();
  process.stdout.write('\n  Time up. Stage 2: the teams hang in one by one.');
});

const over = currentOver(session.state)!;
const q = session.state.set!.questions[over.theme]!;
const near = q.nearMisses[0]!;
const calls: Body[] = [
  { type: 'lockAnswer', unit: over.order[0]!, text: q.ranks[1]!.answer, rank: 2, drs: true },
  { type: 'lockAnswer', unit: over.order[1]!, text: near.answer, rank: null, drs: false },
  { type: 'timeOut', unit: over.order[2]! },
  { type: 'lockAnswer', unit: over.order[3]!, text: q.ranks[8]!.answer, rank: 9, drs: false },
].slice(0, over.order.length) as Body[];
const said = (c: Body) =>
  c.type === 'timeOut' ? `${c.unit}: Timed out` : c.type === 'lockAnswer' ? `${c.unit}: "${c.text}"${c.drs ? ' with DRS' : ''}` : '';
for (const [i, call] of calls.entries()) {
  const last = i === calls.length - 1;
  await step(`Lock ${said(call)}.${last ? ' The last one: the card follows by itself after a beat.' : ''}`, () => send(call));
}

process.stdout.write('\n\nAll answers in. Admin\'s Next would now read "Light up" (Phase 7). Enter or Ctrl+C to stop.');
await enter();
stop();
