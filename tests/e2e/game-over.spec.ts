/**
 * The game page, Phase 6: setting the order of play, the order of play, and
 * an over through its three stages (question → answers → card). The pages are
 * built into a temp folder and served by the real server; admin's presses go
 * straight into the server's session. One test, in order, because the
 * strategic timeout really runs its 77 seconds.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import type { Command } from '../../src/shared/game/commands';
import { currentOver } from '../../src/shared/game/reducer';
import { CARD_BUSY_MS, DRS_MOMENT_MS } from '../../src/shared/motion';
import { startServer, type RunningServer } from '../../src/server/index';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;

const SAMPLE_DIR = resolve('data/sample');
const roster = JSON.parse(readFileSync(join(SAMPLE_DIR, 'roster-sample.json'), 'utf8'));
const UNITS = (roster.entries as { id: string; kind: 'team' | 'solo'; name: string; members: string[] }[])
  .slice(0, 4)
  .map((e) => ({ entry: e.id, name: e.name, kind: e.kind, players: e.members }));

let server: RunningServer;
let out: string;
let data: string;

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
});

test.afterAll(async () => {
  await server?.close();
  rmSync(out, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

/** A press on admin, at the server's current seq. */
function send(body: Body): void {
  const outcome = server.session.command({ ...body, seq: server.session.state.seq }, 'admin');
  if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
}

const state = () => server.session.state;
const over = () => currentOver(state())!;
const question = () => state().set!.questions[over().theme]!;

/** Animations running on the page right now (a still drawing has none). */
const running = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);

