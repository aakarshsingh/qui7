/**
 * The admin page, Phase 9: running a Test from admin. An over (the timeout
 * controls, suggestions, dragging from the key, DRS, Timed out, Fix, and the
 * card arriving by itself), Tea and the Powerplay, the final with the Super
 * Ball and close of play, and Playing conditions. Pages are built into a temp
 * folder and served by the real server; a Test is prepared by writing its
 * log with a fast clock, so only the steps under test run in real time.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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
import { nextAction } from '../../src/shared/game/scenes';
import { runsText } from '../../src/shared/runs';
import { runsFor } from '../../src/shared/scoring';
import { batchBusyMs, CARD_BUSY_MS, FLIP_MS, superBallMs } from '../../src/shared/motion';
import { OVERS, TEA_AFTER, XI } from '../../src/shared/vocab';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
/** The set's public text (questions, figures, fundas); an answer inside it can't be told apart by a scan. */
const PUBLIC_TEXT = JSON.stringify(sample, (k, v) => (k === 'answer' || k === 'aliases' ? undefined : v));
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

/**
 * One whole over: the first unit in calls `rank`, the next `rank` + 1, and so
 * on, since no two share an answer (T22). The order rotates each over, so two
 * units calling the same `rank` over an even number of overs end level.
 */
function playOver(send: Send, state: () => GameState, rank: number) {
  send({ type: 'openOver' });
  send({ type: 'timeoutEnd' });
  for (const [i, u] of currentOver(state())!.order.entries()) {
    const r = ((rank - 1 + i) % XI) + 1;
    send({ type: 'lockAnswer', unit: u, text: `Call ${r}`, rank: r, drs: false });
  }
  // Next through the reveal: the batches, then the Wides if there are any.
  while (nextAction(state())!.command === 'revealBatch') send({ type: 'revealBatch' });
  if (nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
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

/**
 * The contrast of every visible match: its words (or, with `edge`, its border) against
 * what is painted behind it, opacity included. A gradient counts as its first colour.
 */
async function contrast(page: Page, selector: string, edge = false): Promise<{ what: string; ratio: number }[]> {
  return page.locator(selector).evaluateAll((els, edge) => {
    type Rgba = [number, number, number, number];
    const parse = (c: string): Rgba => {
      const [r = 0, g = 0, b = 0, a = 1] = (c.match(/rgba?\([^)]*\)/)?.[0] ?? 'rgba(0,0,0,0)').match(/[\d.]+/g)!.map(Number);
      return [r, g, b, a];
    };
    const mix = (top: Rgba, under: Rgba, alpha = top[3]): Rgba => [0, 1, 2].map((i) => top[i]! * alpha + under[i]! * (1 - alpha)).concat(1) as Rgba;
    const behind = (el: Element | null): Rgba => {
      if (!el) return [0, 0, 0, 1];
      const s = getComputedStyle(el);
      const image = s.backgroundImage.startsWith('linear-gradient') ? parse(s.backgroundImage) : ([0, 0, 0, 0] as Rgba);
      return mix(image, mix(parse(s.backgroundColor), behind(el.parentElement)));
    };
    const light = ([r, g, b]: Rgba) => {
      const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    return els
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        let opacity = 1;
        for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
        const ground = behind(edge ? el.parentElement : el);
        const ink = parse(edge ? getComputedStyle(el).borderTopColor : getComputedStyle(el).color);
        const [hi, lo] = [light(mix(ink, ground, ink[3] * opacity)), light(ground)].sort((a, b) => b - a) as [number, number];
        return { what: `${el.className}: ${el.textContent}`, ratio: (hi + 0.05) / (lo + 0.05) };
      });
  }, edge);
}

