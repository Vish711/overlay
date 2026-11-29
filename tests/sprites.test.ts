import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArt, PETS, frameCount, pixelsOf } from '../src/shared/sprites.js';

test('every pet frame is a 16 by 16 picture', function () {
  assert.deepEqual(checkArt(), []);
  assert.equal(PETS.length, 6);
  for (let i = 0; i < PETS.length; i++) {
    assert.ok(frameCount(PETS[i].shape) >= 2);
  }
});

test('pixelsOf returns a 16x16 grid with at least one non-empty pixel', function () {
  const grid = pixelsOf('cat', 0);
  assert.equal(grid.length, 16);
  for (let y = 0; y < 16; y++) {
    assert.equal(grid[y].length, 16);
  }
  let foundNonEmpty = false;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (grid[y][x] !== '') {
        foundNonEmpty = true;
        break;
      }
    }
    if (foundNonEmpty) break;
  }
  assert.ok(foundNonEmpty, 'pixelsOf(cat, 0) must have at least one non-empty pixel');
});