async function reloadStill(page: Page, stage: string) {
  await page.reload();
  await expect(page.locator(`[data-stage="${stage}"]`)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  expect(await running(page), `reload in ${stage} replays nothing`).toBe(0);
}

/** The seconds on the countdown's tins, leaving out one that is dropping off. */
const count = async (page: Page) => Number(await page.locator('.timeout-n .tin:not(.off)').evaluateAll((t) => t.map((e) => e.textContent).join('')));
const tinColours = (page: Page) => page.locator('.timeout-n .tin:not(.off)').evaluateAll((t) => [...new Set(t.map((e) => getComputedStyle(e).backgroundColor))]);

test('the order of play and an over in three stages', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene="setup"]')).toBeVisible();

  await test.step('setting the order of play: 1–4 face up, 5–7 shuttered, nothing of the locked themes', async () => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: UNITS });
    send({ type: 'setOrder' });
    await expect(page.locator('[data-scene="order"]')).toBeVisible();
    const overs = state().order!.overs;
    const locked = overs.slice(4).map((t) => t.toLowerCase());
    // While the board ticks and after it settles, the locked themes are never in the page.
    for (let i = 0; i < 8; i += 1) {
      const html = (await page.content()).toLowerCase();
      for (const theme of locked) expect(html).not.toContain(theme);
      await page.waitForTimeout(500);
    }
    await expect(page.locator('.flap-row .shutter')).toHaveCount(3);
    for (const n of [5, 6, 7]) {
      await expect(page.locator(`.flap-row[data-over="${n}"] .shutter`)).toHaveCount(1);
      expect((await page.locator(`.flap-row[data-over="${n}"]`).textContent())!.replace(/\d/g, '').trim()).toBe('');
    }
    for (const n of [1, 2, 3, 4]) {
      await expect(page.locator(`.flap-row[data-over="${n}"] .flap`)).toHaveAttribute('aria-label', overs[n - 1]!);
    }
    await expect(page.locator('.tea-line')).toBeVisible();
    await expect(page.getByText('Inspired by')).toContainText("Ian Leighfield's YouTube quiz");
  });

  await test.step('the order of play: shutters on 5–7, the locked three only as an unordered list', async () => {
    send({ type: 'toss' });
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    const overs = state().order!.overs;
    for (const n of [5, 6, 7]) {
      const slot = page.locator(`.slot[data-over="${n}"]`);
      await expect(slot.locator('.shutter')).toHaveCount(1);
      expect((await slot.textContent())!.trim()).toBe(String(n));
      for (const theme of overs.slice(4)) await expect(slot).not.toContainText(theme);
    }
    const still = await page.locator('.still-to-play .still').allTextContents();
    // A loose handful, sent alphabetically and shuffled here: nothing about which over is which (pentest 2026-12-10).
    expect([...still].sort()).toEqual([...overs.slice(4)].sort());
    await expect(page.locator('.still-to-play .k')).toHaveText('Still to play, in no order');
    // Before over 1: the batting order on the flap board, the toss winner on top with the bat; no tins (16F3).
    await expect(page.locator('.batting .brow')).toHaveCount(UNITS.length);
    expect(await page.locator('.batting .brow').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.unit))).toEqual(state().toss);
    await expect(page.locator(`.batting .brow[data-unit="${state().toss![0]}"] .bat`)).toHaveCount(1);
    await expect(page.locator('.batting .won')).toHaveText('Won the toss');
    await expect(page.locator('[data-scene="board"] .tins')).toHaveCount(0);
  });

  await test.step('stage 1: the question at centre stage, the timeout at 77 and paused, nothing else', async () => {
    send({ type: 'openOver' });
    await expect(page.locator('[data-scene="over"][data-stage="question"]')).toBeVisible();
    const q = question();
    await expect(page.locator('.q-text')).toContainText(q.text);
    await expect(page.locator('.q-small')).toHaveText(q.smallPrint);
    await expect(page.locator('.q-source')).toContainText(q.source);
    await expect(page.locator('.timeout-n')).toHaveText('77');
    await expect(page.locator('.timeout-mark .icon')).toHaveCount(1);
    await expect(page.locator('.slot')).toHaveCount(0);
    await expect(page.locator('.unit')).toHaveCount(0);
    await expect(page.locator('.scorecard')).toHaveCount(0);
    await reloadStill(page, 'question');
  });

  await test.step('the timeout counts on Play, holds on Bad light, changes in place to 8, swings yellow for the last 7, and opens at 0', async () => {
    // Two small claret tins; every swing is noted with the second it was for.
    expect(await tinColours(page)).toEqual(['rgb(147, 32, 63)']);
    await page.evaluate(() => {
      const w = window as unknown as { swings: string[] };
      w.swings = [];
      document.addEventListener('animationstart', (e) => {
        const el = e.target as Element;
        if (el.closest('.timeout')) w.swings.push(`${e.animationName} ${el.textContent}`);
      });
    });
    await expect(page.locator('.timeout.bad-light')).toHaveCount(0);
    send({ type: 'timeoutPlay' });
    await expect.poll(() => count(page), { timeout: 4_000 }).toBeLessThan(77);
    await expect(page.locator('.timeout-mark .icon')).toHaveCount(0);
    send({ type: 'timeoutPause' });
    // Bad light: the line dims and says so, with the bad-light mark in place of Play.
    await expect(page.locator('.timeout.bad-light')).toBeVisible();
    await expect(page.locator('.timeout-mark .icon title')).toHaveText('Bad light');
    await expect(page.locator('.timeout-label')).toHaveText('Bad light');
    expect(await page.locator('.timeout-fill').evaluate((el) => getComputedStyle(el).filter)).not.toBe('');
    const held = await count(page);
    // Every figure drawn from here on: Play after a wait goes on from the one shown.
    await page.evaluate(() => {
      const w = window as unknown as { figures: string[] };
      w.figures = [];
      const tins = document.querySelector('.timeout-n')!;
      new MutationObserver(() => w.figures.push(tins.querySelector('.tins')!.getAttribute('aria-label')!)).observe(tins, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await page.waitForTimeout(3_500);
    expect(await count(page)).toBe(held);
    send({ type: 'timeoutPlay' });
    await expect.poll(() => count(page)).toBeLessThan(held);
    const figures = await page.evaluate(() => (window as unknown as { figures: string[] }).figures);
    expect(figures.map(Number).filter((n) => n > held)).toEqual([]);
    await expect(page.locator('.timeout.bad-light')).toHaveCount(0);
    await expect(page.locator('.timeout-mark .icon')).toHaveCount(0);
    await expect(page.locator('.timeout.last')).toBeVisible({ timeout: 80_000 });
    expect(await count(page)).toBeLessThanOrEqual(7);
    expect(await tinColours(page)).toEqual(['rgb(255, 203, 61)']);
    await expect.poll(() => count(page), { timeout: 8_000 }).toBeLessThanOrEqual(1);
    const swings = await page.evaluate(() => (window as unknown as { swings: string[] }).swings);
    expect(swings.filter((s) => s.startsWith('tin-on')).slice(0, 6), 'still until 8, then one swing a second').toEqual([7, 6, 5, 4, 3, 2].map((n) => `tin-on ${n}`));
    expect(swings.filter((s) => !s.startsWith('tin-')), 'nothing else moves, but Bad light saying so').toEqual(['arrive Bad light']);
    await expect(page.locator('[data-stage="answers"]')).toBeVisible({ timeout: 10_000 });
  });

  await test.step('stage 2: units in batting order, no scorecard; a lock-in shows words and DRS together', async () => {
    const order = over().order;
    await expect(page.locator('.unit')).toHaveCount(order.length);
    expect(await page.locator('.unit').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.unit))).toEqual(order);
    await expect(page.locator('.scorecard')).toHaveCount(0);
    const first = page.locator(`.unit[data-unit="${order[0]}"]`);
    await expect(first.locator('.bat')).toHaveCount(1);
    expect((await first.locator('.unit-said').textContent())!.trim()).toBe('');
    await expect(first.locator('.drs')).toHaveCount(0);

    send({ type: 'lockAnswer', unit: order[0]!, text: 'First call', rank: 2, drs: true });
    await expect(first.locator('.unit-said')).toHaveText('First call');
    // The words and the DRS arrive in the same drawing.
    const both = await first.evaluate((el) => ({
      said: el.querySelector('.unit-said')?.textContent,
      drs: el.querySelectorAll('.drs').length,
    }));
    expect(both).toEqual({ said: 'First call', drs: 1 });
    await page.waitForTimeout(DRS_MOMENT_MS); // the DRS moment; presses wait for it
    await expect(page.locator(`.unit[data-unit="${order[1]}"] .bat`)).toHaveCount(1);
    await expect(page.locator(`.unit[data-unit="${order[1]}"] .unit-said`)).toHaveText('');
    await reloadStill(page, 'answers');
    await expect(first.locator('.unit-said')).toHaveText('First call');
  });

  await test.step('stage 3: after the last lock the card arrives with no further press', async () => {
    const order = over().order;
    send({ type: 'lockAnswer', unit: order[1]!, text: 'Not on it', rank: null, drs: false });
    send({ type: 'timeOut', unit: order[2]! });
    send({ type: 'lockAnswer', unit: order[3]!, text: 'Last call', rank: 3, drs: false });
    const seq = state().seq;
    await expect(page.locator('[data-stage="card"]')).toBeVisible({ timeout: CARD_BUSY_MS + 2_000 });
    expect(state().seq, 'no command between the last lock and the card').toBe(seq);
    await expect(page.locator('.scorecard .sc-row')).toHaveCount(11);
    await expect(page.locator('.scorecard .sc-wides')).toHaveCount(1);
    await expect(page.locator('.answers-panel .unit')).toHaveCount(order.length);
    await expect(page.locator(`.unit[data-unit="${order[2]}"] .unit-said`)).toHaveText('Timed out');
    // The card is empty until the reveal.
    const html = await page.content();
    for (const entry of question().ranks) expect(html).not.toContain(entry.answer);
    await page.waitForTimeout(CARD_BUSY_MS);
    await reloadStill(page, 'card');
    await expect(page.locator('.scorecard .sc-row')).toHaveCount(11);
  });
});
