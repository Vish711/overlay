// Tests for keeping wandering pets out of boxes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rectHitsBox } from '../src/shared/obstacles.js';

const box = { x: 20, y: 0, w: 20, h: 20 };

test('a rectangle that only touches a box edge is not hitting it', function () {
  assert.equal(rectHitsBox(0, 0, 20, 20, [box]), false);
});

test('a rectangle that overlaps a box by one pixel is hitting it', function () {
  assert.equal(rectHitsBox(1, 0, 20, 20, [box]), true);
});

test('no boxes means nothing is hit', function () {
  assert.equal(rectHitsBox(0, 0, 20, 20, []), false);
});
