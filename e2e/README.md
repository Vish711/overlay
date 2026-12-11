# Browser tests

These open the real room page in Chromium with [Playwright](https://playwright.dev), click and
type like a person, and check what happens. They run against the real server, started with the
in-memory store the backend tests use, so nothing touches Firebase and no key is needed.

## Run them

From the repo root:

```bash
cd e2e
npm install                      # once
npx playwright install chromium  # once: downloads the browser Playwright drives
npm test                         # builds the frontend and backend, then runs the tests
```

`make test-e2e` does the last step. A run takes about a minute and a half.

To run one file, or one test by name (run `npm run build` first if you changed app code):

```bash
npx playwright test tests/poof.spec.ts
npx playwright test -g "private line"
npx playwright test --headed      # watch the browser while it runs
```

## When a test fails

The output names the check that failed. Each failure also saves a screenshot and a trace in
`test-results/`. Open the trace to step through the test, with the page as it was at each step:

```bash
npx playwright show-trace test-results/<test folder>/trace.zip
npm run report                    # the whole run as a web page
```

## What they cover

- `tests/chat.spec.ts`: two people in one room. The chat box starts in the corner and turns on
  in a room. Lines reach the other person. Huggy's hearts and Snoozy's z's float up. Picking a new
  hippo doesn't resend your last line. Private lines, hidden characters taken out, the flood limit,
  Esc, dragging the box and keeping it on screen, remembering its spot after a reload, and
  right-click to hide your hippo.
- `tests/poof.spec.ts`: a box drawn on a hippo makes it poof out next to the box, and it stays out,
  including after a reload. With homes set: a new route comes at once, the hippo poofs out, and its
  route never enters the box.

## What they don't cover

- The desktop app (Electron). It loads these same pages, but its windows, click-through, and
  keyboard handling are only checked by hand.
- How things look. The tests find the hippo and the cloud by their colors on the canvas, so they
  check where things are, not whether they look right.

## How they work

- `server.mjs` starts the server. `playwright.config.ts` starts it before the tests and stops it after.
- `tests/helpers.ts` opens pages, signs up, joins rooms, and records every message the server
  sends a page (in `window.__msgs`), so tests can check what arrived.
- The page's security policy blocks `eval`, so the tests never compile code inside the page:
  they use `page.evaluate` with functions, and `expect.poll` to wait.
- Tests in a file run in order and share their windows, one test at a time.
