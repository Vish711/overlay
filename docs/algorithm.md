# How the pets move

This page explains what a person does in the app, then walks through the planner step by step. Each step names the file and function that does it, so you can check the code against this page.

## Short version

- Each signed-in window plans its own round. A round gives every pet a destination home and a route to it. The routes never collide on the grid.
- A pet with no reachable home wanders random free squares for the whole round.
- Boxes that a person draws block squares on the grid, so routes go around them.
- The browser only draws the routes it receives. It doesn't plan anything itself.

## The user flow

1. **Sign up or sign in.** Your account is saved on the server. A sign-in token keeps you signed in.
2. **Draw boxes (optional).** Press **Draw obstacles**. Drag on empty space to make a box, drag a box to move it, drag a corner to resize it, or click × to delete it. Boxes belong to your account, so every window you have open shows them.
3. **Set homes.** Press **Set homes**. Six numbered circles appear. Drag each one where that home should be. Each drop is saved on the server.
4. **Join a room.** Everyone in the room can see each other's pets. Each of your windows plans its own routes, using your boxes and homes.

You can also pick a pet without signing in. Then nothing is saved, and the pet moves with the old free wander instead of planned routes.

Two windows of the same account can't be open in the same room at once.

## The big picture

```
window's screen size + account's boxes and homes
  -> build the grid                          grid.ts (buildGrid)
  -> for each pet, reachable squares         rounds.ts (reachableFrom)
  -> pick a home for each pet                rounds.ts (pickDestinations)
  -> plan routes for pets with a home        cbs.ts (planAll)
       each search is one pet's A*           astar.ts (findPath)
       collisions found by                   conflicts.ts (findFirstConflict)
  -> wanderers get random free-square walks  wander.ts (wanderRoute)
  -> server sends the routes to that window  server.ts (runRoundFor)
  -> browser walks the routes                stage.ts (walkRound)
  -> when the last pet arrives, plan the next round
```

The planner in `backend/src/backend/planner/` takes only plain data: a grid, pets, and homes. It doesn't know about accounts, storage, or sockets. `world.ts` connects the two.

## Step 1: The grid (`grid.ts`)

- The screen is cut into 20 px squares. The browser uses the same size (`CELL_SIZE` in `shared/round.ts`).
- Each box marks every square it touches as blocked. A box that ends exactly on a square edge doesn't block the next square, because the last pixel is `x + w - 1`.
- Time is in ticks of 250 ms. In one tick, a pet moves to one of its four neighbors, or waits.
- A neighbor is valid if it is on the screen and not blocked.
- A round can last at most 200 ticks, about 50 seconds.

## Step 2: One pet's route, A* (`astar.ts`)

A* finds the route for one pet, alone, from its current square to its destination.

- **States are (square, tick) pairs.** Waiting is part of the route. A pet can wait for another pet to pass.
- **Priority:** f = tick + Manhattan distance to the destination. The heap puts the lowest f first. On a tie, the later tick goes first.
- **Expanding a state:** try the four neighbors and waiting. Skip a move if:
  - a *vertex rule* forbids that square at the next tick, or
  - an *edge rule* forbids that move (from-square to to-square) at the next tick. Waiting skips this check, since it doesn't move.
  - the same (square, tick) is already queued.
- **Goal check:** a state at the destination counts only if no vertex rule forbids the destination at any later tick up to 200. If a later rule blocks it, the search keeps going from there.
- **Failure:** if the heap empties, or no route fits in 200 ticks, the search returns null.

The rules come from CBS (Step 4). A pet is never given a rule for another pet.

## Step 3: Finding a collision (`conflicts.ts`)

The planner checks the routes tick by tick, and compares each pair of pets. It reports the first collision it finds:

- **Vertex conflict:** two pets are on the same square at the same tick.
- **Swap conflict:** at a tick, pet A moves from X to Y while pet B moves from Y to X. They would pass through each other.

A pet that has reached its destination stays there for the rest of the plan. Its last square still counts.

## Step 4: Resolving collisions, CBS (`cbs.ts`)

CBS (Conflict-Based Search) plans all pets together without collisions.

1. **Root:** plan each pet alone with A* and no rules. If any pet has no route, the whole plan fails.
2. **Cost:** a plan's cost is the sum of all its route lengths. Waiting makes a route longer, so it counts.
3. **Take the cheapest plan** from the open list.
4. **Check it:** if there is no collision, that plan is the answer.
5. **Split on a collision:** make two new plans.
   - One adds a rule that keeps pet A away from the collision. For a vertex conflict, that is the square at that tick. For a swap conflict, that is A's move.
   - The other adds the same kind of rule for pet B.
   - In each new plan, only the pet with the new rule is planned again with A*. The other routes stay as they were.
   - If A* finds no route for that pet, that branch is dropped.
6. **Repeat** from step 3.
7. **Budget:** the search expands at most 2,000 nodes. If it runs out, or the open list empties, `planAll` returns null.

Each new rule can only remove options for one pet, so a child plan can't cost less than its parent.

## Step 5: Choosing homes for the round (`rounds.ts`)

A round starts with each pet at its current home. Each pet then picks one home. The rules:

