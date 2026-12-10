// Tests for a pet that a box lands on: the round starts it on the closest free square,
// and each round starts every pet where the last one left it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, cellKey, isBlocked } from '../src/backend/planner/grid.js';
import {
  advancePets, nearestOpenCell, petsAtTick, runRound, startCells, type HomeSpot, type RoundPet
} from '../src/backend/planner/rounds.js';
import { findFirstConflict } from '../src/backend/planner/conflicts.js';
import type { Box } from '../../shared/obstacles.js';
import type { Cell, Plan } from '../src/backend/planner/types.js';

// A repeatable random number generator, so a failing test fails the same way every run.
function seeded(seed: number): () => number {
  let s = seed;
  return function () {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const budget = { maxNodes: 2000, maxTick: 60 };

// Steps between two squares, counting up, down, left, and right.
function steps(a: Cell, b: Cell): number {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

// Every square of every route is free, and each step is to a neighbor or a wait.
function assertRoutesStayFree(grid: ReturnType<typeof buildGrid>, plan: Plan): void {
  for (const [petId, route] of plan) {
    for (let t = 0; t < route.length; t++) {
      assert.equal(isBlocked(grid, route[t]), false, petId + ' on a box square at tick ' + t);
      if (t > 0) assert.ok(steps(route[t - 1], route[t]) <= 1, petId + ' jumped at tick ' + t);
    }
  }
}

// ---- nearestOpenCell ----

test('the way out of a box is the closest free square', function () {
  // 10 x 5 squares. The box covers columns 0 to 2 (pixels 0 to 59).
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  assert.deepEqual(nearestOpenCell(grid, { col: 1, row: 2 }, new Set()), { col: 3, row: 2 });
  assert.deepEqual(nearestOpenCell(grid, { col: 2, row: 4 }, new Set()), { col: 3, row: 4 });
});

test('the way out skips a square another pet has already taken', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const out = nearestOpenCell(grid, { col: 2, row: 2 }, new Set([cellKey({ col: 3, row: 2 })]))!;
  assert.equal(isBlocked(grid, out), false);
  assert.notDeepEqual(out, { col: 3, row: 2 });
  assert.equal(steps(out, { col: 2, row: 2 }), 2, 'the next closest free square');
});

test('a free square is its own way out', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  assert.deepEqual(nearestOpenCell(grid, { col: 7, row: 1 }, new Set()), { col: 7, row: 1 });
});

test('when boxes cover every square there is no way out', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 200, h: 100 }]);
  assert.equal(nearestOpenCell(grid, { col: 4, row: 2 }, new Set()), null);
});

// ---- startCells ----

test('a pet starts at its home, or where it is, unless a box covers that square', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const cellOf = new Map<number, Cell>([[0, { col: 1, row: 2 }], [1, { col: 8, row: 2 }]]);
  const pets: RoundPet[] = [
    { id: 'boxed', ownSlot: 0, slot: 0, roundsAway: 0 },
    { id: 'free', ownSlot: 1, slot: 1, roundsAway: 0 },
    { id: 'walking', ownSlot: 1, slot: 1, roundsAway: 0, at: { col: 6, row: 0 } },
  ];
  const starts = startCells(grid, pets, cellOf);
  assert.deepEqual(starts.get('boxed'), { col: 3, row: 2 });
  assert.deepEqual(starts.get('free'), { col: 8, row: 2 });
  assert.deepEqual(starts.get('walking'), { col: 6, row: 0 }, '`at` wins over the home square');
});

test('two pets in the same box come out on different squares', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const pets: RoundPet[] = [
    { id: 'a', ownSlot: 0, slot: 0, roundsAway: 0, at: { col: 2, row: 2 } },
    { id: 'b', ownSlot: 1, slot: 1, roundsAway: 0, at: { col: 2, row: 2 } },
    { id: 'c', ownSlot: 2, slot: 2, roundsAway: 0, at: { col: 1, row: 2 } },
  ];
  const starts = startCells(grid, pets, new Map());
  const keys = new Set([...starts.values()].map(cellKey));
  assert.equal(keys.size, 3);
  for (const cell of starts.values()) assert.equal(isBlocked(grid, cell), false);
});

test('a pet coming out of a box does not land on a pet that was already there', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const pets: RoundPet[] = [
    { id: 'boxed', ownSlot: 0, slot: 0, roundsAway: 0, at: { col: 2, row: 2 } },
    { id: 'outside', ownSlot: 1, slot: 1, roundsAway: 0, at: { col: 3, row: 2 } },
  ];
  const starts = startCells(grid, pets, new Map());
  assert.deepEqual(starts.get('outside'), { col: 3, row: 2 });
  assert.notDeepEqual(starts.get('boxed'), { col: 3, row: 2 });
});

