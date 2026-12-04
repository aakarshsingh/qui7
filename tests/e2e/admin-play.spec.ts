/**
 * The admin page, Phase 9: running a Test from admin. An over (the timeout
 * controls, suggestions, dragging from the key, DRS, Timed out, Fix, and the
 * card arriving by itself), Tea and the Powerplay, the final with the Super
 * Ball and close of play, and Playing conditions. Pages are built into a temp
 * folder and served by the real server; a Test is prepared by writing its
 * log with a fast clock, so only the steps under test run in real time.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store } from '../../src/server/store';
import type { Command } from '../../src/shared/game/commands';
import type { UnitInfo } from '../../src/shared/game/events';
import { currentOver, type GameState } from '../../src/shared/game/reducer';
import { runsFor } from '../../src/shared/scoring';
import { CARD_BUSY_MS, FLIP_MS, ROLL_MAX_MS } from '../../src/shared/motion';
import { OVERS, TEA_AFTER } from '../../src/shared/vocab';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
const GEOGRAPHY = 'SAMPLE Geography';
const answerOf = (theme: string, rank: number): string => sample.questions[theme].ranks[rank - 1].answer;

const unit = (name: string, players: string[]): UnitInfo => ({
  entry: `e-${name.toLowerCase()}`,
  name,
  kind: players.length > 1 ? 'team' : 'solo',
  players,
});
const THREE = [unit('GULLIES', ['Asha', 'Bilal']), unit('YORKERS', ['Chitra']), unit('BOUNCER', ['Dev'])];
const TWO = THREE.slice(0, 2);

let out: string;
const dirs: string[] = [];
const servers: RunningServer[] = [];

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
});

test.afterAll(async () => {
  for (const s of servers) await s.close();
  for (const d of [out, ...dirs]) rmSync(d, { recursive: true, force: true });
});

/** A server over a Test whose log was written first with a clock that never leaves anything busy. */
async function serve(script: (send: Send, state: () => GameState) => void) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 60_000) });
  script((body) => {
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
  }, () => s.state);
  s.close();
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  return { server, data, state: () => server.session.state };
}

function setUp(send: Send, units: UnitInfo[]) {
  send({ type: 'loadSet', setId: SET_ID } as Body);
  send({ type: 'pickUnits', units });
  send({ type: 'setOrder' });
  send({ type: 'toss' });
}

/** One whole over; every unit calls `rank`. */
function playOver(send: Send, state: () => GameState, rank: number) {
  send({ type: 'openOver' });
  send({ type: 'timeoutEnd' });
  for (const u of currentOver(state())!.order) {
    send({ type: 'lockAnswer', unit: u, text: `Call ${rank}`, rank, drs: false });
  }
  send({ type: 'lightUp' });
  for (const wave of [1, 2, 3] as const) send({ type: 'revealWave', wave });
  send({ type: 'showWides' });
  send({ type: 'closeOver' });
}

/** Tea, settled: the toss if needed, then `pick` confirmed. */
function takeTea(send: Send, state: () => GameState, pick: 5 | 6 | 7) {
  if (state().powerplay!.leader === null) send({ type: 'teaToss' });
  send({ type: 'pickPowerplay', over: pick });
  send({ type: 'confirmPowerplay' });
}

async function openAdmin(page: Page, url: string) {
  await page.goto(`${url}/admin/`);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.locator('.control-bar')).toBeVisible();
}

/** Command types admin sends from now on. */
function watchCommands(page: Page): string[] {
  const sent: string[] = [];
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      const message = JSON.parse(String(f.payload));
      if (message.type === 'command') sent.push(message.command.type);
    }),
  );
  return sent;
}

/** Records the game plate of `name` after every change: its words and whether DRS shows. */
async function watchPlate(game: Page, name: string) {
  await game.evaluate((name) => {
    const w = window as unknown as { snaps: { said: string; drs: number }[]; watcher?: MutationObserver };
    w.watcher?.disconnect();
    w.snaps = [];
    const snap = () => {
      const plate = document.querySelector(`.unit[data-unit="${name}"]`);
      if (!plate) return;
      const said = plate.querySelector('.unit-said')?.textContent?.trim() ?? '';
      const drs = plate.querySelectorAll('.drs').length;
      const last = w.snaps.at(-1);
      if (!last || last.said !== said || last.drs !== drs) w.snaps.push({ said, drs });
    };
    w.watcher = new MutationObserver(snap);
    w.watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  }, name);
  return () => game.evaluate(() => (window as unknown as { snaps: { said: string; drs: number }[] }).snaps);
}

