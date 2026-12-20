/**
 * The admin page, Phase 8: it opens locked and asks whether the window is
 * shared; the control bar; the roster; Test setup with the repeat warning and
 * the series switch. Pages are built into a temp folder and served by the
 * real server, with a temp data folder whose store may be seeded first.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';
import { Session } from '../../src/server/session';
import { SetLibrary } from '../../src/server/sets';
import { Store, type HistoryTest } from '../../src/server/store';
import type { Command } from '../../src/shared/game/commands';
import { currentOver, type GameState } from '../../src/shared/game/reducer';
import { nextAction } from '../../src/shared/game/scenes';
import { OVERS, TEA_AFTER } from '../../src/shared/vocab';

type Body = Command extends infer C ? (C extends Command ? Omit<C, 'seq'> : never) : never;
type Send = (body: Body) => void;

const SAMPLE_DIR = resolve('data/sample');
const SET_ID = 'sample/test-sample';
const sample = JSON.parse(readFileSync(join(SAMPLE_DIR, 'test-sample.json'), 'utf8'));
const THEMES = Object.keys(sample.questions);
const ANSWERS: string[] = Object.values(sample.questions).flatMap((q: any) =>
  [...q.ranks, ...q.nearMisses].map((r: any) => r.answer),
);
const UNITS = [
  { entry: 'e-gullies', name: 'GULLIES', kind: 'team' as const, players: ['Asha', 'Bilal'] },
  { entry: 'e-yorkers', name: 'YORKERS', kind: 'solo' as const, players: ['Chitra'] },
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
  /** Presses written to the log first, with a clock that never leaves anything busy. */
  script?: (send: Send, state: () => GameState) => void;
  /** Fills the store before the server opens it. */
  seed?: (store: Store) => void;
  /** Lists the data folder's tests/ too, where uploads land. */
  uploads?: boolean;
}

async function serve({ script, seed, uploads = false }: ServeOptions = {}) {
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
  const setDirs = uploads ? [join(data, 'tests'), SAMPLE_DIR] : [SAMPLE_DIR];
  const server = await startServer({ port: 0, dataDir: data, staticRoot: out, setDirs });
  servers.push(server);
  return { server, data, state: () => server.session.state };
}

const setUp = (send: Send, series: string | null = null) => {
  send({ type: 'loadSet', setId: SET_ID } as Body);
  send({ type: 'pickUnits', units: UNITS });
  if (series) send({ type: 'setSeries', on: true, name: series });
};

/** The whole Test to the result: GULLIES call rank 1, YORKERS rank 2, every over. */
function toFinal(send: Send, state: () => GameState) {
  send({ type: 'setOrder' });
  send({ type: 'toss' });
  for (let n = 1; n <= OVERS; n += 1) {
    if (n === TEA_AFTER + 1) {
      if (state().powerplay!.leader === null) send({ type: 'teaToss' });
      send({ type: 'pickPowerplay', over: 6 });
      send({ type: 'confirmPowerplay' });
    }
    send({ type: 'openOver' });
    send({ type: 'timeoutEnd' });
    for (const unit of currentOver(state())!.order) {
      const q = state().set!.questions[currentOver(state())!.theme]!;
      const rank = unit === 'GULLIES' ? 1 : 2;
      send({ type: 'lockAnswer', unit, text: q.ranks[rank - 1]!.answer, rank, drs: false });
    }
    // Next through the reveal: the batches, then the Wides if there are any.
    while (nextAction(state())!.command === 'revealBatch') send({ type: 'revealBatch' });
    if (nextAction(state())!.command === 'showWides') send({ type: 'showWides' });
    send({ type: 'closeOver' });
  }
}

async function unlock(page: Page) {
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.locator('.control-bar')).toBeVisible();
}

const html = (page: Page) => page.content();

