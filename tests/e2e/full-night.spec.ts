/**
 * Phase 13: a whole night on the sample set, driven from admin the way the
 * host drives it, in real time: setup, setting the order of play, the toss,
 * seven overs with the Powerplay at Tea, the final (and the Super Ball if
 * level), close of play. Run with 4 units, with 5 units and a series, and in
 * LAN mode with admin on a phone paired by its key (answers tapped from the
 * key). After every step the game page is scanned: it never holds an answer
 * that hasn't been revealed or called, nor a player's name. The three nights
 * run in parallel; each takes about three minutes of animation.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { build } from 'vite';
import { lanAddresses } from '../../src/server/access';
import { loadConfig } from '../../src/server/config';
import { startServer, type RunningServer } from '../../src/server/index';
import { Store } from '../../src/server/store';
import { currentOver, type GameState } from '../../src/shared/game/reducer';

test.describe.configure({ mode: 'parallel' });

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));

interface Team {
  name: string;
  players: string[];
}
const TEAMS: Team[] = [
  { name: 'GULLIES', players: ['Asha', 'Bilal'] },
  { name: 'YORKERS', players: ['Chitra'] },
  { name: 'BOUNCER', players: ['Devika', 'Esha'] },
  { name: 'SWEEPER', players: ['Farid'] },
  { name: 'SILLYMIDOFFSIDES', players: ['Gita', 'Hamid'] },
];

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

/** A fresh server whose roster holds `teams`; in LAN mode it has an admin key. */
async function serve(teams: Team[], lan: boolean) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  const store = new Store(join(data, 'store'));
  for (const t of teams) {
    const outcome = store.edit({ op: 'saveEntry', name: t.name, players: t.players });
    if (!outcome.ok) throw new Error(`seed ${t.name}: ${outcome.reason}`);
  }
  store.close();
  const config = lan ? loadConfig(['--lan'], {}) : loadConfig([], {});
  const server = await startServer({ host: config.host, port: 0, adminKey: config.adminKey, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  const lanIp = lanAddresses()[0];
  const base = lan && lanIp ? `http://${lanIp}:${server.port}` : server.url;
  return { server, base, key: config.adminKey, state: () => server.session.state };
}

/**
 * The set's text that the game may show anyway (questions, figures, fundas…).
 * An answer that also occurs in it, such as "Lorem" inside the figure "Lorem
 * Coast", can't be told apart by a text scan, so the scan skips it.
 */
const PUBLIC_TEXT = JSON.stringify(sample, (k, v) => (k === 'answer' || k === 'aliases' ? undefined : v));

/**
 * Text the game must not hold now: answers neither turned nor called, and the
 * players' names, which appear only in the series table on the final.
 */
function forbidden(state: GameState, teams: Team[]): string[] {
  const called = new Set(
    [...state.overs.flatMap((o) => Object.values(o.calls)), ...Object.values(state.superBall?.calls ?? {})].map((c) => c.text),
  );
  const seriesTable = state.series.on && (state.scene === 'final' || state.scene === 'closed');
  const out: string[] = seriesTable ? [] : teams.flatMap((t) => t.players);
  for (const [theme, q] of Object.entries<any>(sample.questions)) {
    const shown = state.overs.find((o) => o.theme === theme)?.revealed ?? 0;
    for (const r of q.ranks) if (r.rank > shown) out.push(r.answer);
    for (const r of q.nearMisses) out.push(r.answer);
  }
  for (const r of sample.superBall.ranks) if (!state.superBall?.revealed) out.push(r.answer);
  for (const r of sample.superBall.nearMisses ?? []) out.push(r.answer);
  return out.filter((text) => !called.has(text) && !PUBLIC_TEXT.includes(text));
}

/** The call a unit makes: a rank, 'wide' or 'out', varied by over and batting position. */
function callFor(over: number, position: number, units: number): number | 'wide' | 'out' {
  if (over === 2 && position === units - 1) return 'out';
  if (over === 3 && position === 0) return 'wide';
  return ((over * 3 + position * 4) % 11) + 1;
}

interface Night {
  admin: Page;
  game: Page;
  state: () => GameState;
  teams: Team[];
  series: string | null;
  /** Phone: tap key rows instead of typing. */
  tap: boolean;
}

/** Runs `act` until the server's state number moves on; presses during a roll are refused, so Next is retried. */
async function step(n: Night, label: string, act: () => Promise<void>) {
  const before = n.state().seq;
  for (let attempt = 0; attempt < 60; attempt++) {
    await act().catch(() => {});
    const moved = await expect
      .poll(() => n.state().seq, { timeout: 1_200, intervals: [100] })
      .toBeGreaterThan(before)
      .then(() => true, () => false);
    if (moved) {
      const hidden = forbidden(n.state(), n.teams);
      const text = await n.game.evaluate(() => document.body.textContent ?? '');
      const leaked = hidden.filter((h) => text.includes(h));
      expect(leaked, `after ${label}, the game holds`).toEqual([]);
      return;
    }
  }
  throw new Error(`no progress: ${label} (scene ${n.state().scene})`);
}

const pressNext = (n: Night) => n.admin.locator('.control-bar .next').click({ timeout: 2_000 });

async function answer(n: Night, unit: string, call: number | 'wide' | 'out', drs: boolean) {
  const entry = n.admin.getByRole('form', { name: `Answer for ${unit}` });
  const box = entry.getByLabel('Answer');
  if (call === 'out') {
    await entry.getByRole('button', { name: 'Timed out' }).click();
    await entry.getByRole('button', { name: /^Confirm Timed out/ }).click();
    return;
  }
  if (call === 'wide') await box.fill('Zzqx Wide');
  else if (n.tap) await n.admin.locator(`.key .key-row[data-rank="${call}"]`).first().tap();
  else {
    const over = currentOver(n.state());
    const list = over ? sample.questions[over.theme] : sample.superBall;
    await box.fill(list.ranks[call - 1].answer);
  }
  if (drs) {
    const tick = entry.getByLabel('DRS');
    if (await tick.isEnabled()) await tick.check();
  }
  await box.press('Enter');
}

async function playNight(n: Night) {
  const names = n.teams.map((t) => t.name);

  // Setup: the set, the units, the series if any.
  await step(n, 'pick the set', () => n.admin.getByRole('radio', { name: new RegExp(SET_ID) }).check());
  await step(n, 'pick the units', async () => {
    for (const name of names) await n.admin.locator('.choice', { hasText: name }).getByRole('checkbox').check();
    await n.admin.getByRole('button', { name: `Use these ${names.length}` }).click();
  });
  if (n.series) {
    await step(n, 'series on', async () => {
      await n.admin.getByLabel('Count towards a series').check();
      const box = n.admin.getByLabel('Series name');
      await box.fill(n.series!);
      await box.press('Enter');
    });
  }

  for (let guard = 0; guard < 300; guard++) {
    const s = n.state();
    if (s.scene === 'closed') return;
    const over = s.scene === 'over' ? currentOver(s) : null;
    const calls = s.scene === 'superBall' ? s.superBall!.calls : over?.calls;
    const order = s.scene === 'superBall' ? s.superBall!.order : over?.order;
    const unitIn = order?.find((u) => !calls![u]);
    if (over && over.timeout.status !== 'ended') {
      // The clock's own button: once the clock runs, Next reads "End the timeout" too.
      await step(n, `end the timeout, over ${over.n}`, () =>
        n.admin.getByRole('region', { name: 'The turn' }).getByRole('button', { name: 'End the timeout' }).click(),
      );
    } else if (unitIn && order) {
      const position = order.indexOf(unitIn);
      const call = s.scene === 'superBall' ? (position === 0 ? 1 : 'wide') : callFor(over!.n, position, order.length);
      const drs = over?.n === 5 && position === 1;
      await step(n, `${unitIn} answers, ${s.scene} ${over?.n ?? ''}`, () => answer(n, unitIn, call, drs));
    } else if (s.scene === 'tea' && s.powerplay?.leader && s.powerplay.pick === null) {
      await step(n, 'the Powerplay pick', () =>
        n.admin.locator('.pp-pick').filter({ has: n.admin.locator('.n', { hasText: /^6$/ }) }).click(),
      );
    } else {
      await step(n, `Next (${s.scene})`, () => pressNext(n));
    }
    if (n.state().scene === 'final' && s.scene !== 'final') {
      // The final on the game: one table, the result in the same words as admin.
      await expect(n.game.locator('[data-scene="final"]')).toBeVisible();
      await expect(n.game.locator('.final-row')).toHaveCount(names.length);
      const result = (await n.admin.locator('.result-line').textContent())!.trim();
      await expect(n.game.locator('.result')).toHaveText(result);
      if (n.series) await expect(n.game.locator('.series-table')).toContainText(n.series);
      else await expect(n.game.locator('.series-table')).toHaveCount(0);
    }
  }
  throw new Error('the night did not finish');
}

async function night(browser: Browser, teams: Team[], opts: { series: string | null; lan: boolean }) {
  const { base, key, state } = await serve(teams, opts.lan);
  const gameContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const game = await gameContext.newPage();
  const adminContext = opts.lan
    ? await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    : await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const admin = await adminContext.newPage();
  // A lock held through the DRS moment can land while `step` is trying again: its form is gone, so never wait on it for long.
  admin.setDefaultTimeout(5_000);
  await game.goto(`${base}/game/`);
  await admin.goto(opts.lan ? `${base}/admin/#key=${encodeURIComponent(key!)}` : `${base}/admin/`);
  await admin.getByRole('button', { name: 'Unlock' }).click();
  await admin.getByRole('button', { name: 'No', exact: true }).click();
  await expect(admin.locator('.conn[data-status="open"]')).toBeVisible();

  await playNight({ admin, game, state, teams, series: opts.series, tap: opts.lan });

  const s = state();
  expect(s.overs.map((o) => o.closed)).toEqual(Array(7).fill(true));
  expect(s.overs.filter((o) => o.powerplay).map((o) => o.n)).toEqual([6]);
  await expect(admin.locator('.final-admin')).toContainText('saved to history');
  await gameContext.close();
  await adminContext.close();
}

test('a full night with 4 units', async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  await night(browser, TEAMS.slice(0, 4), { series: null, lan: false });
});

test('a full night with 5 units, counting towards a series', async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  await night(browser, TEAMS, { series: 'Winter Series', lan: false });
});

test('a full night in LAN mode, admin on a phone paired by its key', async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  await night(browser, TEAMS.slice(0, 4), { series: null, lan: true });
});
