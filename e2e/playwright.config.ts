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
    // No screenshots inside the trace: on Windows that file is sometimes gone before the trace
    // is saved, which fails the test for no reason. A failure screenshot is still kept.
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true },
    screenshot: 'only-on-failure',
  },
  // Every test runs in both browsers. To run one: npx playwright test --project=firefox
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'node server.mjs',
    url: 'http://127.0.0.1:' + PORT + '/info',
    env: { E2E_PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