test('admin opens locked, asks if it is shared, and shows nothing until No', async ({ page }) => {
  const { server, state } = await serve({
    script: (send) => {
      setUp(send);
      send({ type: 'setOrder' });
      send({ type: 'toss' });
      send({ type: 'openOver' });
    },
  });
  const locked = state().order!.overs.slice(TEA_AFTER);
  const noGameData = async () => {
    const text = await html(page);
    for (const a of ANSWERS) expect(text).not.toContain(a);
    for (const theme of THEMES) expect(text).not.toContain(theme);
    expect(text).not.toContain('GULLIES');
  };

  await page.goto(`${server.url}/admin/`);
  await expect(page.getByRole('heading', { name: 'Admin is locked' })).toBeVisible();
  await noGameData();

  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Is this window being shared?')).toBeVisible();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin is locked' })).toBeVisible();
  await expect(page.locator('.control-bar')).toHaveCount(0);
  await noGameData();

  await unlock(page);
  // Admin sees the themes behind 5–7, each marked with a lock.
  for (const theme of locked) await expect(page.locator('.strip .slot.locked', { hasText: theme })).toHaveCount(1);
  await expect(page.locator('.strip .slot.locked svg')).toHaveCount(3);
  await expect(page.locator('.control-bar .scene-name')).toHaveText('Over 1 of 7');
  await expect(page.locator('.conn')).toHaveAttribute('data-status', 'open');

  await page.getByRole('button', { name: 'Lock admin' }).click();
  await expect(page.getByRole('heading', { name: 'Admin is locked' })).toBeVisible();
  await noGameData();
});

test('the roster: a team and its players in one row, a solo player by name alone', async ({ page }) => {
  const { server } = await serve();
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const roster = page.getByRole('region', { name: 'Roster' });
  const name = roster.getByLabel('Team name');
  const players = roster.getByLabel('Players');
  // T6: each entry is listed once, under Who plays, with its Edit and Remove; the Roster panel is the form.
  const team = (n: string) => page.getByRole('region', { name: 'Test setup' }).locator(`.team[data-entry="${n}"]`);

  // A team: name, players, Enter.
  await name.fill('The Gullies');
  await players.fill('Asha, Bilal');
  await expect(roster.locator('.preview')).toHaveText('Team of 2: THE GULLIES');
  await players.press('Enter');
  await expect(team('THE GULLIES')).toContainText('Asha, Bilal');
  await expect(page.locator('[data-entry="THE GULLIES"]'), 'listed once').toHaveCount(1);
  await expect(roster.locator('.team')).toHaveCount(0);
  await expect(name).toHaveValue('');
  await expect(players).toHaveValue('');
  // The focus goes back to the box Enter was pressed in.
  await expect(players).toBeFocused();

  // A solo player: no team name, just the player.
  await players.fill('Jai');
  await expect(roster.locator('.preview')).toHaveText('Solo: JAI');
  await players.press('Enter');
  await expect(team('JAI')).toContainText('solo');
  await expect(team('JAI').locator('.who')).toHaveText('');

  // Two players need a team name; nothing is saved without one.
  await players.fill('Chitra, Dev');
  await expect(roster.locator('.preview')).toHaveText('Name the team of 2.');
  await expect(roster.getByRole('button', { name: 'Add' })).toBeDisabled();
  await players.press('Enter');
  await expect(page.locator('.team')).toHaveCount(2);
  await name.fill('A very long team name');
  await expect(name).toHaveValue('A very long team'); // 16 characters at most
  await name.fill('Yorkers');
  await name.press('Enter');
  await expect(team('YORKERS')).toContainText('Chitra, Dev');
  await expect(name).toBeFocused();

  // Edit: the row loads into the form; Save changes it in place. Edit never ticks the row's box.
  await team('THE GULLIES').getByRole('button', { name: 'Edit' }).click();
  await expect(team('THE GULLIES').getByRole('checkbox')).not.toBeChecked();
  await expect(team('THE GULLIES')).toHaveClass(/editing/);
  await expect(name).toHaveValue('THE GULLIES');
  await expect(players).toHaveValue('Asha, Bilal');
  await players.fill('Asha K, Bilal, Esha');
  await roster.getByRole('button', { name: 'Save' }).click();
  await expect(team('THE GULLIES')).toContainText('Asha K, Bilal, Esha');
  await expect(page.locator('.team')).toHaveCount(3);

  // A name already used is refused, and the notice says why.
  await players.fill('Yorkers');
  await players.press('Enter');
  await expect(page.locator('.notice')).toContainText('YORKERS is already on the roster');

  await team('JAI').getByRole('button', { name: 'Remove' }).click();
  await expect(team('JAI')).toHaveCount(0);

  // Kept across a reload (and a server restart is covered by the store test).
  await page.reload();
  await unlock(page);
  await expect(page.locator('.team')).toHaveCount(2);
});