test('an over from admin: the timeout, suggestions, drag, DRS, Timed out, Fix, then the card by itself', async ({ page, context }) => {
  test.setTimeout(60_000);
  const { server, state } = await serve((send, state) => {
    setUp(send, THREE);
    const at = state().order!.overs.indexOf(GEOGRAPHY) + 1;
    for (let n = 1; n < at; n += 1) {
      if (n === TEA_AFTER + 1) takeTea(send, state, at === 5 ? 6 : 5);
      playOver(send, state, 1);
    }
    if (at === TEA_AFTER + 1) takeTea(send, state, 6);
    send({ type: 'openOver' });
  });
  const over = () => currentOver(state())!;
  expect(over().theme).toBe(GEOGRAPHY);
  expect(over().powerplay).toBe(false);
  const [first, second, third] = over().order as [string, string, string];

  const game = await context.newPage();
  const gameFrames: string[] = [];
  game.on('websocket', (ws) => ws.on('framereceived', (f) => gameFrames.push(String(f.payload))));
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-stage="question"]')).toBeVisible();

  const sent = watchCommands(page);
  await openAdmin(page, server.url);
  const next = page.locator('.control-bar .next');
  const turn = page.getByRole('region', { name: 'The turn' });
  const key = page.getByRole('region', { name: 'Answer key' });

  await test.step('the key: ranks 1–11 with figures, aliases and runs, then the near misses', async () => {
    await expect(key).toContainText(sample.questions[GEOGRAPHY].text);
    await expect(key.locator('.key-row:not(.near)')).toHaveCount(11);
    await expect(key.locator('.key-row.near')).toHaveCount(sample.questions[GEOGRAPHY].nearMisses.length);
    await expect(key.locator('.key-row[data-rank="9"] .ans')).toHaveText(answerOf(GEOGRAPHY, 9));
    await expect(key.locator('.key-row[data-rank="1"] .offer')).toHaveText('+1');
    await expect(key.locator('.key-row[data-rank="9"] .offer')).toHaveText('−5');
  });

  await test.step('the timeout: Play, Bad light, end it', async () => {
    await expect(turn.locator('.clock-n')).toHaveText('77');
    await expect(next).toHaveText('Play');
    await turn.getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => over().timeout.status).toBe('running');
    await turn.getByRole('button', { name: 'Bad light' }).click();
    await expect.poll(() => over().timeout.status).toBe('paused');
    await turn.getByRole('button', { name: 'End the timeout' }).click();
    await expect.poll(() => over().timeout.status).toBe('ended');
    await expect(next).toHaveText(`Lock ${first}'s answer`);
    expect(sent).toEqual(['timeoutPlay', 'timeoutPause', 'timeoutEnd']);
  });

  await test.step('"jabal" suggests rank 9; nothing reaches the game before the lock; answer and DRS arrive together', async () => {
    const entry = turn.getByRole('form', { name: `Answer for ${first}` });
    const framesBefore = gameFrames.length;
    await entry.getByLabel('Answer').fill('jabal');
    const top = entry.getByRole('option').first();
    await expect(top).toContainText('9');
    await expect(top).toContainText(answerOf(GEOGRAPHY, 9));
    await expect(top).toHaveAttribute('aria-selected', 'true');
    await expect(entry.getByRole('option').last()).toHaveText('Not on the list (Wide)');
    await expect(entry.locator('.will-score')).toContainText('−5');
    await entry.getByLabel('DRS').check();
    await expect(entry.locator('.will-score')).toContainText('0');
    await page.waitForTimeout(300);
    expect(sent).toHaveLength(3);
    expect(gameFrames.length).toBe(framesBefore);
    expect(await game.content()).not.toContain(answerOf(GEOGRAPHY, 9));

    const snaps = await watchPlate(game, first);
    await entry.getByLabel('Answer').press('Enter');
    await expect.poll(() => over().calls[first]).toEqual({ text: answerOf(GEOGRAPHY, 9), result: { kind: 'rank', rank: 9 }, drs: true });
    const plate = game.locator(`.unit[data-unit="${first}"]`);
    await expect(plate.locator('.unit-said')).toHaveText(answerOf(GEOGRAPHY, 9));
    await expect(plate.locator('.drs')).toHaveCount(1);
    for (const s of await snaps()) if (s.said) expect(s.drs, 'the words never show without their DRS').toBe(1);
  });

  await test.step('dragging a row from the key fills the entry', async () => {
    const entry = turn.getByRole('form', { name: `Answer for ${second}` });
    await key.locator('.key-row[data-rank="3"]').dragTo(entry.getByLabel('Answer'));
    await expect(entry.getByLabel('Answer')).toHaveValue(answerOf(GEOGRAPHY, 3));
    await expect(entry.locator('[role="option"][aria-selected="true"]')).toContainText(answerOf(GEOGRAPHY, 3));
    await expect(entry.locator('.will-score')).toContainText('+3');
    expect(sent).toHaveLength(4);
    await entry.getByRole('button', { name: 'Lock', exact: true }).click();
    await expect.poll(() => over().calls[second]?.result).toEqual({ kind: 'rank', rank: 3 });
  });

  await test.step('Timed out asks twice, scores −2, and the card arrives with no further press', async () => {
    const entry = turn.getByRole('form', { name: `Answer for ${third}` });
    await entry.getByRole('button', { name: 'Timed out' }).click();
    await page.waitForTimeout(300);
    expect(over().calls[third], 'one click only arms it').toBeUndefined();
    const before = sent.length;
    await entry.getByRole('button', { name: 'Confirm Timed out (−2)' }).click();
    await expect.poll(() => over().calls[third]?.result).toEqual({ kind: 'timedOut' });
    await expect(next).toHaveText('Light up');
    await expect(game.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BUSY_MS + 2_000 });
    expect(sent.slice(before), 'nothing between the last lock and the card').toEqual(['timeOut']);
    expect(runsFor(over().calls[third]!, over())).toBe(-2);
    await expect(turn.locator(`.bat-row[data-unit="${third}"] .worth`)).toHaveText('−2');
    await page.waitForTimeout(CARD_BUSY_MS);
  });

  await test.step('Fix changes the game text once', async () => {
    const snaps = await watchPlate(game, second);
    await turn.locator(`.bat-row[data-unit="${second}"]`).getByRole('button', { name: 'Fix' }).click();
    const fix = turn.getByRole('form', { name: `Fix ${second}'s answer` });
    await expect(fix.getByLabel('Answer')).toHaveValue(answerOf(GEOGRAPHY, 3));
    await fix.getByLabel('Answer').fill('Nobody on it');
    await fix.getByRole('option', { name: 'Not on the list (Wide)' }).click();
    await fix.getByRole('button', { name: 'Save fix' }).click();
    await expect.poll(() => over().calls[second]).toEqual({ text: 'Nobody on it', result: { kind: 'wide' }, drs: false });
    await expect(game.locator(`.unit[data-unit="${second}"] .unit-said`)).toHaveText('Nobody on it');
    expect((await snaps()).map((s) => s.said)).toEqual(['Nobody on it']);
    expect(sent.filter((c) => c === 'fixLock')).toHaveLength(1);
    await expect(next).toHaveText('Light up');
  });

  await test.step('the reveal steps follow Next', async () => {
    const steps = turn.locator('.steps li');
    await expect(steps).toHaveCount(6);
    await expect(steps.nth(0)).toHaveClass(/now/);
    await next.click();
    await expect.poll(() => over().lit).toBe(true);
    await expect(steps.nth(0)).toHaveClass(/done/);
    await expect(steps.nth(1)).toHaveClass(/now/);
    await expect(next).toHaveText('Reveal 1 to 3');
  });
});

