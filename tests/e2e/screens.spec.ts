/**
 * Phase 13: every scene, photographed for review into test-results/screens/:
 * the game at 1920×1080 and at 1280×720 (a Zoom share), admin on a phone at
 * 390×844, and /rules. Each scene is prepared by writing its log first. At
 * every one the game page is scanned: it holds no answer that hasn't been
 * turned or called, and no player's name outside the series table.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store } from '../../src/server/store';
import type { Command } from '../../src/shared/game/commands';
import { currentOver, type GameState } from '../../src/shared/game/reducer';
import { nextAction, RULE_SLIDES } from '../../src/shared/game/scenes';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SHOTS = resolve('test-results/screens');
const SAMPLE_DIR = resolve('data/sample');
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
const TEAMS = [
  { name: 'GULLIES', players: ['Asha', 'Bilal'] },
  { name: 'YORKERS', players: ['Chitra'] },
  { name: 'BOUNCER', players: ['Devika', 'Esha'] },
  { name: 'SILLYMIDOFFSIDES', players: ['Farid', 'Gita'] },
];
const UNITS = TEAMS.map((t) => ({ entry: `e-${t.name}`, name: t.name, kind: t.players.length > 1 ? ('team' as const) : ('solo' as const), players: t.players }));
const PLAYERS = TEAMS.flatMap((t) => t.players);
/** The set's public text (questions, figures, fundas); an answer inside it can't be checked by a scan. */
const PUBLIC_TEXT = JSON.stringify(sample, (k, v) => (k === 'answer' || k === 'aliases' ? undefined : v));

let out: string;
const dirs: string[] = [];
const servers: RunningServer[] = [];

test.beforeAll(async () => {
  mkdirSync(SHOTS, { recursive: true });
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
});

test.afterAll(async () => {
  for (const s of servers) await s.close();
  for (const d of [out, ...dirs]) rmSync(d, { recursive: true, force: true });
});

function forbidden(state: GameState): string[] {
  const called = new Set(
    [...state.overs.flatMap((o) => Object.values(o.calls)), ...Object.values(state.superBall?.calls ?? {})].map((c) => c.text),
  );
  const seriesTable = state.series.on && (state.scene === 'final' || state.scene === 'closed');
  const hidden: string[] = seriesTable ? [] : [...PLAYERS];
  for (const [theme, q] of Object.entries<any>(sample.questions)) {
    const shown = state.overs.find((o) => o.theme === theme)?.revealed ?? 0;
    for (const r of q.ranks) if (r.rank > shown) hidden.push(r.answer);
    for (const r of q.nearMisses) hidden.push(r.answer);
  }
  for (const r of sample.superBall.ranks) if (!state.superBall?.revealed) hidden.push(r.answer);
  return hidden.filter((h) => !called.has(h) && !PUBLIC_TEXT.includes(h));
}

const setUp = (send: Send, series = false) => {
  send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
  send({ type: 'pickUnits', units: UNITS });
  if (series) send({ type: 'setSeries', on: true, name: 'Winter Series' });
  send({ type: 'setOrder' });
};

