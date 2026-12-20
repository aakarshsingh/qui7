/**
 * Phase 13: every scene, photographed for review into test-results/screens/:
 * the game at 1920×1080 and at 1280×720 (a Zoom share), admin on a phone at
 * 390×844, and /rules. Each scene is prepared by writing its log first. At
 * every one the game page is scanned: it holds no answer that hasn't been
 * turned or called, and no player's name outside the series table.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store } from '../../src/server/store';
import type { Command } from '../../src/shared/game/commands';
import type { UnitInfo } from '../../src/shared/game/events';
import { currentOver, type GameState } from '../../src/shared/game/reducer';
import { nextAction, RULE_SLIDES } from '../../src/shared/game/scenes';
import { tossMs } from '../../src/shared/motion';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

/** How a struck value is struck: no flat line-through, and a slanted bar over it (T4). */
const slant = (el: Element) => {
  const after = getComputedStyle(el, '::after');
  return { line: getComputedStyle(el).textDecorationLine, slash: after.content !== 'none' && after.transform !== 'none' };
};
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

const setUp = (send: Send, series = false, units: UnitInfo[] = UNITS) => {
  send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
  send({ type: 'pickUnits', units });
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
/** Everyone level: a Wide each, every over, since no two units share an answer (T22). */
const level = () => null;

function toTea(send: Send, state: () => GameState, rank = varied, series = false, units: UnitInfo[] = UNITS) {
  setUp(send, series, units);
  send({ type: 'toss' });
  for (let n = 1; n <= 4; n++) playOver(send, state, rank);
}

function toFinal(send: Send, state: () => GameState, rank = varied, series = false, units: UnitInfo[] = UNITS) {
  toTea(send, state, rank, series, units);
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

/** `random` fixes the draws, so several servers share one order of play. */
async function serve(script: (send: Send, state: () => GameState) => void, random?: () => number, setDir = SAMPLE_DIR) {
  const data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  dirs.push(data);
  const store = new Store(join(data, 'store'));
  for (const t of TEAMS) store.edit({ op: 'saveEntry', name: t.name, players: t.players });
  store.close();
  let t = Date.now() - 86_400_000;
  const s = new Session({ logPath: join(data, 'runs', 'current.jsonl'), sets: new SetLibrary([setDir]), now: () => (t += 60_000), random });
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
  expect(await phone.locator('.control-bar .next').evaluate((b) => b.scrollWidth - b.clientWidth), `${name}: Next holds its words`).toBeLessThanOrEqual(1);
  await phone.screenshot({ path: join(SHOTS, `admin-${name}-390.png`), fullPage: true });
  await phone.close();
  if (scene !== 'over' && scene !== 'superBall') return;
  // The over screen on the laptop too (Phase 14D).
  const laptop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await laptop.goto(`${server.url}/admin/`);
  await laptop.getByRole('button', { name: 'Unlock' }).click();
  await laptop.getByRole('button', { name: 'No', exact: true }).click();
  await expect(laptop.locator('.control-bar')).toBeVisible();
  await laptop.waitForTimeout(300);
  await laptop.screenshot({ path: join(SHOTS, `admin-${name}-1280.png`) });
  if (await laptop.locator('.entry').count()) {
    const last = await laptop.locator('.key-list[aria-label="The XI"]').evaluate((el) => el.getBoundingClientRect().bottom);
    expect(last, `${name}: the entry and all 11 rows on one laptop screen`).toBeLessThanOrEqual(800);
  }
  await laptop.close();
}

for (const [name, script] of Object.entries(SCENES)) {
  test(`screens: ${name}`, async ({ browser }) => {
    const server = await serve(script);
    await shoot(browser, name, server);
  });
}

test('screens: theme names of any length stay on the boards (freeform quizzes)', async ({ browser }) => {
  const names = ['Worldwide Christmas Movies WWW', 'Wonderful Christmas Markets WW', 'Famous Films Set At Christmas', 'Commemorative Christmas Meals', 'Wham Mariah and Merry Melodies', 'Snowmen Snowwomen & Snowstorms', 'Most Memorable Christmas Games'];
  const dir = mkdtempSync(join(tmpdir(), 'qui7-sets-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'long.json'), JSON.stringify({ ...sample, questions: Object.fromEntries(Object.values<any>(sample.questions).map((q, i) => [names[i]!, q])) }));
  for (const scene of ['order', 'board'] as const) {
    const server = await serve((send) => {
      send({ type: 'loadSet', setId: `${basename(dir)}/long` } as Body);
      send({ type: 'pickUnits', units: UNITS });
      send({ type: 'setOrder' });
      if (scene === 'board') send({ type: 'toss' });
    }, undefined, dir);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${server.url}/game/`);
    await expect(page.locator(`[data-scene="${scene}"]`)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(SHOTS, `game-long-themes-${scene}.png`) });
    const off = await page.locator('.flap, .flap-n, .tea-line, .slot .plate, .slot-theme, .slot .s').evaluateAll((els) =>
      els.filter((e) => e.getBoundingClientRect().left < 0 || e.getBoundingClientRect().right > innerWidth || e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className}: ${e.textContent}`),
    );
    expect(off, `${scene}: nothing runs off or is cut`).toEqual([]);
    await page.close();
  }
});

test('screens: /rules', async ({ browser }) => {
  const titles = [...RULE_SLIDES, 'A sample over'];
  test.setTimeout(120_000); // 8 slides at 3 sizes, each waiting for its pieces to hang in
  for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 650 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: size });
    const server = servers[0] ?? (await serve(() => {}));
    await page.goto(`${server.url}/rules/`);
    const answers = [...Object.values<any>(sample.questions).flatMap((q) => [...q.ranks, ...q.nearMisses]), ...sample.superBall.ranks]
      .map((r) => r.answer)
      .filter((a) => !PUBLIC_TEXT.includes(a));
    for (let n = 1; n <= titles.length; n += 1) {
      await expect(page.locator(`.slide[data-slide="${n}"]`)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(2_500); // the pieces hang in, one after another
      const text = await page.evaluate(() => document.body.textContent ?? '');
      expect(answers.filter((a) => text.includes(a))).toEqual([]);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('How it works');
      await expect(page.getByRole('status'), 'a slide change is announced').toHaveText(`Slide ${n} of ${titles.length}: ${titles[n - 1]}`);
      await expectWordsFit(page, `/rules ${n} at ${size.width}px`, '.rules-page');
      if (size.width > 390) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), `/rules ${n} fits a ${size.height}px window`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: join(SHOTS, `rules-${n}-${size.width}.png`), fullPage: true });
      if (n < titles.length) await page.getByRole('button', { name: 'Next' }).click();
    }
    await page.close();
  }
});

// ---------------------------------------------------------------- the kit: the board's parts

