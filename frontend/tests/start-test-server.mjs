// The room server the end-to-end tests drive.
//
// Storage is the in-memory fake the backend tests use, so these tests never
// touch Firestore and never need a key file. The store is filled with the mock
// data in fixtures.mjs before the server starts listening, so a test can sign
// in to an account that already has obstacles and homes saved.
//
// Build the backend and the frontend first: this server is the built backend,
// and it serves the built browser code from frontend/dist.

import { createOverlayServer } from '../../backend/dist/backend/src/main/server.js';
import { openMemoryStore } from '../../backend/dist/backend/tests/memory-store.js';
import { createAccount } from '../../backend/dist/backend/src/backend/accounts.js';
import { addBox } from '../../backend/dist/backend/src/backend/boxes.js';
import { setHome } from '../../backend/dist/backend/src/backend/homes.js';
import { PASSWORD, SETTLED, SETTLED_BOXES, SETTLED_HOMES } from './fixtures.mjs';

const port = Number(process.env.E2E_PORT || 55570);
const store = openMemoryStore();

// The same calls the server itself makes, so the mock data is shaped exactly
// like data the app wrote. A hand-built row could drift from the real thing.
async function seed() {
  const settled = await createAccount(store, SETTLED, PASSWORD);
  for (const box of SETTLED_BOXES) await addBox(store, settled.id, box);
  for (const home of SETTLED_HOMES) await setHome(store, settled.id, home);
}

seed().then(function () {
  const app = createOverlayServer({
    store: store,
    // Keep the pairing a real computer has, so an overlay finds the room window.
    pairByIp: true,
    // No sign-up rate limit: the tests that cover sign-up make their own accounts.
    limitSignups: false
  });

  app.server.on('error', function (err) {
    console.error('The test server could not start: ' + err.message);
    process.exit(1);
  });

  app.server.listen(port, '127.0.0.1', function () {
    console.log('Test server on http://127.0.0.1:' + port);
  });
}).catch(function (err) {
  console.error('The mock data could not be loaded: ' + err.message);
  process.exit(1);
});