/** Every unit calls `rank(n, position)`; null is a Wide. */
function playOver(send: Send, state: () => GameState, rank: (n: number, position: number) => number | null) {
  send({ type: 'openOver' });
  send({ type: 'timeoutEnd' });
  const over = currentOver(state())!;
  over.order.forEach((unit, i) => {
    const r = rank(over.n, i);
    send({ type: 'lockAnswer', unit, text: r === null ? 'Zzqx' : sample.questions[over.theme].ranks[r - 1].answer, rank: r, drs: false });
  });
  // Next through the reveal: the batches, then the Wides if there are any.
  while (nextAction(state())!.command === 'revealBatch') send({ type: 'revealBatch' });
  if (nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
  send({ type: 'closeOver' });
}

const varied = (n: number, i: number) => (i === 3 ? null : ((n + i * 4) % 11) + 1);
const level = () => 1;

function toTea(send: Send, state: () => GameState, rank = varied, series = false) {
  setUp(send, series);
  send({ type: 'toss' });
  for (let n = 1; n <= 4; n++) playOver(send, state, rank);
}

function toFinal(send: Send, state: () => GameState, rank = varied, series = false) {
  toTea(send, state, rank, series);
  if (state().powerplay!.leader === null) send({ type: 'teaToss' });
  send({ type: 'pickPowerplay', over: 6 });
  send({ type: 'confirmPowerplay' });
  for (let n = 5; n <= 7; n++) playOver(send, state, rank);
}

const SCENES: Record<string, (send: Send, state: () => GameState) => void> = {
  '01-setup': () => {},
  '02-setting-the-order': (send) => setUp(send),
  '03-order-of-play': (send) => {
    setUp(send);
    send({ type: 'toss' });
  },
  // Playing conditions: one scene per rules slide (Phase 14A).
  ...Object.fromEntries(
    RULE_SLIDES.map((_, i) => [
      `04-rules-${i + 1}`,
      (send: Send) => {
        setUp(send);
        send({ type: 'toss' });
        send({ type: 'showConditions' });
        for (let n = 1; n <= i; n += 1) send({ type: 'nextSlide' });
      },
    ]),
  ),
  '05-over-question': (send) => {
    setUp(send);
    send({ type: 'toss' });
    send({ type: 'openOver' });
  },
  '06-over-answers': (send, state) => {
    setUp(send);
    send({ type: 'toss' });
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    send({ type: 'lockAnswer', unit: over.order[0]!, text: sample.questions[over.theme].ranks[8].answer, rank: 9, drs: true });
  },
  '07-over-card': (send, state) => {
    setUp(send);
    send({ type: 'toss' });
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    over.order.forEach((unit, i) => send({ type: 'lockAnswer', unit, text: sample.questions[over.theme].ranks[i * 3].answer, rank: i * 3 + 1, drs: false }));
  },
  '08-over-reveal': (send, state) => {
    setUp(send);
    send({ type: 'toss' });
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    over.order.forEach((unit, i) => send({ type: 'lockAnswer', unit, text: sample.questions[over.theme].ranks[i * 3].answer, rank: i * 3 + 1, drs: false }));
    while (currentOver(state())!.revealed < 7) send({ type: 'revealBatch' }); // 1 · 2–4 · 5–7
  },
  '09-tea': (send, state) => toTea(send, state),
  '10-powerplay-over': (send, state) => {
    toTea(send, state);
    if (state().powerplay!.leader === null) send({ type: 'teaToss' });
    send({ type: 'pickPowerplay', over: 6 });
    send({ type: 'confirmPowerplay' });
    playOver(send, state, varied);
    send({ type: 'openOver' });
  },
  '11-final': (send, state) => toFinal(send, state),
  '12-final-series': (send, state) => toFinal(send, state, varied, true),
  '13-super-ball': (send, state) => {
    toFinal(send, state, level);
    send({ type: 'startSuperBall' });
  },
  '14-bad-light': (send) => {
    setUp(send);
    send({ type: 'toss' });
    send({ type: 'openOver' });
    send({ type: 'coversOn' });
  },
};

async function serve(script: (send: Send, state: () => GameState) => void) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  const store = new Store(join(data, 'store'));
  for (const t of TEAMS) store.edit({ op: 'saveEntry', name: t.name, players: t.players });
  store.close();
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 60_000) });
  script((body) => {
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
  }, () => s.state);
  s.close();
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  return server;
}

async function shoot(browser: Browser, name: string, server: RunningServer) {
  const scene = server.session.state.scene;
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
    const page = await browser.newPage({ viewport: size });
    await page.goto(`${server.url}/game/`);
    await expect(page.locator(`[data-scene]`).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const text = await page.evaluate(() => document.body.textContent ?? '');
    expect(forbidden(server.session.state).filter((h) => text.includes(h)), `${name}: the game holds`).toEqual([]);
    await page.screenshot({ path: join(SHOTS, `game-${name}-${size.width}.png`) });
    await page.close();
  }
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto(`${server.url}/admin/`);
  await phone.getByRole('button', { name: 'Unlock' }).click();
  await phone.getByRole('button', { name: 'No', exact: true }).click();
  await expect(phone.locator('.control-bar')).toBeVisible();
  await phone.waitForTimeout(300);
  const width = await phone.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
  expect(width, `${name} (${scene}): admin fits the phone`).toBeLessThanOrEqual(390);
  await phone.screenshot({ path: join(SHOTS, `admin-${name}-390.png`), fullPage: true });
  await phone.close();
}

for (const [name, script] of Object.entries(SCENES)) {
  test(`screens: ${name}`, async ({ browser }) => {
    const server = await serve(script);
    await shoot(browser, name, server);
  });
}

test('screens: /rules', async ({ browser }) => {
  test.setTimeout(120_000); // 6 slides at 3 sizes, each waiting for its pieces to hang in
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: size });
    const server = servers[0] ?? (await serve(() => {}));
    await page.goto(`${server.url}/rules/`);
    const answers = [...Object.values<any>(sample.questions).flatMap((q) => [...q.ranks, ...q.nearMisses]), ...sample.superBall.ranks]
      .map((r) => r.answer)
      .filter((a) => !PUBLIC_TEXT.includes(a));
    for (let n = 1; n <= RULE_SLIDES.length; n += 1) {
      await expect(page.locator(`.slide[data-slide="${n}"]`)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(2_500); // the pieces hang in, one after another
      const text = await page.evaluate(() => document.body.textContent ?? '');
      expect(answers.filter((a) => text.includes(a))).toEqual([]);
      await page.screenshot({ path: join(SHOTS, `rules-${n}-${size.width}.png`), fullPage: true });
      if (n < RULE_SLIDES.length) await page.getByRole('button', { name: 'Next' }).click();
    }
    await page.close();
  }
});
