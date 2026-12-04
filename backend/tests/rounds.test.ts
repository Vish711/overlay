// Tests for rounds: picking destinations and running one round, using mock homes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, isBlocked } from '../src/backend/planner/grid.js';
import { advancePets, runRound, type HomeSpot, type RoundPet } from '../src/backend/planner/rounds.js';
import { findFirstConflict } from '../src/backend/planner/conflicts.js';

// Mock homes on a 5 x 5 grid: slot 0 top-left, slot 1 top-right, slot 2 bottom-middle.
const grid = buildGrid(100, 100, []);
const homes: HomeSpot[] = [
  { slot: 0, cell: { col: 0, row: 0 } },
  { slot: 1, cell: { col: 4, row: 0 } },
  { slot: 2, cell: { col: 2, row: 4 } },
];

// A repeatable random number generator, so a failing test fails the same way every run.
function seeded(seed: number): () => number {
  let s = seed;
  return function () {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// Three pets, each starting at its own home.
function threePets(): RoundPet[] {
  return [
    { id: 'cat', ownSlot: 0, slot: 0, roundsAway: 0 },
    { id: 'dog', ownSlot: 1, slot: 1, roundsAway: 0 },
    { id: 'owl', ownSlot: 2, slot: 2, roundsAway: 0 },
  ];
}

const budget = { maxNodes: 500, maxTick: 60 };

test('each pet picks a different home, and never the one it is at', function () {
  const pets = threePets();
  const result = runRound(grid, pets, homes, budget, seeded(7));
  assert.equal(result.ok, true);
  assert.equal(new Set(result.destinations.values()).size, 3);
  for (const pet of pets) {
    assert.notEqual(result.destinations.get(pet.id), pet.slot);
  }
});

test('routes end at each destination and never collide', function () {
  const result = runRound(grid, threePets(), homes, budget, seeded(3));
  const plan = result.plan!;
  for (const [petId, slot] of result.destinations) {
    const home = homes.find(function (h) { return h.slot === slot; })!;
    const route = plan.get(petId)!;
    assert.deepEqual(route[route.length - 1], home.cell);
  }
  assert.equal(findFirstConflict(plan), null);
});

test('a pet with no home it can go to wanders until the round ends', function () {
  // Two homes only: the pet's own (slot 0) and the one it is at now (slot 1).
  // It was away for one round, so it can't go back to slot 0 yet. Nothing is left, so it wanders.
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 1, roundsAway: 1 }];
  const result = runRound(grid, pets, homes.slice(0, 2), budget, seeded(1));
  assert.equal(result.ok, true);
  assert.deepEqual(result.wanderers, ['cat']);
  assert.equal(result.destinations.has('cat'), false);
  // The round lasts the full budget, and the pet walks only free squares from its home.
  assert.equal(result.endTick, budget.maxTick);
  const route = result.plan!.get('cat')!;
  assert.equal(route.length, budget.maxTick + 1);
  assert.deepEqual(route[0], { col: 4, row: 0 });
  for (const cell of route) assert.equal(isBlocked(grid, cell), false);
});

test('a pet can go back to its own home after two rounds away', function () {
  const pets: RoundPet[] = [{ id: 'cat', ownSlot: 0, slot: 1, roundsAway: 2 }];
  const result = runRound(grid, pets, homes.slice(0, 2), budget, seeded(1));
  assert.equal(result.ok, true);
  assert.equal(result.destinations.get('cat'), 0);
});

test('pets keep moving over several rounds without collisions', function () {
  const rng = seeded(42);
  let pets = threePets();
  for (let round = 0; round < 5; round++) {
    const result = runRound(grid, pets, homes, budget, rng);
    assert.equal(result.ok, true, 'round ' + round + ' found no plan');
    assert.equal(findFirstConflict(result.plan!), null);
    pets = advancePets(pets, result.destinations);
    for (const pet of pets) {
      assert.equal(pet.slot, result.destinations.get(pet.id));
    }
  }
});

test('the round ends when the last pet arrives', function () {
  const result = runRound(grid, threePets(), homes, budget, seeded(11));
  const plan = result.plan!;
  let latestArrival = 0;
  for (const route of plan.values()) {
    latestArrival = Math.max(latestArrival, route.length - 1);
  }
  assert.equal(result.endTick, latestArrival);
});