- **Can't pick the home it's standing on.**
- **Can't pick a home another pet has picked this round.**
- **Can pick its own home only after being away for `OWN_HOME_WAIT` = 2 rounds.** `roundsAway` goes up each round the pet spends at another home.
- **Can only pick a home it can walk to.** A flood fill from its square finds every square reachable through free squares. A box can wall a home off, and a blocked home square is never picked.

The planner runs up to 20 tries. Each try shuffles the pets, and each pet picks a random legal home. The try with the fewest pets without a home wins, and the search stops early if one try leaves nobody without a home.

## Step 6: The round (`rounds.ts`, `runRound`)

0. **Start squares** (`starts.ts`, `startCells`): each pet starts where it is: its home, or the square in `at` if it wandered or the last round was stopped partway. If a box covers that square, the pet starts on the closest free square that no other pet starts on (`nearestOpenCell`). The browser shows that move as a poof (Step 9). If boxes cover every square, the pet stays put.
1. Pets with a home go to `planAll` (Step 4). If it returns null, the round fails. Nobody moves, and the server tries again later.
2. Each pet without a home gets a wander route (Step 7). Pets are handled in order, so a later wanderer avoids the routes of earlier ones.
3. The round's length is the longest route minus one tick. A wander route always runs the full 200 ticks, so a round with a wanderer lasts about 50 seconds.
4. If the round succeeds, `advancePets` moves each homed pet to its destination. A pet at its own home resets `roundsAway` to 0. A pet elsewhere adds 1. Wanderers keep their home and their count.
5. **After the round** (`round-state.ts`, `afterRound`): `advancePets` runs first, unchanged. Then each wanderer's `at` is set to where its walk ended, so the next round starts it there instead of jumping back home, and the wander counts as a round away (`roundsAway` + 1). Without that, a pet with only two homes could never go anywhere again after its first trip: it may not stay at the home it's at, and its own home never opened up, so it wandered for good.

## Step 7: Wandering (`wander.ts`)

A wanderer walks for the full round:

- Each tick it picks at random one of its free neighbors or its own square.
- A square is free if no route is on it at that tick, and the move doesn't swap places with another route.
- If no choice is free, the wanderer waits in place. That wait isn't checked, so it can collide. See Known limits.

## Step 8: The server's loop, per window (`server.ts`, `runRoundFor`)

Each signed-in window in a room runs its own loop. Overlay windows are not pets.

1. **Members:** the window's own pet comes first, then every other client in the room.
2. **Homes:** the account's saved homes. If the room has more members than homes, this window gets one warning message. It is sent again only when the count changes.
3. **Pets:** `syncPets` keeps each pet that is still in the room, with its home. A new member takes the first home nobody is using. A member beyond the number of homes gets no pet at all in this window's round.
4. **Plan:** `planRound` builds a fresh grid from the account's boxes and homes, then calls `runRound`. Box and home changes apply on the next round.
5. **Failure:** if no plan was made, the pets stay where they are, and the loop tries again after 1 second.
6. **Success:** `advancePets` updates the pets, and the server sends the routes to this window only. It sets a timer for `endTick × 250 ms`. When the timer fires, the next round is planned from where the pets now are.
7. **A box changes:** the round stops at once for every window of that account (`replanNow`), and the next one is planned straight away. Each pet starts from its route's square at that moment (`round-state.ts`, `stopPartway`). A pet that hadn't finished its route keeps the choices it had when the round started, so it can still head for a home instead of wandering.

## Step 9: The browser (`stage.ts`)

When a `round` message arrives, the browser stores the routes and starts its clock. Every frame:

- A pet with a route, that isn't being dragged or held, goes to the square its route has for the current tick (`tickAt`, `cellAtTick`, `pixelFor`). The first time a pet gets a route on this screen, it snaps to its first square. After that, a pet whose new round starts more than 48 px away (the server moved it out of a box) poofs there (`shared/poof.ts`). Other pets ease toward their target, so they walk instead of jumping.
- Wanderers have routes too, so they follow them the same way.
- A pet being dragged, or held by the page, has no route in use. It moves with the old free wander. A wandering pet that steps into a box is moved back.
- After being moved back, the pet turns to face away from the box it hit, give or take about 34°, so it doesn't keep walking into it (`awayFromBoxes` in `shared/obstacles.ts`).
- A wandering pet whose middle is inside a box (a box was drawn on it, or it was dropped in one) poofs to the closest spot at least 6 px clear of every box (`nearestClearSpot`), facing away from the box. If its home spot is in the box too, its home moves to where it lands.
- **The poof:** the pet stops and a cloud puffs up. After 320 ms, hidden by the cloud, it moves, and a smaller cloud puffs where it lands. It can walk again after 520 ms, and the clouds are gone after 820 ms. With reduced motion turned on, the pet only fades out and back in.
- After a route ends, the pet stays on its last square until the next round.

## What happens when something goes wrong

