/**
 * A friend's quiz, start to finish (v3): the host hands over in admin and gets a
 * link; the guest writes a quiz on /write, downloads it and uploads it to their
 * own stripped admin; the host's admin stays covered; taking it back ends it.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { startServer, type RunningServer } from '../../src/server/index';

const KEY = 'host-key-0123456789';
const SHOTS = process.env.QUI7_SHOTS;
let out: string;
let data: string;
let server: RunningServer;

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  server = await startServer({ port: 0, adminKey: KEY, dataDir: data, staticRoot: out });
});
test.afterAll(async () => {
  await server?.close();
  for (const d of [out, data]) rmSync(d, { recursive: true, force: true });
});

const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })));
async function unlock(page: Page) {
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No' }).click();
}
const LIST = Array.from({ length: 11 }, (_, i) => `${i + 1}. SAMPLE ${String.fromCharCode(65 + i)} - ${100 - i} runs`).join('\n');
const questions = (page: Page) => page.getByRole('navigation', { name: 'Questions' }).getByRole('button');

/** Pastes as a person does, through the clipboard event. */
const paste = (page: Page, text: string) =>
  page.getByRole('textbox', { name: 'Answer 1', exact: true }).evaluate((box, t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);

/** Fills the question that is open, with the least it needs. */
async function write(page: Page, n: number, category = 'Sports') {
  await page.getByRole('combobox', { name: 'Category' }).fill(category);
  await page.getByRole('textbox', { name: 'Question' }).fill(`SAMPLE things ${n}, ranked by size (most → least)`);
  await page.getByRole('textbox', { name: 'Subtitle' }).fill('Made up for a test.');
  await paste(page, LIST);
  await expect(page.getByText('This one is filled in.')).toBeVisible();
}

test('the quiz page: a question at a time, as the room will see it, on a laptop and a phone', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors: string[] = [];
  const asked: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => void (m.type() === 'error' && errors.push(m.text())));
  page.on('request', (r) => asked.push(`${r.method()} ${new URL(r.url()).origin}`));
  await page.goto(`${server.url}/write/`);
  const card = page.getByRole('figure', { name: 'How the room will see it' });
  const save = page.getByRole('button', { name: 'Download the quiz' });
  // One empty question to begin with; the others come as they are written.
  await expect(questions(page)).toHaveText(['Question 1']);
  await expect(page.locator('.pick option'), 'the seven, as suggestions only').toHaveCount(7);
  await expect(page.getByText('Still needs a category, the question, a subtitle, its 11 answers.')).toBeVisible();
  await expect(save).toBeDisabled();
  await shot(page, 'form-empty');

  await write(page, 1);
  await expect(page.getByRole('textbox', { name: 'Answer 11', exact: true })).toHaveValue('SAMPLE K');
  await expect(page.getByRole('textbox', { name: 'Figure for answer 11' })).toHaveValue('90 runs');
  await expect(card.getByRole('listitem').nth(6)).toHaveText('7SAMPLE G94 runs+10');
  await shot(page, 'form-one');

  // An answer moves with its figure; the list turns over, and the page says when that is wrong; Undo.
  const answer = (n: number) => page.getByRole('textbox', { name: `Answer ${n}`, exact: true });
  await page.getByRole('button', { name: 'Move answer 2 up' }).click();
  await expect(answer(1)).toHaveValue('SAMPLE B');
  await expect(page.getByRole('list', { name: 'Worth a look' })).toContainText('look at 1 and 2');
  await page.getByRole('button', { name: 'Move answer 1 down' }).click();
  await page.getByRole('button', { name: 'Turn the list over' }).click();
  await expect(answer(1)).toHaveValue('SAMPLE K');
  await expect(page.getByRole('list', { name: 'Worth a look' })).toContainText('run the other way');
  await shot(page, 'form-look');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(answer(1)).toHaveValue('SAMPLE A');

  // Enter goes down the answers; a name used twice is caught.
  await page.getByRole('textbox', { name: 'Answer 2', exact: true }).fill('sample a');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Answer 3', exact: true })).toBeFocused();
  await expect(page.getByText('Still needs different answers at 1 and 2.')).toBeVisible();

  // Locked in, it joins the list and the next one opens. Any category will do, and one used again is numbered.
  await expect(page.getByRole('button', { name: 'Lock it in' })).toBeDisabled();
  await answer(2).fill('SAMPLE B');
  await page.getByRole('button', { name: 'Lock it in' }).click();
  await expect(questions(page)).toHaveText([/Sports\s*Locked/, 'Question 2']);
  const category = page.getByRole('combobox', { name: 'Category' });
  await category.fill('Sports');
  await expect(questions(page).nth(1)).toHaveText('Sports 2');
  await expect(page.getByText('the game will call this one “Sports 2”')).toBeVisible();
  await category.fill('Cats');
  await expect(page.getByText('the game will call this one')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Question' }).fill('SAMPLE');
  await questions(page).first().click();
  await expect(questions(page).nth(1)).toHaveText(/Cats\s*Started/);
  // A name of their own is offered for the next ones, after the host's.
  expect(await page.locator('.pick option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value)).then((all) => all.at(-1))).toBe('Cats');
  await shot(page, 'form-two');

  await page.reload();
  await expect(questions(page).nth(1), 'the draft is kept').toHaveText(/Cats\s*Started/);
  await expect(answer(2)).toHaveValue('SAMPLE B');
  await page.getByRole('button', { name: 'Start again' }).click();
  await expect(questions(page), 'one press clears nothing').toHaveCount(3);
  await page.getByRole('button', { name: 'Press again to clear it all' }).click();
  await expect(questions(page)).toHaveText(['Question 1']);

  // Preview: the question on the game page itself, then its 11; the page in the frame never joins the server.
  await write(page, 1);
  let sockets = 0;
  page.on('websocket', () => (sockets += 1));
  await page.getByRole('button', { name: 'Preview' }).click();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.q-text')).toContainText('SAMPLE things 1, ranked by size');
  await expect(game.locator('body')).not.toContainText('SAMPLE K');
  await page.waitForTimeout(400);
  await shot(page, 'preview-question');
  await page.getByRole('button', { name: 'The 11 answers' }).click();
  await expect(game.locator('body')).toContainText('SAMPLE K');
  await page.waitForTimeout(400);
  await shot(page, 'preview-card');
  await page.keyboard.press('ArrowLeft');
  await expect(game.locator('body')).not.toContainText('SAMPLE K');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(sockets).toBe(0);

  // With an AI, a question at a time: the brief carries the category and the topic; the reply is checked, locked in, and it asks again.
  await page.getByRole('button', { name: 'Ask an AI' }).click();
  await expect(page.getByRole('heading', { name: 'Question 2 of 7' }), 'the one already written is left alone').toBeVisible();
  await expect(page.getByText('Then we go again.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Category' }).fill('Pop Culture');
  await page.getByRole('textbox', { name: 'Topic' }).fill('Cats in films');
  const [brief] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download it' }).click()]);
  await brief.saveAs(join(data, 'brief.txt'));
  expect(readFileSync(join(data, 'brief.txt'), 'utf8')).toContain('Topic: Cats in films\nCategory: Pop Culture');
  await shot(page, 'way-ai');
  const reply = { questions: Array.from({ length: 7 }, (_, n) => ({ category: `Cats ${n}`, question: `SAMPLE ${n}`, subtitle: 'Made up.', answers: Array.from({ length: 11 }, (_, i) => ({ answer: `SAMPLE ${i}`, figure: `${i}` })) })) };
  await page.getByRole('textbox', { name: 'Paste its reply here' }).fill(`Here it is!\n\`\`\`json\n${JSON.stringify(reply.questions[0])}\n\`\`\``);
  await page.getByRole('button', { name: 'Use this question' }).click();
  await expect(page.getByText('1 question came in, 1 with everything.')).toBeVisible();
  await expect(page.getByText(/AIs get lists wrong/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('SAMPLE 0');
  await expect(questions(page).nth(1), 'in the category chosen').toHaveText('Pop Culture');
  await expect(page.getByRole('list', { name: 'Worth a look' })).toContainText('which end is number 1');
  await shot(page, 'way-ai-done');
  await page.getByRole('button', { name: 'Lock it in' }).click();
  await expect(page.getByRole('heading', { name: 'Question 3 of 7' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Topic' })).toHaveValue('');
  expect(await page.locator('.pick option').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value)).then((all) => all.slice(-2)), 'used ones last').toEqual(['Sports', 'Pop Culture']);
  await page.getByRole('button', { name: 'Write it myself' }).click();
  await questions(page).first().click();

  // Pasting what they have: no questions in it, then a lone list for the question that is open, then a file.
  await page.getByRole('button', { name: 'Paste what I have' }).click();
  const box = page.getByRole('textbox', { name: 'Paste yours here' });
  // The example beside it works as it stands.
  await expect(page.locator('.eg-paste')).toContainText('1. India - 1.48 billion');
  await shot(page, 'way-paste');
  await page.getByRole('button', { name: 'Try it with this example' }).click();
  await page.getByRole('button', { name: 'Fill in the quiz' }).click();
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('Countries, ranked by population (most → least)');
  await expect(page.getByText('Still needs a category.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await questions(page).first().click();
  await page.getByRole('button', { name: 'Paste what I have' }).click();
  await box.fill('hello');
  await page.getByRole('button', { name: 'Fill in the quiz' }).click();
  await expect(page.getByRole('alert')).toContainText('No questions found');
  await box.fill(Array.from({ length: 11 }, (_, i) => `| ${i + 1} | PASTED ${i + 1} | ${i} |`).join('\n'));
  await page.getByRole('button', { name: 'Fill in the quiz' }).click();
  await expect(page.getByText('Sports has its answers.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Answer 11', exact: true })).toHaveValue('PASTED 11');
  const path = join(data, 'reply.json');
  writeFileSync(path, JSON.stringify(reply));
  await page.getByRole('button', { name: 'Paste what I have' }).click();
  await page.getByLabel('A quiz file').setInputFiles(path);
  await expect(save).toBeEnabled();
  await page.getByRole('button', { name: 'Start again' }).click();
  await page.getByRole('button', { name: 'Press again to clear it all' }).click();

  // Half-way, saved as a file and opened again, as on another device.
  await write(page, 1);
  const [draft] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a copy' }).click()]);
  await draft.saveAs(join(data, 'draft.json'));
  await page.getByRole('button', { name: 'Start again' }).click();
  await page.getByRole('button', { name: 'Press again to clear it all' }).click();
  await expect(page.getByRole('group', { name: 'Your draft' })).toContainText('saves in this browser as you type');
  await page.getByLabel('A saved draft').setInputFiles(join(data, 'draft.json'));
  await expect(page.getByRole('group', { name: 'Your draft' })).toContainText('Draft saved in this browser.');
  await expect(page.getByText('1 questions came in')).toHaveCount(0);
  await expect(page.getByText('1 question came in, 1 with everything.')).toBeVisible();
  await expect(answer(11)).toHaveValue('SAMPLE K');

  await page.setViewportSize({ width: 390, height: 844 });
  await write(page, 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, 'form-phone');
  expect(errors).toEqual([]);
  expect([...new Set(asked)], 'nothing is sent, and nothing comes from elsewhere').toEqual([`GET ${new URL(server.url).origin}`]);
  await page.close();
});

test('the host hands over; the guest writes, uploads and sets up a quiz of their own; the host takes it back', async ({ browser }) => {
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await host.goto(`${server.url}/admin/#key=${KEY}`);
  await unlock(host);
  const panel = host.getByRole('region', { name: 'Guest host' });
  await expect(panel.getByRole('button', { name: 'Hand over' }), 'a name first').toBeDisabled();
  await panel.getByRole('textbox', { name: "Guest's name" }).fill('Rohan');
  await shot(host, 'host-handover');
  await panel.getByRole('button', { name: 'Hand over' }).click();
  await panel.getByRole('button', { name: 'Confirm: make the link' }).click();
  await expect(host.getByRole('heading', { name: 'Rohan has the quiz' })).toBeVisible();
  const link = await host.getByRole('textbox', { name: 'Guest link' }).inputValue();
  expect(link).toMatch(new RegExp(`^${server.url}/guest/#key=`));
  expect(link).not.toContain(KEY);
  await shot(host, 'host-covered');

  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage();
  await guest.goto(`${server.url}/write/`);
  // Seven on one theme, as a Christmas quiz is, with the least each needs; and a name of their own for the file.
  for (let n = 1; n <= 7; n += 1) {
    await write(guest, n);
    await guest.getByRole('button', { name: 'Lock it in' }).click();
  }
  await expect(questions(guest)).toHaveText([...['Sports', 'Sports 2', 'Sports 3', 'Sports 4', 'Sports 5', 'Sports 6'].map((t) => new RegExp(`^${t}\\s*Locked$`)), 'Sports 7', /Super Ball/]);
  await guest.getByText('Its name, number and night').click();
  await guest.getByLabel('File name').fill('Rohans quiz');
  await shot(guest, 'form-done');
  const [file] = await Promise.all([guest.waitForEvent('download'), guest.getByRole('button', { name: 'Download the quiz' }).click()]);
  expect(file.suggestedFilename()).toBe('Rohans-quiz.json');
  const path = join(data, file.suggestedFilename());
  await file.saveAs(path);

  await guest.goto(link);
  expect(guest.url(), 'the key leaves the address bar').toBe(`${server.url}/guest/`);
  await expect(guest).toHaveTitle('QUI7 Guest Admin');
  await expect(guest.getByRole('heading', { name: 'Guest Admin is locked' })).toBeVisible();
  await shot(guest, 'guest-locked');
  await unlock(guest);
  await expect(guest.locator('.control-bar')).toContainText('Guest Admin: Rohan');
  await expect(guest.getByRole('region', { name: 'Test setup' })).toBeVisible();
  // Stripped down: their sets and teams, and no more.
  for (const name of ['Past Tests', 'Guest host']) await expect(guest.getByRole('region', { name })).toHaveCount(0);
  await expect(guest.getByText('Count towards a series')).toHaveCount(0);
  await expect(guest.getByText('Download backup')).toHaveCount(0);
  await guest.getByLabel('Question set file').setInputFiles(path);
  const row = guest.locator('.set', { hasText: 'Rohans-quiz' });
  await expect(row).toBeVisible();
  await expect(row.locator('.nm'), 'the mark it is filed under is not shown').toHaveText('Rohans-quiz');
  await row.getByRole('radio').click();
  await shot(guest, 'guest-setup');

  // It plays: to the first over, whose key has no near misses to show.
  await guest.getByRole('textbox', { name: 'Players' }).or(guest.getByPlaceholder(/^Players/)).first().fill('Ed');
  await guest.getByRole('button', { name: 'Add', exact: true }).click();
  await guest.getByRole('checkbox', { name: /ED/ }).check();
  await guest.getByRole('button', { name: 'Use these 1' }).click();
  const next = guest.locator('.control-bar .next');
  for (const label of ['Set the order of play', 'Toss for the batting order', 'Start over 1']) {
    await expect(next).toHaveText(label, { timeout: 15_000 });
    await next.click();
  }
  await expect(guest.getByRole('region', { name: 'Answer key' }).getByText('SAMPLE K')).toBeVisible();
  await expect(guest.getByText('Near misses: Wides')).toHaveCount(0);

  // The host's admin gives nothing away until they ask, and covers itself again when locked.
  await expect(host.locator('.control-bar')).toHaveCount(0);
  await expect(host.getByRole('status', { name: 'The guest now' })).toHaveText('Rohan is connected · Over 1 of 7');
  await host.keyboard.press('Enter');
  await host.getByRole('button', { name: 'Open admin, answers and all' }).click();
  await expect(host.locator('.control-bar')).toContainText('Rohan has the quiz');
  await shot(host, 'host-looking-in');
  await host.getByRole('button', { name: 'Cover admin again' }).click();
  await expect(host.locator('.control-bar')).toHaveCount(0);
  await host.getByRole('button', { name: 'Open admin, answers and all' }).click();
  await host.getByRole('button', { name: 'Lock admin' }).click();
  await unlock(host);
  await expect(host.getByRole('textbox', { name: 'Guest link' }), 'locking keeps the link this page holds').toHaveValue(link);

  // The window with the link is gone: a new one is made, and the guest carries on from where they were.
  await host.reload();
  await unlock(host);
  await expect(host.getByRole('textbox', { name: 'Guest link' })).toHaveCount(0);
  await shot(host, 'host-link-lost');
  await host.getByRole('button', { name: 'Make a new link' }).click();
  await host.getByRole('button', { name: 'Confirm: replace the old link' }).click();
  const second = await host.getByRole('textbox', { name: 'Guest link' }).inputValue();
  expect(second).not.toBe(link);
  await expect(guest.getByRole('form', { name: 'Guest key' })).toBeVisible();
  await expect(host.getByRole('status', { name: 'The guest now' })).toHaveText("Rohan isn't connected · Over 1 of 7");
  await guest.goto(second);
  await expect(guest.getByRole('region', { name: 'Answer key' }).getByText('SAMPLE K')).toBeVisible();
  await guest.setViewportSize({ width: 390, height: 844 });
  await shot(guest, 'guest-phone');
  await expect(host.getByRole('status', { name: 'The guest now' })).toContainText('Rohan is connected');

  // Ended from the bar, while looking in.
  await host.getByRole('button', { name: 'Open admin, answers and all' }).click();
  await host.setViewportSize({ width: 390, height: 844 });
  expect(await host.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(host, 'host-looking-in-phone');
  await host.setViewportSize({ width: 1280, height: 800 });
  await host.getByRole('button', { name: 'Take it back' }).click();
  await host.getByRole('button', { name: "Confirm: end Rohan's link" }).click();
  // Mid-Test: it is the host's now.
  await expect(host.locator('.control-bar .scene-name')).toHaveText('Over 1 of 7');
  await expect(guest.getByRole('form', { name: 'Guest key' }), 'the guest is out').toBeVisible();
  await expect(guest.getByText('Your link has ended')).toBeVisible();
  await shot(guest, 'guest-ended');
  expect(await guest.evaluate(() => localStorage.getItem('qui7-guest-key'))).toBeNull();
  await host.getByRole('button', { name: 'Discard Test' }).click();
  await host.getByRole('button', { name: 'Confirm discard' }).click();
  await expect(host.getByRole('region', { name: 'Guest host' })).toBeVisible();
  await host.context().close();
  await guest.context().close();
});

test('the guest link opened in the host\'s own browser leaves the host\'s admin alone', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const host = await context.newPage();
  const kept = () => host.evaluate(() => [localStorage.getItem('qui7-admin-key'), localStorage.getItem('qui7-guest-key')]);
  await host.goto(`${server.url}/admin/#key=${KEY}`);
  await unlock(host);
  const panel = host.getByRole('region', { name: 'Guest host' });
  await panel.getByRole('textbox', { name: "Guest's name" }).fill('Rohan');
  await panel.getByRole('button', { name: 'Hand over' }).click();
  await panel.getByRole('button', { name: 'Confirm: make the link' }).click();
  const link = await host.getByRole('textbox', { name: 'Guest link' }).inputValue();
  const key = new URLSearchParams(new URL(link).hash.slice(1)).get('key');

  const guest = await context.newPage();
  await guest.goto(link);
  await unlock(guest);
  await expect(guest.locator('.control-bar')).toContainText('Guest Admin: Rohan');
  expect(await kept()).toEqual([KEY, key]);

  // An old link, to /admin/: it moves to the guest's page, and the host's key is put back.
  await guest.goto(`${server.url}/admin/#key=${key}`);
  await unlock(guest);
  await expect(guest).toHaveURL(`${server.url}/guest/`);
  await unlock(guest);
  await expect(guest.locator('.control-bar')).toContainText('Guest Admin: Rohan');
  expect(await kept()).toEqual([KEY, key]);

  // The host's key is no use on the guest's page, which shows nothing of the host's.
  await guest.evaluate((k) => localStorage.setItem('qui7-guest-key', k), KEY);
  await guest.reload();
  await unlock(guest);
  await expect(guest.getByRole('form', { name: 'Guest key' })).toBeVisible();
  await expect(guest.locator('.control-bar')).toHaveCount(0);
  expect(await kept()).toEqual([KEY, null]);

  // The window that made the link, shut by mistake: the host's admin still opens, and ends it.
  await host.close();
  const again = await context.newPage();
  await again.goto(`${server.url}/admin/`);
  await unlock(again);
  await again.getByRole('button', { name: 'Take it back' }).click();
  await again.getByRole('button', { name: 'Confirm: end their link' }).click();
  await expect(again.getByRole('region', { name: 'Guest host' })).toBeVisible();
  await context.close();
});
