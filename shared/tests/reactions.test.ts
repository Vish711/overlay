import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXTRA_MS, extraKindFor, REACT_MS, reactionFor } from '../reactions.js';

const HIPPOS = ['cat', 'dog', 'ghost', 'fire', 'star', 'heart'];

// Ages across the whole reaction, every 10 ms.
function ages(): number[] {
  const list: number[] = [];
  for (let age = 0; age <= REACT_MS + 200; age += 10) list.push(age);
  return list;
}

test('every hippo stays close to its spot, with ordinary numbers', function () {
  for (const shape of HIPPOS.concat(['unknown'])) {
    for (const age of ages()) {
      const r = reactionFor(shape, age);
      assert.ok(Number.isFinite(r.dx) && Number.isFinite(r.lift), shape + ' at ' + age);
      assert.ok(Math.abs(r.dx) <= 30, shape + ' dx ' + r.dx + ' at ' + age);
      assert.ok(r.lift >= 0 && r.lift <= 30, shape + ' lift ' + r.lift + ' at ' + age);
    }
  }
});

test('every reaction starts and ends at the hippo\'s real spot', function () {
  for (const shape of HIPPOS) {
    const start = reactionFor(shape, 0);
    assert.ok(Math.abs(start.dx) < 0.01 && Math.abs(start.lift) < 0.01, shape + ' at the start');
    assert.equal(start.flip, false, shape + ' at the start');
    const end = reactionFor(shape, REACT_MS);
    assert.equal(end.dx, 0, shape + ' at the end');
    assert.equal(end.lift, 0, shape + ' at the end');
    assert.equal(end.flip, false, shape + ' at the end');
    // Just before the end, the movement has nearly faded away.
    const late = reactionFor(shape, REACT_MS - 1);
    assert.ok(Math.abs(late.dx) < 1 && late.lift < 1, shape + ' just before the end');
  }
});

test('a time before the line arrived counts as the start', function () {
  assert.deepEqual(reactionFor('dog', -500), reactionFor('dog', 0));
});

test('each hippo moves in its own way', function () {
  function seen(shape: string, check: (r: ReturnType<typeof reactionFor>) => boolean): boolean {
    return ages().some(function (age) { return check(reactionFor(shape, age)); });
  }
  // Only Zoomy turns around.
  assert.equal(seen('dog', function (r) { return r.flip; }), true);
  for (const shape of ['cat', 'ghost', 'fire', 'star', 'heart']) {
    assert.equal(seen(shape, function (r) { return r.flip; }), false, shape + ' flipped');
  }
  // Wiggles shakes without leaving the ground.
  assert.equal(seen('fire', function (r) { return r.lift > 0; }), false);
  assert.equal(seen('fire', function (r) { return Math.abs(r.dx) > 4; }), true);
  // Floaty rises higher than Snoozy's lazy bob.
  const high = function (shape: string): number {
    return Math.max.apply(null, ages().map(function (age) { return reactionFor(shape, age).lift; }));
  };
  assert.ok(high('ghost') > high('cat'));
  // Dreamy goes round: left of its spot and right of it.
  assert.equal(seen('star', function (r) { return r.dx > 5; }), true);
  assert.equal(seen('star', function (r) { return r.dx < -5; }), true);
});

test('only Snoozy and Huggy show a little extra, and it fades away', function () {
  for (const shape of ['dog', 'ghost', 'fire', 'star', 'unknown']) {
    assert.equal(reactionFor(shape, 100).extra, null, shape);
  }
  const z = reactionFor('cat', 100).extra;
  const heart = reactionFor('heart', 100).extra;
  assert.equal(z && z.kind, 'z');
  assert.equal(heart && heart.kind, 'heart');

  // It outlasts the movement a little, rising and fading, then it is gone.
  const later = reactionFor('heart', REACT_MS + 300).extra;
  assert.ok(later && heart && later.rise > heart.rise && later.alpha < heart.alpha);
  assert.equal(reactionFor('cat', EXTRA_MS).extra, null);
  assert.equal(reactionFor('heart', EXTRA_MS + 1000).extra, null);
});

test('a shape the hippos don\'t use keeps the old excited hop', function () {
  const r = reactionFor('unknown', 75);
  assert.equal(r.fast, true);
  assert.ok(r.lift > 20);
});

test('the chat box shows the same extra as the hippo', function () {
  assert.equal(extraKindFor('cat'), 'z');
  assert.equal(extraKindFor('heart'), 'heart');
  for (const shape of ['dog', 'ghost', 'fire', 'star', 'unknown']) {
    assert.equal(extraKindFor(shape), null, shape);
    assert.equal(reactionFor(shape, 100).extra, null, shape);
  }
  const z = reactionFor('cat', 100).extra;
  const heart = reactionFor('heart', 100).extra;
  assert.equal(z && z.kind, extraKindFor('cat'));
  assert.equal(heart && heart.kind, extraKindFor('heart'));
});
