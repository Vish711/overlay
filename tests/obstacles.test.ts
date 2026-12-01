import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxFromCorners, isInside, findBoxAt, partAt, withoutBox, moveBox, resizeBox, MIN_SIZE } from '../src/shared/obstacles.js';
import type { Box } from '../src/shared/obstacles.js';

// Dragging down-right and up-left should make the same box.
test('a box is the same whichever way you drag it', function () {
  const down = boxFromCorners(10, 10, 110, 60);
  const up = boxFromCorners(110, 60, 10, 10);
  assert.deepEqual(down, { x: 10, y: 10, w: 100, h: 50 });
  assert.deepEqual(up, down);
});

// A tiny drag (like an accidental click) should not make a box.
test('a box that is too small is not made', function () {
  assert.equal(boxFromCorners(10, 10, 10 + MIN_SIZE - 1, 80), null);
  assert.equal(boxFromCorners(10, 10, 80, 10 + MIN_SIZE - 1), null);
});

// The edge of a box still counts as inside.
test('points on the edge of a box count as inside', function () {
  const box: Box = { x: 10, y: 10, w: 50, h: 40 };
  assert.equal(isInside(box, 10, 10), true);
  assert.equal(isInside(box, 60, 50), true);
  assert.equal(isInside(box, 61, 30), false);
});

// When two boxes overlap, the one drawn last (on top) gets the click.
test('clicking where two boxes overlap picks the top one', function () {
  const boxes: Box[] = [
    { x: 0, y: 0, w: 100, h: 100 },
    { x: 50, y: 50, w: 100, h: 100 }
  ];
  assert.equal(findBoxAt(boxes, 60, 60), 1);
  assert.equal(findBoxAt(boxes, 10, 10), 0);
  assert.equal(findBoxAt(boxes, 500, 500), -1);
});

// The middle of a box moves it. The corners resize it. The × deletes it.
test('the mouse point picks the right part of a box', function () {
  const box: Box = { x: 100, y: 100, w: 200, h: 150 };
  assert.equal(partAt(box, 200, 180), 'move');
  assert.equal(partAt(box, 102, 102), 'nw');
  assert.equal(partAt(box, 298, 102), 'ne');
  assert.equal(partAt(box, 102, 248), 'sw');
  assert.equal(partAt(box, 298, 248), 'se');
  assert.equal(partAt(box, 200, 110), 'delete');
});

// Deleting makes a new list; the old list is not changed.
test('deleting a box does not change the original list', function () {
  const boxes: Box[] = [
    { x: 0, y: 0, w: 30, h: 30 },
    { x: 40, y: 40, w: 30, h: 30 }
  ];
  const after = withoutBox(boxes, 0);
  assert.equal(after.length, 1);
  assert.equal(boxes.length, 2);
  assert.deepEqual(after[0], boxes[1]);
});

// A box dragged past the stage edge stops at the edge.
test('a moved box stays on the stage', function () {
  const box: Box = { x: 100, y: 100, w: 50, h: 50 };
  assert.deepEqual(moveBox(box, 500, 500, 300, 300), { x: 250, y: 250, w: 50, h: 50 });
  assert.deepEqual(moveBox(box, -500, -500, 300, 300), { x: 0, y: 0, w: 50, h: 50 });
});

// Dragging a corner moves only that corner; the opposite corner stays put.
test('dragging a corner resizes the box from that corner', function () {
  const box: Box = { x: 100, y: 100, w: 100, h: 100 };
  assert.deepEqual(resizeBox(box, 'se', 50, 20, 800, 600), { x: 100, y: 100, w: 150, h: 120 });
  assert.deepEqual(resizeBox(box, 'nw', -30, -10, 800, 600), { x: 70, y: 90, w: 130, h: 110 });
});

// A corner cannot be dragged past the minimum size or off the stage.
test('resizing stops at the minimum size and the stage edge', function () {
  const box: Box = { x: 100, y: 100, w: 100, h: 100 };
  const tiny = resizeBox(box, 'se', -500, -500, 800, 600);
  assert.equal(tiny.w, MIN_SIZE);
  assert.equal(tiny.h, MIN_SIZE);
  const huge = resizeBox(box, 'se', 5000, 5000, 800, 600);
  assert.equal(huge.x + huge.w, 800);
  assert.equal(huge.y + huge.h, 600);
});