test('Test setup: a set, 1 to 5 entries, the repeat warning and the series switch', async ({ page }) => {
  const names = ['Asha', 'Bilal', 'Chitra', 'Dev', 'Esha', 'Farhan'];
  const teams = ['GULLIES', 'YORKERS', 'BOUNCER', 'SWEEPER', 'FLIPPER', 'GOOGLYS'];
  const { server, state } = await serve({
    seed: (store) => {
      teams.forEach((team, i) => store.edit({ op: 'saveEntry', name: team, players: [names[i]!] }));
      const before: HistoryTest = {
        id: 't-earlier',
        test: 1,
        set: SET_ID,
        date: '2026-11-30',
        series: 'Autumn Series',
        units: [{ entry: 'e-old', name: 'OLDTEAM', players: ['Bilal'], runs: 9, thalas: 0 }],
        outcome: { kind: 'win', winner: 'OLDTEAM', margin: 0, by: 'runs' },
      };
      store.recordTest(before);
    },
  });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const setup = page.getByRole('region', { name: 'Test setup' });
  const next = page.locator('.control-bar .next');

  await expect(next).toHaveText('Load a question set');
  await expect(next).toBeDisabled();
  // The radio shows the server's choice, so it ticks once the server has it.
  await setup.getByRole('radio', { name: /sample\/test-sample/ }).click();
  await expect.poll(() => state().setId).toBe(SET_ID);
  await expect(next).toHaveText('Pick the teams');

  for (const team of teams.slice(0, 5)) await setup.getByLabel(team).check();
  await expect(setup.getByLabel('GOOGLYS')).toBeDisabled();
  await expect(setup.locator('.cap-note')).toContainText('at most 5');
  await expect(setup.locator('.repeat')).toContainText('Bilal');
  await expect(setup.locator('.repeat')).toContainText('2026-11-30');
  await expect(setup.locator('.repeat')).not.toContainText('Asha');

  await setup.getByLabel('GULLIES').uncheck();
  await setup.getByRole('button', { name: 'Use these 4' }).click();
  await expect.poll(() => state().units.map((u) => u.name)).toEqual(['YORKERS', 'BOUNCER', 'SWEEPER', 'FLIPPER']);
  expect(state().units[0]!.players).toEqual(['Bilal']);
  await expect(next).toHaveText('Set the order of play');
  await expect(next).toBeEnabled();

  // The series switch starts off; on needs a name; off again.
  const series = setup.getByLabel('Count towards a series');
  await expect(series).not.toBeChecked();
  await series.check();
  await expect(setup.getByLabel('Series name')).toBeFocused();
  expect(state().series.on).toBe(false);
  await setup.getByLabel('Series name').fill('Winter Series');
  await setup.getByLabel('Series name').press('Enter');
  await expect.poll(() => state().series).toEqual({ on: true, name: 'Winter Series' });
  await series.uncheck();
  await expect.poll(() => state().series).toEqual({ on: false, name: null });
});

test('a picked team follows its edit, and removed teams leave room: three removed, three added again, all three picked', async ({ page }) => {
  const { server, state } = await serve({
    seed: (store) => ['Ashaa', 'Binaa', 'Chitraa'].forEach((p) => store.edit({ op: 'saveEntry', name: '', players: [p] })),
  });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const setup = page.getByRole('region', { name: 'Test setup' });
  const players = page.getByRole('region', { name: 'Roster' }).getByLabel('Players');
  const team = (n: string) => setup.locator(`.team[data-entry="${n}"]`);
  const inTest = () => state().units.map((u) => u.name);
  for (const n of ['ASHAA', 'BINAA', 'CHITRAA']) await setup.getByLabel(n).check();
  await setup.getByRole('button', { name: 'Use these 3' }).click();
  await expect.poll(inTest).toEqual(['ASHAA', 'BINAA', 'CHITRAA']);

  // An edit reaches the Test by itself.
  await team('BINAA').getByRole('button', { name: 'Edit' }).click();
  await expect(players, 'loaded into the form').toHaveValue('Binaa');
  await players.fill('Esha');
  await players.press('Enter');
  await expect.poll(inTest).toEqual(['ASHAA', 'ESHA', 'CHITRAA']);
  await expect(setup.getByLabel('ESHA')).toBeChecked();

  // All three removed and added again: none of the old ones counts, and all three can be ticked at once.
  for (const n of ['ASHAA', 'ESHA', 'CHITRAA']) {
    await team(n).getByRole('button', { name: 'Remove' }).click();
    await expect(team(n)).toHaveCount(0);
  }
  await expect(setup.locator('.cap-note')).toContainText('0 picked');
  for (const [p, n] of [['Asha', 'ASHA'], ['Bina', 'BINA'], ['Chitra', 'CHITRA']] as const) {
    await players.fill(p);
    await players.press('Enter');
    await setup.getByLabel(n).check();
  }
  await setup.getByRole('button', { name: 'Use these 3' }).click();
  await expect.poll(inTest).toEqual(['ASHA', 'BINA', 'CHITRA']);
});