// ---- runRound with a pet in a box ----

test('a pet whose home a box now covers walks out from the closest free square', function () {
  // Home 0 is inside the box. Home 1 is free on the far side.
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const homes: HomeSpot[] = [{ slot: 0, cell: { col: 1, row: 2 } }, { slot: 1, cell: { col: 8, row: 2 } }];
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 1, slot: 0, roundsAway: 2 }];
  const result = runRound(grid, pets, homes, budget, seeded(3));
  assert.equal(result.ok, true);
  const route = result.plan!.get('cat')!;
  assert.deepEqual(route[0], { col: 3, row: 2 });
  assert.deepEqual(route[route.length - 1], { col: 8, row: 2 });
  assertRoutesStayFree(grid, result.plan!);
});

test('a pet in a box with no home to go to wanders outside the box', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 60, h: 100 }]);
  const homes: HomeSpot[] = [{ slot: 0, cell: { col: 1, row: 2 } }];
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 0, roundsAway: 0 }];
  const result = runRound(grid, pets, homes, budget, seeded(5));
  assert.equal(result.ok, true);
  assert.deepEqual(result.wanderers, ['cat']);
  assertRoutesStayFree(grid, result.plan!);
});

test('when boxes cover every square, the round still runs and the pet waits where it is', function () {
  const grid = buildGrid(200, 100, [{ x: 0, y: 0, w: 200, h: 100 }]);
  const homes: HomeSpot[] = [{ slot: 0, cell: { col: 1, row: 2 } }, { slot: 1, cell: { col: 8, row: 2 } }];
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 0, roundsAway: 0 }];
  const result = runRound(grid, pets, homes, budget, seeded(5));
  assert.equal(result.ok, true);
  for (const cell of result.plan!.get('cat')!) assert.deepEqual(cell, { col: 1, row: 2 });
});

test('several pets in one box all come out, and their routes never collide', function () {
  // 12 x 8 squares, with a box in the middle covering a 6 x 4 block of squares.
  const grid = buildGrid(240, 160, [{ x: 60, y: 40, w: 120, h: 80 }]);
  const homes: HomeSpot[] = [
    { slot: 0, cell: { col: 0, row: 0 } },
    { slot: 1, cell: { col: 11, row: 0 } },
    { slot: 2, cell: { col: 0, row: 7 } },
    { slot: 3, cell: { col: 11, row: 7 } },
  ];
  const pets: RoundPet[] = [
    { id: 'a', ownSlot: 0, slot: 0, roundsAway: 2, at: { col: 4, row: 3 } },
    { id: 'b', ownSlot: 1, slot: 1, roundsAway: 2, at: { col: 5, row: 3 } },
    { id: 'c', ownSlot: 2, slot: 2, roundsAway: 2, at: { col: 6, row: 4 } },
  ];
  const result = runRound(grid, pets, homes, budget, seeded(9));
  assert.equal(result.ok, true);
  assertRoutesStayFree(grid, result.plan!);
  assert.equal(findFirstConflict(result.plan!), null);
  const firsts = new Set([...result.plan!.values()].map(function (route) { return cellKey(route[0]); }));
  assert.equal(firsts.size, 3, 'each pet starts on its own square');
});

// ---- Where the next round starts ----

test('a pet that wandered starts the next round where its walk ended, not back at its home', function () {
  const grid = buildGrid(100, 100, []);
  const homes: HomeSpot[] = [{ slot: 0, cell: { col: 0, row: 0 } }, { slot: 1, cell: { col: 4, row: 0 } }];
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 1, roundsAway: 1 }];
  const first = runRound(grid, pets, homes, budget, seeded(1));
  assert.deepEqual(first.wanderers, ['cat']);
  const walk = first.plan!.get('cat')!;
  const next = advancePets(pets, first.destinations, first.plan);
  assert.deepEqual(next[0].at, walk[walk.length - 1]);
  assert.equal(next[0].slot, 1, 'its home slot does not change');
  const second = runRound(grid, next, homes, budget, seeded(2));
  assert.deepEqual(second.plan!.get('cat')![0], walk[walk.length - 1]);
});

test('a pet that reached a home starts the next round at that home', function () {
  const grid = buildGrid(100, 100, []);
  const homes: HomeSpot[] = [{ slot: 0, cell: { col: 0, row: 0 } }, { slot: 1, cell: { col: 4, row: 0 } }];
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 0, roundsAway: 0, at: { col: 2, row: 3 } }];
  const result = runRound(grid, pets, homes, budget, seeded(1));
  assert.equal(result.destinations.get('cat'), 1);
  const next = advancePets(pets, result.destinations, result.plan);
  assert.equal(next[0].slot, 1);
  assert.equal(next[0].at, undefined);
});

