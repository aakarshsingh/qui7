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

test('mid-reveal: the game reloaded during a wave draws the turned rows still', async ({ page }) => {
  test.setTimeout(60_000);
  const data = prepare((send, state) => {
    toOver(send);
    send({ type: 'timeoutEnd' });
    for (const unit of currentOver(state())!.order) send({ type: 'lockAnswer', unit, text: 'Off the list', rank: null, drs: false });
    send({ type: 'lightUp' });
    send({ type: 'revealWave', wave: 1 });
  });
  const { server, send } = await serve(data);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(3);

  send({ type: 'revealWave', wave: 2 });
  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(page.locator('[data-stage="card"]')).toBeVisible();
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(7);
  expect(await replaying(page)).toBe(0);
  // Nothing turns again later either.
  await page.waitForTimeout(1_500);
  await expect(page.locator('.sc-row .sc-answer')).toHaveCount(7);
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
