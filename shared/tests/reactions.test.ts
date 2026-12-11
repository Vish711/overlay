import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraKindFor, reactionFor } from '../reactions.js';

const SHAPES = ['cat', 'dog', 'ghost', 'fire', 'star', 'heart', 'unknown', ''];

test('a line does not move any hippo, and a new shape does not either', function () {
  for (let i = 0; i < SHAPES.length; i++) {
    const shape = SHAPES[i];
    const reaction = reactionFor(shape, 400, 'hello', { index: i % 10, effect: true });
    assert.equal(reaction.dx, 0, shape);
    assert.equal(reaction.lift, 0, shape);
    assert.equal(reaction.flip, false, shape);
    assert.equal(reaction.fast, false, shape);
    assert.equal(reaction.extra, null, shape);
    assert.equal(reaction.sx, 1, shape);
    assert.equal(reaction.sy, 1, shape);
    assert.equal(reaction.tilt, 0, shape);
    assert.equal(reaction.effects.length, 0, shape);
    assert.equal(extraKindFor(shape), null, shape);
  }
  assert.deepEqual(reactionFor('dog', 500, ''), reactionFor('dog', 500));
});