test('Tea: the leaders, the toss, the pick and the confirm; the Powerplay doubles its over', async ({ page }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, TWO);
    for (let n = 1; n <= TEA_AFTER; n += 1) playOver(send, state, 1);
  });
  expect(state().powerplay!.leader).toBeNull();
  await openAdmin(page, server.url);
  const tea = page.getByRole('region', { name: 'Tea' });
  const next = page.locator('.control-bar .next');

  await expect(tea.locator('.leaders')).toContainText('GULLIES');
  await expect(tea.locator('.leaders')).toContainText('YORKERS');
  await expect(tea.locator('.leaders')).toContainText('toss');
  await tea.getByRole('button', { name: 'Toss for the Powerplay' }).click();
  await expect.poll(() => state().powerplay!.leader).not.toBeNull();
  const leader = state().powerplay!.leader!;
  await expect(tea.locator('.leaders')).toContainText(`${leader} won the toss`);
  await expect(next).toHaveText(`${leader} pick 5, 6 or 7`);

  // Admin sees the themes behind 5–7.
  const themes = state().order!.overs;
  const pick = (n: number) => tea.locator(`.pp-pick[data-over="${n}"]`);
  for (const n of [5, 6, 7]) await expect(pick(n)).toContainText(themes[n - 1]!);
  await pick(5).click();
  await expect.poll(() => state().powerplay!.pick).toBe(5);
  await expect(pick(5)).toHaveAttribute('aria-pressed', 'true');
  await expect(next).toHaveText('Confirm the Powerplay');
  await tea.getByRole('button', { name: 'Confirm the Powerplay' }).click();
  await expect.poll(() => state().powerplay!.confirmed).toBe(true);

  await page.waitForTimeout(FLIP_MS + 100);
  await expect(next).toHaveText('Start over 5');
  await next.click();
  await expect.poll(() => currentOver(state())!.n).toBe(5);
  expect(currentOver(state())!.powerplay).toBe(true);
  const key = page.getByRole('region', { name: 'Answer key' });
  await expect(key).toContainText('Powerplay ×2');
  await expect(key.locator('.key-row[data-rank="1"] .offer')).toHaveText('+2');
  await expect(key.locator('.key-row[data-rank="7"] .offer')).toHaveText('+20');
  await expect(key.locator('.key-row[data-rank="8"] .offer')).toHaveText('−10');
});