test('the kit: every part in its colours and lettering, fonts from this server only; tins swap one for one', async ({ browser }) => {
  const server = servers[0] ?? (await serve(() => {}));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(server.url) && !r.url().startsWith('data:')) outside.push(r.url());
  });
  await page.goto(`${server.url}/ui/kit.html`);
  await page.evaluate(() => document.fonts.ready);
  const part = (name: string) => page.locator(`[data-part="${name}"]`);
  const colour = (name: string, prop: 'backgroundColor' | 'color' = 'backgroundColor') => part(name).evaluate((el, prop) => getComputedStyle(el)[prop], prop);

  // The lettering: Francois One, with + − × from Archivo Narrow; both loaded, nothing from elsewhere.
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
  expect(loaded).toEqual(expect.arrayContaining(['Francois One', 'Board Signs', 'Literata']));
  expect(loaded, 'Baskerville is gone').not.toContain('Libre Baskerville');
  expect(outside).toEqual([]);

  // Each row state.
  expect(await colour('row-unrevealed')).toBe('rgb(59, 53, 54)');
  expect(await colour('row-revealed')).toBe('rgb(147, 32, 63)');
  expect(await colour('row-lamp')).toBe('rgb(255, 255, 255)');
  expect(await colour('row-hit')).toBe('rgb(255, 203, 61)');
  expect(await colour('row-tail-hit')).toBe('rgb(242, 106, 69)');
  for (const name of ['row-unrevealed', 'row-revealed', 'row-lamp', 'row-hit', 'row-tail-hit']) {
    expect(await part(name).evaluate((el) => getComputedStyle(el).backgroundImage), `${name} is flat`).toBe('none');
  }

  // Tins: right-aligned on three pegs, bare pegs otherwise, the minus a tin of its own.
  const tins = (name: string) => part(name).locator('.peg').evaluateAll((pegs) => pegs.map((p) => p.querySelector('.tin:not(.off)')?.textContent ?? ''));
  expect(await tins('tins-blank')).toEqual(['', '', '']);
  expect(await tins('tins-one')).toEqual(['', '', '6']);
  expect(await tins('tins-two')).toEqual(['', '2', '4']);
  expect(await tins('tins-minus')).toEqual(['−', '1', '2']);

  // The jersey's edge follows its board; from three, one jersey and ×3.
  const edge = (name: string) => part(name).locator('.jersey path').first().evaluate((el) => getComputedStyle(el).stroke);
  expect(await edge('jersey-claret')).toBe('rgb(255, 250, 240)');
  expect(await edge('jersey-yellow')).toBe('rgb(26, 10, 12)');
  await expect(part('jersey-three').locator('.jersey')).toHaveCount(1);
  await expect(part('jersey-three')).toContainText('×3');
  await expect(part('shutter')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, 'kit.png'), fullPage: true });

  // A live change: only the tins that differ are swapped, and the old one is gone once it has dropped.
  const live = part('tins-live');
  expect(await tins('tins-live')).toEqual(['', '1', '2']);
  await live.locator('.peg').nth(1).locator('.tin').evaluate((el) => el.setAttribute('data-kept', ''));
  await page.getByRole('button', { name: '+5', exact: true }).click();
  await expect(live.locator('.tin.off')).toHaveText(['2']);
  expect(await tins('tins-live')).toEqual(['', '1', '7']);
  await expect(live.locator('.tin.off')).toHaveCount(0);
  await expect(live.locator('[data-kept]')).toHaveText('1');
  await page.getByRole('button', { name: '−20', exact: true }).click();
  expect(await tins('tins-live')).toEqual(['', '−', '3']);
  await expect(live.locator('.tins')).toHaveAttribute('aria-label', '−3');

  // Mid-swap, at 210ms, both tins are solid: never ghostly.
  await page.waitForTimeout(900);
  const solid = await page.evaluate(() => {
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '+10')!.click();
    return new Promise<string[]>((done) =>
      requestAnimationFrame(() => {
        const tins = document.querySelectorAll('[data-part="tins-live"] .tin.off, [data-part="tins-live"] .tin.swing');
        const moving = [...tins].flatMap((t) => t.getAnimations());
        for (const a of moving) {
          a.pause();
          a.currentTime = 210;
        }
        const seen = [...tins].filter((t) => t.getAnimations().length).map((t) => getComputedStyle(t).opacity);
        for (const a of moving) a.play();
        done(seen);
      }),
    );
  });
  expect(solid.length).toBeGreaterThanOrEqual(2);
  expect(new Set(solid)).toEqual(new Set(['1']));
  await page.waitForTimeout(900);

  // Reduced motion: the figures simply change.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '+5', exact: true }).click();
  expect(await tins('tins-live')).toEqual(['', '1', '2']);
  await expect(live.locator('.tin.off:visible')).toHaveCount(0);
  await page.close();
});

// ---------------------------------------------------------------- Phase 14C: the plates, the ×2 ball, the layout

const FIVE: UnitInfo[] = [...UNITS, { entry: 'e-FIFTH', name: 'NIGHTWATCHPERSON', kind: 'team', players: ['Hari', 'Indu'] }];

async function openGame(browser: Browser, server: RunningServer) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`${server.url}/game/`);
  await expect(page.locator('[data-scene]').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  return page;
}

/** Every `inner` sits inside its closest `outer`, and inside the 1280×720 stage. */
async function expectInside(page: Page, inner: string, outer: string, label: string) {
  const out = await page.evaluate(
    ([inner, outer]) =>
      [...document.querySelectorAll(inner!)].flatMap((el) => {
        const a = el.getBoundingClientRect();
        const b = el.parentElement!.closest(outer!)!.getBoundingClientRect();
        const ok = a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && b.bottom <= 720 && b.right <= 1280;
        return ok ? [] : [`${el.className}: ${el.textContent}`];
      }),
    [inner, outer],
  );
  expect(out, label).toEqual([]);
}

/** How far down the stage the lowest of these reaches. */
const bottomOf = (page: Page, selector: string) =>
  page.evaluate((q) => Math.max(...[...document.querySelectorAll(q)].map((el) => el.getBoundingClientRect().bottom)), selector);

/** A 16-letter name as wide as names get. */
const WIDEST: UnitInfo = { entry: 'e-WIDEST', name: 'WMWMWMWMWMWMWMWM', kind: 'solo', players: ['Jaya'] };

/** Nothing on the card is cut, spills out of its board, or runs into its neighbour. */
async function expectCardFits(page: Page, label: string) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const box = (el: Element) => el.getBoundingClientRect();
    const all = (q: string) => [...document.querySelectorAll<HTMLElement>(q)].filter((el) => el.getClientRects().length);
    for (const el of all('.o-theme, .unit-name, .unit-said, .sc-answer, .sc-figure, .caller, .sc-wides-list, .q-text, .q-small, .q-source')) {
      const clips = getComputedStyle(el).overflowY !== 'visible';
      if (el.scrollWidth > el.clientWidth + 1 || (clips && el.scrollHeight > el.clientHeight + 0.4 * parseFloat(getComputedStyle(el).fontSize))) out.push(`cut: ${el.className}: ${el.textContent}`);
      if (parseFloat(getComputedStyle(el).fontSize) < 15) out.push(`under 15px: ${el.className}: ${el.textContent}`);
    }
    for (const [inner, outer] of [['.unit-name, .unit-said, .unit .drs, .unit .jersey', '.unit-board'], ['.unit-over .chip', '.unit-over'], ['.sc-answer, .caller', '.sc-called'], ['.sc-figure, .sc-wide', '.plate'], ['.o-theme, .o-over, .o-pp, .review-tag', '.o-head']] as const)
      for (const el of all(inner)) {
        const a = box(el);
        const b = box(el.closest(outer)!);
        if (a.left < b.left - 1 || a.right > b.right + 1 || a.top < b.top - 1 || a.bottom > b.bottom + 1) out.push(`outside ${outer}: ${el.className}: ${el.textContent}`);
      }
    const clear = (above: string, below: string, gap: number) => {
      for (const a of all(above)) for (const b of all(below)) if (box(a).bottom + gap > box(b).top && box(a).right > box(b).left && box(a).left < box(b).right) out.push(`${above} runs into ${below}`);
    };
    clear('.o-text', '.sc-k, .units-head > *, .sc-row', 5);
    clear('.sc-wides', '.q-source', 5);
    // A name and what they said keep clear of their board's edges.
    for (const el of all('.unit-name, .unit-said')) {
      const board = box(el.closest('.unit-board')!);
      if (box(el).top < board.top + 3 || box(el).bottom > board.bottom - 3) out.push(`against the edge: ${el.textContent}`);
    }
    const bar = all('.o-head > *').map(box);
    bar.forEach((b, i) => i && bar[i - 1]!.right > b.left && out.push(`the top bar's pieces ${i} and ${i + 1} overlap`));
    return out;
  });
  expect(bad, label).toEqual([]);
}

