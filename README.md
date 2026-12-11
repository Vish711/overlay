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

## Commands

```bash
make install        # install dependencies in each folder
make test           # run all tests
make test-shared    # shared logic
make test-backend   # planner, storage, and server
make test-frontend  # type check of the browser code
make test-e2e       # browser tests: the real page in Chromium (see e2e/README.md)
```

## Layout

- `backend/`: room server, planner, and Firestore storage.
- `frontend/`: website pages (`public/`) and browser code (`src/`).
- `shared/`: code used by both the server and the browser.
- `desktop/`: the Electron app, which runs the server inside itself.
- `docs/`: algorithm notes.
- `e2e/`: browser tests (Playwright) for the room page.

## Storage

Accounts, sign-in sessions, boxes, and homes are stored in Google Firestore. Passwords are hashed with scrypt.
