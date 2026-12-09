/**
 * Phase 11: admin on a phone (390×844, touch). Every screen fits without
 * sideways scrolling and keeps Next in reach; in an over the turn comes before
 * the key; a tap on a key row fills the entry and the keyboard's Go locks;
 * buttons and rows are at least 44 px tall. The timeout counts from the
 * server's clock, so pages whose own clocks are 5 s off still show the
 * server's seconds.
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
import { nextAction } from '../../src/shared/game/scenes';
import { CARD_BUSY_MS } from '../../src/shared/motion';
import { OVERS, TEA_AFTER, XI } from '../../src/shared/vocab';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const PHONE = { width: 390, height: 844 };
test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));

const unit = (name: string, players: string[]): UnitInfo => ({
  entry: `e-${name.toLowerCase()}`,
  name,
  kind: players.length > 1 ? 'team' : 'solo',
  players,
});
/** Four units, one with a 16-character name, as wide as names get. */
const UNITS = [
  unit('GULLIES', ['Asha', 'Bilal']),
  unit('SILLYMIDOFFSIDES', ['Chitra', 'Dev', 'Esha']),
  unit('YORKERS', ['Farid']),
  unit('BOUNCER', ['Gita']),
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

interface ServeOptions {
  script?: (send: Send, state: () => GameState) => void;
  seed?: (store: Store) => void;
}

/** A server over a Test whose log was written first with a clock that never leaves anything busy. */
async function serve({ script, seed }: ServeOptions = {}) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  if (seed) {
    const store = new Store(join(data, 'store'));
    seed(store);
    store.close();
  }
  if (script) {
    let t = Date.now() - 86_400_000;
    const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([SAMPLE_DIR]), now: () => (t += 60_000) });
    script((body) => {
      const outcome = s.command({ ...body, seq: s.state.seq }, 'admin');
      if (!outcome.ok) throw new Error(`prepare ${body.type}: ${outcome.reason}`);
    }, () => s.state);
    s.close();
  }
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  servers.push(server);
  const send = (body: Body) => {
    const outcome = server.session.command({ ...body, seq: server.session.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
  };
  return { server, send, state: () => server.session.state };
}

function setUp(send: Send) {
  send({ type: 'loadSet', setId: SET_ID } as Body);
  send({ type: 'pickUnits', units: UNITS });
  send({ type: 'setOrder' });
  send({ type: 'toss' });
}

/** One whole over: the first unit in calls `rank`, the next `rank` + 1, and so on, since no two share an answer (T22). */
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

async function unlock(page: Page) {
  await page.getByRole('button', { name: 'Unlock' }).tap();
  await page.getByRole('button', { name: 'No', exact: true }).tap();
}

async function openAdmin(page: Page, url: string) {
  await page.goto(`${url}/admin/`);
  await unlock(page);
  await expect(page.locator('.control-bar')).toBeVisible();
}

/**
 * No sideways scrolling and no zoom: on a phone, a page wider than the screen
 * widens the layout itself (and zooms out), so compare with the phone's width.
 */
async function fits(page: Page, where: string) {
  const sizes = await page.evaluate(() => ({
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    width: window.innerWidth,
  }));
  expect(sizes.width, `${where}: layout width (zoomed out if wider)`).toBe(PHONE.width);
  expect(sizes.scroll, `${where}: page width`).toBeLessThanOrEqual(PHONE.width);
}

/** Next is on screen without scrolling. */
async function nextInReach(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await page.locator('.control-bar .next').boundingBox();
  expect(box, `${where}: Next drawn`).not.toBeNull();
  expect(box!.y, `${where}: Next top`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${where}: Next bottom`).toBeLessThanOrEqual(PHONE.height);
  expect(box!.y, `${where}: Next pinned to the bottom half`).toBeGreaterThan(PHONE.height / 2);
  // Still in reach after scrolling to the end of the page.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const after = await page.locator('.control-bar .next').boundingBox();
  expect(after!.y + after!.height, `${where}: Next bottom after scrolling`).toBeLessThanOrEqual(PHONE.height);
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function screenOk(page: Page, where: string) {
  await fits(page, where);
  await nextInReach(page, where);
  if (process.env.QUI7_SHOTS) await page.screenshot({ path: join(process.env.QUI7_SHOTS, `${where.replace(/\W+/g, '-')}.png`), fullPage: true });
}

/** Smallest height among the matching elements that are drawn. */
const minHeight = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    Math.min(...els.filter((e) => e.getClientRects().length > 0).map((e) => e.getBoundingClientRect().height)),
  );

test('the lock screen, the roster and Test setup fit a phone', async ({ page }) => {
  const { server } = await serve({
    seed: (store) => {
      const edits = [
        ...UNITS.map((u) => ({ name: u.name, players: u.players })),
        { name: 'MIDWICKETMAVENS', players: ['Bartholomew Featherstonehaugh', 'Maximiliana Wolfeschlegel', 'Ottoline Ravenscroft'] },
      ];
      for (const e of edits) {
        const outcome = store.edit({ op: 'saveEntry', ...e });
        if (!outcome.ok) throw new Error(`seed ${e.name}: ${outcome.reason}`);
      }
    },
  });
  await page.goto(`${server.url}/admin/`);
  await fits(page, 'lock screen');
  await unlock(page);
  await expect(page.getByRole('region', { name: 'Roster' })).toBeVisible();
  await screenOk(page, 'setup');
  expect(await minHeight(page, '.admin-main button:not(.link)'), 'setup buttons').toBeGreaterThanOrEqual(44);
  expect(await minHeight(page, '.choice'), 'setup choices').toBeGreaterThanOrEqual(44);
});

test('an over on a phone: the turn first, tap to fill, Go locks, each stage fits', async ({ page }) => {
  const { server, send, state } = await serve({
    script: (send) => {
      setUp(send);
      send({ type: 'openOver' });
    },
  });
  await openAdmin(page, server.url);
  const theme = currentOver(state())!.theme;

  // Stage 1: the question, with the clock.
  await expect(page.locator('.turn[data-stage="question"]')).toBeVisible();
  await screenOk(page, 'the question');
  const turn = await page.locator('.turn').boundingBox();
  const key = await page.locator('.key').boundingBox();
  expect(turn!.y, 'the turn comes before the key').toBeLessThan(key!.y);
  expect(await minHeight(page, '.clock button'), 'clock buttons').toBeGreaterThanOrEqual(44);

  // The strip folds to the current over; a tap opens it.
  const strip = page.getByRole('button', { name: /Order of play/ });
  await expect(page.locator('.strip .slot:visible')).toHaveCount(1);
  await strip.tap();
  await expect(page.locator('.strip .slot:visible')).toHaveCount(OVERS);
  await fits(page, 'the strip open');
  await strip.tap();
  await expect(page.locator('.strip .slot:visible')).toHaveCount(1);

  // Stage 2: the answers.
  await page.getByRole('button', { name: 'End the timeout' }).tap();
  const box = page.getByRole('combobox', { name: 'Answer' });
  await expect(box).toBeVisible();
  await screenOk(page, 'the answers');
  expect(await box.getAttribute('enterkeyhint')).toBe('go');
  for (const sel of ['.key-row', '.bat-row', '.entry button']) {
    expect(await minHeight(page, sel), sel).toBeGreaterThanOrEqual(44);
  }

  // By use (Phase 14D): the entry, DRS, Lock, Timed out and all 11 key rows are on the first screenful, clear of the bars.
  const hidden = () =>
    page.evaluate(() => {
      const top = document.querySelector('.control-bar')!.getBoundingClientRect().bottom;
      const bottom = document.querySelector('.control-bar .drive')!.getBoundingClientRect().top;
      const wanted = ['.entry input.answer', '.entry .switch', '.entry .primary', '.entry .danger', '.key-list[aria-label="The XI"] .key-row'];
      const out = wanted.flatMap((q) => [...document.querySelectorAll(q)]).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top < top - 1 || r.bottom > bottom + 1;
      });
      return { scrolled: scrollY, count: wanted.flatMap((q) => [...document.querySelectorAll(q)]).length, out: out.map((el) => `${el.textContent} at ${Math.round(el.getBoundingClientRect().top)}`) };
    });
  expect(await hidden(), 'no scrolling in the answers stage').toEqual({ scrolled: 0, count: 15, out: [] });

  const first = currentOver(state())!.order[0]!;
  const third = sample.questions[theme].ranks[2].answer as string;
  // The placeholder says "tap" and fits the box.
  const hint = await box.evaluate((el: HTMLInputElement) => {
    const style = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { text: el.placeholder, fits: ctx.measureText(el.placeholder).width <= room };
  });
  expect(hint.text).toMatch(/tap/);
  expect(hint.text).not.toMatch(/drag|click/);
  expect(hint.fits, `"${hint.text}" fits the box`).toBe(true);
  await expect(page.locator('.key-head .sub')).toContainText('tap a row to fill the answer box');

  // T15: a long answer in the key ends in "…" at two lines, never cut silently, and carries the whole answer as its title.
  const keyAns = await page.locator('.key-row .ans').evaluateAll((els) =>
    els.map((el) => ({ clamp: getComputedStyle(el).webkitLineClamp, wrap: getComputedStyle(el).overflowWrap, title: el.getAttribute('title') === el.textContent })),
  );
  expect(keyAns.length).toBeGreaterThan(11);
  for (const a of keyAns) expect(a).toEqual({ clamp: '2', wrap: 'break-word', title: true });

  // T16: Next names the lock to make; a 16-letter name wraps whole, never split mid-word.
  const splitWords = () =>
    page.evaluate(() => {
      const el = document.querySelector('.control-bar .drive .next')!;
      const was = el.firstChild!.textContent;
      el.firstChild!.textContent = "Lock SILLYMIDOFFSIDES's answer";
      const text = el.firstChild!;
      const out: string[] = [];
      for (const m of text.textContent!.matchAll(/\S+/g)) {
        const r = document.createRange();
        r.setStart(text, m.index!);
        r.setEnd(text, m.index! + m[0].length);
        const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
        const box = el.getBoundingClientRect();
        if (lines.size > 1 || r.getBoundingClientRect().right > box.right + 0.5) out.push(m[0]);
      }
      text.textContent = was;
      return out;
    });
  expect(await splitWords(), 'words split or spilling in Next').toEqual([]);

  // T20: on a touch screen the box waits for a tap, so the keyboard stays down: not on opening, not after a tap on the key.
  await expect(box).not.toBeFocused();
  await page.locator('.key-row[data-rank="3"]').tap();
  await expect(box).toHaveValue(third);
  await expect(box).not.toBeFocused();
  await box.tap();
  await expect(box).toBeFocused();
  // Picked: the list folds away and the note says the rank.
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(page.locator('.entry .will-score')).toContainText('Rank 3');
  await box.press('Enter');
  await expect.poll(() => currentOver(state())!.calls[first]).toMatchObject({ text: third, result: { kind: 'rank', rank: 3 } });

  // The next unit in, with a row already called: still one screenful.
  await expect(page.getByRole('form', { name: `Answer for ${currentOver(state())!.order[1]}` })).toBeVisible();
  expect(await hidden(), 'the second unit in').toEqual({ scrolled: 0, count: 15, out: [] });
  await expect(page.locator('.key-row[data-rank="3"]')).toHaveClass(/called/);

  // Stage 3: the card arrives by itself once every unit is in.
  for (const u of currentOver(state())!.order.slice(1)) send({ type: 'lockAnswer', unit: u, text: 'Nobody', rank: null, drs: false });
  await expect(page.locator('.turn[data-stage="card"]')).toBeVisible({ timeout: CARD_BUSY_MS + 5_000 });
  await expect(page.locator('.control-bar .next')).toHaveText(/^Reveal 1 to \d+$/); // the card lights up by itself
  await screenOk(page, 'the card');
  // No entry now: the steps come first.
  const steps = await page.locator('.steps').boundingBox();
  expect(steps!.y, 'the steps before the key').toBeLessThan((await page.locator('.key').boundingBox())!.y);
  // The page ends clear of the fixed bar (round 1, F5).
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const foot = await page.evaluate(() => ({
    last: Math.max(...[...document.querySelectorAll('.panel')].map((el) => el.getBoundingClientRect().bottom)),
    bar: document.querySelector('.control-bar .drive')!.getBoundingClientRect().top,
  }));
  expect(foot.last, 'the last panel ends above the bar').toBeLessThanOrEqual(foot.bar);
});

test('Tea and the result fit a phone', async ({ page }) => {
  const tea = await serve({
    script: (send, state) => {
      setUp(send);
      for (let n = 1; n <= TEA_AFTER; n++) playOver(send, state, n);
    },
  });
  await openAdmin(page, tea.server.url);
  await expect(page.getByRole('heading', { name: 'Tea' }).first()).toBeVisible();
  await screenOk(page, 'Tea');
  expect(await minHeight(page, '.pp-pick'), 'Powerplay picks').toBeGreaterThanOrEqual(44);

  const result = await serve({
    script: (send, state) => {
      setUp(send);
      for (let n = 1; n <= OVERS; n++) {
        playOver(send, state, (n % 7) + 1);
        if (n === TEA_AFTER) {
          if (state().powerplay!.leader === null) send({ type: 'teaToss' });
          send({ type: 'pickPowerplay', over: 5 });
          send({ type: 'confirmPowerplay' });
        }
      }
    },
  });
  await openAdmin(page, result.server.url);
  await expect(page.locator('.result-line')).toBeVisible();
  await screenOk(page, 'the result');
});

test('the timeout shows the server’s seconds on pages whose clocks are 5 s off', async ({ page, context }) => {
  const { server, send, state } = await serve({
    script: (send) => {
      setUp(send);
      send({ type: 'openOver' });
    },
  });
  const skew = (p: Page, ms: number) =>
    p.addInitScript((ms) => {
      const real = Date.now.bind(Date);
      Date.now = () => real() + ms;
    }, ms);
  await skew(page, 5_000);
  const game = await context.newPage();
  await skew(game, -5_000);
  await openAdmin(page, server.url);
  await game.goto(`${server.url}/game/`);
  await expect(game.locator('.timeout-n')).toBeVisible();

  send({ type: 'timeoutPlay' });
  await expect(page.locator('.clock.running')).toBeVisible();
  await page.waitForTimeout(2_500);

  const serverSeconds = () => {
    const t = currentOver(state())!.timeout;
    return Math.ceil((t.remainingMs - (Date.now() - t.runningSince!)) / 1000);
  };
  const adminSeconds = Number(await page.locator('.clock-n').textContent());
  const s1 = serverSeconds();
  const gameSeconds = Number(await game.locator('.timeout-n .tins').getAttribute('aria-label'));
  const s2 = serverSeconds();
  expect(Math.abs(adminSeconds - s1), `admin ${adminSeconds}, server ${s1}`).toBeLessThanOrEqual(1);
  expect(Math.abs(gameSeconds - s2), `game ${gameSeconds}, server ${s2}`).toBeLessThanOrEqual(1);
});
