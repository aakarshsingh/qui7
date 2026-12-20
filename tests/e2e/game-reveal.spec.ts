/**
 * The game page, Phase 7: the reveal, the Powerplay at Tea, the final, Rain
 * stops play, and the rules (/rules and Playing conditions from one source).
 * Pages are built into a temp folder and served by the real server. To skip
 * the busy windows of overs that aren't under test, a Test is prepared by
 * writing its event log with a fast clock first; the server replays it.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import type { Command } from '../../src/shared/game/commands';
import { currentOver, tallies, type GameState } from '../../src/shared/game/reducer';
import { nextAction, RULE_SLIDES } from '../../src/shared/game/scenes';
import { CLANK_S, DRS_S, FLIP_S, KNOCK_S, LOCK_S, TICK_S } from '../../src/game/sound';
import { PP_HOLD_MS } from '../../src/game/scenes/Powerplay';
import { SAMPLE_QUESTION } from '../../src/shared/sample';
import { batchBusyMs, CARD_BEAT_MS, CARD_BUSY_MS, DRS_MOMENT_MS, FLAP_SETTLE_MS, FLIP_MS, MARK_PAUSE_MS, ROW_INTERVAL_MS, SCORE_MS, SCORE_PAUSE_MS, SORT_STEP_MS, superBallMs } from '../../src/shared/motion';
import { standings } from '../../src/shared/scoring';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SAMPLE_DIR = resolve('data/sample');
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
const ANSWERS: string[] = [
  ...Object.values(sample.questions).flatMap((q: any) => [...q.ranks, ...q.nearMisses].map((r: any) => r.answer)),
  ...sample.superBall.ranks.map((r: any) => r.answer),
];
const roster = JSON.parse(readFileSync(join(SAMPLE_DIR, 'roster-sample.json'), 'utf8'));
const UNITS = (roster.entries as { id: string; kind: 'team' | 'solo'; name: string; members: string[] }[])
  .slice(0, 4)
  .map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members }));
const NAMES = UNITS.map((u) => u.name);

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

/** Writes a Test's log with a clock that jumps a minute per press, so nothing is ever busy. */
function prepare(dataDir: string, script: (send: Send, state: () => GameState) => void) {
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(dataDir, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 60_000) });
  const send: Send = (body) => {
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
  };
  script(send, () => s.state);
  s.close();
}

/** A server over a prepared Test, and a press on its admin. */
async function serve(script: (send: Send, state: () => GameState) => void = () => {}) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  prepare(data, script);
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  const send: Send = (body) => {
    const outcome = server.session.command({ ...body, seq: server.session.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
  };
  return { server, send, state: () => server.session.state };
}

const setUp = (send: Send, series = false) => {
  send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
  send({ type: 'pickUnits', units: UNITS });
  if (series) send({ type: 'setSeries', on: true, name: 'Winter Series' });
  send({ type: 'setOrder' });
  send({ type: 'toss' });
};

/** One whole over; `call` says what each unit answers (a rank, null for a Wide, 'out' for Timed out). */
function playOver(send: Send, state: () => GameState, call: Call) {
  send({ type: 'openOver' });
  send({ type: 'timeoutEnd' });
  for (const unit of currentOver(state())!.order) {
    const c = call(unit);
    if (c === 'out') send({ type: 'timeOut', unit });
    else send({ type: 'lockAnswer', unit, text: c === null ? 'Off the list' : `Call ${c}`, rank: c, drs: false });
  }
  revealAll(send, state);
  send({ type: 'closeOver' });
}

/** Next through the reveal: each batch, then the Wides if there are any. */
function revealAll(send: Send, state: () => GameState) {
  while (nextAction(state())!.command === 'revealBatch') send({ type: 'revealBatch' });
  if (nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
}

/** GULLIES lead clearly: a Thala every over. */
const RANKS: Record<string, number | null> = { GULLIES: 7, YORKERS: 5, BOUNCER: 2, SWEEPER: null };
type Call = (unit: string) => number | null | 'out';
const usual: Call = (unit) => RANKS[unit] ?? null;

function toTea(send: Send, state: () => GameState, call: Call = usual) {
  setUp(send);
  for (let n = 1; n <= 4; n += 1) playOver(send, state, call);
}

function powerplay(send: Send, state: () => GameState, pick: 5 | 6 | 7) {
  if (state().powerplay!.leader === null) send({ type: 'teaToss' });
  send({ type: 'pickPowerplay', over: pick });
  send({ type: 'confirmPowerplay' });
}

/** The answers panel as drawn: units top to bottom with their runs. */
const panel = (page: Page) =>
  page.locator('.answers-panel .unit').evaluateAll((els) =>
    els.map((e) => ({
      unit: (e as HTMLElement).dataset.unit!,
      runs: Number(e.querySelector('.tins')!.getAttribute('aria-label')!.replace('−', '-')),
    })),
  );

const trueRuns = (state: GameState) => Object.fromEntries(standings(tallies(state)).map((s) => [s.name, s.runs]));

test('the reveal: the card lights up by itself, batches to each call, runs, the Thala, DRS struck, Wides, and an undo', async ({ page }) => {
  test.setTimeout(120_000);
  const { server, send, state } = await serve((send, state) => {
    setUp(send);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="answers"]')).toBeVisible();

  const order = currentOver(state())!.order;
  const thala = order[0]!;
  send({ type: 'lockAnswer', unit: order[0]!, text: 'Seventh heaven', rank: 7, drs: false });
  send({ type: 'lockAnswer', unit: order[1]!, text: 'Deep in the tail', rank: 9, drs: true });
  // The DRS moment: the whole screen, with the team's name, then gone; the next press waits for it (first-game feedback 6).
  await expect(page.locator('.drs-moment')).toContainText(order[1]!);
  await page.waitForTimeout(DRS_MOMENT_MS);
  await expect(page.locator('.drs-moment')).toHaveCount(0);
  send({ type: 'lockAnswer', unit: order[2]!, text: 'Off the list', rank: null, drs: false });
  send({ type: 'lockAnswer', unit: order[3]!, text: 'Safe second', rank: 2, drs: false });

  await test.step('The card arrives and lights up by itself: lamps on the called rows and the Wides line, no names', async () => {
    await expect(page.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BUSY_MS + 2_000 });
    await expect(page.locator('.sc-row .plate.lamp.lit')).toHaveCount(3);
    const lit = await page.locator('.sc-row .plate.lamp.lit').evaluateAll((els) => els.map((e) => e.closest('.sc-row')!.getAttribute('data-rank')));
    expect(lit.sort()).toEqual(['2', '7', '9']);
    await expect(page.locator('.sc-wides .plate.lamp.lit')).toHaveCount(1);
    const card = (await page.locator('.scorecard').textContent())!;
    for (const name of NAMES) expect(card).not.toContain(name);
    for (const answer of ANSWERS) expect(card).not.toContain(answer);
  });

  const sortedByRuns = async () => {
    const rows = await panel(page);
    for (let i = 1; i < rows.length; i += 1) expect(rows[i - 1]!.runs).toBeGreaterThanOrEqual(rows[i]!.runs);
    return rows;
  };

  await test.step('Batches: 1 to 2; 3 to 7 pressed early and held (the Thala); 8 to 9 (DRS struck); the rest of the tail', async () => {
    await page.waitForTimeout(CARD_BUSY_MS);
    send({ type: 'revealBatch' });
    // Pressed while rows 1 to 2 turn: held, and run as soon as they're done.
    send({ type: 'revealBatch' });
    expect(server.session.heldLabel()).toBe('Reveal 3 to 7');
    // The called row keeps the room waiting.
    await page.waitForTimeout(ROW_INTERVAL_MS + 250);
    await expect(page.locator('.sc-row[data-rank="2"] .plate.about')).toHaveCount(1);
    await expect(page.locator('.sc-row[data-rank="2"] .plate.hit')).toHaveCount(0);
    await page.waitForTimeout(MARK_PAUSE_MS);
    await expect(page.locator('.sc-row[data-rank="2"] .plate.hit')).toHaveCount(1);
    // The runs are up on the team's line; its total waits out the pause.
    await expect(page.locator(`.unit[data-unit="${order[3]}"] .chip`)).toHaveText('+2');
    expect((await panel(page)).map((r) => r.runs)).toEqual([0, 0, 0, 0]);
    await expect(page.locator('.sc-row[data-rank="3"] .sc-answer')).toHaveCount(0);
    await expect(page.locator(`.unit[data-unit="${order[3]}"] .tins`)).toHaveAttribute('aria-label', '2');
    await expect(page.locator('.sc-row[data-rank="7"] .plate.hit')).toHaveCount(1, { timeout: batchBusyMs(2, { marked: 1 }) + batchBusyMs(5, { marked: 1 }) });
    expect(server.session.heldLabel()).toBeNull();
    await page.waitForTimeout(SCORE_MS);
    await expect(page.locator(`.answers-panel .unit[data-unit="${thala}"] .jersey`)).toHaveCount(1);
    expect((await panel(page)).map((r) => [r.unit, r.runs]), 'batting order until every score is in').toEqual([[order[0], 10], [order[1], 0], [order[2], 0], [order[3], 2]]);

    send({ type: 'revealBatch' });
    await page.waitForTimeout(batchBusyMs(2, { marked: 1 }));
    await expect(page.locator('.sc-row .sc-answer')).toHaveCount(9);
    const chip = page.locator(`.answers-panel .unit[data-unit="${order[1]}"] .chip`);
    await expect(chip.locator('s')).toHaveText('−5');
    await expect(chip).toContainText('0');

    send({ type: 'revealBatch' });
    await page.waitForTimeout(batchBusyMs(2));
    await expect(page.locator('.sc-row .sc-answer')).toHaveCount(11);
    expect((await panel(page)).map((r) => r.unit), 'the Wides are still to come').toEqual(order);
  });

  await test.step('Undo after a reveal: the Third umpire covers it, and no row un-flips in view', async () => {
    await page.evaluate(() => {
      const w = window as unknown as { unflips: boolean[] };
      w.unflips = [];
      let answers = document.querySelectorAll('.sc-answer').length;
      new MutationObserver(() => {
        const now = document.querySelectorAll('.sc-answer').length;
        if (now < answers) w.unflips.push(document.querySelector('.rain-cover') !== null);
        answers = now;
      }).observe(document.body, { subtree: true, childList: true });
    });
    expect(server.session.undo(server.session.state.seq).ok).toBe(true);
    await expect(page.locator('.rain-cover')).toBeVisible();
    await expect(page.locator('.rain-cover')).toHaveAttribute('data-cover', 'umpire');
    await expect(page.locator('.rain-cover')).toContainText('Third umpire');
    await page.screenshot({ path: 'test-results/screens/game-third-umpire-1920.png' });
    await expect(page.locator('.rain-cover')).toHaveCount(0, { timeout: 8_000 });
    await expect(page.locator('.sc-row .sc-answer')).toHaveCount(9);
    const unflips = await page.evaluate(() => (window as unknown as { unflips: boolean[] }).unflips);
    expect(unflips.length).toBeGreaterThan(0);
    expect(unflips.every(Boolean)).toBe(true);
  });

  await test.step('The rest of the tail again, then the Wides line; totals equal the scoring module', async () => {
    send({ type: 'revealBatch' });
    await page.waitForTimeout(batchBusyMs(2));
    send({ type: 'showWides' });
    await page.waitForTimeout(batchBusyMs(1, { scores: true, moves: 2 }));
    await expect(page.locator('.sc-wides')).toContainText('Off the list');
    await expect(page.locator('.sc-wides')).toContainText(order[2]!);
    // T8, T9: one Wide reads "WIDES: the words (TEAM)", the team set apart, smaller and fainter than the words.
    await expect(page.locator('.sc-wides-k')).toHaveText('Wides:');
    await expect(page.locator('.sc-wide i')).toHaveText('Off the list');
    await expect(page.locator('.sc-wide-by')).toHaveText(`(${order[2]})`);
    const [words, by] = await Promise.all(['.sc-wide i', '.sc-wide-by'].map((q) => page.locator(q).evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), opacity: Number(getComputedStyle(el).opacity) }))));
    expect(by!.size).toBeLessThan(words!.size);
    expect(by!.opacity).toBeLessThan(1);
    const shown = Object.fromEntries((await sortedByRuns()).map((r) => [r.unit, r.runs]));
    expect(shown).toEqual(trueRuns(state()));
    expect(shown[order[1]!]).toBe(0); // DRS turned the tail into 0
  });
});