async function expectContrast(page: Page, selector: string, least: number, edge = false) {
  const all = await contrast(page, selector, edge);
  expect(all.length, `${selector} is on the page`).toBeGreaterThan(0);
  expect(all.filter((c) => c.ratio < least), `${selector}: at least ${least}:1`).toEqual([]);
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
  test.setTimeout(150_000);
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
  // Views only: the link's heartbeat (`pong`, Phase 13B) carries no game data.
  game.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      const payload = String(f.payload);
      if (JSON.parse(payload).type === 'view') gameFrames.push(payload);
    }),
  );
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-stage="question"]')).toBeVisible();

  const sent = watchCommands(page);
  await openAdmin(page, server.url);
  const next = page.locator('.control-bar .next');
  const turn = page.getByRole('region', { name: 'The turn' });
  const lockIns = page.getByRole('region', { name: 'Lock-ins' });
  const runs = page.getByRole('region', { name: 'Runs' });
  const key = page.getByRole('region', { name: 'Answer key' });
  /** A unit's runs before this over, as the Runs table writes them (a total has no plus), plus `more`. */
  const runsBefore = (name: string, more = 0) => {
    const n = state().overs.slice(0, -1).reduce((sum, o) => sum + runsFor(o.calls[name]!, o), more);
    return n < 0 ? `−${-n}` : String(n);
  };

  await test.step('the key: ranks 1–11 with figures, aliases and runs, then the near misses', async () => {
    await expect(key).toContainText(sample.questions[GEOGRAPHY].text);
    await expect(key.locator('.key-row:not(.near)')).toHaveCount(11);
    await expect(key.locator('.key-row.near')).toHaveCount(sample.questions[GEOGRAPHY].nearMisses.length);
    await expect(key.locator('.key-row[data-rank="9"] .ans')).toHaveText(answerOf(GEOGRAPHY, 9));
    await expect(key.locator('.key-row[data-rank="1"] .offer')).toHaveText('+1');
    await expect(key.locator('.key-head .sub'), 'no box to fill yet').not.toContainText('answer box');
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
    const box = entry.getByLabel('Answer');
    const lockButton = entry.getByRole('button', { name: 'Lock', exact: true });
    const framesBefore = gameFrames.length;
    expect(await box.getAttribute('placeholder')).toContain('click or drag');
    // The crease count runs from the timeout's end, for admin only.
    await expect(entry.locator('.crease')).toHaveText(/^0:0\d$/);
    // An empty box picks nothing, not even the Wide option; one letter picks nothing either.
    await expect(entry.getByRole('option', { selected: true })).toHaveCount(0);
    await expect(lockButton).toBeDisabled();
    await box.fill('j');
    await expect(entry.getByRole('option').first()).toBeVisible();
    await expect(entry.getByRole('option', { selected: true })).toHaveCount(0);
    await expect(lockButton).toBeDisabled();
    await box.press('Enter');
    await box.fill('jabal');
    const top = entry.getByRole('option').first();
    await expect(top).toContainText('9');
    await expect(top).toContainText(answerOf(GEOGRAPHY, 9));
    await expect(top).toHaveAttribute('aria-selected', 'true');
    await expect(entry.getByRole('option').last()).toHaveText('Not on the list (Wide)');
    // The list belongs to the box, for a screen reader too.
    await expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(await box.getAttribute('aria-controls')).toBe(await entry.getByRole('listbox').getAttribute('id'));
    expect(await box.getAttribute('aria-activedescendant')).toBe(await top.getAttribute('id'));
    await expect(entry.locator('.will-score')).toContainText('−5');
    // Picking folds the list away; the note already says the rank and runs. Typing opens it again.
    await top.click();
    await expect(entry.getByRole('option')).toHaveCount(0);
    await expect(box).toHaveAttribute('aria-expanded', 'false');
    await expect(box).toHaveValue(answerOf(GEOGRAPHY, 9));
    await expect(entry.locator('.will-score')).toContainText('Rank 9');
    await entry.getByLabel('DRS').check();
    await expect(entry.locator('.will-score')).toContainText('0');
    await box.press('End');
    await box.press('Backspace');
    await expect(entry.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    await expect(entry.getByRole('option').first()).toContainText(answerOf(GEOGRAPHY, 9));
    await page.waitForTimeout(300);
    expect(sent).toHaveLength(3);
    expect(gameFrames.length).toBe(framesBefore);
    expect(await game.content()).not.toContain(answerOf(GEOGRAPHY, 9));

    const snaps = await watchPlate(game, first);
    await box.press('Enter');
    await expect.poll(() => over().calls[first]).toEqual({ text: answerOf(GEOGRAPHY, 9), result: { kind: 'rank', rank: 9 }, drs: true });
    const plate = game.locator(`.unit[data-unit="${first}"]`);
    await expect(plate.locator('.unit-said')).toHaveText(answerOf(GEOGRAPHY, 9));
    await expect(plate.locator('.drs')).toHaveCount(1);
    for (const s of await snaps()) if (s.said) expect(s.drs, 'the words never show without their DRS').toBe(1);
  });

  await test.step('the crease count restarts with each turn, survives a reload and never reaches the game', async () => {
    const seconds = async () => {
      const [m, s] = (await turn.locator('.entry .crease').textContent())!.split(':').map(Number);
      return m! * 60 + s!;
    };
    await expect(turn.getByRole('form', { name: `Answer for ${second}` }).locator('.crease')).toHaveText(/^0:0[0-2]$/);
    await expect.poll(seconds, { timeout: 5_000 }).toBeGreaterThanOrEqual(3);
    const before = await seconds();
    await page.reload();
    await openAdmin(page, server.url);
    await expect(turn.locator('.entry .crease')).toBeVisible();
    expect(await seconds(), 'counted from the server, not the reload').toBeGreaterThanOrEqual(before);
    expect(gameFrames.length).toBeGreaterThan(0);
    for (const frame of gameFrames) expect(frame).not.toContain('turnSince');
    await expect(game.locator('.crease')).toHaveCount(0);
  });

  await test.step('ordered by use: the entry over the key on the left, lock-ins and runs on the right; one Runs column', async () => {
    const at = async (l: typeof turn) => (await l.boundingBox())!;
    const [entry, keyBox, locks, runsBox] = [await at(turn), await at(key), await at(lockIns), await at(runs)];
    expect(entry.y).toBeLessThan(keyBox.y);
    expect(keyBox.x).toBe(entry.x);
    expect(locks.x).toBeGreaterThan(entry.x + entry.width);
    expect(locks.y).toBeLessThan(runsBox.y);
    await expect(runs.locator('th')).toHaveText(['', 'Unit', 'Runs', 'Thalas', 'DRS']);
    // A locked call the room hasn't seen scored isn't in it yet.
    await expect(runs.locator('tr', { hasText: first }).locator('td').nth(2)).toHaveText(runsBefore(first));
  });

  await test.step('a click or a drag from the key fills the entry and folds the list', async () => {
    const entry = turn.getByRole('form', { name: `Answer for ${second}` });
    await key.locator('.key-row[data-rank="5"]').click();
    await expect(entry.getByLabel('Answer')).toHaveValue(answerOf(GEOGRAPHY, 5));
    await expect(entry.getByRole('option')).toHaveCount(0);
    await expect(entry.locator('.will-score')).toContainText('Rank 5');
    // T14: where it lands, plain; what it scores, strong. "Rank 5 · +6", never the same style twice.
    await expect(entry.locator('.will-score .ws-where')).toHaveText('Rank 5');
    await expect(entry.locator('.will-score .ws-runs')).toHaveText('+6');
    await expect(key.locator('.key-head .sub')).toContainText('click or drag a row into the answer box');
    await key.locator('.key-row[data-rank="3"]').dragTo(entry.getByLabel('Answer'));
    await expect(entry.getByLabel('Answer')).toHaveValue(answerOf(GEOGRAPHY, 3));
    await expect(entry.getByRole('option')).toHaveCount(0);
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
    // The card lights up by itself; Next names the first batch (calls on 9 and 3: 1 to 3).
    await expect(next).toHaveText('Reveal 1 to 3');
    await expect(game.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BUSY_MS + 2_000 });
    expect(sent.slice(before), 'nothing between the last lock and the card').toEqual(['timeOut']);
    expect(runsFor(over().calls[third]!, over())).toBe(-2);
    await expect(lockIns.locator(`.bat-row[data-unit="${third}"] .worth`)).toHaveText('−2');
    await page.waitForTimeout(CARD_BUSY_MS);
  });

  await test.step('Fix with no change just closes; Clear empties the box', async () => {
    const fixes = () => sent.filter((c) => c === 'fixLock').length;
    const open = async () => {
      await lockIns.locator(`.bat-row[data-unit="${second}"]`).getByRole('button', { name: 'Fix' }).click();
      return turn.getByRole('form', { name: `Fix ${second}'s answer` });
    };
    let fix = await open();
    await fix.getByRole('button', { name: 'Save fix' }).click();
    await expect(fix).toHaveCount(0);
    fix = await open();
    await fix.getByRole('button', { name: 'Clear' }).click();
    await expect(fix.getByLabel('Answer')).toHaveValue('');
    await expect(fix.getByLabel('Answer')).toBeFocused();
    // A few letters that pick the same answer again: still no change.
    await fix.getByLabel('Answer').fill(answerOf(GEOGRAPHY, 3).slice(0, 5));
    await fix.getByRole('option', { name: new RegExp(answerOf(GEOGRAPHY, 3)) }).click();
    await fix.getByRole('button', { name: 'Save fix' }).click();
    await expect(fix).toHaveCount(0);
    expect(fixes(), 'an unchanged fix sends nothing').toBe(0);
  });

  await test.step('a tap never selects a control\'s words; the answer box stays selectable', async () => {
    await lockIns.locator(`.bat-row[data-unit="${second}"]`).getByRole('button', { name: 'Fix' }).click();
    const fix = turn.getByRole('form', { name: `Fix ${second}'s answer` });
    const select = (css: string) =>
      page.locator(css).first().evaluate((el) => getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect);
    for (const css of ['.control-bar', '.steps', '.batting', '.key-list', '.suggestions', 'button.next']) {
      expect(await select(css), css).toBe('none');
    }
    expect(await fix.getByLabel('Answer').evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none');
    await fix.getByRole('button', { name: 'Cancel' }).click();
    await expect(fix).toHaveCount(0);
  });

  await test.step('Fix changes the game text once', async () => {
    const snaps = await watchPlate(game, second);
    await lockIns.locator(`.bat-row[data-unit="${second}"]`).getByRole('button', { name: 'Fix' }).click();
    const fix = turn.getByRole('form', { name: `Fix ${second}'s answer` });
    await expect(fix.getByLabel('Answer')).toHaveValue(answerOf(GEOGRAPHY, 3));
    await fix.getByLabel('Answer').fill('Nobody on it');
    await fix.getByRole('option', { name: 'Not on the list (Wide)' }).click();
    await fix.getByRole('button', { name: 'Save fix' }).click();
    await expect.poll(() => over().calls[second]).toEqual({ text: 'Nobody on it', result: { kind: 'wide' }, drs: false });
    await expect(game.locator(`.unit[data-unit="${second}"] .unit-said`)).toHaveText('Nobody on it');
    expect((await snaps()).map((s) => s.said)).toEqual(['Nobody on it']);
    expect(sent.filter((c) => c === 'fixLock')).toHaveLength(1);
    // The fix moved a stop: now the calls are 9, a Wide and Timed out.
    await expect(next).toHaveText('Reveal 1 to 7');
  });

  await test.step("the reveal steps are this over's batches; a press during a batch is held and runs after", async () => {
    const steps = turn.locator('.steps li');
    // Geography's over is wherever the order of play put it.
    const n = over().n;
    const close = n === TEA_AFTER ? 'Take Tea' : n === OVERS ? 'To the result' : `Close over ${n}`;
    await expect(steps).toHaveText(['Reveal 1 to 7', 'Reveal 8 to 9', 'Reveal 10 to 11', 'Show the Wides', close]);
    await expect(steps.nth(0)).toHaveClass(/now/);
    await expect(runs.locator('th')).toHaveText(['', 'Unit', 'On screen', 'After the reveal', 'Thalas', 'DRS']);
    const out = runs.locator('tr', { hasText: third }).locator('td');
    await expect(out.nth(2)).toHaveText(runsBefore(third));
    await expect(out.nth(3)).toHaveText(runsBefore(third, -2));
    expect(over().lit, 'lit by itself, no Light up').toBe(true);
    await next.click();
    await expect.poll(() => over().revealed).toBe(7);
    await expect(steps.nth(0)).toHaveClass(/done/);
    await expect(steps.nth(1)).toHaveClass(/now/);
    // Rows 1 to 7 are still turning on the game: this press is held, not refused.
    await next.click();
    await expect(next).toHaveText('Reveal 8 to 9 · on its way');
    await expect(page.locator('.notice')).toHaveCount(0);
    await expect.poll(() => over().revealed, { timeout: batchBusyMs(7) + 2_000 }).toBe(9);
    await expect(steps.nth(2)).toHaveClass(/now/);
    await expect(next).toHaveText('Reveal 10 to 11');
    expect(await page.locator('.batting .worth .minus').first().evaluate((m) => getComputedStyle(m).color), 'a minus is salmon').toBe('rgb(255, 179, 161)');
    await page.waitForTimeout(batchBusyMs(2));
    await next.click();
    await expect.poll(() => over().revealed).toBe(11);
    await page.waitForTimeout(batchBusyMs(2));
    await next.click();
    await expect.poll(() => over().wides).toBe(true);
    // Fully revealed: the two agree, so one column again.
    await expect(runs.locator('th')).toHaveText(['', 'Unit', 'Runs', 'Thalas', 'DRS']);
    await expect(out.nth(2)).toHaveText(runsBefore(third, -2));
  });
});

