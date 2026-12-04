// Tests for findPath: the single-pet search that the planner runs for each pet.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrid } from '../src/backend/planner/grid.js';
import { findPath } from '../src/backend/planner/astar.js';
import type { Cell, Constraint } from '../src/backend/planner/types.js';

const c = (col: number, row: number): Cell => ({ col: col, row: row });

test('a straight route with no constraints is the shortest one', function () {
  const grid = buildGrid(100, 100, []);
  const route = findPath(grid, 'cat', c(0, 0), c(4, 0), [], 20);
  assert.ok(route);
  assert.deepEqual(route, [c(0, 0), c(1, 0), c(2, 0), c(3, 0), c(4, 0)]);
});

test('a pet waits when a constraint blocks the next cell', function () {
  // A one-square-high corridor, so there is no way around the blocked cell.
  const grid = buildGrid(60, 20, []);
  const blocked: Constraint[] = [{ kind: 'vertex', petId: 'cat', cell: c(1, 0), tick: 1 }];
  const route = findPath(grid, 'cat', c(0, 0), c(2, 0), blocked, 20);
  assert.ok(route);
  assert.deepEqual(route[1], c(0, 0));   // waited one tick at the start
  assert.deepEqual(route.at(-1), c(2, 0));
});

test('a goal that a later constraint blocks is not accepted', function () {
  // Five squares in a row. The pet can't be on the goal at tick 3,
  // so arriving at tick 2 isn't enough: it has to leave and come back.
  const grid = buildGrid(100, 20, []);
  const later: Constraint[] = [{ kind: 'vertex', petId: 'cat', cell: c(2, 0), tick: 3 }];
  const route = findPath(grid, 'cat', c(0, 0), c(2, 0), later, 6);
  assert.ok(route);
  assert.deepEqual(route.at(-1), c(2, 0));
  assert.notDeepEqual(route[3], c(2, 0));
});

test('no route inside the time limit gives null', function () {
  const grid = buildGrid(100, 20, []);
  assert.equal(findPath(grid, 'cat', c(0, 0), c(4, 0), [], 2), null);
});

test('constraints for another pet are ignored', function () {
  const grid = buildGrid(100, 20, []);
  const other: Constraint[] = [{ kind: 'vertex', petId: 'dog', cell: c(1, 0), tick: 1 }];
  const route = findPath(grid, 'cat', c(0, 0), c(4, 0), other, 20);
  assert.ok(route);
  assert.equal(route.length, 5);
});
