import { defineConfig, devices } from '@playwright/test';

// Build benchmarks. Kept apart from `playwright.config.ts` so `npm run test:e2e` never runs them:
// they are slow, need a generated fixture (`npm run bench:fixture`) and measure rather than assert.
export default defineConfig({
  testDir: './tests/bench',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60 * 60_000,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    ...devices['Desktop Chrome'],
    // Full Chromium rather than the headless shell: closer to what users run for memory and timing.
    channel: 'chromium',
    launchOptions: {
      // Makes performance.memory report exact numbers instead of coarse, bucketed ones.
      args: ['--enable-precise-memory-info'],
    },
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: './node_modules/.bin/vite --config vite.config.e2e.ts',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