test('a round stopped partway starts each pet from its square at that tick', function () {
  const plan: Plan = new Map([
    ['a', [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }]],
    ['b', [{ col: 5, row: 5 }]],
  ]);
  const pets: RoundPet[] = [
    { id: 'a', ownSlot: 0, slot: 1, roundsAway: 1 },
    { id: 'b', ownSlot: 1, slot: 1, roundsAway: 0 },
    { id: 'c', ownSlot: 2, slot: 2, roundsAway: 0 },
  ];
  assert.deepEqual(petsAtTick(pets, plan, 1)[0].at, { col: 1, row: 0 });
  assert.deepEqual(petsAtTick(pets, plan, 0)[0].at, { col: 0, row: 0 });
  assert.deepEqual(petsAtTick(pets, plan, 99)[0].at, { col: 2, row: 0 }, 'after the route ends, its last square');
  assert.deepEqual(petsAtTick(pets, plan, -3)[0].at, { col: 0, row: 0 });
  assert.deepEqual(petsAtTick(pets, plan, 1)[1].at, { col: 5, row: 5 });
  assert.equal(petsAtTick(pets, plan, 1)[2].at, undefined, 'no route, no change');
  assert.equal(pets[0].at, undefined, 'the list passed in is not changed');
});

// Many rounds in a row, with a new box dropped on the screen before each one, sometimes right
// on a pet. Every round must start each pet where the last round left it (or on the closest
// free square if a box covers that spot), stay off boxes, and never collide.
test('over many rounds with boxes appearing, pets never jump, never stand in a box, and never collide', function () {
  const rng = seeded(2024);
  const W = 300;
  const H = 200;   // 15 x 10 squares
  const homes: HomeSpot[] = [
    { slot: 0, cell: { col: 0, row: 0 } },
    { slot: 1, cell: { col: 14, row: 0 } },
    { slot: 2, cell: { col: 0, row: 9 } },
    { slot: 3, cell: { col: 14, row: 9 } },
  ];
  let pets: RoundPet[] = [
    { id: 'a', ownSlot: 0, slot: 0, roundsAway: 0 },
    { id: 'b', ownSlot: 1, slot: 1, roundsAway: 0 },
    { id: 'c', ownSlot: 2, slot: 2, roundsAway: 0 },
  ];
  let where = new Map<string, Cell>(homes.slice(0, 3).map(function (h, i) { return [pets[i].id, h.cell]; }));
  let poofs = 0;
  let ran = 0;
  for (let round = 0; round < 40; round++) {
    // One box per round, somewhere new. Every third round it lands on a pet.
    let box: Box;
    if (round % 3 === 0) {
      const target = where.get(pets[round % pets.length].id)!;
      box = { x: Math.max(0, target.col * 20 - 20), y: Math.max(0, target.row * 20 - 20), w: 60, h: 60 };
    } else {
      box = { x: Math.floor(rng() * 240), y: Math.floor(rng() * 150), w: 30 + Math.floor(rng() * 50), h: 30 + Math.floor(rng() * 40) };
    }
    const grid = buildGrid(W, H, [box]);
    const result = runRound(grid, pets, homes, budget, rng);
    if (!result.ok) continue;
    ran++;
    const plan = result.plan!;
    assertRoutesStayFree(grid, plan);
    assert.equal(findFirstConflict(plan), null, 'round ' + round);
    for (const pet of pets) {
      const route = plan.get(pet.id)!;
      const before = where.get(pet.id)!;
      if (isBlocked(grid, before)) {
        poofs++;
        // Out of the box, onto the closest free square or very near it (another pet may have it).
        const closest = nearestOpenCell(grid, before, new Set())!;
        assert.ok(steps(route[0], before) <= steps(closest, before) + 2, 'round ' + round + ': ' + pet.id + ' went far');
      } else {
        assert.deepEqual(route[0], before, 'round ' + round + ': ' + pet.id + ' jumped');
      }
    }
    // Stop the round partway now and then, as a box change does.
    const stopAt = round % 4 === 1 ? Math.floor(result.endTick / 2) : result.endTick;
    pets = stopAt === result.endTick
      ? advancePets(pets, result.destinations, plan)
      : petsAtTick(advancePets(pets, result.destinations, plan), plan, stopAt);
    where = new Map(pets.map(function (pet) {
      const route = plan.get(pet.id)!;
      return [pet.id, route[Math.min(stopAt, route.length - 1)]];
    }));
  }
  assert.ok(ran >= 35, 'only ' + ran + ' of 40 rounds found a plan');
  assert.ok(poofs >= 5, 'boxes landed on pets only ' + poofs + ' times');
});