/** Each sound's burst, by which the stand-in tells them apart. */
const LENGTHS = { clank: CLANK_S, knock: KNOCK_S, tap: LOCK_S, flip: FLIP_S, tick: TICK_S, drs: DRS_S };

/**
 * Stands in for the browser's audio: counts every sound by kind (16F1), and
 * the clanks again with their times after the page opened; and any sound cut short.
 * The small sounds (a tap, a flip, a tick) and the crowd's recordings, by file, go in `extras`, in order.
 */
const fakeAudio = (lengths: typeof LENGTHS) => {
  const w = window as unknown as { clanks: number[]; sounds: string[]; stopped: string[]; extras: string[]; AudioContext: unknown; audioAllowed?: boolean };
  w.clanks = [];
  w.extras = [];
  // Each recording is known by where it came from.
  const files = new WeakMap<ArrayBuffer, string>();
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await real(input, init);
    const name = /\/sounds\/(\w+)\.ogg$/.exec(String(input))?.[1];
    if (!name) return res;
    const bytes = await res.arrayBuffer();
    files.set(bytes, name);
    return { ok: res.ok, arrayBuffer: async () => bytes } as Response;
  };
  w.sounds = [];
  w.stopped = [];
  const node = () => ({ connect: (n: unknown) => n, start: () => {}, stop: () => {}, gain: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {}, cancelScheduledValues: () => {} }, frequency: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, Q: { value: 0 }, type: '', buffer: null });
  // A real click or key, not Playwright's own evaluations, which count as a gesture in Chrome's eyes.
  let pressed = false;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, (e) => (pressed ||= e.isTrusted), true);
  const allowed = () => pressed || w.audioAllowed === true;
  const kindOf = (b: { duration: number; file?: string }) => b.file ?? Object.entries(lengths).find(([, s]) => Math.abs(b.duration - s) < 1e-3)?.[0] ?? 'clatter';
  const BOARD = ['clank', 'knock', 'clatter'];
  w.AudioContext = class {
    currentTime = 0;
    sampleRate = 8_000;
    destination = {};
    // As in Chrome: running only once the page has had a click or key (or `audioAllowed`, for a page Chrome lets play at once); the browser can suspend it later (T10, T24).
    state = allowed() ? 'running' : 'suspended';
    onstatechange: (() => void) | null = null;
    constructor() {
      (w as unknown as { audio: unknown }).audio = this;
    }
    resume = () => {
      if (allowed()) {
        this.state = 'running';
        this.onstatechange?.();
      }
      return Promise.resolve();
    };
    createGain = node;
    createOscillator = node;
    createBiquadFilter = node;
    decodeAudioData = async (bytes: ArrayBuffer) => ({ duration: 1, file: files.get(bytes) });
    createBuffer = (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(8) });
    // Each sound has one burst of noise; it is heard only while the audio runs.
    createBufferSource = () => {
      const source: Omit<ReturnType<typeof node>, 'buffer'> & { buffer: { duration: number; file?: string } | null } = { ...node(), buffer: null };
      source.start = () => {
        if (this.state !== 'running' || !source.buffer) return;
        const kind = kindOf(source.buffer);
        if (!BOARD.includes(kind)) return void w.extras.push(kind);
        w.sounds.push(kind);
        if (kind === 'clank') w.clanks.push(performance.now());
      };
      // A sound cut short before its end (16F1: the clatter under the covers).
      source.stop = () => {
        if (source.buffer && BOARD.includes(kindOf(source.buffer))) w.stopped.push(kindOf(source.buffer));
      };
      return source;
    };
  };
};

/** A click in the game window: Chrome lets its audio out from here (T24). */
const wakeAudio = (page: Page) => page.mouse.click(5, 5);
/** For a page Chrome lets play without a click, as after a reload the host had already clicked through. */
const allowAudio = () => ((window as unknown as { audioAllowed: boolean }).audioAllowed = true);