test('the card: laid out as the mock, in every state, with 5, 4 and 2 teams', async ({ browser }) => {
  for (const [count, units] of [[5, FIVE], [4, UNITS], [2, UNITS.slice(0, 2)]] as const) {
    let lit: string[] = [];
    const prepare = (upTo: 'lamps' | 'row9' | 'end') => (send: Send, state: () => GameState) => {
      toTea(send, state, varied, false, [...units]);
      if (state().powerplay!.leader === null) send({ type: 'teaToss' });
      send({ type: 'pickPowerplay', over: 5 });
      send({ type: 'confirmPowerplay' });
      send({ type: 'openOver' });
      send({ type: 'timeoutEnd' });
      const over = currentOver(state())!;
      const answer = (r: number) => sample.questions[over.theme].ranks[r - 1].answer;
      const [a, b, c, d, e] = over.order;
      lit = over.order;
      send({ type: 'lockAnswer', unit: a!, text: answer(7), rank: 7, drs: false });
      send({ type: 'lockAnswer', unit: b!, text: answer(8), rank: 8, drs: true }); // saved: −10 struck, 0
      if (c) send({ type: 'lockAnswer', unit: c, text: answer(9), rank: 9, drs: false });
      if (d) send({ type: 'timeOut', unit: d });
      if (e) send({ type: 'lockAnswer', unit: e, text: 'Zzqx', rank: null, drs: false });
      if (upTo === 'lamps') return;
      while (nextAction(state())!.command === 'revealBatch' && (upTo === 'end' || currentOver(state())!.revealed < 9)) send({ type: 'revealBatch' });
      if (upTo === 'end' && nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
    };
    for (const upTo of ['lamps', 'row9', 'end'] as const) {
      const page = await openGame(browser, await serve(prepare(upTo)));
      await expect(page.locator('.unit')).toHaveCount(count);
      await expectCardFits(page, `${count} teams, ${upTo}`);
      const rect = (q: string, n = 0) => page.locator(q).nth(n).evaluate((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); });
      const colour = (q: string, prop: 'backgroundColor' | 'color' = 'backgroundColor') => page.locator(q).first().evaluate((el, prop) => getComputedStyle(el)[prop], prop);
      if (upTo === 'lamps') {
        expect(await colour('.sc-row[data-rank="1"] .plate')).toBe('rgb(59, 53, 54)');
        expect(await colour('.sc-row[data-rank="7"] .plate')).toBe('rgb(255, 255, 255)');
        expect(await colour('.sc-wides .plate')).toBe(count === 5 ? 'rgb(255, 255, 255)' : 'rgb(59, 53, 54)');
      }
      if (upTo === 'end') {
        // Positions from card.png.
        expect(await rect('.o-head')).toEqual([0, 0, 1280, 64]);
        expect(await rect('.sc-row[data-rank="1"] .plate')).toEqual([72, 190, 560, 36]);
        expect(await rect('.sc-row[data-rank="7"] .plate')).toEqual([72, 430, 560, 36]);
        expect(await rect('.sc-row[data-rank="8"] .plate')).toEqual([72, 478, 560, 36]);
        expect(await rect('.sc-wides .plate')).toEqual([72, 638, 560, 36]);
        expect(await rect('.unit-board')).toEqual([716, 190, 268, count === 5 ? 88 : 112]);
        expect((await rect('.unit .tins')).slice(0, 3)).toEqual([1124, 190, 124]);
        expect((await rect('.answers-panel .stripe')).slice(0, 3)).toEqual([1104, 162, 4]);
        if (count >= 4) expect(await bottomOf(page, '.unit-board'), 'the teams end with the Wides line').toBe(674);
        // Every state.
        await expect(page.locator('.sc-row[data-rank="7"] .plate.hit .caller')).toHaveText(lit[0]!);
        if (count > 2) await expect(page.locator('.sc-row[data-rank="9"] .plate.lit .caller')).toHaveText(lit[2]!);
        expect(await colour('.sc-row[data-rank="1"] .plate')).toBe('rgb(147, 32, 63)');
        await expect(page.locator('.units-head')).toHaveText(/This over\s*Total/);
        await expect(page.locator('.unit-over .chip')).toHaveCount(count);
        expect(await colour('.chip.up', 'color')).toBe('rgb(255, 203, 61)');
        // DRS saved −10: the cost small, struck, above the 0.
        const saved = page.locator('.chip.saved');
        await expect(saved.locator('s')).toHaveText('−10');
        expect((await saved.locator('s').boundingBox())!.y).toBeLessThan((await saved.locator('.chip-now').boundingBox())!.y);
        // T4: struck with a slant, never a flat line that reads as a minus.
        expect(await saved.locator('s').evaluate(slant)).toEqual({ line: 'none', slash: true });
        await expect(page.locator('.o-pp')).toHaveText('Powerplay ×2');
        if (count === 4 || count === 5) await expect(page.locator('.unit.timed .unit-said')).toHaveText('Timed out');
      }
      await page.screenshot({ path: join(SHOTS, `card-${upTo}-${count}-teams-1280.png`) });
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(SHOTS, `card-${upTo}-${count}-teams-1920.png`) });
      await page.close();
    }
  }
});

test('the card fits every over of a night with five teams, the widest name, a two-line question and long answers', async ({ browser }) => {
  test.setTimeout(60_000);
  const units = [...FIVE.slice(1), WIDEST];
  const server = await serve((send, state) => toFinal(send, state, (n, i) => (i === 4 ? null : ((n + i * 3) % 11) + 1), false, units));
  const page = await openGame(browser, server);
  for (let n = 1; n <= 7; n += 1) {
    const outcome = server.session.command({ type: 'showReview', over: n, seq: server.session.state.seq }, 'admin');
    expect(outcome.ok).toBe(true);
    await expect(page.locator(`[data-scene="review"][data-over="${n}"]`)).toBeVisible();
    await page.waitForTimeout(100);
    await expectCardFits(page, `over ${n}, ${server.session.state.overs[n - 1]!.theme}`);
    await page.screenshot({ path: join(SHOTS, `card-fits-${server.session.state.overs[n - 1]!.theme.replace(/\W+/g, '-').toLowerCase()}.png`) });
  }
  await page.close();
});

