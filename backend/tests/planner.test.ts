// Tests for the pet planner. Each test is marked todo until its piece is written.
// Run them with npm test. Remove a todo mark once its function works.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid, isBlocked } from '../src/backend/planner/grid.js';
import { planAll } from '../src/backend/planner/cbs.js';
import { findFirstConflict } from '../src/backend/planner/conflicts.js';
import type { Plan } from '../src/backend/planner/types.js';

describe('pet planner', function () {
  test('one pet walks straight to its goal on an empty grid', function () {
    const grid = buildGrid(200, 100, []);
    const plan = planAll(grid, [{ id: 'cat', start: { col: 0, row: 0 }, goal: { col: 5, row: 0 } }], { maxNodes: 100, maxTick: 100 });
    assert.ok(plan);
    assert.deepEqual(plan.get('cat')!.at(-1), { col: 5, row: 0 });
  });

  test('a pet never steps into a box', function () {
    // A box covers column 5, rows 0 to 2. The pet has to go around it.
    const grid = buildGrid(200, 100, [{ x: 100, y: 0, w: 20, h: 60 }]);
    const plan = planAll(grid, [{ id: 'dog', start: { col: 0, row: 0 }, goal: { col: 9, row: 0 } }], { maxNodes: 100, maxTick: 100 });
    assert.ok(plan);
    for (const cell of plan.get('dog')!) {
      assert.equal(isBlocked(grid, cell), false);
    }
  });

  test('two pets crossing paths get a plan with no collisions', function () {
    const grid = buildGrid(200, 200, []);
    const pets = [
      { id: 'cat', start: { col: 0, row: 5 }, goal: { col: 9, row: 5 } },
      { id: 'dog', start: { col: 5, row: 0 }, goal: { col: 5, row: 9 } }
    ];
    const plan = planAll(grid, pets, { maxNodes: 1000, maxTick: 100 });
    assert.ok(plan);
    assert.equal(findFirstConflict(plan), null);
  });

  test('two pets trading ends of a hallway get a plan with no swap', function () {
    // A two-wide hallway, so the pets can step aside to pass.
    const grid = buildGrid(200, 60, []);
    const pets = [
      { id: 'cat', start: { col: 0, row: 0 }, goal: { col: 9, row: 0 } },
      { id: 'dog', start: { col: 9, row: 0 }, goal: { col: 0, row: 0 } }
    ];
    const plan = planAll(grid, pets, { maxNodes: 1000, maxTick: 100 });
    assert.ok(plan);
    assert.equal(findFirstConflict(plan), null);
  });

  test('a pet with a goal inside a box gets no plan', function () {
    const grid = buildGrid(200, 100, [{ x: 100, y: 0, w: 20, h: 20 }]);
    const plan = planAll(grid, [{ id: 'ghost', start: { col: 0, row: 0 }, goal: { col: 5, row: 0 } }], { maxNodes: 100, maxTick: 100 });
    assert.equal(plan, null);
  });

  test('two pets in the same cell at the same tick is a vertex conflict', function () {
    const plan: Plan = new Map([
      ['cat', [{ col: 1, row: 1 }, { col: 2, row: 1 }]],
      ['dog', [{ col: 3, row: 1 }, { col: 2, row: 1 }]]
    ]);
    const conflict = findFirstConflict(plan);
    assert.ok(conflict);
    assert.equal(conflict.kind, 'vertex');
    assert.equal(conflict.tick, 1);
  });
});