test('how a score goes up: the runs, a pause, the tins with one clank; then the board sorts, one board at a time; silent until a click in the game window', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send) => {
    setUp(send);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  const order = currentOver(state())!.order;
  // Batting order: a tail call, a Wide, another Wide, then 3. After: 3 runs, then the two on −2, then −5.
  const calls = [8, null, null, 3] as const;
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="answers"]')).toBeVisible();
  order.forEach((unit, i) => send({ type: 'lockAnswer', unit, text: `Call ${i}`, rank: calls[i]!, drs: false }));
  await page.waitForTimeout(CARD_BUSY_MS + 200);
  const clanks = () => page.evaluate(() => (window as unknown as { clanks: number[] }).clanks);

  // Every change on the board, with its time.
  await page.evaluate(() => {
    const w = window as unknown as { film: { at: number; runs: string; totals: string; order: string }[] };
    w.film = [];
    const all = (q: string, f: (e: Element) => string) => [...document.querySelectorAll(q)].map(f).join(' ');
    const snap = () => {
      const s = {
        at: performance.now(),
        runs: all('.unit-over', (e) => e.textContent || '.'),
        totals: all('.unit .tins', (e) => e.getAttribute('aria-label')!),
        order: all('.unit', (e) => (e as HTMLElement).dataset.unit!),
      };
      const last = w.film.at(-1);
      if (!last || last.runs !== s.runs || last.totals !== s.totals || last.order !== s.order) w.film.push(s);
    };
    snap();
    new MutationObserver(snap).observe(document.querySelector('.answers-panel')!, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const film = () => page.evaluate(() => (window as unknown as { film: { at: number; runs: string; totals: string; order: string }[] }).film);

  await test.step('silent until a click, though admin wants the sound', async () => {
    send({ type: 'revealBatch' }); // 1 to 3
    await page.waitForTimeout(batchBusyMs(3, { marked: 1 }));
    expect(await clanks()).toEqual([]);
  });

  await test.step('a click lets the sound out; a batch with no score is silent', async () => {
    await wakeAudio(page);
    send({ type: 'revealBatch' }); // 4 to 7
    await page.waitForTimeout(batchBusyMs(4, { scores: false }));
    expect(await clanks()).toEqual([]);
  });

  await test.step('one score, then two Wides at once: a clank each time, and the sort only at the end', async () => {
    send({ type: 'revealBatch' }); // 8
    await page.waitForTimeout(batchBusyMs(1, { marked: 1 }));
    expect(await clanks()).toHaveLength(1);
    send({ type: 'revealBatch' }); // 9 to 11
    await page.waitForTimeout(batchBusyMs(3, { scores: false }));
    expect((await film()).every((f) => f.order === order.join(' ')), 'batting order until the Wides').toBe(true);
    send({ type: 'showWides' });
    await page.waitForTimeout(batchBusyMs(1, { scores: true, moves: 3 }) + 200);
    expect(await clanks(), 'two teams, one clank').toHaveLength(2);
  });

  const seen = await film();
  const at = (f: (s: (typeof seen)[number]) => boolean) => seen.find(f)!.at;
  const near = (ms: number, want: number, what: string) => {
    expect(ms, what).toBeGreaterThan(want - 60);
    expect(ms, what).toBeLessThan(want + 350);
  };
  near(at((s) => s.totals === '0 0 0 3') - at((s) => s.runs === '. . . +3'), SCORE_PAUSE_MS, 'the pause before a total changes');
  near(at((s) => s.totals === '−5 −2 −2 3') - at((s) => s.runs === '−5 −2 −2 +3'), SCORE_PAUSE_MS, 'two totals change together');
  const orders = [...new Set(seen.map((s) => s.order))];
  const [a, b, c, d] = order;
  expect(orders).toEqual([[a, b, c, d], [d, a, b, c], [d, b, a, c], [d, b, c, a]].map((o) => o.join(' ')));
  near(at((s) => s.order === orders[2]) - at((s) => s.order === orders[1]), SORT_STEP_MS, 'one board after another');

  expect(nextAction(state())).toMatchObject({ command: 'closeOver' });
});

test('a Fix to a shown total is quiet: no pause, no swing, no clank', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send, state) => {
    setUp(send);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    currentOver(state())!.order.forEach((unit, i) => send({ type: 'lockAnswer', unit, text: `Call ${i}`, rank: i + 1, drs: false }));
    for (let i = 0; i < 4; i += 1) send({ type: 'revealBatch' });
  });
  const unit = currentOver(state())!.order[0]!;
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  const tins = page.locator(`.unit[data-unit="${unit}"] .tins`);
  await expect(tins).toHaveAttribute('aria-label', '1');
  await wakeAudio(page);
  send({ type: 'fixLock', unit, text: 'Call 0', rank: null, drs: false });
  await expect(tins).toHaveAttribute('aria-label', '0', { timeout: 500 });
  await expect(page.locator('.tin.swing, .tin.off')).toHaveCount(0);
  await page.waitForTimeout(SCORE_MS);
  expect(await page.evaluate(() => (window as unknown as { clanks: number[] }).clanks)).toEqual([]);
});

test('Sound on: the holding screen\'s button lets admin\'s sound out, again after a reload; with admin\'s switch off there is none (T24)', async ({ page }) => {
  const { server } = await serve(() => {});
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await page.getByRole('button', { name: 'Sound on' }).click();
  await expect(page.getByRole('button', { name: 'Sound on' })).toHaveCount(0);
  await expect(page.locator('.holding')).toContainText('Sound is on');
  await expect(page.locator('.holding')).not.toContainText('Press S');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sound on' })).toBeVisible();
  expect(server.session.setSound(false, 'admin').ok).toBe(true);
  await expect(page.getByRole('button', { name: 'Sound on' })).toHaveCount(0);
  await expect(page.locator('.holding')).not.toContainText('Sound');
});

test('Timed out stays on its plate, off the Wides line; with no Wides there is no Wides step, and its −2 lands with the last batch', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send, state) => {
    setUp(send);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const o = currentOver(state())!.order;
    send({ type: 'lockAnswer', unit: o[0]!, text: 'Call 3', rank: 3, drs: false });
    send({ type: 'timeOut', unit: o[1]! });
    send({ type: 'lockAnswer', unit: o[2]!, text: 'Call 5', rank: 5, drs: false });
    send({ type: 'lockAnswer', unit: o[3]!, text: 'Call 1', rank: 1, drs: false });
    for (let i = 0; i < 4; i += 1) send({ type: 'revealBatch' }); // 1 · 2–3 · 4–5 · 6–7
  });
  await page.goto(`${server.url}/game/`);
  const out = currentOver(state())!.order[1]!;
  const runsOf = async (unit: string) => (await panel(page)).find((r) => r.unit === unit)!.runs;
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(7);
  await expect(page.locator(`.answers-panel .unit[data-unit="${out}"] .unit-said`)).toHaveText('Timed out');
  expect(await runsOf(out)).toBe(0);
  await expect(page.locator('.sc-wides .plate.lamp.lit')).toHaveCount(0);

  send({ type: 'revealBatch' }); // the tail, the last step: 8, 9, 10, then 11
  await page.waitForTimeout(400);
  expect(await runsOf(out), 'not while the tail is still turning').toBe(0);
  await page.waitForTimeout(batchBusyMs(4));
  expect(await runsOf(out)).toBe(-2);
  await expect(page.locator('.sc-wides')).not.toContainText('Timed out');
  expect(nextAction(state())).toMatchObject({ command: 'closeOver' });
});