test('colours: Timed out is red; faint words, played overs, control edges and the refused key can be read', async ({ page, context }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, TWO);
    playOver(send, state, 1);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  await openAdmin(page, server.url);
  // The page's own rules win over the shared ones.
  const red = await page.getByRole('button', { name: 'Timed out' }).evaluate((b) => ({ words: getComputedStyle(b).color, edge: getComputedStyle(b).borderTopColor }));
  expect(red).toEqual({ words: 'rgb(255, 179, 161)', edge: 'rgb(224, 96, 108)' });
  await expectContrast(page, '.strip .slot.played span, .strip .slot.played b, .strip .tea', 4.5);
  await expectContrast(page, '.key-row .rk, .key-row.near .offer, .key-head .sub, .runs-table th, .runs-table .pos, .crease', 4.5);
  await expectContrast(page, '.entry input.answer, .admin .secondary', 3, true);
  await page.locator('.entry input.answer').fill('zzz');
  await expect(page.locator('.suggestions li[aria-selected=true]')).toHaveText(/Wide/);
  await expectContrast(page, '.suggestions li, .will-score, .entry .primary', 4.5);
  await page.locator('.entry input.answer').fill('');
  // The hint in the box is the same faint colour.
  const faint = await page.locator('.key-head .sub').evaluate((el) => getComputedStyle(el).color);
  expect(await page.locator('.entry input.answer').evaluate((el) => getComputedStyle(el, '::placeholder').color)).toBe(faint);
  // This turn began a day ago: the crease count stops at 59:59.
  await expect(page.locator('.crease')).toHaveText('59:59');
  // The steps still to come, on the card.
  for (const u of currentOver(state())!.order) {
    const outcome = server.session.command({ type: 'lockAnswer', unit: u, text: 'Nobody', rank: null, drs: false, seq: state().seq }, 'admin');
    expect(outcome.ok).toBe(true);
  }
  await expect(page.locator('.steps li').first()).toBeVisible();
  await expectContrast(page, '.steps li', 4.5);

  // The game's faint words too.
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-stage="card"]')).toBeVisible();
  await expectContrast(game, '.sc-rank, .q-source, .sc-wides-k', 4.5);

  // A keyed server refuses a wrong key, and says so legibly.
  const keyedData = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(keyedData);
  const keyed = await startServer({ port: 0, dataDir: keyedData, staticRoot: out, setDirs: [SAMPLE_DIR], adminKey: 'a-key-for-this-test' });
  servers.push(keyed);
  await page.goto(`${keyed.url}/admin/`);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await page.getByRole('textbox', { name: 'Admin key' }).fill('wrong');
  await page.getByRole('textbox', { name: 'Admin key' }).press('Enter');
  await expect(page.locator('.refused')).toBeVisible();
  await expectContrast(page, '.lock-screen .refused, .lock-screen .hint', 4.5);
  await expectContrast(page, '.lock-screen input', 3, true);
});

