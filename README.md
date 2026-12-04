# Overlay

A shared room for pixel pets. Each person has one animal (cat, dog, ghost, fire, star, or heart) that walks over the whole window. A message box sits under your pet. What you type shows in a Ready bubble on your pet and on everyone else's screen in the room.

With an account, your pets also go to one of six homes you place on your screen, and they route around boxes you draw. The server plans those routes. The browser only draws them.

## What the app does

- **Accounts.** Sign up with a username (3 to 20 letters, numbers, or `_`) and a password of at least 8 characters. A sign-in lasts 30 days.
- **Rooms.** Join a room by id, or leave the id blank to get a new one. Everyone in a room sees each other's pets.
- **Boxes.** Draw up to 50 boxes on your screen. Pets route around them. Boxes belong to your account, so every window you have open shows them.
- **Homes.** Place six numbered homes. Each drop is saved on the server.
- **Messages.** Type a line under your pet and send it to Everyone or to one person. The line also goes into the activity list.
- **Hiding.** Hide my pet, or hide all pets.
- **Overlay window.** `/overlay` is the full-screen pet layer, for a second monitor.
- **Desktop app.** A room window with the controls, plus a clear overlay that stays above other apps. To draw boxes or set homes, press the button in the room window, then draw on the whole screen and press **Done**.

You can also use a pet without signing in. Then nothing is saved, and the pet wanders freely instead of following planned routes.

## Layout

The repo has four folders, each with its own `package.json`:

- `backend/` is the room server, the planner, and the Firestore storage.
- `frontend/` holds the browser pages (`public/`) and the browser code (`src/`).
- `shared/` holds the code both sides use: movement, sprites, actions, spatial hash, and round drawing.
- `desktop/` is the Electron app. It runs the server inside itself and opens two windows.

`docs/algorithm.md` explains how the routes are planned.

## Setup

1. Put the Firebase service account key in `secrets/`. It is not committed.
2. Copy `backend/.env.example` to `backend/.env`. Set `GOOGLE_APPLICATION_CREDENTIALS` to the key file's path (for example `../secrets/your-key.json`).
3. Run `make install`.

## Run

The source is TypeScript. The build turns it into JavaScript in `dist/` folders, and the browser runs that JavaScript.

```bash
make run            # room server at http://localhost:55556
make run-desktop     # Electron app
```