test('Tea: the Powerplay is picked blind, then all three themes turn over', async ({ page }) => {
  const { server, send, state } = await serve((send, state) => toTea(send, state));
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="tea"]')).toBeVisible();
  await expect(page.locator('.pp-leader')).toHaveText('GULLIES');
  // Whose choice it is, and what it means, in words (game 2 feedback).
  await expect(page.locator('.pp-title')).toContainText('The leaders’ privilege');
  await expect(page.locator('.pp-title')).toContainText('GULLIES choose the Powerplay');
  await expect(page.locator('.pp-title')).toContainText('Call 5, 6 or 7, blind');
  const overs = state().order!.overs;
  const locked = overs.slice(4);
  for (const n of [5, 6, 7]) {
    const slot = page.locator(`.pp-slot[data-over="${n}"]`);
    for (const theme of locked) expect((await slot.textContent())!).not.toContain(theme);
  }
  const still = await page.locator('.pp-still .still').allTextContents();
  expect([...still].sort()).toEqual([...locked].sort());
  // Not under the numbers, where they read as their order: clear of all three tins, and they change places.
  const tins = await page.locator('.pp-slot').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)));
  for (const left of await page.locator('.pp-still .still').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left))) expect(left).toBeGreaterThan(tins);
  await expect.poll(() => page.locator('.pp-still .still').allTextContents(), { timeout: 6_000 }).not.toEqual(still);

  send({ type: 'pickPowerplay', over: 6 });
  await expect(page.locator('.pp-title')).toContainText('GULLIES chose');
  await expect(page.locator('.pp-title')).toContainText('Over 6 counts double');
  await expect(page.locator('.pp-slot[data-over="6"].pick .plate.hit')).toHaveCount(2);
  await expect(page.locator('.pp-slot[data-over="6"] .face').first()).toContainText('Double');
  for (const theme of locked) expect(await page.locator('.pp-slot').allTextContents()).not.toContain(theme);

  send({ type: 'confirmPowerplay' });
  await page.waitForTimeout(FLIP_MS);
  for (const n of [5, 6, 7]) await expect(page.locator(`.pp-slot[data-over="${n}"] .face.back`)).toContainText(overs[n - 1]!);
  // Then the order of play, with every theme in its place.
  await expect(page.locator('[data-scene="board"]')).toBeVisible({ timeout: 10_000 });
  for (const n of [5, 6, 7]) await expect(page.locator(`.slot[data-over="${n}"]`)).toContainText(overs[n - 1]!);
});

test('The final: one board, the winner larger and yellow, totals on tins, the result in words; series only when on', async ({ page }) => {
  const finish = (series: boolean) => (send: Send, state: () => GameState) => {
    setUp(send, series);
    for (let n = 1; n <= 4; n += 1) playOver(send, state, usual);
    powerplay(send, state, 5);
    for (let n = 5; n <= 7; n += 1) playOver(send, state, usual);
  };
  const off = await serve(finish(false));
  await page.goto(`${off.server.url}/game/`);
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  const result = off.state().result!;
  expect(result.kind).toBe('win');
  const runs = trueRuns(off.state());
  const margin = runs.GULLIES! - runs.YORKERS!;
  await expect(page.locator('.result')).toHaveText(`GULLIES win by ${margin} runs`);
  await expect(page.locator('.final-row')).toHaveCount(UNITS.length);
  await expect(page.locator('.final-row.winner')).toHaveAttribute('data-unit', 'GULLIES');
  await expect(page.locator('.final-row.winner .jerseys-x')).toContainText('×7');
  expect(await page.locator('.final-row.winner .jersey').evaluateAll((js) => js.map((j) => j.clientWidth))).toEqual([60]);
  await expect(page.locator('.final-row.winner .tins')).toHaveAttribute('aria-label', String(runs.GULLIES));
  await expect(page.locator('.series-table')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/series/i);

  const on = await serve(finish(true));
  await page.goto(`${on.server.url}/game/`);
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  await expect(page.locator('.series-table')).toContainText('Winter Series');
});

test('A level final: the Super Ball, then a Tied Test', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send, state) => {
    toTea(send, state, () => 'out');
    powerplay(send, state, 7);
    for (let n = 5; n <= 7; n += 1) playOver(send, state, () => 'out');
  });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  await expect(page.locator('.result')).toContainText('Super Ball');
  send({ type: 'startSuperBall' });
  await expect(page.locator('[data-scene="superBall"]')).toBeVisible();
  await expect(page.locator('.q-text')).toContainText(sample.superBall.text);
  for (const unit of state().superBall!.order) send({ type: 'timeOut', unit });
  const contenders = state().superBall!.order.length;
  send({ type: 'revealSuperBall' });
  // The level totals were up all along: the reveal never fades them out and in again (16F2).
  await expect(page.locator('[data-scene="superBall"] .answers-panel.scoring')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.locator('[data-scene="superBall"] .unit .tins').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity))).toEqual(Array(contenders).fill('1'));
  // The room sees the list turn over a row at a time, then the result.
  expect(await page.locator('[data-scene="superBall"] .sc-answer').count()).toBeLessThan(3);
  await expect(page.locator('[data-scene="superBall"] .sc-answer')).toHaveCount(11, { timeout: superBallMs(11, 0, false) + 1_000 });
  await expect(page.locator('[data-scene="final"] .result')).toHaveText('Tied Test', { timeout: 8_000 });
});

test('Losing the server in Bad light swaps the covers at once: the board never shows between', async ({ page }) => {
  const { server, send } = await serve((send) => setUp(send));
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="board"]')).toBeVisible();
  send({ type: 'coversOn' });
  await expect(page.locator('.rain-cover[data-cover="badLight"]')).toBeVisible();
  await page.waitForTimeout(900);
  await server.close();
  await expect(page.locator('.rain-cover')).toHaveAttribute('data-cover', 'rain', { timeout: 6_000 });
  expect(await page.locator('.rain-cover').evaluate((c) => [getComputedStyle(c).opacity, c.getAnimations().length])).toEqual(['1', 0]);
});

test('With reduced motion the order of play is set still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { server, send } = await serve((send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
  });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('.holding')).toBeVisible();
  send({ type: 'setOrder' });
  await expect(page.locator('.flap-row .shutter')).toHaveCount(3, { timeout: 500 });
  await expect(page.locator('.cell.ticking')).toHaveCount(0);
});

