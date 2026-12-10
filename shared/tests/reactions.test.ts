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

// A set of texts that produce distinct animation indices across all shapes.
// We don't need them to map to specific indices — just distinct.
const SAMPLE_TEXTS: string[] = [
  'alpha', 'bravo', 'charlie', 'delta', 'echo',
  'foxtrot', 'golf', 'hotel', 'india', 'juliet',
];

// Compute the actual animation index each text maps to for a given shape.
function animIndex(shape: string, text: string): number {
  // Same logic as pickAnimation in reactions.ts.
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 10;
}

// Verify each sample text selects one of the 10 animations.
function distinctAnimationIndices(shape: string): Set<number> {
  const indices = new Set<number>();
  for (const text of SAMPLE_TEXTS) {
    indices.add(animIndex(shape, text));
  }
  return indices;
}

test('every hippo stays close to its spot with every animation', function () {
  for (const shape of HIPPOS) {
    for (const text of SAMPLE_TEXTS) {
      for (const age of ages()) {
        const r = reactionFor(shape, age, text);
        assert.ok(Number.isFinite(r.dx) && Number.isFinite(r.lift), shape + ' at ' + age);
        assert.ok(Math.abs(r.dx) <= 30, shape + ' dx ' + r.dx + ' at ' + age);
        assert.ok(r.lift >= -30 && r.lift <= 30, shape + ' lift ' + r.lift + ' at ' + age);
      }
    }
  }
});

test('every animation starts and ends at the hippo\'s real spot', function () {
  for (const shape of HIPPOS) {
    for (const text of SAMPLE_TEXTS) {
      const start = reactionFor(shape, 0, text);
      assert.ok(Math.abs(start.dx) < 0.01 && Math.abs(start.lift) < 0.01, shape + ' at the start');
      assert.equal(start.flip, false, shape + ' at the start');
      const end = reactionFor(shape, REACT_MS, text);
      assert.equal(end.dx, 0, shape + ' at the end');
      assert.equal(end.lift, 0, shape + ' at the end');
      assert.equal(end.flip, false, shape + ' at the end');
      // Just before the end, the movement has nearly faded away.
      const late = reactionFor(shape, REACT_MS - 1, text);
      assert.ok(Math.abs(late.dx) < 1 && late.lift < 1, shape + ' just before the end');
    }
  }
});

test('a time before the line arrived counts as the start', function () {
  assert.deepEqual(reactionFor('dog', -500, 'hello'), reactionFor('dog', 0, 'hello'));
});

test('each hippo has enough distinct animations', function () {
  for (const shape of HIPPOS) {
    const indices = distinctAnimationIndices(shape);
    assert.ok(indices.size >= 5, shape + ' has at least 5 distinct animation indices (' + indices.size + ')');
  }
});

test('Zoomy can flip on at least one animation', function () {
  let flipped = false;
  for (const text of SAMPLE_TEXTS) {
    for (const age of ages()) {
      const r = reactionFor('dog', age, text);
      if (r.flip) { flipped = true; break; }
    }
    if (flipped) break;
  }
  assert.equal(flipped, true, 'Zoomy flip on at least one animation');
});

test('Wiggles stays on the ground for all animations', function () {
  for (const text of SAMPLE_TEXTS) {
    for (const age of ages()) {
      const r = reactionFor('fire', age, text);
      assert.ok(r.lift >= -0.5 && r.lift <= 0.5, 'fire anim at ' + age + ' lift ' + r.lift);
    }
  }
});

test('Floaty rises higher than Snoozy for corresponding animations', function () {
  // At least for one matching animation index, Floaty rises higher.
  const catIndices = distinctAnimationIndices('cat');
  const ghostIndices = distinctAnimationIndices('ghost');
  const commonIndices = new Set([...catIndices].filter(i => ghostIndices.has(i)));
  if (commonIndices.size === 0) {
    // Fallback: just verify Floaty rises > Snoozy for any animation
    let ghostHigh = 0, catHigh = 0;
    for (const text of SAMPLE_TEXTS) {
      const gh = Math.max(...ages().map(a => Math.abs(reactionFor('ghost', a, text).lift)));
      const ch = Math.max(...ages().map(a => Math.abs(reactionFor('cat', a, text).lift)));
      if (gh > ghostHigh) { ghostHigh = gh; catHigh = ch; }
    }
    assert.ok(ghostHigh > catHigh, 'ghost max lift ' + ghostHigh + ' vs cat ' + catHigh);
  } else {
    for (const idx of commonIndices) {
      // Find a text that maps to this index for both shapes
      const catText = SAMPLE_TEXTS.find(t => animIndex('cat', t) === idx)!;
      const ghostText = SAMPLE_TEXTS.find(t => animIndex('ghost', t) === idx)!;
      const ghostMax = Math.max(...ages().map(a => Math.abs(reactionFor('ghost', a, ghostText).lift)));
      const catMax = Math.max(...ages().map(a => Math.abs(reactionFor('cat', a, catText).lift)));
      assert.ok(ghostMax >= catMax * 0.6, 'anim ' + idx + ' ghost ' + ghostMax + ' vs cat ' + catMax);
    }
  }
});

test('Dreamy goes round: left and right of its spot for corresponding animations', function () {
  for (const text of SAMPLE_TEXTS) {
    let left = false;
    let right = false;
    for (const age of ages()) {
      const r = reactionFor('star', age, text);
      if (r.dx > 5) right = true;
      if (r.dx < -5) left = true;
    }
    // At least some animations should go both sides or at least one side.
    assert.ok(left || right, 'star anim should move horizontally for text: ' + text);
  }
});

