/**
 * A finished Test in admin (v3): Discard says what would be lost and offers Close
 * of play; and a played Test's answer sheet stays inside its panel in a narrow
 * window, with four teams and with five. The Test is played through the server's
 * own session, its clock moved past each animation.
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { nextAction } from '../../src/shared/game/scenes';
import { startServer, type RunningServer } from '../../src/server/index';

const SHOTS = process.env.QUI7_SHOTS;
let out: string;
const open: { server: RunningServer; data: string }[] = [];

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
});
test.afterEach(async () => {
  for (const { server, data } of open.splice(0)) {
    await server.close();
    rmSync(data, { recursive: true, force: true });
  }
});
test.afterAll(() => rmSync(out, { recursive: true, force: true }));

/** A server whose Test is played to its result: the first team calls number 2 in every over, the rest are Timed out. */
async function finished(teams: number) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out });
  open.push({ server, data });
  const { session } = server;
  let ahead = 0;
  Object.assign(session, { now: () => Date.now() + ahead });
  const units = Array.from({ length: teams }, (_, i) => ({ entry: `e-${i}`, name: `A LONG TEAM NO ${i + 1}`, kind: 'team' as const, players: [`Player ${i}`, `Other ${i}`] }));
  const send = (body: object) => {
    ahead += 60_000;
    const did = session.command({ ...body, seq: session.state.seq }, 'admin');
    if (!did.ok) throw new Error(`${JSON.stringify(body)}: ${did.reason}`);
  };
  send({ type: 'loadSet', setId: 'sample/test-sample' });
  send({ type: 'pickUnits', units });
  while (session.state.scene !== 'final') {
    const next = nextAction(session.state)!;
    const over = session.state.overs.at(-1);
    if (next.command === 'lockAnswer') {
      const row = session.state.set!.questions[over!.theme]!.ranks[1]!;
      send(next.unit === units[0]!.name ? { type: 'lockAnswer', unit: next.unit, text: row.answer, rank: 2, drs: false } : { type: 'timeOut', unit: next.unit });
    } else send(next.command === 'pickPowerplay' ? { type: 'pickPowerplay', over: 5 } : { type: next.command });
  }
  // The pages count from the real clock again.
  Object.assign(session, { now: Date.now, busyUntil: 0 });
  return { server, data };
}

async function admin(page: Page, server: RunningServer) {
  await page.goto(`${server.url}/admin/`);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No' }).click();
}

test('Discard at the result says what is lost, waits, and offers Close of play; only the plain second press throws it away', async ({ page }) => {
  const { server, data } = await finished(2);
  await admin(page, server);
  const ask = page.getByRole('alertdialog', { name: 'Discard a finished Test' });
  await page.getByRole('button', { name: 'Discard Test' }).click();
  await expect(ask).toContainText("won't be in Past Tests");
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'discard-finished.png') });
  await page.waitForTimeout(4_500);
  await expect(ask, 'a question, so it waits').toBeVisible();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toHaveCount(0);
  expect(server.session.state.scene).toBe('final');

  await page.getByRole('button', { name: 'Discard Test' }).click();
  await ask.getByRole('button', { name: 'Keep it: Close of play' }).click();
  await expect.poll(() => server.session.state.scene).toBe('closed');
  expect(server.session.storeView()!.past).toHaveLength(1);

  // Undone, it is at the result again: this time thrown away on purpose, its log still kept.
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect.poll(() => server.session.state.scene).toBe('final');
  await page.getByRole('button', { name: 'Discard Test' }).click();
  await ask.getByRole('button', { name: 'Discard the result' }).click();
  await expect.poll(() => server.session.state.scene).toBe('setup');
  expect(server.session.storeView()!.past).toHaveLength(0);
  expect(readdirSync(join(data, 'backups')).some((f) => f.endsWith('-discarded.jsonl'))).toBe(true);
});

for (const teams of [4, 5]) {
  test(`a past Test's answer sheet with ${teams} teams scrolls inside its panel in a narrow window`, async ({ page }) => {
    const { server } = await finished(teams);
    server.session.command({ type: 'closePlay', seq: server.session.state.seq }, 'admin');
    await admin(page, server);
    await page.getByRole('button', { name: /^Open Test/ }).click();
    const sheet = page.locator('.sheet-wrap');
    await expect(sheet).toBeVisible();
    for (const width of [1280, 960, 700, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const size = await page.evaluate(() => {
        const wrap = document.querySelector('.sheet-wrap')!;
        return { page: document.documentElement.scrollWidth, right: Math.round(wrap.getBoundingClientRect().right), all: wrap.scrollWidth, shown: wrap.clientWidth };
      });
      expect(size.page, `the page at ${width}`).toBeLessThanOrEqual(width);
      expect(size.right, `the sheet at ${width}`).toBeLessThanOrEqual(width);
      if (width <= 700) expect(size.all, `it scrolls at ${width}`).toBeGreaterThan(size.shown);
      if (SHOTS && width === 960) await page.screenshot({ path: join(SHOTS, `sheet-${teams}.png`) });
    }
  });
}

test('a wrong ruling found at the result: corrected from the over on review, the game and the winner follow, and Undo takes it back', async ({ page, context }) => {
  const { server } = await finished(2);
  const [first, second] = server.session.state.units.map((u) => u.name) as [string, string];
  await admin(page, server);
  const game = await context.newPage();
  await game.goto(`${server.url}/game/`);
  await expect(page.getByRole('heading', { name: 'Correct a call' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Review an over' }).getByRole('button', { name: /^1 · / }).click();
  const fix = page.getByRole('group', { name: 'Correct over 1' });
  await expect(fix.locator('.bat-row')).toHaveCount(2);
  await expect(game.locator('[data-scene="review"]')).toBeVisible();

  // The other team's answer is refused in words; the right one is picked from the list.
  const list = server.session.state.set!.questions[server.session.state.overs[0]!.theme]!;
  await fix.getByRole('button', { name: `Correct ${second}'s answer` }).click();
  const entry = page.getByRole('form', { name: `Fix ${second}'s answer` });
  await entry.getByRole('combobox').fill(list.ranks[1]!.answer);
  await expect(entry).toContainText(`${first} have that answer`);
  await entry.getByRole('combobox').fill(list.ranks[6]!.answer);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'correct.png') });
  await entry.getByRole('button', { name: 'Save fix' }).click();
  await expect(fix.locator('.bat-row', { hasText: second })).toContainText('+10');
  await expect(game.locator('.review')).toContainText(list.ranks[6]!.answer);
  // 12 more runs: -16 to -4, the winner still ahead by 20.
  await expect(page.locator('.result-line')).toContainText('win by 20 runs');
  await expect(page.getByRole('button', { name: /^Undo/ })).toContainText('The correction to');
  if (SHOTS) await game.screenshot({ path: join(SHOTS, 'correct-game.png') });
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.locator('.result-line')).toContainText('win by 32 runs');

  // After Close of play the result is kept: an over can be looked at, not changed.
  await page.locator('.control-bar .next').click();
  await page.locator('.control-bar .next').click();
  await expect.poll(() => server.session.state.scene).toBe('closed');
  await page.getByRole('group', { name: 'Review an over' }).getByRole('button', { name: /^1 · / }).click();
  await expect(game.locator('[data-scene="review"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Correct a call' })).toHaveCount(0);
});
