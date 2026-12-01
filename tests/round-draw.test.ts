// Tests for how a round's routes map onto the screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellAtTick, pixelFor, tickAt } from '../src/shared/round.js';

test('a round moves on one tick every tickMs', function () {
  assert.equal(tickAt(1000, 1000, 250), 0);
  assert.equal(tickAt(1000, 1249, 250), 0);
  assert.equal(tickAt(1000, 1250, 250), 1);
  assert.equal(tickAt(1000, 1500, 250), 2);
  // A time before the round started counts as tick 0.
  assert.equal(tickAt(1000, 900, 250), 0);
});

test('a pet stays on its last square after its route ends', function () {
  const cells = [{ col: 1, row: 2 }, { col: 2, row: 2 }];
  assert.deepEqual(cellAtTick(cells, 0), { col: 1, row: 2 });
  assert.deepEqual(cellAtTick(cells, 1), { col: 2, row: 2 });
  assert.deepEqual(cellAtTick(cells, 5), { col: 2, row: 2 });
});

test('a sprite is centered on its square', function () {
  // The square at column 1, row 2 spans x 20 to 40 and y 40 to 60.
  // A 64-pixel sprite centered there starts 22 pixels before the square.
  assert.deepEqual(pixelFor({ col: 1, row: 2 }, 64), { x: -2, y: 18 });
  // A 20-pixel sprite fills the square exactly.
  assert.deepEqual(pixelFor({ col: 1, row: 2 }, 20), { x: 20, y: 40 });
});
