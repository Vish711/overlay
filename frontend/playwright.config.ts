// Browser tests for the room page and the overlay page.
//
// They run against a real server with an in-memory database, started by
// tests/start-test-server.mjs. Run them with `make test-e2e` from the repo root.

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 55570);
const BASE = 'http://127.0.0.1:' + PORT;

export default defineConfig({
  testDir: './tests',
  // One server holds every room in its memory, so the tests take turns.
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  expect: { timeout: 7000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE,
    trace: 'retain-on-failure',
    // Wide enough that the page's cards leave empty space to draw boxes in.
    viewport: { width: 1280, height: 900 }
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } }
  ],
  webServer: {
    command: 'node tests/start-test-server.mjs',
    url: BASE + '/info',
    env: { E2E_PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 30000
  }
});