test('Rules: the same seven slides in Playing conditions and on /rules, offline, with no answers', async ({ page }) => {
  const { server, send } = await serve((send) => setUp(send));
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(server.url) && !r.url().startsWith('data:')) outside.push(r.url());
  });

  await page.goto(`${server.url}/game/`);
  // Bad light before the first over: the covers go on, and come off on Resume play.
  send({ type: 'coversOn' });
  await expect(page.locator('.rain-cover[data-cover="badLight"]')).toBeVisible();
  await expect(page.locator('.rain-cover')).toContainText('Bad light');
  send({ type: 'coversOff' });
  await expect(page.locator('.rain-cover')).toHaveCount(0);

  // On the game: the host steps through the slides with Next, then back to the board.
  send({ type: 'showConditions' });
  const onGame: string[] = [];
  /** A slide's text with the themes taken out, since A Test shuffles them each showing (T19); and the themes, sorted. */
  const read = (slide: Locator) =>
    slide.evaluate((el) => {
      const themes = [...el.querySelectorAll('.sl-over .plate')].map((p) => p.textContent ?? '');
      const copy = el.cloneNode(true) as Element;
      copy.querySelectorAll('.sl-over .plate').forEach((p) => p.remove());
      return `${copy.textContent} | ${themes.sort().join(', ')}`;
    });
  for (let n = 1; n <= RULE_SLIDES.length; n += 1) {
    const slide = page.locator(`[data-scene="conditions"] .slide[data-slide="${n}"]`);
    await expect(slide).toBeVisible();
    await expect(slide.locator('.slide-title')).toHaveText(RULE_SLIDES[n - 1]!);
    // No link on the shared window: the host clicks it to let the sound out, and must never land on YouTube.
    await expect(slide.locator('.slide-credit a')).toHaveCount(0);
    onGame.push(await read(slide));
    if (n < RULE_SLIDES.length) send({ type: 'nextSlide' });
  }
  expect(onGame[1], 'the over slide warns about Timed out').toContain('Timed out');
  send({ type: 'hideConditions' });
  await expect(page.locator('[data-scene="board"]')).toBeVisible();

  // On /rules: the same slides, with Back, Next and the arrow keys, on a laptop and a phone.
  const onPage: string[] = [];
  for (const size of [
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto(`${server.url}/rules`);
    await page.evaluate(() => document.fonts.ready);
    const back = page.getByRole('button', { name: 'Back' });
    const next = page.getByRole('button', { name: 'Next' });
    await expect(back).toBeDisabled();
    for (let n = 1; n <= RULE_SLIDES.length; n += 1) {
      const slide = page.locator(`.slide[data-slide="${n}"]`);
      await expect(slide).toBeVisible();
      expect(await read(slide), `/rules slide ${n} matches the game`).toBe(onGame[n - 1]);
      if (size.width === 390) onPage.push((await page.locator('body').textContent())!);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no sideways scroll at ${size.width}px, slide ${n}`).toBeLessThanOrEqual(0);
      await next.click();
    }
    // Last, a sample over to play; Next has nowhere to go.
    await expect(page.locator('.slide .slide-title')).toHaveText('A sample over');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(next).toBeDisabled();
    const last = RULE_SLIDES.length + 1;
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator(`.slide[data-slide="${last - 1}"]`)).toBeVisible();
    await back.click();
    await expect(page.locator(`.slide[data-slide="${last - 2}"]`)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(`.slide[data-slide="${last - 1}"]`)).toBeVisible();
    expect(await page.evaluate(() => document.fonts.check('16px "Francois One"'))).toBe(true);
  }
  for (const answer of ANSWERS) {
    for (const text of [...onGame, ...onPage]) expect(text).not.toContain(answer);
  }
  expect(outside).toEqual([]);
});

/** The page's audio stand-in: suspend it as the browser might. */
const suspendAudio = (page: Page) =>
  page.evaluate(() => {
    const a = (window as unknown as { audio: { state: string; onstatechange: (() => void) | null } }).audio;
    a.state = 'suspended';
    a.onstatechange?.();
  });

test('the game follows admin\'s sound switch, through a reload; admin says when the game window needs a click; S does nothing (T13, T23, T24)', async ({ page, context }) => {
  test.setTimeout(60_000);
  const { server } = await serve(() => {});
  const admin = await context.newPage();
  await admin.goto(`${server.url}/admin/`);
  await admin.getByRole('button', { name: 'Unlock' }).click();
  await admin.getByRole('button', { name: 'No', exact: true }).click();
  const shows = admin.locator('.control-bar .game-sound');
  const toggle = admin.locator('.control-bar').getByRole('button', { name: /^Sound/ });
  const BLOCKED = 'Sound blocked: click the game window once';
  await expect(shows).toHaveText('No game window');
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);

  await test.step('wanted on: blocked until a click in the game window, then on', async () => {
    await expect(shows).toHaveText(BLOCKED);
    await wakeAudio(page);
    await expect(shows).toHaveText('Sound on');
  });

  await test.step('S does nothing', async () => {
    await page.keyboard.press('s');
    await page.waitForTimeout(300);
    await expect(shows).toHaveText('Sound on');
    await expect(page.locator('.sound-sign')).toHaveCount(0);
  });

  await test.step('admin\'s toggle turns it off and on again', async () => {
    await toggle.click();
    await expect(shows).toHaveText('Sound off');
    await toggle.click();
    await expect(shows).toHaveText('Sound on');
  });

  await test.step('the browser suspends it: admin says so; any key in the game window wakes it', async () => {
    await suspendAudio(page);
    await expect(shows).toHaveText(BLOCKED);
    await page.keyboard.press('x');
    await expect(shows).toHaveText('Sound on');
  });

  await test.step('a reload follows the switch: blocked until a click, then on; off stays off, with no audio made', async () => {
    await page.reload();
    await expect(shows).toHaveText(BLOCKED);
    await wakeAudio(page);
    await expect(shows).toHaveText('Sound on');
    await toggle.click();
    await expect(shows).toHaveText('Sound off');
    await page.reload();
    await expect(page.locator('[data-scene="setup"]')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(shows).toHaveText('Sound off');
    expect(await page.evaluate(() => (window as unknown as { audio?: unknown }).audio), 'no audio while off').toBeUndefined();
  });

  await page.close();
  await expect(shows).toHaveText('No game window');
});

test('only the show window plays: a second one stays silent, admin can choose it; Test sound, the volume and the light (first-game feedback 3)', async ({ page, context }) => {
  test.setTimeout(60_000);
  const { server, send } = await serve((send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
  });
  const admin = await context.newPage();
  await admin.goto(`${server.url}/admin/`);
  await admin.getByRole('button', { name: 'Unlock' }).click();
  await admin.getByRole('button', { name: 'No', exact: true }).click();
  const shows = admin.locator('.control-bar .game-sound');
  const check = admin.getByRole('group', { name: 'Sound check' });
  const testSound = check.getByRole('button', { name: 'Test sound' });
  await expect(check).toContainText('tick Share sound');
  await expect(testSound).toBeDisabled();

  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await wakeAudio(page);
  await expect(shows).toHaveText('Sound on');
  await expect(check.getByLabel('Show window')).toHaveCount(0);
  const other = await context.newPage();
  await other.addInitScript(fakeAudio, LENGTHS);
  await other.goto(`${server.url}/game/`);
  await wakeAudio(other);

  await test.step('Test sound plays in the first window only, and admin\'s light blinks', async () => {
    await expect(check.getByLabel('Show window')).toBeVisible();
    await admin.evaluate(() => {
      const w = window as unknown as { blinks: number };
      w.blinks = 0;
      const light = document.querySelector('.sound-light')!;
      new MutationObserver(() => (w.blinks += light.classList.contains('lit') ? 1 : 0)).observe(light, { attributes: true });
    });
    await testSound.click();
    await expect.poll(() => sounds(page)).toEqual(['knock', 'clank', 'clank']);
    expect(await sounds(other)).toEqual([]);
    expect(await admin.evaluate(() => (window as unknown as { blinks: number }).blinks)).toBeGreaterThan(0);
  });

  await test.step('a reload keeps it the show window', async () => {
    await page.reload();
    await wakeAudio(page);
    await expect(shows).toHaveText('Sound on');
    expect(await other.evaluate(() => (window as unknown as { audio?: unknown }).audio), 'no audio in the other').toBeUndefined();
  });

  await test.step('admin chooses the other: it plays, the first goes silent', async () => {
    await check.getByLabel('Show window').selectOption('2');
    // It was clicked earlier, so the browser lets its sound out at once.
    await expect.poll(() => other.evaluate(() => (window as unknown as { audio?: { state: string } }).audio?.state)).toBe('running');
    await expect(shows).toHaveText('Sound on');
    send({ type: 'setOrder' });
    await expect.poll(() => sounds(other)).toEqual(['clatter']);
    expect(await sounds(page)).toEqual([]);
  });

  await test.step('the volume is kept by the server', async () => {
    const volume = check.getByLabel('Volume');
    await admin.locator('.control-bar').getByRole('button', { name: /^Check sound/ }).click(); // folded away once play is set up
    await volume.fill('80');
    await expect.poll(() => server.session.volume()).toBe(80);
  });
  await admin.close();
  await other.close();
});

test('a sound the browser held back is dropped, never played late on top of the next ones (first-game feedback 3)', async ({ page }) => {
  const { server, send } = await serve((send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
  });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="setup"]')).toBeVisible();
  // The browser's own rule: a resume asked for before any click is answered only by that click.
  await page.addInitScript(() => {
    const w = window as unknown as { started: number; AudioContext: typeof AudioContext };
    w.started = 0;
    const Real = w.AudioContext;
    w.AudioContext = class extends Real {
      private free = false;
      private waiting: (() => void)[] = [];
      constructor() {
        super();
        addEventListener('pointerdown', (e) => {
          if (!e.isTrusted) return;
          this.free = true;
          this.waiting.splice(0).forEach((go) => go());
        }, true);
      }
      override get state() {
        return this.free ? super.state : 'suspended';
      }
      override resume() {
        return this.free ? super.resume() : new Promise<void>((ok) => this.waiting.push(() => super.resume().then(ok)));
      }
      override createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        // The murmur is a loop, and starts with the click: only the sounds of a moment can be late.
        source.start = (...at) => {
          if (!source.loop) w.started += 1;
          start(...at);
        };
        return source;
      }
    };
  });
  await page.reload();
  await expect(page.locator('[data-scene="setup"]')).toBeVisible();
  send({ type: 'setOrder' });
  await page.waitForTimeout(1_000);
  await wakeAudio(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { started: number }).started)).toBe(0);
});

test('a clank in every over that scores, the Powerplay or not; a suspended audio is woken for it (T10)', async ({ page }) => {
  test.setTimeout(90_000);
  const { server, send, state } = await serve((send, state) => {
    toTea(send, state);
    powerplay(send, state, 6);
    playOver(send, state, usual);
  });
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await wakeAudio(page);
  const clanks = () => page.evaluate(() => (window as unknown as { clanks: number[] }).clanks.length);
  /** A press made once the board is still, as a careful host's would. */
  const press = async (body: Body) => {
    const s = server.session;
    while (s.busy() || s.heldLabel() !== null) await page.waitForTimeout(100);
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
  };
  for (const n of [6, 7]) {
    await press({ type: 'openOver' });
    await press({ type: 'timeoutEnd' });
    expect(currentOver(state())!.powerplay).toBe(n === 6);
    for (const unit of currentOver(state())!.order) await press({ type: 'lockAnswer', unit, text: `Call ${RANKS[unit]}`, rank: RANKS[unit] ?? null, drs: false });
    await page.waitForTimeout(CARD_BUSY_MS + 200);
    if (n === 7) await suspendAudio(page);
    const before = await clanks();
    await press({ type: 'revealBatch' }); // to the first call: someone scores
    await page.waitForTimeout(batchBusyMs(7, { scores: true }));
    expect(await clanks(), `over ${n}`).toBeGreaterThan(before);
    while (nextAction(state())!.command === 'revealBatch') await press({ type: 'revealBatch' });
    if (nextAction(state())!.command === 'showWides') await press({ type: 'showWides' });
    await press({ type: 'closeOver' });
    await page.waitForTimeout(1_000);
  }
});

/** Every sound the page has made, by kind, in order (16F1). */
const sounds = (page: Page) => page.evaluate(() => (window as unknown as { sounds: string[] }).sounds);
/** The small sounds and the crowd's recordings, in order (first-game feedback 2). */
const extras = (page: Page) => page.evaluate(() => (window as unknown as { extras: string[] }).extras);
/** Every sound but the clanks: the knocks, and a clatter if a board set. */
const notClanks = async (page: Page) => (await sounds(page)).filter((s) => s !== 'clank');
/** The order of play's flap board: every row started and every cell settled. */
const BOARD_SETTLE_MS = 6 * 180 + FLAP_SETTLE_MS + 300;

/** A press made once the board is still, as a careful host's would. */
async function pressWhenStill(server: RunningServer, page: Page, body: Body) {
  const s = server.session;
  while (s.busy() || s.heldLabel() !== null) await page.waitForTimeout(100);
  const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
  if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
}

test('the flap board clatters once as it settles and the order of play knocks; silent until a click, and through a reload (16F1)', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send } = await serve((send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
  });
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="setup"]')).toBeVisible();

  await test.step('silent until a click in the game window', async () => {
    send({ type: 'setOrder' });
    await page.waitForTimeout(BOARD_SETTLE_MS);
    expect(await sounds(page)).toEqual([]);
    while (server.session.busy()) await page.waitForTimeout(100);
    expect(server.session.undo(server.session.state.seq).ok).toBe(true);
    await expect(page.locator('[data-scene="setup"]')).toBeVisible();
  });

  await test.step('a click: one clatter while the board settles, then the toss: one knock for the order of play and the names\' clatter', async () => {
    await wakeAudio(page);
    send({ type: 'setOrder' });
    await page.waitForTimeout(BOARD_SETTLE_MS);
    expect(await sounds(page)).toEqual(['clatter']);
    await pressWhenStill(server, page, { type: 'toss' });
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(300);
    // The toss: a knock for the order of play, then its names clatter onto their board (16F3).
    expect(await sounds(page)).toEqual(['clatter', 'knock', 'clatter']);
  });

  await test.step('a reload draws the order of play still, in silence, with the sound on and running', async () => {
    await page.addInitScript(allowAudio);
    await page.reload();
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { audio?: { state: string } }).audio?.state), 'the sound is on').toBe('running');
    expect(await sounds(page)).toEqual([]);
  });

  await test.step('the question has no knock', async () => {
    send({ type: 'openOver' });
    await expect(page.locator('[data-stage="question"]')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await sounds(page)).toEqual([]);
  });
});

test('the 77 has no knock to its end, only its last ticks; the card and Tea knock, a review and an undo do not, and the order of play after the Powerplay does (16F1)', async ({ page }) => {
  test.setTimeout(90_000);
  // Overs 1 to 3 played, over 4's 77 started 70 s ago: its last seconds run here, in real time.
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 1) });
  const prep: Send = (body) => {
    t += 60_000;
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
  };
  setUp(prep);
  for (let n = 1; n <= 3; n += 1) playOver(prep, () => s.state, usual);
  prep({ type: 'openOver' });
  t = Date.now() - 70_000 - 60_000; // the press adds its minute
  prep({ type: 'timeoutPlay' });
  s.close();
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  const state = () => server.session.state;
  const press = (body: Body) => pressWhenStill(server, page, body);

  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="question"]')).toBeVisible();
  await wakeAudio(page);

  await test.step('the 77 runs out with a tick a second for its last 7, over the murmur', async () => {
    await expect(page.locator('[data-stage="answers"]')).toBeVisible({ timeout: 12_000 });
    await page.waitForTimeout(500);
    expect(await sounds(page)).toEqual([]);
    const ticks = (await extras(page)).filter((s) => s === 'tick').length;
    // The page opened about 7 s from the end: the second it opened in has no tick.
    expect(ticks).toBeGreaterThanOrEqual(5);
    expect(ticks).toBeLessThanOrEqual(7);
    expect(await extras(page)).toContain('murmur');
  });

  await test.step('the card arrives with one knock', async () => {
    for (const unit of currentOver(state())!.order) await press({ type: 'lockAnswer', unit, text: `Call ${RANKS[unit]}`, rank: RANKS[unit] ?? null, drs: false });
    await page.waitForTimeout(CARD_BEAT_MS - 300);
    expect(await sounds(page), 'not before the beat').toEqual([]);
    await page.waitForTimeout(600);
    expect(await sounds(page)).toEqual(['knock']);
  });

  await test.step('Tea knocks; a review of over 2 there, and back, does not', async () => {
    while (nextAction(state())!.command === 'revealBatch') await press({ type: 'revealBatch' });
    if (nextAction(state())!.command === 'showWides') await press({ type: 'showWides' });
    await press({ type: 'closeOver' });
    await expect(page.locator('[data-scene="tea"]')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await notClanks(page)).toEqual(['knock', 'knock']);
    await press({ type: 'showReview', over: 2 });
    await page.waitForTimeout(800);
    await press({ type: 'closeReview' });
    await page.waitForTimeout(800);
    expect(await notClanks(page)).toEqual(['knock', 'knock']);
  });

  await test.step('the order of play knocks when it follows the Powerplay; its undo does not', async () => {
    if (state().powerplay!.leader === null) await press({ type: 'teaToss' });
    await press({ type: 'pickPowerplay', over: 6 });
    await press({ type: 'confirmPowerplay' });
    await page.waitForTimeout(PP_HOLD_MS - 300);
    expect(await notClanks(page), 'Tea is held a moment').toEqual(['knock', 'knock']);
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await notClanks(page)).toEqual(['knock', 'knock', 'knock']);
    while (server.session.busy()) await page.waitForTimeout(100);
    expect(server.session.undo(state().seq).ok).toBe(true);
    await expect(page.locator('[data-scene="tea"]')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await notClanks(page)).toEqual(['knock', 'knock', 'knock']);
  });

  await test.step('a review opened during Tea\'s hold: no knock under it; the order of play knocks once, when it is drawn', async () => {
    await page.waitForTimeout(2_500); // the Third umpire's covers come off
    await press({ type: 'confirmPowerplay' });
    await page.waitForTimeout(FLIP_MS + 300);
    await press({ type: 'showReview', over: 2 });
    await expect(page.locator('[data-scene="review"]')).toBeVisible();
    await page.waitForTimeout(PP_HOLD_MS);
    expect(await notClanks(page)).toEqual(['knock', 'knock', 'knock']);
    await press({ type: 'closeReview' });
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await notClanks(page)).toEqual(['knock', 'knock', 'knock', 'knock']);
  });
});

test('the result knocks; a review there, Close of play and an undo do not (16F1)', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, state } = await serve((send, state) => {
    toTea(send, state);
    powerplay(send, state, 6);
    playOver(send, state, usual);
    playOver(send, state, usual);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    for (const unit of currentOver(state())!.order) send({ type: 'lockAnswer', unit, text: `Call ${RANKS[unit]}`, rank: RANKS[unit] ?? null, drs: false });
    revealAll(send, state);
  });
  const press = (body: Body) => pressWhenStill(server, page, body);
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="card"]')).toBeVisible();
  await wakeAudio(page);
  await press({ type: 'closeOver' });
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await sounds(page)).toEqual(['knock']);
  await press({ type: 'showReview', over: 2 });
  await page.waitForTimeout(800);
  await press({ type: 'closeReview' });
  await page.waitForTimeout(800);
  await press({ type: 'closePlay' });
  await page.waitForTimeout(800);
  expect(state().scene).toBe('closed');
  expect(server.session.undo(state().seq).ok).toBe(true);
  await page.waitForTimeout(800);
  expect(await sounds(page)).toEqual(['knock']);
});

test('the clatter stops when the covers go on; with reduced motion it is short, not silent (16F1, first-game feedback 3)', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send } = await serve((send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
  });
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await wakeAudio(page);

  await test.step('Bad light while the board settles cuts the clatter short', async () => {
    send({ type: 'setOrder' });
    await page.waitForTimeout(800);
    expect(await sounds(page)).toEqual(['clatter']);
    send({ type: 'coversOn' });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { stopped: string[] }).stopped)).toEqual(['clatter']);
    send({ type: 'coversOff' });
  });

  await test.step('an early toss cuts it short too; Bad light cuts the toss\'s own clatter', async () => {
    while (server.session.busy()) await page.waitForTimeout(100);
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // Resume play
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // Bad light
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // the order
    await expect(page.locator('[data-scene="setup"]')).toBeVisible();
    await expect(page.locator('[data-cover]')).toHaveCount(0, { timeout: 4_000 }); // the Third umpire has gone
    send({ type: 'setOrder' });
    await page.waitForTimeout(500);
    send({ type: 'toss' });
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await sounds(page)).toEqual(['clatter', 'clatter', 'knock', 'clatter']);
    expect(await page.evaluate(() => (window as unknown as { stopped: string[] }).stopped)).toEqual(['clatter', 'clatter']);
    // The names still settling: Bad light cuts their clatter short (16F3).
    send({ type: 'coversOn' });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { stopped: string[] }).stopped)).toEqual(['clatter', 'clatter', 'clatter']);
    send({ type: 'coversOff' });
  });

  await test.step('with reduced motion, the board is drawn still, with a short clatter', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    while (server.session.busy()) await page.waitForTimeout(100);
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // Resume play
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // Bad light
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // the toss
    expect(server.session.undo(server.session.state.seq).ok).toBe(true); // the order
    await expect(page.locator('[data-scene="setup"]')).toBeVisible();
    await expect(page.locator('[data-cover]')).toHaveCount(0, { timeout: 4_000 }); // the Third umpire has gone
    const before = (await sounds(page)).length;
    send({ type: 'setOrder' });
    await page.waitForTimeout(500);
    send({ type: 'toss' });
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(500);
    expect((await sounds(page)).slice(before)).toEqual(['clatter', 'knock', 'clatter']);
  });
});

test('DRS in hand shows beside every name until it is called, and at Tea and before over 7; the Scrabble letters come and go on admin\'s press (first-game feedback 4, 6)', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send) => {
    setUp(send);
    send({ type: 'openOver' });
  });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="question"]')).toBeVisible();
  await expect(page.locator('.popup')).toHaveCount(0);
  expect(server.session.setPopup({ kind: 'letters' }, 'admin').ok).toBe(true);
  await expect(page.locator('.popup .letter')).toHaveCount(26);
  await expect(page.locator('.popup'), 'the groups only, never the points').not.toContainText(/\d/);
  expect(server.session.setPopup(null, 'admin').ok).toBe(true);
  await expect(page.locator('.popup')).toHaveCount(0);
  server.session.setPopup({ kind: 'letters' }, 'admin');
  send({ type: 'timeoutEnd' });
  await expect(page.locator('[data-stage="answers"]')).toBeVisible();
  await expect(page.locator('.popup')).toBeVisible();

  const order = currentOver(state())!.order;
  await expect(page.locator('.unit .drs-hand')).toHaveCount(order.length);
  order.slice(0, -1).forEach((unit, i) => send({ type: 'lockAnswer', unit, text: `Call ${i}`, rank: i + 1, drs: false }));
  const last = order.at(-1)!;
  send({ type: 'lockAnswer', unit: last, text: 'Last', rank: 9, drs: true });
  await expect(page.locator('.drs-moment')).toContainText(last);
  // The card waits until the moment is over.
  await page.waitForTimeout(DRS_MOMENT_MS - 400);
  await expect(page.locator('[data-stage="answers"]')).toHaveCount(1);
  await expect(page.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BEAT_MS + 2_000 });
  await expect(page.locator('.popup')).toHaveCount(0);
  await expect(page.locator(`.unit[data-unit="${last}"] .drs`)).toHaveCount(1);
  await expect(page.locator(`.unit[data-unit="${last}"] .drs-hand`)).toHaveCount(0);
  await expect(page.locator('.unit .drs-hand')).toHaveCount(order.length - 1);
});

test('who still has DRS is said at Tea and before over 7 (first-game feedback 6)', async ({ page }) => {
  const { server } = await serve((send, state) => toTea(send, state));
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('.pp-drs')).toContainText('DRS still in hand');
  for (const name of NAMES) await expect(page.locator('.pp-drs')).toContainText(name);
  const later = await serve((send, state) => {
    toTea(send, state);
    powerplay(send, state, 6);
    for (let n = 5; n <= 6; n += 1) playOver(send, state, usual);
  });
  await page.goto(`${later.server.url}/game/`);
  await expect(page.locator('.last-drs')).toContainText('Last chance for DRS');
});

test('the crowd: a tap a lock, a sting for DRS, a drum roll before a called row, then a roar, applause or a groan; oohs for the Wides; no murmur once the 77 is over (first-game feedback 2)', async ({ page }) => {
  test.setTimeout(120_000);
  const { server, send, state } = await serve((send) => {
    setUp(send);
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
  });
  await page.addInitScript(fakeAudio, LENGTHS);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-stage="answers"]')).toBeVisible();
  await wakeAudio(page);
  // The recordings load in a moment; the murmur stays silent once the 77 is over.
  await page.waitForTimeout(1_000);
  expect(await extras(page)).toEqual([]);
  const since = async (n: number) => (await extras(page)).slice(n);

  const [a, b, c, d] = currentOver(state())!.order as [string, string, string, string];
  await pressWhenStill(server, page, { type: 'lockAnswer', unit: a, text: 'Two', rank: 2, drs: false });
  await page.waitForTimeout(300);
  await pressWhenStill(server, page, { type: 'lockAnswer', unit: b, text: 'Eight', rank: 8, drs: true });
  await pressWhenStill(server, page, { type: 'lockAnswer', unit: c, text: 'Seven', rank: 7, drs: false });
  await page.waitForTimeout(300);
  await pressWhenStill(server, page, { type: 'lockAnswer', unit: d, text: 'Off it', rank: null, drs: false });
  await page.waitForTimeout(300);
  expect(await since(0)).toEqual(['tap', 'drs', 'tap', 'tap']);

  await pressWhenStill(server, page, { type: 'revealBatch' }); // 1 to 2
  await pressWhenStill(server, page, { type: 'revealBatch' }); // 3 to 7
  await pressWhenStill(server, page, { type: 'revealBatch' }); // 8, saved by DRS
  while (server.session.busy()) await page.waitForTimeout(100);
  expect(await since(4)).toEqual(['flip', 'drum', 'applause', 'flip', 'flip', 'flip', 'flip', 'drum', 'roar', 'drum', 'applause']);
  await pressWhenStill(server, page, { type: 'revealBatch' }); // 9 to 11
  await pressWhenStill(server, page, { type: 'showWides' });
  await page.waitForTimeout(300);
  expect(await since(15)).toEqual(['flip', 'flip', 'flip', 'ooh']);
});

test('the sample over on the game: Next steps through the question, the 77, the answers, DRS, the reveal and the runs; a Next mid-reveal draws the rest (first-game feedback 7)', async ({ page }) => {
  test.setTimeout(90_000);
  const { server, send, state } = await serve((send) => {
    setUp(send);
    send({ type: 'showConditions' });
    for (let n = 1; n < RULE_SLIDES.length; n += 1) send({ type: 'nextSlide' });
  });
  await page.goto(`${server.url}/game/`);
  const step = (n: number) => page.locator(`.sample-over[data-step="${n}"]`);
  send({ type: 'nextSlide' });
  await expect(step(1).locator('.q-text')).toContainText(SAMPLE_QUESTION.text);
  await expect(step(1).locator('.timeout-n .tins')).toHaveAttribute('aria-label', '77');
  send({ type: 'nextSlide' });
  await expect(step(2).locator('.timeout-n .tins')).toHaveAttribute('aria-label', /^7[0-6]$/);
  send({ type: 'nextSlide' });
  await expect(step(3).locator('.unit-said')).toHaveText(['India', 'Japan', 'Brazil', '']);
  send({ type: 'nextSlide' });
  await expect(step(4).locator('.drs-moment')).toContainText('SWEEPER');
  send({ type: 'nextSlide' });
  await expect(step(5).locator('.sc-row .plate.lamp.lit')).toHaveCount(3, { timeout: 5_000 });
  await expect(step(5).locator('.sc-row[data-rank="1"] .plate.hit')).toHaveCount(1, { timeout: CARD_BUSY_MS + MARK_PAUSE_MS + 1_000 });
  expect(await page.locator('.sc-answer').count(), 'a row at a time').toBeLessThan(11);
  send({ type: 'nextSlide' });
  await expect(step(6).locator('.sc-answer')).toHaveCount(11);
  await expect(step(6).locator('.sc-wides-list')).toContainText('Japan');
  expect(await page.locator('.unit').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.unit, e.querySelector('.tins')!.getAttribute('aria-label')]))).toEqual([['BOUNCER', '10'], ['GULLIES', '1'], ['SWEEPER', '0'], ['YORKERS', '−2']]);
  expect(nextAction(state())).toEqual({ command: 'hideConditions', label: 'Back to the order of play' });
  send({ type: 'hideConditions' });
  await expect(page.locator('[data-scene="board"]')).toBeVisible();
});

test('the sample over on /rules: a typed country, with every country offered, turns the list over and says what it is worth (first-game feedback 7)', async ({ page }) => {
  test.setTimeout(90_000);
  const { server } = await serve(() => {});
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${server.url}/rules#${RULE_SLIDES.length + 1}`);
  const box = page.getByRole('combobox', { name: 'Your answer' });
  const options = page.getByRole('option');
  const again = page.getByRole('button', { name: 'Try another answer' });
  const verdict = async () => {
    await expect(again).toBeVisible({ timeout: 8_000 });
    const text = (await page.locator('.sg-said').textContent())!;
    await again.click();
    return text;
  };

  // Letters narrow it down; another name, or no accent, finds it; the list itself is never given away.
  await box.fill('bra');
  await expect(options).toHaveText(['Brazil', 'Congo']); // Congo-Brazzaville
  await box.fill('ivory');
  await expect(options).toHaveText(['Côte d’Ivoire']);
  await box.fill('france');
  await expect(options, 'every country, not only those near the top').toHaveText(['France']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // The keyboard: down to the second match and Enter.
  await box.fill('ind');
  await expect(options).toHaveText(['India', 'Indonesia']);
  await box.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await box.press('Enter');
  expect(await verdict()).toMatch(/^\+5.*Indonesia is number 4/);

  // A tap fills the box; Lock plays it.
  await box.fill('braz');
  await options.first().click();
  await expect(box).toHaveValue('Brazil');
  await expect(options).toHaveCount(0);
  await page.getByRole('button', { name: 'Lock' }).click();
  expect(await verdict()).toMatch(/^\+10.*Thala/);

  const play = async (country: string, drs = false) => {
    await box.fill(country);
    if (drs) await page.getByLabel(/^Call DRS/).check();
    await page.getByRole('button', { name: 'Lock' }).click();
    return verdict();
  };
  expect(await play('Russia')).toMatch(/^−5.*tail/);
  expect(await play('Russia', true)).toMatch(/^0.*DRS made it 0/);
  await expect(page.getByLabel(/^Call DRS/), 'DRS is asked afresh').not.toBeChecked();
  expect(await play('Japan')).toMatch(/^−2.*number 12.*Wide/);
  expect(await play('France')).toMatch(/^−2.*isn’t among the top 16: a Wide/);

  // Nothing typed, or no such place: it says so and plays nothing.
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.locator('.sg-hint')).toHaveText('Type a country first.');
  await box.fill('Sampleshire');
  await box.press('Enter');
  await expect(page.locator('.sg-hint')).toContainText('No country by that name');
  await expect(again).toHaveCount(0);
});