test('a double click on Next sends one command, and Enter presses Next', async ({ page }) => {
  const { server, state } = await serve({ script: (send) => setUp(send) });
  const commands: string[] = [];
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      const message = JSON.parse(String(f.payload));
      if (message.type === 'command') commands.push(message.command.type);
    }),
  );
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const next = page.locator('.control-bar .next');
  await expect(next).toHaveText('Set the order of play');
  const seq = state().seq;
  await next.dblclick();
  await expect.poll(() => state().scene).toBe('order');
  await expect(next).toHaveText('Toss for the batting order');
  await page.waitForTimeout(300);
  expect(commands).toEqual(['setOrder']);
  expect(state().seq).toBe(seq + 1);

  await page.locator('body').press('Enter');
  await expect.poll(() => state().scene).toBe('board');
  expect(commands).toEqual(['setOrder', 'toss']);
  await expect(next).toHaveText('Start over 1');
});

test('series off hides series on the game; on, the final lists players with their team', async ({ page }) => {
  const off = await serve({ script: (send, state) => (setUp(send), toFinal(send, state)) });
  await page.goto(`${off.server.url}/game/`);
  await expect(page.locator('[data-scene="final"]')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/series/i);
  await page.goto(`${off.server.url}/admin/`);
  await unlock(page);
  await expect(page.locator('body')).not.toContainText(/series/i);

  const on = await serve({
    seed: (store) =>
      store.recordTest({
        id: 't-earlier',
        test: 1,
        set: SET_ID,
        date: '2026-11-30',
        series: 'Winter Series',
        units: [{ entry: 'e-old', name: 'OLDTEAM', players: ['Zed', 'Asha'], runs: 3, thalas: 0 }],
        outcome: { kind: 'win', winner: 'OLDTEAM', margin: 0, by: 'runs' },
      }),
    script: (send, state) => (setUp(send, 'Winter Series'), toFinal(send, state)),
  });
  await page.goto(`${on.server.url}/game/`);
  const table = page.locator('.series-table');
  await expect(table).toContainText('Winter Series');
  const rows = table.locator('.series-row');
  await expect(rows).toHaveCount(4);
  // YORKERS won: Chitra first; Asha played both Tests, under two names.
  await expect(rows.first().locator('.player')).toHaveText('Chitra');
  await expect(table.locator('.series-row', { hasText: 'Asha' }).locator('.teams')).toHaveText('OLDTEAM · GULLIES');
  await expect(table.locator('.series-row', { hasText: 'Zed' })).toBeVisible();
});

