/**
 * Phase 13: reloads. The game and admin reloaded while the strategic timeout
 * runs come back to the same stage with the clock still running on the
 * server's time; the server itself restarted on the same port is rejoined by
 * both pages; the game reloaded in the middle of a reveal wave draws the
 * turned rows still, replaying nothing; admin on a phone keeps its key.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { loadConfig } from '../../src/server/config';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import type { Command } from '../../src/shared/game/commands';
import { batchBusyMs } from '../../src/shared/motion';
import { currentOver, type GameState } from '../../src/shared/game/reducer';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SAMPLE_DIR = resolve('data/sample');
const UNITS = ['GULLIES', 'YORKERS', 'BOUNCER'].map((name) => ({ entry: `e-${name}`, name, kind: 'team' as const, players: [`${name} A`, `${name} B`] }));

let out: string;
const dirs: string[] = [];
const servers = new Set<RunningServer>();

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
});

test.afterAll(async () => {
  for (const s of servers) await s.close();
  for (const d of [out, ...dirs]) rmSync(d, { recursive: true, force: true });
});

/** A data folder whose log was written with a clock that never leaves anything busy. */
function prepare(script: (send: Send, state: () => GameState) => void): string {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 60_000) });
  script((body) => {
    const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
  }, () => s.state);
  s.close();
  return data;
}