test('the question: the hero, laid out as the demo; every theme fits above the source', async ({ browser }) => {
  test.setTimeout(60_000);
  const themes = new Set<string>();
  for (let n = 1; n <= 7; n += 1) {
    const server = await serve((send, state) => {
      setUp(send);
      send({ type: 'toss' });
      for (let i = 1; i < n; i += 1) {
        if (i === 5) {
          if (state().powerplay!.leader === null) send({ type: 'teaToss' });
          send({ type: 'pickPowerplay', over: 6 });
          send({ type: 'confirmPowerplay' });
        }
        playOver(send, state, varied);
      }
      if (n === 5) {
        if (state().powerplay!.leader === null) send({ type: 'teaToss' });
        send({ type: 'pickPowerplay', over: 6 });
        send({ type: 'confirmPowerplay' });
      }
      send({ type: 'openOver' });
    }, () => 0.4);
    const page = await openGame(browser, server);
    const theme = currentOver(server.session.state)!.theme;
    themes.add(theme);
    const box = (q: string) => page.locator(q).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: r.bottom }; });
    expect(await box('.q-text'), theme).toMatchObject({ x: 150, y: 196, w: 980 });
    expect(await box('.timeout-bar'), theme).toMatchObject({ x: 220, w: 761, h: 8 });
    expect(await box('.timeout-n .tins'), theme).toMatchObject({ x: 1003, w: 57, h: 49 });
    const [text, line, source] = [await box('.q-small'), await box('.timeout-n .tins'), await box('.q-source')];
    expect(line.y - text.bottom, `${theme}: the line stands clear of the small print`).toBeGreaterThan(60);
    expect(source.y - line.bottom, `${theme}: and of the source`).toBeGreaterThan(20);
    expect(await page.locator('.q-text').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), `${theme}: still the hero`).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: join(SHOTS, `question-${theme.replace(/\W+/g, '-').toLowerCase()}.png`) });
    await page.close();
  }
  expect(themes.size).toBe(7);
});

test('the Wides line names every team, however many', async ({ browser }) => {
  const units = [...FIVE.slice(1), WIDEST];
  const server = await serve((send, state) => {
    setUp(send, false, units);
    send({ type: 'toss' });
    for (let wides = 5; wides >= 2; wides -= 1) playOver(send, state, (_, i) => (i < wides ? null : i + 3));
  });
  const page = await openGame(browser, server);
  for (let n = 1; n <= 4; n += 1) {
    expect(server.session.command({ type: 'showReview', over: n, seq: server.session.state.seq }, 'admin').ok).toBe(true);
    await expect(page.locator(`[data-scene="review"][data-over="${n}"] .sc-wide`)).toHaveCount(6 - n);
    await page.waitForTimeout(100);
    await expectCardFits(page, `${6 - n} Wides`);
    await page.screenshot({ path: join(SHOTS, `card-wides-${6 - n}.png`) });
  }
  await page.close();
});

test('the answers stage: the same rows in batting order, no stripe or This over; the team in has the bat, the white edge and In now', async ({ browser }) => {
  const server = await serve((send, state) => {
    setUp(send, false, [...FIVE]);
    send({ type: 'toss' });
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    const over = currentOver(state())!;
    send({ type: 'lockAnswer', unit: over.order[0]!, text: sample.questions[over.theme].ranks[8].answer, rank: 9, drs: true });
  });
  const order = currentOver(server.session.state)!.order;
  const page = await openGame(browser, server);
  await expectCardFits(page, 'the answers stage');
  expect(await page.locator('.unit').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.unit))).toEqual(order);
  await expect(page.locator('.stripe')).toHaveCount(0);
  await expect(page.locator('.units-head')).toHaveText(''); // in batting order: no Total, no tins (T7)
  await expect(page.locator('.answers-panel .tins')).toHaveCount(0);
  await expect(page.locator('.bat')).toHaveCount(1);
  await expect(page.locator(`.unit[data-unit="${order[1]}"] .bat`)).toBeVisible();
  expect(await page.locator('.bat').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 203, 61)');
  await page.screenshot({ path: join(SHOTS, 'card-answers-5-teams-1280.png') });
  await page.close();
});

test('no totals while the rows are in batting order: at 1, 4 and 5 teams, the answers stage has no tins and stands centred; the tins arrive with the card (T7)', async ({ browser }) => {
  test.setTimeout(90_000);
  for (const units of [UNITS.slice(0, 1), UNITS, FIVE]) {
    const n = units.length;
    const server = await serve((send) => {
      setUp(send, false, [...units]);
      send({ type: 'toss' });
      send({ type: 'openOver' });
      send({ type: 'timeoutEnd' });
    });
    const order = currentOver(server.session.state)!.order;
    const press: Send = (body) => {
      const s = server.session;
      const outcome = s.command({ ...body, seq: s.state.seq } as Command, 'admin');
      if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
    };
    // Opened in the answers stage: as after a reload, drawn still.
    let page = await openGame(browser, server);
    await expect(page.locator('[data-stage="answers"]')).toBeVisible();
    await expect(page.locator('.answers-panel .tins'), `${n} teams`).toHaveCount(0);
    await expect(page.locator('.k-total, .k-over, .stripe'), `${n} teams`).toHaveCount(0);
    const boards = await page.locator('.unit-board').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }));
    for (const c of boards) expect(Math.abs(c - 640), `${n} teams: the column stands centred`).toBeLessThan(2);
    await page.screenshot({ path: join(SHOTS, `answers-no-totals-${n}.png`) });

    // Locked one by one, live: still no totals; then the card, with This over, the stripe and the tins arriving.
    // Each its own row: no two share an answer (T22).
    order.slice(0, -1).forEach((unit, i) => press({ type: 'lockAnswer', unit, text: `Call ${unit}`, rank: i + 1, drs: false }));
    await page.waitForTimeout(300);
    await expect(page.locator('.answers-panel .tins')).toHaveCount(0);
    press({ type: 'lockAnswer', unit: order.at(-1)!, text: 'Call last', rank: order.length, drs: false });
    await expect(page.locator('[data-stage="card"]')).toBeVisible();
    await expect(page.locator('.answers-panel .tins')).toHaveCount(n);
    expect(await page.locator('.unit .tins').evaluateAll((els) => els.every((e) => e.classList.contains('arrive'))), 'the tins arrive with This over').toBe(true);
    await expect(page.locator('.k-over')).toHaveClass(/arrive/);
    await page.waitForTimeout(2_000);
    expect(await page.locator('.unit .tins').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity)), 'in place once the card has settled').toEqual(Array(n).fill('1'));
    // Settled, the tins drop their fade, so a row moved in the sort never plays it again.
    expect(await page.locator('.answers-panel .arrive').count(), 'no fade left once settled').toBe(0);
    await expect(page.locator('.k-total')).toHaveText('Total');
    await page.close();

    // A reload in the card: the tins are simply there.
    page = await openGame(browser, server);
    await expect(page.locator('[data-stage="card"]')).toBeVisible();
    await expect(page.locator('.answers-panel .tins')).toHaveCount(n);
    expect(await page.locator('.unit .tins').evaluateAll((els) => els.some((e) => e.classList.contains('arrive'))), 'drawn still').toBe(false);
    await page.close();
  }
});