Open [http://localhost:55556](http://localhost:55556).

1. Sign up or sign in (optional).
2. Type your name and a room id, or leave the room blank and the server will make one.
3. Press **Join room**.
4. Click an animal. Your pet appears over the window. Drag it anywhere on the screen.
5. Press **Cover the screen** if you want that window to fill the monitor.
6. Type in the box under the pet and press Enter. The bubble says Ready and shows the line.
7. Your friend opens the same address, joins the same room id, and sees your pet. They have their own pet too.

On another computer, use this machine's address instead of `localhost`. The page prints it after you join, and the server prints it in the terminal. Put that host in the server box and press **Use this server**.

The browser saves one copy of your name, room, animal, and pet spot (`overlay-state`). Refreshing the room page joins that room again. `/overlay` reads the same save, so the pet starts in the same place. Dragging on either page updates the other open page.

A browser page cannot float above other programs. The **Cover the screen** button is how a page fills a monitor. The desktop app is the version that floats.

## Other commands

```bash
make install          # install dependencies in every folder
make test             # run all three test targets
make test-shared      # shared logic
make test-backend     # planner, storage, and server
make test-frontend    # type check of the browser code
make run-desktop      # Electron app
```

## How a pet reaches the page

The pet button sends a WebSocket message: `{ type: 'pet', shape, text, ... }`.

The server checks that you are in a room and that the shape is one of the six animals. It saves one pet per person, under that person's id, and broadcasts it to the room. Picking a different animal replaces the pet instead of adding a second one. A line of text is saved on that same pet and also goes into the activity list.

A line sent to Everyone reaches the whole room. A line sent to one person goes to you and that person. The saved pet keeps the last line that went to the whole room, so a private line is not shown to the next person who joins.

An overlay window joins the room as an overlay. It gets the same pet messages, but it is left out of the online list.

Two windows of the same account can't be in the same room at once. The second one gets an error.

## Rounds and routes

Each signed-in window plans its own round for its screen. A round gives every pet a home and a route to it. Routes never put two pets on the same square at the same tick. A pet with no reachable home wanders free squares for the round. When the last pet arrives, the server plans the next round.

The browser walks the routes it receives. It doesn't plan anything itself. The step-by-step explanation is in `docs/algorithm.md`.

## Free wander

Pets without a planned route move with the free walk. Each pet has a heading and a speed.

- **Cat** sometimes sits.
- **Dog** sometimes dashes.
- **Heart** walks toward another pet.
- **Fire** turns fast, so it zigzags.
- **Ghost** and **star** turn slowly, so they drift.

Every step, the heading turns a little toward the desired direction. It does not snap. Pets are circles. Overlapping circles are pushed apart, and they swap the part of their velocity that lies between their centers. A new message makes the pet bounce in place. A line can also give an order: sit, come, run, or dance.

The stage is split into 80px squares. Each pet is stored in the square that holds its center, so a bump only checks the nine nearby squares. Seeking a friend is the exception, because it checks every pet.

## Storage

Accounts, sign-in sessions, boxes, and homes live in Google Firestore. Passwords are hashed with scrypt.

## Limits

- Only one server instance is supported. Rooms and round timers are in memory, so a restart empties the rooms and the planned rounds. Accounts, boxes, and homes survive a restart.
- Sign-up and sign-in need Firestore to be reachable.
- The desktop app runs its own server for now, so desktop users and website users can't share a room yet. Joining the shared cloud room is the next step.

## Tests

```bash
make test
```

- `make test-shared` covers the movement, sprites, actions, spatial hash, round drawing, sessions, obstacles, and homes.
- `make test-backend` covers the planner (grid, A*, collisions, CBS, rounds, wandering), accounts, boxes, homes, world, and the server. Storage tests use an in-memory fake, so they don't need Firestore. The server test has two browsers in one room, so a pet sent by one arrives on the other.
- `make test-frontend` is a type check of the browser code. It doesn't run the browser.

## Files

- `backend/src/main/index.ts` starts the server.
- `backend/src/main/server.ts` handles rooms, messages, and the round loop for each window.
- `backend/src/backend/accounts.ts`, `boxes.ts`, and `homes.ts` hold the account rules.
- `backend/src/backend/world.ts` connects the planner to the server's pets and rooms.
- `backend/src/backend/store.ts` is the storage interface. `firestore-store.ts` is the real version.
- `backend/src/backend/planner/` plans the routes: grid, A*, collisions, CBS, rounds, and wandering.
- `shared/actions.ts` reads a line and picks sit, come, run, dance, or just say.
- `shared/types.ts` lists the fields on a pet and on a message.
- `shared/save.ts` reads and writes the spot, name, room, and animal in the browser.
- `shared/spatial.ts` puts pets into 80px squares so a bump only checks neighbors.
- `shared/movement.ts` picks a behavior, turns a little, walks, and bumps.
- `shared/session.ts` adds or updates a pet when a message arrives, and keeps its place.
- `shared/sprites.ts` draws the six pixel animals.
- `shared/round.ts` and `shared/home-spots.ts` hold the square size and the home positions.
- `frontend/src/stage.ts` draws the pets and handles drag, click, and right-click.
- `frontend/src/client.ts` is the room page.
- `frontend/src/overlay.ts` is the full-page window.
- `desktop/main.ts` starts the server and opens the two windows.
- `desktop/preload.cts` passes the window controls from the page to the desktop app.