async function serve(data: string, port = 0, adminKey: string | null = null) {
  const server = await startServer({ port, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR], adminKey });
  servers.add(server);
  const send: Send = (body) => {
    const outcome = server.session.command({ ...body, seq: server.session.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
  };
  return { server, send };
}

const toOver = (send: Send) => {
  send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
  send({ type: 'pickUnits', units: UNITS });
  send({ type: 'setOrder' });
  send({ type: 'toss' });
  send({ type: 'openOver' });
};

async function unlock(admin: Page) {
  await admin.getByRole('button', { name: 'Unlock' }).click();
  await admin.getByRole('button', { name: 'No', exact: true }).click();
  await expect(admin.locator('.conn[data-status="open"]')).toBeVisible();
}

/** Seconds left on the server's clock. */
const serverSeconds = (s: GameState) => {
  const t = currentOver(s)!.timeout;
  return Math.ceil((t.remainingMs - (t.runningSince === null ? 0 : Date.now() - t.runningSince)) / 1000);
};

/** Animations running now, apart from the timeout line's own ticking. */
const replaying = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .filter((a) => !((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest?.('.timeout')).length,
  );

test('mid-timeout: game and admin reload to the same stage, the clock still running; so does a server restart', async ({ page, context }) => {
  test.setTimeout(60_000);
  const data = prepare((send) => toOver(send));
  let { server, send } = await serve(data);
  const port = server.port;
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  send({ type: 'timeoutPlay' });
  await expect(page.locator('.clock.running')).toBeVisible();
  await game.waitForTimeout(2_000);

  for (const p of [game, page]) await p.reload();
  await unlock(page);
  await expect(game.locator('[data-stage="question"]')).toBeVisible();
  expect(await replaying(game)).toBe(0);
  const check = async () => {
    const s = server.session.state;
    expect(Math.abs(Number(await game.locator('.timeout-n').textContent()) - serverSeconds(s))).toBeLessThanOrEqual(1);
    expect(Math.abs(Number(await page.locator('.clock-n').textContent()) - serverSeconds(s))).toBeLessThanOrEqual(1);
  };
  await check();
  const before = Number(await game.locator('.timeout-n').textContent());
  await expect.poll(async () => Number(await game.locator('.timeout-n').textContent()), { timeout: 4_000 }).toBeLessThan(before);

  // The server goes down and comes back on the same port: both pages rejoin the same scene.
  await server.close();
  servers.delete(server);
  ({ server, send } = await serve(data, port));
  await expect(page.locator('.conn[data-status="open"]')).toBeVisible({ timeout: 10_000 });
  await expect(game.locator('[data-stage="question"]')).toBeVisible();
  expect(currentOver(server.session.state)!.timeout.status).toBe('running');
  await expect.poll(async () => {
    const s = server.session.state;
    return Math.abs(Number(await game.locator('.timeout-n').textContent()) - serverSeconds(s));
  }, { timeout: 10_000 }).toBeLessThanOrEqual(1);
  await check();
});

test('the server goes away: Rain stops play on the game, Reconnecting… on admin; both come back by themselves', async ({ page, context }) => {
  test.setTimeout(60_000);
  const data = prepare((send) => toOver(send));
  let { server } = await serve(data);
  const port = server.port;
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('[data-stage="question"]')).toBeVisible();
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const next = page.locator('.control-bar .next');
  await expect(next).toHaveText('Play');
  await expect(game.locator('.rain-cover')).toHaveCount(0);

  await server.close();
  servers.delete(server);
  await expect(next).toHaveText('Reconnecting…', { timeout: 3_000 });
  await expect(game.locator('.rain-cover')).toBeVisible({ timeout: 3_500 });
  await expect(game.locator('.rain-cover')).toHaveAttribute('data-cover', 'rain');
  await expect(game.locator('.rain-cover')).toContainText('Rain stops play');
  // The same tarpaulin as Bad light, on its roller (16F4); this page drew its last view still, so it goes up in place.
  await expect(game.locator('.rain-cover .tarp')).toHaveCount(1);
  await expect(game.locator('.rain-cover .roller')).toHaveCount(1);
  await game.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
  expect(await game.locator('.rain-cover').evaluate((c) => Math.abs(c.querySelector('.roller')!.getBoundingClientRect().right - c.querySelector('.tarp')!.getBoundingClientRect().right)), 'the roller rests at the sheet\'s far edge').toBeLessThan(3);
  await game.screenshot({ path: 'test-results/screens/game-rain-stops-play-lost-server.png' });

  ({ server } = await serve(data, port));
  await expect(page.locator('.conn[data-status="open"]')).toBeVisible({ timeout: 10_000 });
  await expect(next).toHaveText('Play');
  await expect(game.locator('.rain-cover')).toHaveCount(0, { timeout: 10_000 });
  await expect(game.locator('[data-stage="question"]')).toBeVisible();
});

test('a link that goes quiet is dropped and made again, with no reload', async ({ page }) => {
  test.setTimeout(60_000);
  const data = prepare((send) => toOver(send));
  const { server } = await serve(data);
  let links = 0;
  let quiet = false;
  // The first link stops carrying anything either way once `quiet` is set, as a phone's socket can after it wakes.
  await page.routeWebSocket(/\/ws/, (ws) => {
    const n = ++links;
    const upstream = ws.connectToServer();
    const through = () => !(quiet && n === 1);
    ws.onMessage((m) => through() && upstream.send(m));
    upstream.onMessage((m) => through() && ws.send(m));
  });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  quiet = true;
  // A press into the quiet link gets no answer: within a few seconds admin lets go of it and says so.
  const next = page.locator('.control-bar .next');
  await next.click();
  await expect(page.locator('.notice')).toContainText('No answer from the server', { timeout: 6_000 });
  await expect(next).toBeEnabled();
  // Within the quiet limit (12 s) and a watch tick, a second link is made; the swap itself is too quick to see.
  await expect.poll(() => links, { timeout: 16_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.conn[data-status="open"]')).toBeVisible({ timeout: 5_000 });
  // And it works: Next reaches the server.
  await next.click();
  await expect.poll(() => currentOver(server.session.state)!.timeout.status).toBe('running');
});

test('mid-reveal: the game reloaded during a batch draws the turned rows still', async ({ page }) => {
  test.setTimeout(60_000);
  const data = prepare((send, state) => {
    toOver(send);
    send({ type: 'timeoutEnd' });
    // A call on 3, the rest Wides: the batches are 1–3, 4–7, the tail.
    currentOver(state())!.order.forEach((unit, i) =>
      send({ type: 'lockAnswer', unit, text: i === 0 ? 'Call 3' : 'Off the list', rank: i === 0 ? 3 : null, drs: false }),
    );
    send({ type: 'revealBatch' });
  });
  const { server, send } = await serve(data);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(3);

  // Watch from the first byte of the reloaded page for the holding card (F15).
  await page.addInitScript(() => {
    const w = window as unknown as { holdingSeen: boolean };
    w.holdingSeen = false;
    new MutationObserver(() => {
      if (document.querySelector('.holding')) w.holdingSeen = true;
    }).observe(document, { childList: true, subtree: true });
  });
  send({ type: 'revealBatch' });
  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(page.locator('[data-stage="card"]')).toBeVisible();
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(7);
  expect(await replaying(page)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { holdingSeen: boolean }).holdingSeen), 'no holding card flashes up').toBe(false);
  // Nothing turns again later either.
  await page.waitForTimeout(1_500);
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(7);

  // Reloaded in the pause before the totals change: they are up, and the board is sorted, still.
  const order = currentOver(server.session.state)!.order;
  const board = () => page.locator('.unit').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.unit} ${e.querySelector('.tins')!.getAttribute('aria-label')}`));
  expect(await board()).toEqual(order.map((u, i) => `${u} ${i === 0 ? '3' : '0'}`));
  await page.waitForTimeout(batchBusyMs(4));
  // The next live step brings no old runs in again.
  await page.evaluate(() => {
    const w = window as unknown as { dropped: number };
    w.dropped = 0;
    document.addEventListener('animationstart', (e) => (e.animationName === 'chip-in' ? (w.dropped += 1) : 0));
  });
  send({ type: 'revealBatch' });
  await page.waitForTimeout(batchBusyMs(4));
  expect(await page.evaluate(() => (window as unknown as { dropped: number }).dropped)).toBe(0);
  send({ type: 'showWides' });
  await expect(page.locator('.sc-wide').first()).toBeVisible();
  await page.waitForTimeout(200);
  expect(await board(), 'the pause').toEqual(order.map((u, i) => `${u} ${i === 0 ? '3' : '0'}`));
  await page.reload();
  await expect(page.locator('[data-stage="card"]')).toBeVisible();
  expect(await board()).toEqual(order.map((u, i) => `${u} ${i === 0 ? '3' : '−2'}`));
  expect(await replaying(page)).toBe(0);
  // T8: several Wides read "WIDES: A · B · C", a colon after the label and a dot between the teams.
  await expect(page.locator('.sc-wides-k')).toHaveText('Wides:');
  expect(await page.locator('.sc-wides-list').innerText()).toBe(order.slice(1).join(' · '));
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('admin reloaded keeps its key and comes back to the same scene', async ({ page }) => {
    const key = loadConfig(['--lan'], {}).adminKey!;
    const { server } = await serve(prepare((send) => toOver(send)), 0, key);
    await page.goto(`${server.url}/admin/#key=${key}`);
    await unlock(page);
    await expect(page.locator('.turn[data-stage="question"]')).toBeVisible();
    await page.reload();
    expect(page.url()).not.toContain('key');
    await unlock(page);
    await expect(page.locator('.turn[data-stage="question"]')).toBeVisible();
    await expect(page.getByRole('form', { name: 'Admin key' })).toHaveCount(0);
  });
});