test('the toss on the flap board: the batting order, the winner on top with the bat, no tins until over 1; ticks only when seen live (16F3)', async ({ browser }) => {
  test.setTimeout(90_000);
  for (const units of [UNITS.slice(0, 1), UNITS, FIVE]) {
    const n = units.length;
    const server = await serve((send) => setUp(send, false, [...units]));
    const page = await openGame(browser, server);
    await expect(page.locator('[data-scene="order"]')).toBeVisible();
    await page.waitForTimeout(3_500); // the order of play has settled
    const s = server.session;
    while (s.busy()) await page.waitForTimeout(100);
    expect(s.command({ type: 'toss', seq: s.state.seq }, 'admin').ok).toBe(true);
    const toss = s.state.toss!;
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(150);
    expect(await page.locator('.batting .cell.ticking').count(), `${n} teams: seen live, the names tick`).toBeGreaterThan(0);
    await page.waitForTimeout(tossMs(n) + 300);
    await expect(page.locator('.batting .cell.ticking')).toHaveCount(0);
    expect(await page.locator('.batting .brow').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.unit)), `${n} teams`).toEqual(toss);
    expect(await page.locator('.batting .brow .flap').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(toss);
    await expect(page.locator(`.batting .brow[data-unit="${toss[0]}"] .won`)).toHaveText('Won the toss');
    await expect(page.locator('.batting .bat')).toHaveCount(1);
    await expect(page.locator('[data-scene="board"] .tins')).toHaveCount(0);
    await expectInside(page, '.brow, .won', '.batting', `${n} teams`);
    await expectInside(page, '.batting .flap', '.scene', `${n} teams`);
    await page.screenshot({ path: join(SHOTS, `toss-board-${n}.png`) });

    // Bad light, then Undo, on the same board: drawn still under the Third umpire, never ticking again.
    expect(s.command({ type: 'coversOn', seq: s.state.seq }, 'admin').ok).toBe(true);
    await page.waitForTimeout(300);
    expect(s.undo(s.state.seq).ok).toBe(true);
    await page.waitForTimeout(150);
    expect(await page.locator('.batting .cell.ticking').count(), `${n} teams: an undo`).toBe(0); // now, not after a retry
    // Back from Playing conditions: still too.
    await page.waitForTimeout(2_600);
    expect(s.command({ type: 'showConditions', seq: s.state.seq }, 'admin').ok).toBe(true);
    await expect(page.locator('[data-scene="conditions"]')).toBeVisible();
    expect(s.command({ type: 'hideConditions', seq: s.state.seq }, 'admin').ok).toBe(true);
    await expect(page.locator('[data-scene="board"]')).toBeVisible();
    await page.waitForTimeout(150);
    expect(await page.locator('.batting .cell.ticking').count(), `${n} teams: back from the rules`).toBe(0); // now, not after a retry
    await page.close();

    // A reload: the same board, drawn still.
    const again = await openGame(browser, server);
    await expect(again.locator('.batting .brow')).toHaveCount(n);
    await expect(again.locator('.batting .cell.ticking')).toHaveCount(0);
    await again.close();
  }
  // From over 1 on: the standings with their tins, as before.
  const after = await serve((send, state) => {
    setUp(send);
    send({ type: 'toss' });
    playOver(send, state, varied);
  });
  const page = await openGame(browser, after);
  await expect(page.locator('.batting')).toHaveCount(0);
  await expect(page.locator('.standings .srow .tins')).toHaveCount(UNITS.length);
  await page.close();
});

test('the covers: a grey tarpaulin rolled out from the left on its roller and back; instant and reduced motion in place; nothing under them readable (16F4)', async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await serve((send, state) => {
    setUp(send);
    send({ type: 'toss' });
    playOver(send, state, varied);
  });
  const s = server.session;
  const press = (type: 'coversOn' | 'coversOff') => expect(s.command({ type, seq: s.state.seq }, 'admin').ok).toBe(true);
  const cover = (page: Page) => page.locator('.rain-cover');
  /** Every animation on the covers stopped at this point, as a frame. */
  const frame = (page: Page, ms: number) => page.evaluate((ms) => document.querySelector('.rain-cover')!.getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = ms; }), ms);
  /** How far across the sheet reaches, where its far edge is when laid, and where the roller's leading edge is. */
  const edges = (page: Page) =>
    page.evaluate(() => {
      const t = document.querySelector('.rain-cover .tarp')!;
      const box = t.getBoundingClientRect();
      const m = /inset\(\S+ ([\d.]+)(px|%)/.exec(getComputedStyle(t).clipPath);
      const sheet = m ? (m[2] === '%' ? box.left + box.width * (1 - Number(m[1]) / 100) : box.right - Number(m[1])) : box.right;
      return { sheet, laid: box.right, roller: document.querySelector('.rain-cover .roller')!.getBoundingClientRect().right };
    });
  const page = await openGame(browser, server);
  await test.step('Bad light: the grass at once, the sheet pulled across it from the left, the roller at its edge, then the words', async () => {
    press('coversOn');
    await expect(cover(page)).toHaveAttribute('data-cover', 'badLight');
    expect(await cover(page).evaluate((c) => c.getAnimations().length), 'the grass is there at once').toBe(0);
    await expect(page.locator('.rain-cover .cover-sheet, .rain-cover .rope, .rain-cover .eyelet')).toHaveCount(0);
    await expect(page.locator('.rain-cover .tarp')).toHaveCount(1);
    for (const ms of [150, 350, 550]) {
      await frame(page, ms);
      const e = await edges(page);
      expect(e.sheet, `${ms}ms: part way across`).toBeGreaterThan(100);
      expect(e.sheet, `${ms}ms: part way across`).toBeLessThan(e.laid);
      expect(Math.abs(e.roller - e.sheet), `${ms}ms: the roller rides the sheet's edge`).toBeLessThan(3);
    }
    await frame(page, 2_000);
    const e = await edges(page);
    expect(e.sheet).toBe(e.laid);
    expect(Math.abs(e.roller - e.laid), 'on: the roller rests showing at the far side').toBeLessThan(3);
    expect(await page.locator('.cover-words').evaluate((w) => getComputedStyle(w).opacity)).toBe('1');
    // Nothing under the covers can be seen: every point of the ground is the covers.
    const under = await page.evaluate(() => {
      const out: string[] = [];
      for (let x = 20; x < 1280; x += 120) for (let y = 80; y < 720; y += 80) if (!document.elementFromPoint(x, y)?.closest('.rain-cover')) out.push(`${x},${y}`);
      return out;
    });
    expect(under).toEqual([]);
    await page.screenshot({ path: join(SHOTS, 'covers-on.png') });
  });

  await test.step('Resume play: rolled back the same way, onto the roller', async () => {
    press('coversOff');
    // The page takes a leaving cover away after 400ms: catch it, stop it half way and measure, in one go.
    await page.waitForSelector('.rain-cover.leaving');
    const { names, e } = await page.evaluate(() => {
      const c = document.querySelector('.rain-cover')!;
      const all = c.getAnimations({ subtree: true });
      all.forEach((a) => { a.pause(); a.currentTime = 190; });
      const t = c.querySelector('.tarp')!;
      const box = t.getBoundingClientRect();
      const m = /inset\(\S+ ([\d.]+)(px|%)/.exec(getComputedStyle(t).clipPath);
      const sheet = m ? (m[2] === '%' ? box.left + box.width * (1 - Number(m[1]) / 100) : box.right - Number(m[1])) : box.right;
      return { names: all.map((a) => (a as CSSAnimation).animationName), e: { sheet, roller: document.querySelector('.rain-cover .roller')!.getBoundingClientRect().right } };
    });
    expect(names).toEqual(expect.arrayContaining(['covers-back', 'roller-back']));
    expect(e.sheet, 'half way back').toBeGreaterThan(100);
    expect(e.sheet, 'half way back').toBeLessThan(1200);
    expect(Math.abs(e.roller - e.sheet)).toBeLessThan(3);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
    await expect(cover(page)).toHaveCount(0);
  });

  await test.step('the Third umpire: in place at once, the roller showing; then rolled back', async () => {
    await page.waitForTimeout(500);
    expect(s.undo(s.state.seq).ok).toBe(true); // Resume play
    expect(s.undo(s.state.seq).ok).toBe(true); // Bad light: no covers left once the umpire lifts
    await expect(cover(page)).toHaveAttribute('data-cover', 'umpire');
    await expect(cover(page)).toHaveClass(/instant/);
    expect(await page.locator('.rain-cover').evaluate((c) => c.getAnimations({ subtree: true }).length)).toBe(0);
    const u = await edges(page);
    expect(Math.abs(u.roller - u.laid)).toBeLessThan(3);
    await expect(cover(page)).toHaveCount(0, { timeout: 5_000 });
  });
  await page.close();

  await test.step('reduced motion: on and off in place', async () => {
    const still = await openGame(browser, server);
    await still.emulateMedia({ reducedMotion: 'reduce' });
    press('coversOn');
    await expect(cover(still)).toBeVisible();
    expect(await still.locator('.rain-cover').evaluate((c) => c.getAnimations({ subtree: true }).length)).toBe(0);
    const e = await edges(still);
    expect(e.sheet).toBe(e.laid);
    expect(Math.abs(e.roller - e.laid), 'the roller at the far side').toBeLessThan(3);
    press('coversOff');
    await expect(cover(still)).toHaveCount(0);
    await still.close();
  });
});

