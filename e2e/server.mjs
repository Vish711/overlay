// The server the browser tests talk to: the real server, with the in-memory store the
// backend tests use, so nothing touches Firebase. Playwright starts it before the tests
// (see playwright.config.ts) and stops it after.
//
// It runs the compiled code, so build first: `npm test` here does that.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const backend = path.join(root, 'backend', 'dist', 'backend');

const { createOverlayServer } = await import(pathToFileURL(path.join(backend, 'src', 'main', 'server.js')).href);
const { openMemoryStore } = await import(pathToFileURL(path.join(backend, 'tests', 'memory-store.js')).href);

const port = Number(process.env.E2E_PORT || 55630);
// pairByIp off, as on Fly: every window has to sign in. Sign-ups aren't capped off Fly.
const app = createOverlayServer({ store: openMemoryStore(), pairByIp: false });
app.server.listen(port, '127.0.0.1', function () {
  console.log('Test server on http://127.0.0.1:' + port);
});