test('the entry and all 11 rows fit a laptop, even with an alias on every row and three rows called', async ({ page }) => {
  const SPORTS = 'SAMPLE Sports';
  expect(sample.questions[SPORTS].ranks.every((r: { aliases: string[] }) => r.aliases.length > 0)).toBe(true);
  const { server } = await serve((send, state) => {
    setUp(send, [...THREE, unit('SILLYMIDOFFSIDES', ['Esha'])]);
    const at = state().order!.overs.indexOf(SPORTS) + 1;
    for (let n = 1; n < at; n += 1) {
      if (n === TEA_AFTER + 1) takeTea(send, state, at === 5 ? 6 : 5);
      playOver(send, state, 1);
    }
    if (at === TEA_AFTER + 1) takeTea(send, state, 6);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    // Three calls on three lines of the two-column key.
    for (const [i, u] of currentOver(state())!.order.slice(0, 3).entries()) {
      const rank = [1, 5, 9][i]!;
      send({ type: 'lockAnswer', unit: u, text: answerOf(SPORTS, rank), rank, drs: true });
    }
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openAdmin(page, server.url);
  await page.evaluate(() => document.fonts.ready);
  const key = page.locator('.key-list[aria-label="The XI"]');
  expect(await key.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(800);
  // A called row says who has it in the alias's place. An alias still finds a free row; a held one is refused (T22).
  await expect(key.locator('.key-row.called .caller:visible')).toHaveCount(3);
  await expect(key.locator('.key-row .aka:visible')).toHaveCount(8);
  await page.locator('.entry input.answer').fill(sample.questions[SPORTS].ranks[1].aliases[0]);
  await expect(page.getByRole('option').first()).toContainText(answerOf(SPORTS, 2));
  await page.locator('.entry input.answer').fill(sample.questions[SPORTS].ranks[0].aliases[0]);
  await expect(page.locator('.entry .will-score')).toHaveText(/ (have|has) that answer$/);
});

test('a team that has used its DRS sees "DRS used" in words', async ({ page }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, TWO);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    for (const u of currentOver(state())!.order) send({ type: 'lockAnswer', unit: u, text: 'Nobody', rank: null, drs: true });
    while (nextAction(state())!.command === 'revealBatch') send({ type: 'revealBatch' });
    if (nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
    send({ type: 'closeOver' });
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  await openAdmin(page, server.url);
  const entry = page.getByRole('form', { name: `Answer for ${currentOver(state())!.order[0]}` });
  await expect(entry.locator('.drs-used')).toHaveText('DRS used');
  await expect(entry.getByLabel('DRS')).toHaveCount(0);
});

test('the host\'s note: shown, replaced, and hidden even after the box is cleared', async ({ page, context }) => {
  const { server } = await serve((send) => {
    setUp(send, TWO);
    send({ type: 'openOver' });
  });
  await openAdmin(page, server.url);
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  const popups = page.getByRole('group', { name: 'Pop-ups' });
  const box = popups.getByLabel('Your note');
  const note = () => server.session.popupUp();

  await box.fill('Acting  mayors count');
  await popups.getByRole('button', { name: 'Show note' }).click();
  await expect.poll(note).toEqual({ kind: 'note', text: 'Acting mayors count' });
  await expect(game.locator('.popup-note')).toHaveText('Acting mayors count');
  await expect(popups.getByRole('button', { name: 'Show note' }), 'the box holds the note up, double space and all').toHaveCount(0);

  await box.fill('Spelling counts');
  await popups.getByRole('button', { name: 'Show note' }).click();
  await expect.poll(note).toEqual({ kind: 'note', text: 'Spelling counts' });

  await box.fill('');
  await expect(popups.getByRole('button', { name: 'Show note' })).toHaveCount(0);
  await popups.getByRole('button', { name: 'Hide note' }).click();
  await expect.poll(note).toBeNull();
  await expect(game.locator('.popup')).toHaveCount(0);
  await expect(popups.getByRole('button', { name: 'Show note' })).toBeVisible();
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
  // A solo player picks, a team pick: the toss decides which.
  const picks = state().units.find((u) => u.name === leader)!.kind === 'solo' ? 'picks' : 'pick';
  await expect(next).toHaveText(`${leader} ${picks} 5, 6 or 7`);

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

test('a level final runs the Super Ball from admin; close of play writes history', async ({ page, context }) => {
  test.setTimeout(60_000);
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
  // A solo player wins, a team win.
  const wins = state().units.find((u) => u.name === a)!.kind === 'solo' ? 'wins' : 'win';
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
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-scene="superBall"]')).toBeVisible();
  await next.click();
  await expect.poll(() => state().scene).toBe('final');
  // T18: the room sees why: each contender's Super Ball runs beside the level totals, and the Wide on its line.
  const board = game.locator('[data-scene="superBall"]');
  await expect(board.locator('.k-over')).toHaveText('Super Ball');
  await expect(board.locator(`.unit[data-unit="${a}"] .chip`)).toHaveText('+1');
  await expect(board.locator(`.unit[data-unit="${b}"] .chip`)).toHaveText('−2', { timeout: superBallMs(11, 1, true) + 2_000 });
  // Seen, not only there: each chip clear of its name board.
  for (const u of [a, b]) {
    const chip = (await board.locator(`.unit[data-unit="${u}"] .chip`).boundingBox())!;
    const name = (await board.locator(`.unit[data-unit="${u}"] .unit-board`).boundingBox())!;
    expect(chip.x, `${u}'s Super Ball runs clear of the name`).toBeGreaterThanOrEqual(name.x + name.width);
  }
  await expect(board.locator('.sc-wides-list')).toContainText('qqqq');
  await expect(board.locator('.sc-wide-by')).toHaveText(`(${b})`);
  await game.close();
  await expect(result.locator('.result-line')).toHaveText(`${a} ${wins} the Super Ball`);
  await expect(result.locator('.crown')).toHaveCount(1);

  while (server.session.busy()) await page.waitForTimeout(100);
  await expect(next).toHaveText('Close of play');
  await next.click();
  await expect.poll(() => state().scene).toBe('closed');
  await expect(result).toContainText('saved to history');
  const history = new Store(join(data, 'store')).tests;
  expect(history).toHaveLength(1);
  expect(history[0]!.set).toBe(SET_ID);
  expect(history[0]!.outcome).toEqual({ kind: 'win', winner: a, margin: 0, by: 'superBall' });

  // The result card, from Close of play: reworded, then downloaded as a picture.
  await page.getByRole('button', { name: 'Make the result card' }).click();
  await expect(page.locator('.rc h1')).toHaveText(`${a} ${wins} the Super Ball`);
  await page.getByLabel('Award').first().fill('Made-up Medal');
  await expect(page.locator('.rc-award').first()).toContainText('Made-up Medal');
  const [picture] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download card' }).click()]);
  expect(picture.suggestedFilename()).toMatch(/^qui7-test-1-.*\.png$/);
  const png = readFileSync(await picture.path());
  expect([png.subarray(1, 4).toString(), png.readUInt32BE(16)]).toEqual(['PNG', 1080]);
  expect(png.readUInt32BE(20)).toBeGreaterThanOrEqual(1920);
  expect(png.length, 'not a blank picture').toBeGreaterThan(80_000);
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // Past Tests: here at once, and on admin's first screen once the next Test starts; it opens over by over.
  const past = page.getByRole('region', { name: 'Past Tests' });
  await expect(past.locator('.past-row')).toContainText(`${a} ${wins} the Super Ball`);
  await next.click();
  await expect.poll(() => state().scene).toBe('setup');
  await page.reload();
  await openAdmin(page, server.url);
  // Counted towards a series after the event, then taken out.
  const kept = () => new Store(join(data, 'store')).tests[0]!.series;
  await past.getByRole('button', { name: 'Count towards a series' }).click();
  await past.getByLabel('Series for Test 1').fill('Winter Series');
  await past.getByLabel('Series for Test 1').press('Enter');
  await expect(past.getByRole('button', { name: 'In Winter Series: change' })).toBeVisible();
  expect(kept()).toBe('Winter Series');
  expect(state().scene, 'Enter saved the series and pressed nothing else').toBe('setup');
  await past.getByRole('button', { name: 'In Winter Series: change' }).click();
  await past.getByRole('button', { name: 'Take it out' }).click();
  await expect(past.getByRole('button', { name: 'Count towards a series' })).toBeVisible();
  expect(kept()).toBeNull();
  await past.getByRole('button', { name: /^Open Test 1/ }).click();
  const played = page.getByRole('region', { name: 'Test 1', exact: true });
  await expect(played.locator('.sheet tbody tr')).toHaveCount(OVERS + 1);
  await expect(played.locator('[data-over="superBall"]')).toContainText('qqqq');
  await played.locator('[data-over="superBall"] summary').click();
  await expect(played.locator('[data-over="superBall"] li')).toHaveCount(11);
  await page.keyboard.press('Enter');
  expect(state().scene, 'Enter presses nothing unseen').toBe('setup');
  await played.getByRole('button', { name: 'Back' }).click();
  await expect(past).toBeVisible();
});

test('Playing conditions: Next steps through the slides and back; Undo steps back a slide with no Third umpire', async ({ page, context }) => {
  const { server, state } = await serve((send) => setUp(send, TWO));
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await openAdmin(page, server.url);
  await page.getByRole('button', { name: 'Show Playing conditions' }).click();
  await expect.poll(() => state().scene).toBe('conditions');
  await expect(game.locator('.slide[data-slide="1"]')).toBeVisible();
  const next = page.locator('.control-bar .next');
  const undo = page.locator('.control-bar').getByRole('button', { name: /^Undo/ });
  for (const label of ['Rules 2 of 7: An over', 'Rules 3 of 7: Runs']) {
    await expect(next).toHaveText(label);
    await next.click();
  }
  await expect.poll(() => state().slide).toBe(3);
  await expect(game.locator('.slide[data-slide="3"]')).toBeVisible();
  await expect(undo).toContainText('Rules 3 of 7: Runs');
  await undo.click();
  await expect.poll(() => state().slide).toBe(2);
  await expect(game.locator('.slide[data-slide="2"]')).toBeVisible();
  await expect(game.locator('.rain-cover')).toHaveCount(0);
  await game.waitForTimeout(300);
  await expect(game.locator('.rain-cover'), 'no Third umpire between slides').toHaveCount(0);
  for (const label of ['Rules 3 of 7: Runs', 'Rules 4 of 7: DRS', 'Rules 5 of 7: A Test', 'Rules 6 of 7: Tea and the Powerplay', 'Rules 7 of 7: Thalas and ties']) {
    await expect(next).toHaveText(label);
    await next.click();
  }
  // The sample over comes next; the host who doesn't want it goes back from here, or from any step of it.
  await expect(next).toHaveText('Sample over 1 of 6: The question');
  await next.click();
  await expect(game.locator('.sample-over[data-step="1"]')).toBeVisible();
  await page.locator('.admin-main').getByRole('button', { name: 'Back to the order of play' }).click();
  await expect.poll(() => state().scene).toBe('board');
  await expect(next).toHaveText('Start over 1');
  await expect(game.locator('[data-scene="board"]')).toBeVisible();
});

test('Playing conditions shown by mistake: one press from any slide goes back to the order of play (T21)', async ({ page, context }) => {
  const { server, state } = await serve((send) => setUp(send, TWO));
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await openAdmin(page, server.url);
  await page.getByRole('button', { name: 'Show Playing conditions' }).click();
  await expect.poll(() => state().scene).toBe('conditions');
  await page.locator('.control-bar .next').click();
  await expect.poll(() => state().slide).toBe(2);
  await page.locator('.admin-main').getByRole('button', { name: 'Back to the order of play' }).click();
  await expect.poll(() => state().scene).toBe('board');
  await expect(game.locator('[data-scene="board"]')).toBeVisible();
  await expect(page.locator('.control-bar .next')).toHaveText('Start over 1');
});

/** The game shows over `n` on review: its card as it ended. */
async function checkReview(game: Page, state: () => GameState, n: number) {
  const card = game.locator(`[data-scene="review"][data-over="${n}"]`);
  await expect(card).toBeVisible();
  await expect(card.locator('.review-tag')).toHaveText('Review');
  await expect(card).toContainText(`Over ${n}`);
  const over = state().overs[n - 1]!;
  for (let rank = 1; rank <= 11; rank += 1) {
    await expect(card.locator(`.sc-row[data-rank="${rank}"] .sc-answer`)).toHaveText(answerOf(over.theme, rank));
  }
  // Each plate: what they called, that over's runs, and the total as it stood after it.
  for (const { name } of state().units) {
    const call = over.calls[name]!;
    const plate = card.locator(`.unit[data-unit="${name}"]`);
    await expect(plate.locator('.unit-said')).toHaveText(call.text);
    await expect(plate.locator('.chip')).toHaveCount(1);
    const total = state().overs.slice(0, n).reduce((sum, o) => sum + runsFor(o.calls[name]!, { powerplay: o.powerplay }), 0);
    await expect(plate.locator('.tins')).toHaveAttribute('aria-label', runsText(total, { plus: false }));
  }
  // Nothing from an over not played yet.
  const text = await game.locator('body').innerText();
  for (const theme of Object.keys(sample.questions).filter((t) => !state().overs.some((o) => o.theme === t))) {
    const hidden = [...sample.questions[theme].ranks, ...sample.questions[theme].nearMisses].map((r) => r.answer as string);
    expect(hidden.filter((a) => !PUBLIC_TEXT.includes(a) && text.includes(a)), `${theme} is not played yet`).toEqual([]);
  }
}

test('Over review: from the board, and at Tea mid-pick; it switches, Undo steps back with no Third umpire, a reload keeps it', async ({ page, context }) => {
  test.setTimeout(90_000);
  const { server, state } = await serve((send, state) => {
    setUp(send, TWO);
    for (let n = 1; n <= TEA_AFTER; n += 1) playOver(send, state, n);
    if (state().powerplay!.leader === null) send({ type: 'teaToss' });
    send({ type: 'pickPowerplay', over: 6 });
  });
  const game = await context.newPage();
  await game.setViewportSize({ width: 1280, height: 720 });
  await game.goto(`${server.url}/game/`);
  await openAdmin(page, server.url);
  const next = page.locator('.control-bar .next');
  const undo = page.locator('.control-bar').getByRole('button', { name: /^Undo/ });
  const row = page.getByRole('group', { name: 'Review an over' });
  await expect(row.getByRole('button')).toHaveCount(TEA_AFTER);

  await row.locator('[data-over="2"]').click();
  await expect.poll(() => state().review).toBe(2);
  await checkReview(game, state, 2);
  await game.screenshot({ path: 'test-results/screens/game-15-review-1280.png' });
  await game.setViewportSize({ width: 1920, height: 1080 });
  await game.screenshot({ path: 'test-results/screens/game-15-review-1920.png' });
  await page.screenshot({ path: 'test-results/screens/admin-15-review-tea.png', fullPage: true });
  await expect(next).toHaveText('Back to Tea');
  await expect(page.getByRole('region', { name: 'Tea' }).getByRole('button', { name: 'Confirm the Powerplay' })).toBeDisabled();

  await row.locator('[data-over="3"]').click();
  await expect.poll(() => state().review).toBe(3);
  await checkReview(game, state, 3);
  await expect(undo).toContainText('Review over 3');
  await undo.click();
  await expect.poll(() => state().review).toBe(2);
  await checkReview(game, state, 2);
  await game.waitForTimeout(300);
  await expect(game.locator('.rain-cover'), 'no Third umpire').toHaveCount(0);
  await game.reload();
  await checkReview(game, state, 2);

  await next.click();
  await expect.poll(() => state().review).toBeNull();
  await expect(game.locator('[data-scene="tea"]')).toBeVisible();
  await expect(next).toHaveText('Confirm the Powerplay');
  await next.click();
  await expect.poll(() => state().scene).toBe('board');
  await page.waitForTimeout(FLIP_MS + 100);

  // The board, between overs.
  await row.locator('[data-over="1"]').click();
  await expect.poll(() => state().review).toBe(1);
  await checkReview(game, state, 1);
  await expect(next).toHaveText('Back to the order of play');
  await next.click();
  await expect.poll(() => state().review).toBeNull();
  await expect(next).toHaveText('Start over 5');
  await expect(game.locator('[data-scene="board"]')).toBeVisible();
});

test('Over review at the result, on a phone: any over, then Next goes back to the result, where play can close', async ({ page, context }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, THREE.slice(0, 1));
    for (let n = 1; n <= OVERS; n += 1) {
      if (n === TEA_AFTER + 1) takeTea(send, state, 6);
      playOver(send, state, n);
    }
  });
  expect(state().scene).toBe('final');
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, server.url);
  const next = page.locator('.control-bar .next');
  const row = page.getByRole('group', { name: 'Review an over' });
  await expect(row.getByRole('button')).toHaveCount(OVERS);
  await expect(next).toHaveText('Close of play');
  for (const n of [2, 6]) {
    await row.locator(`[data-over="${n}"]`).click();
    await expect.poll(() => state().review).toBe(n);
    await checkReview(game, state, n);
    await expect(next).toHaveText('Back to the result');
    await expect(page.getByRole('region', { name: 'The result' })).not.toContainText('Next closes play');
  }
  // Over 6 is the Powerplay: even the longest theme and the ×2 mark stay clear of the Review tag.
  const longest = Object.keys(sample.questions).sort((a, b) => b.length - a.length)[0]!;
  const gap = await game.evaluate((theme) => {
    document.querySelector('.review .o-theme')!.textContent = theme;
    return document.querySelector('.review .o-pp')!.getBoundingClientRect().left - document.querySelector('.review-tag')!.getBoundingClientRect().right;
  }, longest);
  expect(gap).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scroll').toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/screens/admin-15-review-result-390.png', fullPage: true });
  await next.click();
  await expect.poll(() => state().review).toBeNull();
  await expect(game.locator('[data-scene="final"]')).toBeVisible();
  await expect(next).toHaveText('Close of play');
  await next.click();
  await expect.poll(() => state().scene).toBe('closed');
  // T12: after Close of play any over can still go back on the game, and Next returns to Close of play.
  await expect(row.getByRole('button')).toHaveCount(OVERS);
  await row.locator('[data-over="3"]').click();
  await expect.poll(() => state().review).toBe(3);
  await checkReview(game, state, 3);
  await expect(next).toHaveText('Back to Close of play');
  await next.click();
  await expect.poll(() => state().review).toBeNull();
  expect(state().scene).toBe('closed');
  await expect(game.locator('[data-scene="final"]')).toBeVisible();
});