test('the Powerplay over is marked ×2 once confirmed: on the board, on its ball in every over, and in a review', async ({ browser }) => {
  const server = await serve((send, state) => toTea(send, state));
  const page = await openGame(browser, server);
  const send: Send = (body) => {
    const outcome = server.session.command({ ...body, seq: server.session.state.seq }, 'admin');
    if (!outcome.ok) throw new Error(`${body.type}: ${outcome.reason}`);
  };
  send({ type: 'showReview', over: 1 });
  await expect(page.locator('.review .balls')).toBeVisible();
  await expect(page.locator('.ball-x2'), 'not before the confirm').toHaveCount(0);
  send({ type: 'closeReview' });
  if (server.session.state.powerplay!.leader === null) send({ type: 'teaToss' });
  send({ type: 'pickPowerplay', over: 6 });
  send({ type: 'confirmPowerplay' });
  await expect(page.locator('[data-scene="board"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.slot .x2')).toHaveText('×2');
  await expect(page.locator('.slot[data-over="6"] .x2')).toHaveCount(1);
  send({ type: 'showReview', over: 2 });
  await expect(page.locator('.review .ball-x2')).toHaveText('×2');
  send({ type: 'closeReview' });
  send({ type: 'openOver' });
  await expect(page.locator('.ball-x2')).toHaveText('×2');
  await expect(page.locator('.balls .set').nth(1).locator('> *').nth(1), 'the sixth ball').toHaveClass(/ball-x/);
  await page.close();
});

test('layout: the between-overs screens use the stage, and fit with 1 team and with 5', async ({ browser }) => {
  for (const [count, units] of [[1, UNITS.slice(0, 1)], [4, UNITS], [5, FIVE]] as const) {
    const at = async (name: string, script: (send: Send, state: () => GameState) => void, inner: string, outer: string, reaches: number) => {
      const page = await openGame(browser, await serve(script));
      await expectInside(page, inner, outer, `${name}, ${count} teams`);
      if (count >= 4) expect(await bottomOf(page, inner), `${name}, ${count} teams: reaches down the stage`).toBeGreaterThan(reaches);
      await page.screenshot({ path: join(SHOTS, `layout-${name}-${count}-teams.png`) });
      await page.close();
    };
    const list = [...units];
    await at('order', (send) => setUp(send, false, list), '.flap-row, .tea-line, .credit', '.scene', 640);
    await at('board', (send) => (setUp(send, false, list), send({ type: 'toss' })), '.slot, .brow, .flap, .won, .still-to-play', '.scene', 640);
    await at('tea', (send, state) => toTea(send, state, varied, false, list), '.pp-slot, .pp-still, .pp-leader', '.scene', 600);
    await at('final', (send, state) => toFinal(send, state, varied, false, list), '.final-row, .result', '.scene', 600);
    await at('final-series', (send, state) => toFinal(send, state, varied, true, list), '.final-row, .result, .series-row', '.scene', 600);
  }
});

/** No words or figures on the scene are cut, smaller than 15px, or outside the board they are on. */
async function expectWordsFit(page: Page, label: string, within = '.scene') {
  const bad = await page.evaluate((within) => {
    const out: string[] = [];
    const scene = document.querySelector(within)!;
    const walk = document.createTreeWalker(scene, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent!.trim();
      const el = walk.currentNode.parentElement!;
      if (!text || !el.getClientRects().length || el.closest('[role="status"]')) continue; // a status line is only read out
      if (parseFloat(getComputedStyle(el).fontSize) < 15) out.push(`under 15px: ${text}`);
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const a = range.getBoundingClientRect();
      for (let b: Element | null = el; b; b = b.parentElement) {
        if (b === scene || b.matches('.plate, .cell, .tin, .board')) {
          const box = b.getBoundingClientRect();
          if (a.left < box.left - 0.5 || a.right > box.right + 0.5) out.push(`outside its board: ${text}`);
        }
        if (b === scene) break;
        if (getComputedStyle(b).overflowX !== 'visible' && b.scrollWidth > b.clientWidth + 1) out.push(`cut: ${text}`);
      }
    }
    return out;
  }, within);
  expect(bad, label).toEqual([]);
}