| Situation | What happens |
|---|---|
| A pet can't reach any home | It wanders for the round |
| A home is walled off by boxes | It's never picked, with no message |
| A box is drawn on a pet | The round is planned again at once, and the pet poofs out to the closest free square |
| Boxes cover the whole screen | The pet stays where it is. The browser checks again every second |
| The room has more pets than homes | The window gets a warning. The extra members get no planned pet in that window |
| A pet has no route to its home within 200 ticks | The whole round fails. Nobody moves, and the window retries in 1 second |
| CBS runs out of its 2,000-node budget | The whole round fails. Nobody is told |
| The server can't plan (any reason) | The window retries in 1 second |

## What we learned

- **A failed round used to freeze the room.** One pet with no home made the window's whole round fail. Now a pet with no reachable home wanders, and the rest of the room keeps moving.
- **Checking reachability before picking a home is what catches stuck pets early.** A home that a box walls off is never picked, so it can't cause a failure later.
- **Waiting belongs in the route.** Treating time as a dimension of the search is what lets A* handle a pet waiting for another to pass.
- **A box's last pixel counts.** `x + w - 1` finds the squares a box covers.
- **CBS only re-plans one pet per branch.** Every other route stays the same, which keeps each step cheap.
- **A plan can't get cheaper down a branch.** Each new rule only restricts one pet.

## Complexity

Let N be the number of squares, T the tick limit (200), P the pets in one window, B the boxes, and H the homes (at most 6).

| Step | Cost | Notes |
|---|---|---|
| Build the grid | O(N + B × box area) | Once per round |
| Reachability (per pet) | O(N) | Flood fill |
| Choosing homes | O(20 × P × H) | Small next to planning |
| A* for one pet | worst O(N × T × log(N × T)) | Usually much less, since A* heads for the goal |
| Finding the first collision | O(T × P²) | Compares every pair at every tick |
| CBS | up to 2,000 expansions, each with one collision check and up to two A* searches | The node budget caps the cost |
| Wandering (per pet) | O(T × 5 × P) | |

These are operation counts. Nothing has been timed yet. Each window plans its own round, so a room with W windows does this W times per round.

## Known limits

- **Collisions are checked on the grid, not on screen.** Each pet is planned as one 20 px square, but its sprite is 64 px, so sprites can overlap a little.
- **A wanderer with no free step waits in place without checking.** It can end up on a square a planned route uses.
- **A homed pet can be routed onto the square of a wanderer.** Only this round's picks are reserved, so a wanderer that is still sitting on its home can be a destination. The wanderer then has to leave. If it can't, the previous limit applies. This comes from reading the code, not from a test.
- **A budget or failure skips the whole round, with no message.** The window just retries after 1 second, with new random picks.
- **Pets beyond the number of homes are not planned in that window.** They still show up, but they move with the old free wander.
- **The browser starts its clock when the message arrives.** Network delay makes pets lag the server by that much.
- **When a pet leaves a room, other windows keep showing it wandering.** No remove message is sent yet.
- **With only two homes, about a third of rounds are wander rounds.** A pet that has just left its own home has only that home to go back to, and must be away one more round first. A wander round runs the full 200 ticks (about 50 seconds), so the pet spends most of its time wandering. Three or more homes avoid this.
- **One window per account per room.** The server refuses a second window of the same account.

## Where the code is

| File | What it does |
|---|---|
| `backend/src/backend/planner/grid.ts` | Builds the grid, marks boxed squares, finds neighbors |
| `backend/src/backend/planner/astar.ts` | A* for one pet, with vertex and edge rules |
| `backend/src/backend/planner/conflicts.ts` | Finds the first vertex or swap collision |
| `backend/src/backend/planner/cbs.ts` | CBS: resolves collisions across pets |
| `backend/src/backend/planner/rounds.ts` | Reachability, choosing homes, the round, advancing pets |
| `backend/src/backend/planner/starts.ts` | Where each pet starts a round, and the way out of a box |
| `backend/src/backend/round-state.ts` | The pets after a round, and after a round stopped partway |
| `backend/src/backend/planner/wander.ts` | Random walks for pets with no reachable home |
| `backend/src/backend/world.ts` | Syncs pets, builds one window's round from the account's boxes and homes |
| `backend/src/main/server.ts` | Runs the round loop for each window |
| `shared/round.ts` | Tick and square math shared by server and browser |
| `shared/home-spots.ts` | Home positions as fractions of the screen |
| `shared/obstacles.ts` | Boxes, the closest clear spot for a pet in one, and the way away from one |
| `shared/poof.ts` | The poof's timing and clouds |
| `frontend/src/stage.ts` | Draws pets, walks routes, handles boxes and homes |

Storage is in `backend/src/backend/store.ts`, `firestore-store.ts`, `accounts.ts`, `boxes.ts`, and `homes.ts`. Everything goes to Firestore; tests use an in-memory fake.

## Tests

```bash
make test-backend
```

The suite covers A*, conflicts, CBS, rounds, wandering, home spots, the world's round, the server's round loop, and boxes and homes saved per account. Pets that a box lands on, and the state between rounds, are in `boxed-pets.test.ts`. The last run passed 102 tests. The poof, the clear-spot search, and turning away from a box are tested in `shared/tests/poof.test.ts` (`make test-shared`).