test('Bad light: the covers between overs, Resume play once as Next; the clock pause in the timeout; Undo names its step', async ({ page }) => {
  const { server, state } = await serve((send) => setUp(send, TWO));
  await openAdmin(page, server.url);
  const bar = page.locator('.control-bar');
  await expect(bar.getByRole('button', { name: /Rain stops play/ })).toHaveCount(0);
  await expect(bar.locator('.undo')).toContainText('The toss');

  await bar.getByRole('button', { name: 'Bad light' }).click();
  await expect.poll(() => state().covers).toBe(true);
  await expect(bar.getByRole('button', { name: 'Resume play' })).toHaveCount(1);
  await expect(bar.locator('.next')).toHaveText('Resume play');
  await expect(bar.locator('.undo')).toBeDisabled();
  await bar.locator('.next').click();
  await expect.poll(() => state().covers).toBe(false);
  await expect(bar.locator('.undo')).toContainText('Resume play');

  // In the over, with the clock running, Bad light is the clock's own pause: no covers.
  await bar.locator('.next').click(); // Start over 1
  await bar.locator('.next').click(); // Play
  await expect.poll(() => currentOver(state())?.timeout.status).toBe('running');
  await bar.getByRole('button', { name: 'Bad light' }).click();
  await expect.poll(() => currentOver(state())!.timeout.status).toBe('paused');
  expect(state().covers).toBe(false);
  await expect(bar.locator('.undo')).toContainText('Bad light');
});

