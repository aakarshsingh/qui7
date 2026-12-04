import { defineConfig } from '@playwright/test';

// Uses the Chrome already installed on the laptop; no browser download.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  reporter: 'list',
  use: {
    channel: 'chrome',
    viewport: { width: 1920, height: 1080 },
  },
});
