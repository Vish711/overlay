// Tests for wandering: a pet walks free squares and keeps away from other pets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, isBlocked } from '../src/backend/planner/grid.js';
import { wanderRoute } from '../src/backend/planner/wander.js';
import type { Plan } from '../src/backend/planner/types.js';

// A repeatable random number generator, so a failing test fails the same way every run.
function seeded(seed: number): () => number {
  let s = seed;
  return function () {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

test('a wandering pet stays on free squares and moves at most one square a tick', function () {
  // A box covers column 2, rows 0 to 3, so the pet must go around it through row 4.
  const grid = buildGrid(100, 100, [{ x: 40, y: 0, w: 20, h: 80 }]);
  const route = wanderRoute(grid, { col: 1, row: 2 }, new Map(), 40, seeded(7));
  assert.equal(route.length, 41);
  for (let tick = 0; tick < route.length; tick++) {
    assert.equal(isBlocked(grid, route[tick]), false);
    if (tick === 0) continue;
    const step = Math.abs(route[tick].col - route[tick - 1].col) + Math.abs(route[tick].row - route[tick - 1].row);
    assert.ok(step <= 1, 'the pet moved more than one square at tick ' + tick);
  }
});

test('a wandering pet never steps onto a square another pet is on', function () {
  // Another pet stands still on column 1, row 1, right next to this pet.
  const grid = buildGrid(100, 100, []);
  const others: Plan = new Map([['owl', [{ col: 1, row: 1 }]]]);
  const route = wanderRoute(grid, { col: 0, row: 1 }, others, 30, seeded(3));
  for (let tick = 0; tick < route.length; tick++) {
    assert.ok(!(route[tick].col === 1 && route[tick].row === 1), 'stepped onto the other pet at tick ' + tick);
  }
});