test('uploads several question sets at once: each file saved or refused on its own line, the good ones listed (selector)', async ({ page }) => {
  const { server } = await serve();
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const good = (n: number) => ({ name: `test-${n}.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...sample, test: n })) });
  const broken = { ...sample, questions: { ...sample.questions, [THEMES[0]!]: { ...sample.questions[THEMES[0]!], ranks: [] } } };
  await page.getByLabel('Question set file').setInputFiles([
    good(5),
    { name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(broken)) },
    good(6),
  ]);
  const notes = page.locator('.upload-notes li');
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toHaveText('test-5.json: saved as tests/test-5.');
  await expect(notes.nth(1)).toContainText('broken.json: not saved:');
  await expect(notes.nth(1)).toHaveClass(/bad/);
  await expect(notes.nth(2)).toHaveText('test-6.json: saved as tests/test-6.');
  const sets = page.getByRole('radiogroup', { name: 'Question set' });
  await expect(sets).toContainText('tests/test-5');
  await expect(sets).toContainText('tests/test-6');
  await expect(sets).not.toContainText('tests/broken');
});

test('a set that only repeats a family is asked about, file by file: Cancel saves nothing, Add anyway saves it and marks it', async ({ page }) => {
  const { server, data } = await serve({ uploads: true });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const [a, b] = THEMES as [string, string];
  const { family, shape } = sample.questions[a];
  const repeat = { ...sample, questions: { ...sample.questions, [b]: { ...sample.questions[b], family, shape } } };
  const worse = { ...repeat, questions: { ...repeat.questions, [a]: { ...sample.questions[a], ranks: [] } } };
  const file = (name: string, set: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(set)) });
  const saved = () => (existsSync(join(data, 'tests')) ? readdirSync(join(data, 'tests')).sort() : []);
  await page.getByLabel('Question set file').setInputFiles([
    file('twice-1.json', repeat),
    file('clean.json', sample),
    file('twice-2.json', repeat),
    file('worse.json', worse),
    file('allowed.json', { ...repeat, allowRepeats: true }),
  ]);
  const notes = page.locator('.upload-notes li');
  await expect(notes).toHaveCount(5);
  const ask = (name: string) => page.getByRole('group', { name: `Repeat in ${name}` });
  await expect(ask('twice-1.json')).toContainText('It is a repeat. Add anyway?');
  for (const word of [family, a, b]) await expect(ask('twice-1.json')).toContainText(word);
  for (const answer of ANSWERS) expect(await ask('twice-1.json').textContent()).not.toContain(answer);
  await expect(notes.nth(1)).toHaveText('clean.json: saved as tests/clean.');
  await expect(notes.nth(3)).toContainText('worse.json: not saved:');
  await expect(notes.nth(4)).toHaveText('allowed.json: saved as tests/allowed.');
  await expect(page.getByRole('button', { name: 'Add anyway' })).toHaveCount(2);
  expect(saved(), 'nothing saved while it asks').toEqual(['allowed.json', 'clean.json']);

  await ask('twice-1.json').getByRole('button', { name: 'Cancel' }).click();
  await expect(notes.nth(0)).toHaveText('twice-1.json: not saved.');
  await ask('twice-2.json').getByRole('button', { name: 'Add anyway' }).click();
  await expect(notes.nth(2)).toHaveText('twice-2.json: saved as tests/twice-2.');
  expect(saved()).toEqual(['allowed.json', 'clean.json', 'twice-2.json']);
  expect(JSON.parse(readFileSync(join(data, 'tests', 'twice-2.json'), 'utf8')).allowRepeats).toBe(true);

  const row = (id: string) => page.locator(`.set[data-set="${id}"]`);
  await expect(row('tests/twice-2')).toContainText('repeat allowed');
  await expect(row('tests/clean')).not.toContainText('repeat allowed');
  await row('tests/twice-2').getByRole('radio').click();
  await expect.poll(() => server.session.state.setId).toBe('tests/twice-2');
});

test('deletes an uploaded question set after Confirm delete; Cancel keeps it; no Delete on a sample or the loaded set', async ({ page }) => {
  const { server, data } = await serve({ uploads: true });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  const file = (n: number) => ({ name: `night-${n}.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...sample, test: n })) });
  await page.getByLabel('Question set file').setInputFiles([file(1), file(2)]);
  const row = (id: string) => page.locator(`.set[data-set="${id}"]`);
  await expect(row('tests/night-1')).toBeVisible();
  await expect(row('tests/night-2')).toBeVisible();
  await expect(row(SET_ID).getByRole('button', { name: /^Delete/ })).toHaveCount(0);

  // The loaded set has no Delete.
  await row('tests/night-2').getByRole('radio').check();
  await expect(row('tests/night-2').getByRole('button', { name: /^Delete/ })).toHaveCount(0);

  // Delete asks first; Cancel keeps the set.
  await page.getByRole('button', { name: 'Delete tests/night-1' }).click();
  await expect(page.getByRole('button', { name: 'Confirm delete' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Confirm delete' })).toHaveCount(0);
  await expect(row('tests/night-1')).toBeVisible();
  expect(readdirSync(join(data, 'tests')).sort()).toEqual(['night-1.json', 'night-2.json']);

  await page.getByRole('button', { name: 'Delete tests/night-1' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(row('tests/night-1')).toHaveCount(0);
  await expect(row('tests/night-2')).toBeVisible();
  expect(readdirSync(join(data, 'tests'))).toEqual(['night-2.json']);
  expect(readdirSync(join(data, 'backups', 'sets'))).toEqual([expect.stringMatching(/-night-1\.json$/)]);
});

test('previews a set\'s overs and Super Ball as the game words them, with the XI; edits an uploaded set\'s words into its file', async ({ page }) => {
  const { server, data, state } = await serve({ uploads: true });
  await page.goto(`${server.url}/admin/`);
  await unlock(page);
  await page.getByLabel('Question set file').setInputFiles([{ name: 'night-1.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sample)) }]);
  await expect(page.locator('.set[data-set="tests/night-1"]')).toBeVisible();
  const card = page.locator('.sp-card');
  const [first, second] = [sample.questions[THEMES[0]!], sample.questions[THEMES[1]!]];

  // A sample: every over and the Super Ball, the XI under each, nothing to edit; not loaded by previewing.
  await page.getByRole('button', { name: `Preview ${SET_ID}` }).click();
  await expect(page.getByRole('tab')).toHaveCount(THEMES.length + 1);
  await expect(card.locator('.sp-theme')).toHaveText(THEMES[0]!);
  await expect(card.locator('.sp-text')).toHaveText(`Pick the XI ${first.text}`);
  await expect(card.locator('.sp-small')).toHaveText(first.smallPrint);
  await expect(card.locator('.sp-source')).toHaveText(`Source: ${first.source} · as of ${first.asOf}`);
  await expect(page.locator('.sp-xi-list tbody tr')).toHaveCount(11);
  await expect(page.locator('.sp-xi-list tbody tr').first()).toContainText(first.ranks[0].answer);
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(card.locator('.sp-text')).toHaveText(`Pick the XI ${second.text}`);
  await page.getByRole('tab', { name: 'Super Ball' }).click();
  await expect(card.locator('.sp-text')).toHaveText(`Pick the XI ${sample.superBall.text}`);
  // Enter in the preview never sets the order of play.
  await page.keyboard.press('Enter');
  expect(state().setId).toBeNull();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);

  // An uploaded set, loaded: Edit, Cancel, then Save writes the file and this Test plays the new words.
  await page.locator('.set[data-set="tests/night-1"]').getByRole('radio').check();
  await expect.poll(() => state().setId).toBe('tests/night-1');
  await page.getByRole('button', { name: 'Preview tests/night-1' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Question', { exact: true }).fill('Changed my mind');
  // How long the words are beside what the screens were checked with; longer only warns.
  await expect(card).toContainText('15 of 100 letters');
  await page.getByLabel('Small print', { exact: true }).fill('x'.repeat(151));
  await expect(card).toContainText('151 letters: longer than the 150');
  await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(card.locator('.sp-text')).toHaveText(`Pick the XI ${first.text}`);
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Question', { exact: true }).fill('The tallest towers, by height');
  await page.getByLabel('Small print', { exact: true }).fill('Finished buildings only.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.sp-text')).toHaveText('Pick the XI The tallest towers, by height');
  await expect(card.locator('.sp-small')).toHaveText('Finished buildings only.');
  await page.getByRole('tab', { name: 'Super Ball' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Question', { exact: true }).fill('The longest rivers');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.sp-text')).toHaveText('Pick the XI The longest rivers');

  const onDisk = JSON.parse(readFileSync(join(data, 'tests', 'night-1.json'), 'utf8'));
  expect(onDisk.questions[THEMES[0]!]).toEqual({ ...first, text: 'The tallest towers, by height', smallPrint: 'Finished buildings only.' });
  expect(onDisk.superBall).toEqual({ ...sample.superBall, text: 'The longest rivers' });
  expect(readdirSync(join(data, 'backups', 'sets'))).toHaveLength(2);
  expect(state().set!.questions[THEMES[0]!]!.text, 'the loaded set, loaded again').toBe('The tallest towers, by height');

  // A theme takes any name, in its own place (a Christmas quiz); the Super Ball's too.
  await page.getByRole('tab', { name: THEMES[1]! }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Theme', { exact: true }).fill('Christmas Films');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.sp-theme')).toHaveText('Christmas Films');
  await expect(page.getByRole('tab').nth(1)).toHaveText('Christmas Films');
  await page.getByRole('tab', { name: 'Super Ball' }).click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Theme', { exact: true }).fill('Santa');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.sp-theme')).toHaveText('Santa');
  const renamed = THEMES.map((t, i) => (i === 1 ? 'Christmas Films' : t));
  expect(Object.keys(state().set!.questions), 'the loaded set has it, in the same place').toEqual(renamed);
  expect(state().set!.questions['Christmas Films']!.text).toBe(second.text);
  expect(JSON.parse(readFileSync(join(data, 'tests', 'night-1.json'), 'utf8')).superBall.theme).toBe('Santa');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Question set' })).toBeVisible();
});