test('a level final runs the Super Ball from admin; close of play writes history', async ({ page }) => {
  const { server, data, state } = await serve((send, state) => {
    setUp(send, TWO);
    for (let n = 1; n <= OVERS; n += 1) {
      if (n === TEA_AFTER + 1) takeTea(send, state, 6);
      playOver(send, state, 1);
    }
  });
  expect(state().result).toEqual({ kind: 'superBall', contenders: ['GULLIES', 'YORKERS'] });
  await openAdmin(page, server.url);
  const result = page.getByRole('region', { name: 'The result' });
  const next = page.locator('.control-bar .next');
  await expect(result.locator('.result-line')).toHaveText('Level: the Super Ball decides between GULLIES and YORKERS');
  await expect(next).toHaveText('Start the Super Ball');
  await next.click();
  await expect.poll(() => state().scene).toBe('superBall');

  const key = page.getByRole('region', { name: 'Answer key' });
  await expect(key).toContainText(sample.superBall.text);
  const [a, b] = state().superBall!.order as [string, string];
  const turn = page.getByRole('region', { name: 'The turn' });
  let entry = turn.getByRole('form', { name: `Answer for ${a}` });
  await expect(entry.getByLabel('DRS')).toHaveCount(0);
  await entry.getByLabel('Answer').fill(sample.superBall.ranks[0].answer);
  await entry.getByLabel('Answer').press('Enter');
  await expect.poll(() => state().superBall!.calls[a]?.result).toEqual({ kind: 'rank', rank: 1 });
  entry = turn.getByRole('form', { name: `Answer for ${b}` });
  await entry.getByLabel('Answer').fill('qqqq');
  await expect(entry.getByRole('option').first()).toHaveText('Not on the list (Wide)');
  await entry.getByLabel('Answer').press('Enter');
  await expect.poll(() => state().superBall!.calls[b]?.result).toEqual({ kind: 'wide' });

  await expect(next).toHaveText('Reveal the Super Ball');
  await next.click();
  await expect.poll(() => state().scene).toBe('final');
  await expect(result.locator('.result-line')).toHaveText(`${a} win the Super Ball`);
  await expect(result.locator('.crown')).toHaveCount(1);

  await page.waitForTimeout(ROLL_MAX_MS + 100);
  await expect(next).toHaveText('Close of play');
  await next.click();
  await expect.poll(() => state().scene).toBe('closed');
  await expect(result).toContainText('saved to history');
  const history = new Store(join(data, 'store')).tests;
  expect(history).toHaveLength(1);
  expect(history[0]!.set).toBe(SET_ID);
  expect(history[0]!.outcome).toEqual({ kind: 'win', winner: a, margin: 0, by: 'superBall' });
});

test('Playing conditions from the order of play, and back with Next', async ({ page }) => {
  const { server, state } = await serve((send) => setUp(send, TWO));
  await openAdmin(page, server.url);
  await page.getByRole('button', { name: 'Show Playing conditions' }).click();
  await expect.poll(() => state().scene).toBe('conditions');
  const next = page.locator('.control-bar .next');
  await expect(next).toHaveText('Back to the order of play');
  await next.click();
  await expect.poll(() => state().scene).toBe('board');
  await expect(next).toHaveText('Start over 1');
});