test("admin, the scorer's side: the board's lettering, flat, ruled lists, and no Baskerville in the build", async ({ browser }) => {
  expect(readdirSync(out, { recursive: true }).filter((f) => /baskerville/i.test(String(f)))).toEqual([]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${(await serve(SCENES['06-over-answers']!)).url}/admin/`);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.locator('.entry')).toBeVisible();
  const look = await page.evaluate(() => {
    const all = [...document.querySelectorAll('.admin, .admin *')].map((el) => getComputedStyle(el));
    const style = (q: string) => getComputedStyle(document.querySelector(q)!);
    return {
      painted: all.filter((s) => s.backgroundImage !== 'none' || s.borderImageSource !== 'none').length,
      names: style('.bat-row .nm').fontFamily,
      ranks: style('.key-row .rk').fontFamily,
      answers: style('.key-row .ans').fontFamily,
      ruled: [style('.bat-row').borderLeftWidth, style('.bat-row').borderTopWidth],
      pressable: style('.key-row').borderLeftWidth,
    };
  });
  expect(look).toEqual({
    painted: 0,
    names: expect.stringContaining('Francois One'),
    ranks: expect.stringContaining('Francois One'),
    answers: expect.stringContaining('Literata'),
    ruled: ['0px', '1px'],
    pressable: '1px',
  });
  await page.close();
});

test('the rules, premise first: seven slides, the credit on each, the themes shuffled, the architect\'s words (T5, T19)', async ({ browser }) => {
  test.setTimeout(90_000);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const server = await serve(() => {});
  const themes: string[][] = [];
  for (let round = 0; round < 3; round += 1) {
    await page.goto(`${server.url}/rules`);
    for (let n = 1; n <= RULE_SLIDES.length; n += 1) {
      const slide = page.locator(`.slide[data-slide="${n}"]`);
      await expect(slide.locator('.slide-title')).toHaveText(RULE_SLIDES[n - 1]!);
      await expect(slide.locator('.slide-credit'), `slide ${n}: the credit`).toHaveText("Inspired by TENS10N, Ian Leighfield's YouTube quiz");
      // On /rules TENS10N links to its channel, in a new tab.
      await expect(slide.locator('.slide-credit a')).toHaveAttribute('href', 'https://www.youtube.com/@Tens10n_game');
      await expect(slide.locator('.slide-credit a')).toHaveAttribute('target', '_blank');
      if (RULE_SLIDES[n - 1] === 'A Test') {
        const shown = await slide.locator('.sl-over .plate').allTextContents();
        expect(shown).toHaveLength(7);
        themes.push(shown);
        // All seven show first; then shutters roll down over 5 to 7, locked until the Powerplay.
        const clips = () => slide.locator('.sl-over .shutter').evaluateAll((els) => els.map((e) => getComputedStyle(e).clipPath));
        expect(await clips()).toHaveLength(3);
        if (round === 0) {
          expect((await clips()).every((c) => c.includes('100%')), 'the seven themes show first').toBe(true);
          await page.waitForTimeout(3_600);
          expect(await clips(), 'then the shutters are down').toEqual(['none', 'none', 'none']);
        }
        await expect(slide.locator('.slide-words')).toContainText('one category each, in a random order drawn at the start of play');
      }
      if (RULE_SLIDES[n - 1] === 'An over') {
        await expect(slide.locator('.slide-words')).toHaveText(
          'Every question hides a top 11, and a strategic timeout gives you 77 seconds to think it over. Then we take turns and everyone gives one answer, in batting order which rotates each over to keep it fair.',
        );
        await expect(slide.locator('.sl-bats')).toContainText('Timed out');
      }
      if (RULE_SLIDES[n - 1] === 'Thalas and ties') {
        const [ball, each] = await Promise.all(['.sl-steps .plate:nth-child(2) .sl-step', '.sl-steps .plate:nth-child(2) .sl-said'].map((q) => slide.locator(q).boundingBox()));
        // its own line: it starts well below the middle of Super Ball (their line boxes overlap by a few px of leading)
        expect(each!.y, 'one answer each, below Super Ball').toBeGreaterThan(ball!.y + ball!.height * 0.7);
        expect(Math.abs(each!.x - ball!.x), 'under it, not beside it').toBeLessThan(4);
      }
      if (n < RULE_SLIDES.length) await page.getByRole('button', { name: 'Next' }).click();
    }
  }
  for (const t of themes) expect([...t].sort(), 'the same seven themes').toEqual([...themes[0]!].sort());
  expect(new Set(themes.map((t) => t.join())).size, 'in a new order each time the page is opened').toBeGreaterThan(1);
  // On the game's Playing conditions too.
  const shown = await serve((send) => (setUp(send), send({ type: 'toss' }), send({ type: 'showConditions' })));
  const game = await openGame(browser, shown);
  await expect(game.locator('.slide .slide-credit')).toContainText('Inspired by');
  await expect(game.locator('.slide-title')).toHaveText('The game');
  await game.close();
  await page.close();
});

test('the rules slides on the game: a sentence or two and one picture each, on one screen', async ({ browser }) => {
  const server = await serve((send) => (setUp(send), send({ type: 'toss' }), send({ type: 'showConditions' })));
  const page = await openGame(browser, server);
  for (let n = 1; n <= RULE_SLIDES.length; n += 1) {
    await expect(page.locator(`.slide[data-slide="${n}"]`)).toBeVisible();
    await expect(page.locator('.hd')).toContainText(`${n} of ${RULE_SLIDES.length}`);
    await page.waitForTimeout(2_500);
    await expectWordsFit(page, `slide ${n}`);
    // T4: the DRS slide's struck costs are slanted too.
    for (const struck of await page.locator('.slide s').all()) expect(await struck.evaluate(slant), `slide ${n}`).toEqual({ line: 'none', slash: true });
    await expect(page.locator('.slide-pic')).toHaveCount(1);
    expect((await page.locator('.slide-words').textContent())!.match(/(?<!No)[.](?= |$)/g)!.length, 'sentences').toBeLessThanOrEqual(2);
    expect(await bottomOf(page, '.slide *'), `slide ${n} ends on the screen`).toBeLessThanOrEqual(700);
    const apart = await page.evaluate(() => document.querySelector('.slide-pic')!.firstElementChild!.getBoundingClientRect().top - document.querySelector('.slide-words')!.getBoundingClientRect().bottom);
    expect(apart, `slide ${n}: the picture is clear of the words`).toBeGreaterThanOrEqual(16);
    await page.screenshot({ path: join(SHOTS, `slide-${n}.png`) });
    if (n < RULE_SLIDES.length) server.session.command({ type: 'nextSlide', seq: server.session.state.seq }, 'admin');
  }
  // Drawn still on a reload, and still when the next view comes.
  await page.reload();
  await expect(page.locator('.slide')).toBeVisible();
  server.session.command({ type: 'coversOn', seq: server.session.state.seq }, 'admin');
  await expect(page.locator('.rain-cover')).toBeVisible();
  await expect(page.locator('.slide .hang')).toHaveCount(0);
  await page.close();
});

test('the between-overs screens: five teams, the widest name in front with its Thalas, nothing cut', async ({ browser }) => {
  test.setTimeout(90_000);
  const five = [WIDEST, ...FIVE.slice(1)];
  const others = [1, 3, 9, 11];
  /** The widest name calls row 7 every over; the rest share the other rows. */
  const widestLeads = (state: () => GameState) => (_n: number, i: number) => {
    const order = currentOver(state())!.order;
    return order[i] === WIDEST.name ? 7 : others[order.filter((u) => u !== WIDEST.name).indexOf(order[i]!)]!;
  };
  const at = async (name: string, script: (send: Send, state: () => GameState) => void) => {
    const page = await openGame(browser, await serve(script));
    await page.screenshot({ path: join(SHOTS, `widest-${name}.png`) });
    await expectWordsFit(page, name);
    return page;
  };
  await (await at('holding', () => {})).close();
  // Teams picked and a set loaded: who plays and the seven themes, waiting on the order of play.
  const waiting = await at('holding-ready', (send) => {
    send({ type: 'loadSet', setId: 'sample/test-sample' } as Body);
    send({ type: 'pickUnits', units: five });
  });
  await expect(waiting.locator('.hold-unit')).toHaveCount(5);
  await expect(waiting.locator('.hold-theme')).toHaveCount(7);
  await expect(waiting.locator('.holding-line')).toHaveText('Setting the order of play next');
  expect(await bottomOf(waiting, '.holding-card > *'), 'all on the screen').toBeLessThanOrEqual(700);
  await waiting.close();
  await (await at('order', (send) => setUp(send, false, five))).close();
  const afterTwo = await at('board', (send, state) => {
    setUp(send, false, five);
    send({ type: 'toss' });
    for (let n = 1; n <= 2; n += 1) playOver(send, state, widestLeads(state));
  });
  await expect(afterTwo.locator('.slot.done')).toHaveCount(2);
  await expect(afterTwo.locator('.slot.next')).toContainText('Next');
  // T3: NEXT is a quiet tag on the next over's board: faded and smaller than the theme.
  const tag = await afterTwo.locator('.slot.next .next-tag').evaluate((el) => ({
    opacity: Number(getComputedStyle(el).opacity),
    smaller: parseFloat(getComputedStyle(el).fontSize) < parseFloat(getComputedStyle(el.closest('.plate')!).fontSize),
  }));
  expect(tag.opacity).toBeLessThan(1);
  expect(tag.smaller).toBe(true);
  await expect(afterTwo.locator('.srow').first()).toHaveAttribute('data-unit', WIDEST.name);
  await expect(afterTwo.locator('.srow').first().locator('.jersey')).toHaveCount(2);
  await afterTwo.close();

  const tea = await at('tea', (send, state) => toTea(send, state, widestLeads(state), false, five));
  await expect(tea.locator('.pp-leader')).toHaveText(WIDEST.name);
  expect(await tea.locator('.pp-slot .face:first-child').evaluateAll((t) => t.map((e) => getComputedStyle(e).backgroundColor))).toEqual(Array(3).fill('rgb(246, 242, 232)'));
  await tea.close();
  await (await at('tea-level', (send, state) => toTea(send, state, level, false, five))).close();

  for (const series of [false, true]) {
    const end = await at(series ? 'final-series' : 'final', (send, state) => toFinal(send, state, widestLeads(state), series, five));
    const winner = end.locator('.final-row.winner');
    await expect(winner).toHaveAttribute('data-unit', WIDEST.name);
    await expect(winner.locator('.jerseys-x')).toContainText('×7');
    expect(await winner.locator('.board').evaluate((b) => getComputedStyle(b).backgroundColor)).toBe('rgb(255, 203, 61)');
    if (series) {
      // A long-running series: 24 players still fit.
      const last = await end.locator('.series-table').evaluate((table: HTMLElement) => {
        const row = table.querySelector('.series-row')!;
        while (table.querySelectorAll('.series-row').length < 24) table.append(row.cloneNode(true));
        table.classList.add('tight');
        table.style.setProperty('--rows', '24');
        return [...table.querySelectorAll('.series-row')].at(-1)!.getBoundingClientRect().bottom;
      });
      expect(last).toBeLessThanOrEqual(700);
      await end.screenshot({ path: join(SHOTS, 'widest-final-series-24.png') });
    }
    await end.close();
  }
  await (await at('final-level', (send, state) => toFinal(send, state, level, false, five))).close();

  // The question with the longest batting strip: five teams, every name whole.
  const asked = await at('question', (send) => {
    setUp(send, false, five);
    send({ type: 'toss' });
    send({ type: 'openOver' });
  });
  await expect(asked.locator('.bat-slot')).toHaveCount(5);
  const clear = await asked.evaluate(() => [document.querySelector('.bat-strip')!.getBoundingClientRect().bottom, document.querySelector('.o-text')!.getBoundingClientRect().top]);
  expect(clear[0], 'above the question').toBeLessThanOrEqual(clear[1]!);
  // Each team's DRS at the right of its own board, clear of the name.
  const sides = await asked.locator('.bat-slot').evaluateAll((els) =>
    els.map((e) => {
      const [box, name, drs] = [e, e.querySelector('.bat-name')!, e.querySelector('.drs-hand')!].map((x) => x.getBoundingClientRect());
      return { clear: name!.right <= drs!.left + 0.5, inside: drs!.right <= box!.right, right: box!.right - drs!.right < 20 };
    }),
  );
  expect(sides).toEqual(Array(5).fill({ clear: true, inside: true, right: true }));
  await asked.close();

  // The answer sheet at its fullest: seven overs, five teams, the widest name; every line on one screen.
  const server = await serve((send, state) => toFinal(send, state, widestLeads(state), false, five));
  const page = await openGame(browser, server);
  expect(server.session.setSheet(true, 'admin').ok).toBe(true);
  await expect(page.locator('.sheet tbody tr')).toHaveCount(7);
  await page.screenshot({ path: join(SHOTS, 'widest-sheet.png') });
  expect(await bottomOf(page, '.sheet tfoot td')).toBeLessThanOrEqual(720);
  const wide = await page.locator('.sheet').evaluate((el) => [...el.querySelectorAll('th, td')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent));
  expect(wide, 'nothing runs out of its column').toEqual([]);
  expect(server.session.setSheet(false, 'admin').ok).toBe(true);
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  await page.close();
});

test('every page wears the Thala jersey as its favicon', async ({ page }) => {
  const server = await serve(() => {});
  for (const path of ['/game/', '/admin/', '/rules/']) {
    await page.goto(`${server.url}${path}`);
    await expect(page.locator('link[rel="icon"]'), path).toHaveAttribute('href', '/favicon.svg');
  }
  const res = await page.request.get(`${server.url}/favicon.svg`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/svg+xml');
  const svg = await res.text();
  expect(svg).toContain('#1a55b0');
  expect(svg).toContain('#ff9a3c');
});

test('the landing page: the rules and the game window, no admin link, on a laptop and a phone', async ({ browser }) => {
  const server = await serve(() => {});
  for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: size });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const res = await page.goto(`${server.url}/`);
    expect(res!.status()).toBe(200);
    await expect(page).toHaveTitle(/QUI7/);
    await expect(page.getByRole('link', { name: /How to play/ })).toHaveAttribute('href', '/rules/');
    await expect(page.getByRole('link', { name: /game window/i })).toHaveAttribute('href', '/game/');
    await expect(page.getByRole('link', { name: /Write a quiz/ })).toHaveAttribute('href', '/write/');
    await expect(page.locator('a[href^="/admin"]'), 'admin is reached by its link, not from here').toHaveCount(0);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `fits ${size.width}`).toBeLessThanOrEqual(size.width);
    await page.getByRole('link', { name: /How to play/ }).click();
    await expect(page.locator('.slide[data-slide="1"]')).toBeVisible();
    expect(errors).toEqual([]);
    await page.close();
  }
});
