# Overlay

Shared pixel pets. Each person has a pet that walks across the window, and friends in the same room see it. Signed-in users also get saved boxes and homes that the pets route around.

For how the pets move, see [docs/algorithm.md](docs/algorithm.md).

## Setup

1. Put the Firebase service account key in `secrets/`. It is not committed.
2. Copy `backend/.env.example` to `backend/.env`. Set `GOOGLE_APPLICATION_CREDENTIALS` to the key's path, relative to `backend/` (for example `../secrets/your-key.json`).
3. Run `make install`.

## Run

```bash
make run           # website at http://localhost:55556
make run-desktop   # desktop app, using the hosted server
OVERLAY_SERVER_URL=local make run-desktop   # desktop app with its own server on this computer
```

On the website, pick a name and a room, join, then click an animal. Open the same address in another window to see its pet alongside yours.

## Hosted server (Fly.io)

The server also runs on Fly.io at https://overlay-pets.fly.dev, so people on different networks can share a room. The desktop app uses it by default. See [docs/deployment-plan.md](docs/deployment-plan.md) for how it is deployed.

Rooms live in the server's memory, so only one Fly machine may run. A restart empties the rooms; accounts, boxes, and homes are kept in Firestore.

## Desktop app

The desktop app opens a room window and a transparent overlay that stays above other windows.

- **Hide my pet / Show my pet**: toggles your pet.
- **Draw obstacles / Set homes**: press the button in the room window, then edit on the overlay. Press the same button again, or **Done** on the overlay, to finish. Both windows show the same state.
- **Hide desktop pets / Show desktop pets**: hides or shows the overlay.

Boxes and homes are saved to your account, so you need to be signed in to use them. The overlay follows the room you joined with the same account, so sign in before opening it.

## Accessibility

- **Chat history.** Every line said in the room, plus who joined and left, as
  text. A screen reader reads new entries on its own.
- **Voice mode.** The button in the header reads the room out loud, and says
  what a box is for when you tab into it. It starts off, so it does not talk
  over a screen reader. Passwords are never read back.
- Every box has a label, the steps announce themselves, and the pet layer is
  marked as decoration, since the chat history carries the same words.

## Commands

```bash
make install        # install dependencies in each folder
make test           # the tests that need no extra setup
make test-shared    # shared logic
make test-backend   # planner, storage, and server
make test-frontend  # type check of the browser code
make test-e2e       # browser tests: the real page in Chromium (see e2e/README.md)
```

## Tests

Four layers. Each one covers what the layer below it cannot, and none of them
reach Firestore or need the key file.

| Layer | Command | Lives in |
|---|---|---|
| Shared logic | `make test-shared` | `shared/tests/` |
| Backend | `make test-backend` | `backend/tests/` |
| Frontend types | `make test-frontend` | `frontend/` |
| Browser, end to end | `make test-e2e` | `e2e/tests/` |

`make test` runs the first three. The browser tests are separate because they
need Chromium downloaded; `make install` fetches it.

### Backend

**Shared logic** covers the pure functions the server and the browser both use:
box geometry, home slots, free movement, sprites, the spatial hash, sessions,
actions, and round drawing. No server, no browser, no database.

**Backend** covers the planner (grid, A\*, conflict finding, CBS, rounds,
wandering) and the server (accounts, sign-in, rooms, messages, boxes, homes).
Storage sits behind the `Store` interface in `backend/src/backend/store.ts`.
Firestore is one implementation of it; the tests pass an in-memory fake
(`backend/tests/memory-store.ts`) instead, so every run starts from an empty
database and nothing touches the cloud.

### Frontend

**Frontend types** is `tsc --noEmit` over the browser code. It catches wrong
message shapes and missing cases, but it runs nothing.

**Browser** drives a real Chromium against a real server, started by
`e2e/server.mjs` with the same in-memory store, so these tests never reach
Firestore either. They run one at a time, because they share that one server's
rooms. `e2e/README.md` has the details.

What the browser tests cover:

- the three steps of the page, and every move between them
- signing up, logging in, signing out, bad input, and what a reload keeps
- rooms: joining, leaving, a bad room id, and the list of who is online
- pets: picking one, hiding yours, hiding all, and the `H` key
- obstacles and homes: the two modes, drawing a box, and a saved box coming back
- the chat box, hippo reactions, and the poof when a box goes
- two people in one room, seeing each other arrive and leave
- the overlay page and its own controls
- labels, live regions, the chat history, and voice mode

Add `--ui` for Playwright's viewer: `cd e2e && npx playwright test --ui`.

## Layout

- `backend/`: room server, planner, and Firestore storage.
- `frontend/`: website pages (`public/`) and browser code (`src/`).
- `shared/`: code used by both the server and the browser.
- `desktop/`: the Electron app, which runs the server inside itself.
- `docs/`: algorithm notes.
- `e2e/`: browser tests (Playwright) for the room page.

## Storage

Accounts, sign-in sessions, boxes, and homes are stored in Google Firestore. Passwords are hashed with scrypt.
