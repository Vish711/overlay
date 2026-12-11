// Browser tests for the room page. See README.md in this folder.
import { defineConfig, devices } from '@playwright/test';

const PORT = 55630;

export default defineConfig({
  testDir: './tests',
  // One server for every test, and some checks watch the hippo move in real time, so the
  // tests run one at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:' + PORT,
    // On a failure, keep a trace: open it with `npx playwright show-trace` to step through.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'node server.mjs',
    url: 'http://127.0.0.1:' + PORT + '/info',
    env: { E2E_PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
