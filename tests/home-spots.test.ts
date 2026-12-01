// Tests for where homes sit on the screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeSpotFor, toFractions, HOME_SLOTS } from '../src/shared/home-spots.js';

test('a saved home is drawn where it was saved', function () {
  const saved = [{ slot: 2, x: 0.25, y: 0.75 }];
  assert.deepEqual(homeSpotFor(2, saved), { x: 0.25, y: 0.75 });
});

test('an unsaved home is drawn at its default spot', function () {
  assert.deepEqual(homeSpotFor(1, []), { x: 0.5, y: 0.2 });
});

test('there are six home slots', function () {
  assert.equal(HOME_SLOTS, 6);
});

test('a pixel point becomes a fraction of the screen', function () {
  assert.deepEqual(toFractions(100, 50, 400, 200), { x: 0.25, y: 0.25 });
});

test('a point off the screen is pulled back onto it', function () {
  assert.deepEqual(toFractions(500, -10, 400, 200), { x: 1, y: 0 });
});