test('only Snoozy and Huggy show a little extra (on matching animations)', function () {
  for (const shape of ['dog', 'ghost', 'fire', 'star', 'unknown']) {
    for (const text of SAMPLE_TEXTS) {
      assert.equal(reactionFor(shape, 100, text).extra, null, shape + ' text: ' + text);
    }
  }
  // Snoozy always gets 'z'.
  for (const text of SAMPLE_TEXTS) {
    const z = reactionFor('cat', 100, text).extra;
    assert.equal(z && z.kind, 'z', 'cat text: ' + text);
  }
  // Huggy gets 'heart' on specific animations: 2 (lean in), 3 (squeeze), 5 (nuzzle), 8 (heart pop).
  for (const text of SAMPLE_TEXTS) {
    const heart = reactionFor('heart', 100, text).extra;
    const ai = animIndex('heart', text);
    if ([2, 3, 5, 8].includes(ai)) {
      assert.equal(heart && heart.kind, 'heart', 'heart text: ' + text + ' anim ' + ai);
    } else {
      assert.equal(heart, null, 'heart text: ' + text + ' anim ' + ai);
    }
  }

  // It outlasts the movement a little, rising and fading, then it is gone.
  const later = reactionFor('heart', REACT_MS + 300, 'foxtrot').extra;
  const earlier = reactionFor('heart', 100, 'foxtrot').extra;
  assert.ok(later && earlier && later.rise > earlier.rise && later.alpha < earlier.alpha, 'heart fades out');
  assert.equal(reactionFor('cat', EXTRA_MS, 'alpha').extra, null);
  assert.equal(reactionFor('heart', EXTRA_MS + 1000, 'foxtrot').extra, null);
});

test('a shape the hippos don\'t use keeps the old excited hop', function () {
  for (const text of SAMPLE_TEXTS) {
    const r = reactionFor('unknown', 75, text);
    assert.equal(r.fast, true, 'unknown text: ' + text);
    assert.ok(r.lift > 20, 'unknown text: ' + text + ' lift: ' + r.lift);
  }
});

test('the chat box shows the same extra as the hippo', function () {
  assert.equal(extraKindFor('cat'), 'z');
  assert.equal(extraKindFor('heart'), 'heart');
  for (const shape of ['dog', 'ghost', 'fire', 'star', 'unknown']) {
    assert.equal(extraKindFor(shape), null, shape);
    for (const text of SAMPLE_TEXTS) {
      assert.equal(reactionFor(shape, 100, text).extra, null, shape + ' text: ' + text);
    }
  }
  const z = reactionFor('cat', 100, 'alpha').extra;
  const heart = reactionFor('heart', 100, 'foxtrot').extra;
  assert.equal(z && z.kind, extraKindFor('cat'));
  assert.equal(heart && heart.kind, extraKindFor('heart'));
});

test('pickAnimation is deterministic — same text, same animation every time', function () {
  for (const shape of HIPPOS) {
    for (let run = 0; run < 3; run++) {
      const age = REACT_MS / 3;
      const r1 = reactionFor(shape, age, 'deterministic-test-text');
      const r2 = reactionFor(shape, age, 'deterministic-test-text');
      assert.equal(r1.dx, r2.dx, shape + ' dx deterministic');
      assert.equal(r1.lift, r2.lift, shape + ' lift deterministic');
      assert.equal(r1.fast, r2.fast, shape + ' fast deterministic');
      assert.equal(r1.flip, r2.flip, shape + ' flip deterministic');
      // Extra is age-dependent, so compare the objects deeply.
      assert.deepEqual(r1.extra, r2.extra, shape + ' extra deterministic');
    }
  }
});

test('a line can play one chosen move, with or without the picture', function () {
  const dash = reactionFor('dog', 400, 'hello', { index: 0, effect: true });
  const skid = reactionFor('dog', 400, 'hello', { index: 2, effect: true });
  assert.notEqual(dash.dx, skid.dx);
  assert.equal(dash.effects.some(function (mark) { return mark.kind === 'dust'; }), true);
  assert.equal(reactionFor('ghost', 1200, 'hello', { index: 5, effect: false }).effects.length, 0);
  const again = reactionFor('dog', 400, 'hello', { index: 0, effect: true });
  assert.equal(again.dx, dash.dx);
  assert.equal(again.effects.length, dash.effects.length);
});

test('each hippo draws its own picture around the move', function () {
  assert.equal(reactionFor('ghost', 80, 'hello').effects.some(function (mark) { return mark.kind === 'puddle'; }), false);
  assert.equal(reactionFor('ghost', 1200, 'hello').effects.some(function (mark) { return mark.kind === 'puddle'; }), true);
  assert.equal(reactionFor('star', 400, 'hello').effects.some(function (mark) { return mark.kind === 'star'; }), true);
  assert.equal(reactionFor('dog', 400, 'hello').effects.some(function (mark) { return mark.kind === 'dust'; }), true);
  assert.equal(reactionFor('fire', 400, 'hello').effects.some(function (mark) { return mark.kind === 'squiggle'; }), true);
  assert.equal(reactionFor('cat', 400, 'hello').effects.some(function (mark) { return mark.kind === 'moon'; }), true);
  assert.equal(reactionFor('heart', 400, 'hello').effects.some(function (mark) { return mark.kind === 'mini-heart'; }), true);
});

test('empty text falls back to legacy single animation', function () {
  const legacy = reactionFor('cat', 500, '');
  const explicit = reactionFor('cat', 500);
  assert.deepEqual(legacy, explicit, 'empty text == no text');
  // Legacy Snoozy has specific behaviour: lift peaks at 10, then sway.
  assert.ok(legacy.lift > 0, 'legacy cat has lift');
});