test('who is in: the batting order and DRS stand over the question, In now and Next beside the teams (game 2 feedback)', async ({ page }) => {
  test.setTimeout(60_000);
  const { server, send, state } = await serve((send) => {
    setUp(send);
    send({ type: 'openOver' });
  });
  await page.goto(`${server.url}/game/`);
  const order = currentOver(state())!.order;
  const slots = page.locator('.bat-strip .bat-slot');
  expect(await slots.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.unit))).toEqual(order);
  await expect(page.locator('.bat-strip .first')).toContainText('First in');
  await expect(page.locator('.bat-tag')).toHaveCount(1);
  await expect(page.locator('.bat-strip .drs-hand')).toHaveCount(order.length);
  // In hand is green, and reads on the claret; nobody has called it yet (Test 4).
  const ink = await page.locator('.bat-strip .drs-hand').first().evaluate((el) => {
    const light = (rgb: string) => rgb.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const own = getComputedStyle(el);
    return { color: own.color, edge: own.borderTopColor, ratio: (light(own.color) + 0.05) / (light(getComputedStyle(el.closest('.bat-slot')!).backgroundColor) + 0.05) };
  });
  expect(ink).toMatchObject({ color: 'rgb(143, 227, 165)', edge: 'rgb(143, 227, 165)' });
  expect(ink.ratio).toBeGreaterThan(4.5);
  // A pop-up takes its place, and gives it back.
  server.session.setPopup({ kind: 'alphabet' }, 'admin');
  await expect(page.locator('.bat-strip')).toHaveCount(0);
  server.session.setPopup(null, 'admin');
  await expect(slots).toHaveCount(order.length);

  send({ type: 'timeoutEnd' });
  await expect(page.locator('[data-stage="answers"]')).toBeVisible();
  const tag = (unit: string) => page.locator(`.unit[data-unit="${unit}"] .turn-tag`);
  await expect(tag(order[0]!)).toHaveText('In now');
  await expect(tag(order[1]!)).toHaveText('Next');
  await expect(page.locator('.turn-tag')).toHaveCount(2);
  send({ type: 'lockAnswer', unit: order[0]!, text: 'One', rank: 1, drs: true });
  await expect(tag(order[0]!)).toHaveCount(0);
  await expect(tag(order[1]!)).toHaveText('In now');
  await page.waitForTimeout(DRS_MOMENT_MS);
  order.slice(1, -1).forEach((unit, i) => send({ type: 'lockAnswer', unit, text: `Call ${i}`, rank: i + 2, drs: false }));
  await expect(tag(order.at(-1)!), 'the last one in has nobody after').toHaveText('In now');
  await expect(page.locator('.turn-tag')).toHaveCount(1);
  send({ type: 'lockAnswer', unit: order.at(-1)!, text: 'Last', rank: 6, drs: false });
  await expect(page.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BEAT_MS + 2_000 });
  await expect(page.locator('.turn-tag')).toHaveCount(0);

  while (server.session.busy()) await page.waitForTimeout(100);
  while (nextAction(state())!.command === 'revealBatch') await pressWhenStill(server, page, { type: 'revealBatch' });
  await pressWhenStill(server, page, { type: 'closeOver' });
  await pressWhenStill(server, page, { type: 'openOver' });
  await expect(page.locator(`.bat-slot[data-unit="${order[0]}"]`).getByRole('img', { name: 'DRS used' })).toBeVisible();
  await expect(page.locator('.drs-spent')).toHaveCount(1);
  await expect(page.locator('.bat-strip .drs-hand')).toHaveCount(order.length - 1);
});