test('a called near miss is marked on its own row in the key; only calls that match no row are listed below it (T17)', async ({ page }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, THREE);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    const near = sample.questions[over.theme].nearMisses[0];
    const [a, b, c] = over.order as [string, string, string];
    send({ type: 'lockAnswer', unit: a, text: near.answer, rank: near.rank, drs: false });
    send({ type: 'lockAnswer', unit: b, text: 'Nothing like it', rank: null, drs: false });
    send({ type: 'timeOut', unit: c });
  });
  const over = currentOver(state())!;
  const near = sample.questions[over.theme].nearMisses[0];
  const [a, b, c] = over.order as [string, string, string];
  await openAdmin(page, server.url);
  const row = page.locator(`.key-list[aria-label="Near misses"] .key-row[data-rank="${near.rank}"]`);
  await expect(row).toHaveClass(/called/);
  await expect(row.locator('.caller')).toHaveText(a);
  const rest = page.locator('.key-wides');
  await expect(rest).toContainText('Not in the key:');
  await expect(rest).toContainText(b);
  await expect(rest).toContainText(`${c} (Timed out)`);
  await expect(rest).not.toContainText(a);
});

test('words that start no answer are locked as they were said; the close one is only offered (Test 4: Bat was taken for Cat)', async ({ page }) => {
  const { server, state } = await serve((send) => {
    setUp(send, THREE);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  const over = currentOver(state())!;
  const [a, b] = over.order as [string, string, string];
  const meant = sample.questions[over.theme].ranks[2].answer as string;
  const said = `Z${meant.slice(1)}`;
  await openAdmin(page, server.url);
  const entry = page.getByRole('form', { name: `Answer for ${a}` });
  const box = entry.getByRole('combobox', { name: 'Answer' });
  await box.fill(said);
  const options = entry.getByRole('option');
  await expect(options.first()).toHaveText('Not on the list (Wide)');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await expect(options.nth(1)).toContainText(meant);
  await expect(entry.locator('.will-score')).toHaveText(`A Wide · −2 · or did they mean ${meant}?`);
  await box.press('Enter');
  await expect.poll(() => currentOver(state())!.calls[a]).toEqual({ text: said, result: { kind: 'wide' }, drs: false });

  // Only misspelt: one press down takes the answer.
  const second = page.getByRole('form', { name: `Answer for ${b}` });
  await second.getByRole('combobox', { name: 'Answer' }).fill(said);
  await second.getByRole('combobox', { name: 'Answer' }).press('ArrowDown');
  await expect(second.locator('.will-score')).toHaveText('Rank 3 · +3');
  await second.getByRole('combobox', { name: 'Answer' }).press('Enter');
  await expect.poll(() => currentOver(state())!.calls[b]).toEqual({ text: meant, result: { kind: 'rank', rank: 3 }, drs: false });
});

test('one answer, one team: a held row can not be tapped, dragged, suggested or typed in, in a lock or a Fix (T22)', async ({ page }) => {
  const { server, state } = await serve((send, state) => {
    setUp(send, THREE);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    send({ type: 'lockAnswer', unit: over.order[0]!, text: sample.questions[over.theme].ranks[2].answer, rank: 3, drs: false });
  });
  const over = currentOver(state())!;
  const q = sample.questions[over.theme];
  const [a, b, c] = over.order as [string, string, string];
  const held = q.ranks[2].answer as string;
  await openAdmin(page, server.url);
  const entry = page.getByRole('form', { name: `Answer for ${b}` });
  const box = entry.getByRole('combobox', { name: 'Answer' });
  const row = page.locator('.key-list[aria-label="The XI"] .key-row[data-rank="3"]');
  await expect(row).toHaveClass(/called/);
  await expect(row).toHaveAttribute('draggable', 'false');

  // A click on the held row fills nothing; typing it is refused in words, with nothing picked in its place.
  await row.click();
  await expect(box).toHaveValue('');
  await box.fill(held);
  await expect(page.getByRole('option').filter({ hasText: held })).toHaveCount(0);
  await expect(entry.locator('.will-score')).toHaveText(new RegExp(`^${a} (have|has) that answer$`));
  await expect(entry.getByRole('button', { name: 'Lock' })).toBeDisabled();
  await box.press('Enter');
  await expect.poll(() => currentOver(state())!.calls[b]).toBeUndefined();

  // A free row still works.
  await box.fill('');
  await page.locator('.key-list[aria-label="The XI"] .key-row[data-rank="5"]').click();
  await expect(box).toHaveValue(q.ranks[4].answer);
  await entry.getByRole('button', { name: 'Lock' }).click();
  await expect.poll(() => currentOver(state())!.calls[b]?.result).toEqual({ kind: 'rank', rank: 5 });

  // A Fix can't take another team's answer either, and keeps its own on offer.
  await page.getByRole('form', { name: `Answer for ${c}` }).getByRole('combobox', { name: 'Answer' }).fill('Nobody we know');
  await page.getByRole('form', { name: `Answer for ${c}` }).getByRole('button', { name: 'Lock' }).click();
  await expect.poll(() => currentOver(state())!.calls[c]).toBeDefined();
  await page.locator(`.bat-row[data-unit="${b}"]`).getByRole('button', { name: 'Fix' }).click();
  const fix = page.getByRole('form', { name: `Fix ${b}'s answer` });
  const fixBox = fix.getByRole('combobox', { name: 'Answer' });
  await expect(page.locator('.key-list[aria-label="The XI"] .key-row[data-rank="5"]')).toHaveAttribute('draggable', 'true');
  await row.click();
  await expect(fixBox).toHaveValue(q.ranks[4].answer);
  await fixBox.fill(held);
  await expect(fix.locator('.will-score')).toHaveText(new RegExp(`^${a} (have|has) that answer$`));
  await expect(fix.getByRole('button', { name: 'Save fix' })).toBeDisabled();
  expect(currentOver(state())!.calls[b]!.result).toEqual({ kind: 'rank', rank: 5 });
});

test('the sound switch is on admin: on to begin with, a press turns it off for every page, and it stays so after a reload (T24)', async ({ page }) => {
  const { server } = await serve((send) => setUp(send, TWO));
  await openAdmin(page, server.url);
  const toggle = page.locator('.control-bar').getByRole('button', { name: /^Sound/ });
  await expect(toggle).toHaveText('Sound: on');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveText('Sound: off');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(server.session.soundOn()).toBe(false);
  await page.reload();
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.locator('.control-bar').getByRole('button', { name: /^Sound/ })).toHaveText('Sound: off');
});

/** No Third umpire on the game: the covers never go up for a fresh Test (its `seq` falls, but in setup). */
async function noThirdUmpire(game: Page) {
  await expect(game.locator('[data-scene="setup"]')).toBeVisible();
  await game.waitForTimeout(500);
  await expect(game.locator('.rain-cover'), 'no Third umpire').toHaveCount(0);
}

test('Close of play: Next starts the next Test in one press; the teams carried, nothing to undo, the game on its holding screen (T25)', async ({ page, context }) => {
  const { server, data, state } = await serve((send, state) => {
    setUp(send, THREE);
    for (let n = 1; n <= OVERS; n += 1) {
      if (n === TEA_AFTER + 1) takeTea(send, state, 6);
      playOver(send, state, n);
    }
    if (state().result?.kind === 'superBall') {
      send({ type: 'startSuperBall' });
      state().superBall!.order.forEach((u, i) => send({ type: 'lockAnswer', unit: u, text: `Call ${i + 1}`, rank: i + 1, drs: false }));
      send({ type: 'revealSuperBall' });
    }
    send({ type: 'closePlay' });
  });
  expect(state().scene).toBe('closed');
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('.scene:not(.blank)')).toBeVisible();
  await openAdmin(page, server.url);
  const next = page.locator('.control-bar .next');
  await expect(next).toHaveText('Start the next Test');
  await expect(page.locator('.control-bar .discard'), 'Next does it here').toHaveCount(0);
  await next.click();
  await expect.poll(() => state().scene).toBe('setup');
  expect(state().units.map((u) => u.name)).toEqual(THREE.map((u) => u.name));
  expect(state().set).toBeNull();
  await expect(next).toHaveText('Load a question set');
  await expect(page.locator('.control-bar').getByRole('button', { name: /^Undo/ })).toBeDisabled();
  await noThirdUmpire(game);
  expect(readdirSync(join(data, 'backups'))).toEqual([expect.stringMatching(/-test-1-closed\.jsonl$/)]);
});

test('Discard Test mid-over: a press arms it and it stands down after 4 s; a second press ends the Test, its log kept in backups (T25)', async ({ page, context }) => {
  const { server, data, state } = await serve((send, state) => {
    setUp(send, TWO);
    playOver(send, state, 1);
    send({ type: 'openOver' });
  });
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-stage="question"]')).toBeVisible();
  await openAdmin(page, server.url);
  const discard = page.locator('.control-bar .discard');
  await expect(discard).toHaveText('Discard Test');
  await discard.click();
  await expect(discard).toHaveText('Confirm discard');
  await page.waitForTimeout(4_300);
  await expect(discard, 'stood down').toHaveText('Discard Test');
  expect(state().scene).toBe('over');
  await discard.click();
  await expect(discard).toHaveText('Confirm discard');
  await discard.click();
  await expect.poll(() => state().scene).toBe('setup');
  await expect(discard).toHaveCount(0);
  await expect(page.locator('.control-bar .next')).toHaveText('Load a question set');
  await noThirdUmpire(game);
  expect(readdirSync(join(data, 'backups'))).toEqual([expect.stringMatching(/-test-1-discarded\.jsonl$/)]);
});
