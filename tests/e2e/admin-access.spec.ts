/**
 * Phase 10: admin on a LAN-mode server. The pairing link `/admin/#key=…`
 * unlocks and connects, and the key leaves the address bar at once; a reload
 * still connects with the key kept on the device; a wrong kept key brings the
 * key prompt, and the right key connects. Admin is opened on this machine's
 * LAN address when it has one, as a phone in the room would.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { lanAddresses } from '../../src/server/access';
import { loadConfig } from '../../src/server/config';
import { startServer, type RunningServer } from '../../src/server/index';

const SAMPLE_DIR = resolve('data/sample');
const KEY_STORE = 'qui7-admin-key';

let out: string;
let data: string;
let server: RunningServer;
let key: string;
let base: string;

test.beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'qui7-dist-'));
  data = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  await build({ configFile: resolve('vite.config.ts'), logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  const config = loadConfig(['--lan'], {});
  key = config.adminKey!;
  server = await startServer({ host: config.host, port: 0, adminKey: key, dataDir: data, staticRoot: out, setDirs: [SAMPLE_DIR] });
  const lan = lanAddresses()[0];
  base = lan ? `http://${lan}:${server.port}` : server.url;
});

test.afterAll(async () => {
  await server?.close();
  for (const d of [out, data]) rmSync(d, { recursive: true, force: true });
});

async function unlock(page: Page) {
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'No' }).click();
}

const connected = (page: Page) => expect(page.locator('.conn[data-status="open"]')).toBeVisible();

test('the pairing link connects and leaves the address bar clean; a reload still connects', async ({ page }) => {
  await page.goto(`${base}/admin/#key=${encodeURIComponent(key)}`);
  await expect(page.getByRole('heading', { name: 'Admin is locked' })).toBeVisible();
  expect(page.url()).toBe(`${base}/admin/`);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBe(key);
  await unlock(page);
  await connected(page);

  await page.reload();
  expect(page.url()).not.toContain('key');
  await unlock(page);
  await connected(page);
});

test('a wrong kept key brings the key prompt; the right key connects', async ({ page }) => {
  await page.goto(`${base}/admin/`);
  await page.evaluate((k) => localStorage.setItem(k, 'not-the-key'), KEY_STORE);
  await page.reload();
  await unlock(page);
  const prompt = page.getByRole('form', { name: 'Admin key' });
  await expect(prompt).toBeVisible();
  await expect(prompt).not.toContainText("That key didn't match");
  await expect(page.locator('.conn')).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBeNull();

  await prompt.getByRole('textbox', { name: 'Admin key' }).fill('still-wrong');
  await prompt.getByRole('button', { name: 'Connect' }).click();
  // Kept on the device when entered, forgotten once the server refuses it.
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBeNull();
  await expect(page.getByRole('form', { name: 'Admin key' })).toBeVisible();
  await expect(page.getByRole('form', { name: 'Admin key' })).toContainText("That key didn't match");

  await page.getByRole('textbox', { name: 'Admin key' }).fill(key);
  await page.getByRole('textbox', { name: 'Admin key' }).press('Enter');
  await connected(page);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBe(key);
});

test('after a LAN restart, the new key typed into the old page connects it (F13)', async ({ page }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'qui7-data-'));
  const first = loadConfig(['--lan'], {}).adminKey!;
  let s = await startServer({ host: '0.0.0.0', port: 0, adminKey: first, dataDir, staticRoot: out, setDirs: [SAMPLE_DIR] });
  const port = s.port;
  const at = (lanAddresses()[0] ?? '127.0.0.1');
  try {
    await page.goto(`http://${at}:${port}/admin/#key=${encodeURIComponent(first)}`);
    await unlock(page);
    await connected(page);

    // Ctrl+C, then `npm run serve:lan` again: same port, a new key.
    await s.close();
    const second = loadConfig(['--lan'], {}).adminKey!;
    s = await startServer({ host: '0.0.0.0', port, adminKey: second, dataDir, staticRoot: out, setDirs: [SAMPLE_DIR] });
    const prompt = page.getByRole('form', { name: 'Admin key' });
    await expect(prompt).toBeVisible({ timeout: 15_000 });

    await prompt.getByRole('textbox', { name: 'Admin key' }).fill(second);
    await prompt.getByRole('button', { name: 'Connect' }).click();
    await connected(page);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBe(second);

    // Another restart, and this time the new pairing link is opened in the same tab.
    await s.close();
    const third = loadConfig(['--lan'], {}).adminKey!;
    s = await startServer({ host: '0.0.0.0', port, adminKey: third, dataDir, staticRoot: out, setDirs: [SAMPLE_DIR] });
    await expect(prompt).toBeVisible({ timeout: 15_000 });
    await page.goto(`http://${at}:${port}/admin/#key=${encodeURIComponent(third)}`);
    await connected(page);
    expect(page.url(), 'the key leaves the address bar').toBe(`http://${at}:${port}/admin/`);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY_STORE)).toBe(third);
  } finally {
    await s.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('with no key at all, admin asks for it and the game page needs none', async ({ page, context }) => {
  await page.goto(`${base}/admin/`);
  await unlock(page);
  await expect(page.getByRole('form', { name: 'Admin key' })).toBeVisible();

  const game = await context.newPage();
  const frames: string[] = [];
  game.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(String(f.payload))));
  await game.goto(`${base}/game/`);
  await expect.poll(() => frames.some((f) => f.includes('"role":"game"'))).toBe(true);
  expect(frames.join('')).not.toContain(key);
});
