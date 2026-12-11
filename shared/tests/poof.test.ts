import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awayFromBoxes, boxesHit, centerInBox, nearestClearSpot, rectHitsBox } from '../obstacles.js';
import type { Box } from '../obstacles.js';
import {
  awayHeading, jumpsTooFar, poofDone, poofHolds, poofPetAlpha, poofPuffs, poofSpot, poofTarget, startPoof,
  BUMP_SPREAD, POOF_GAP, POOF_JUMP, POOF_MS, POOF_RELEASE_MS, POOF_SWAP_MS
} from '../poof.js';
import { blankPet, stepPets } from '../movement.js';

// The pet picture is 64 by 64, on an 800 by 600 stage.
const PET = 64;
const W = 800;
const H = 600;

// Numbers that look random but are the same on every run.
function seeded(seed: number): () => number {
  let s = seed;
  return function () {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

function onStage(spot: { x: number; y: number }, w: number, h: number): boolean {
  return spot.x >= 0 && spot.y >= 0 && spot.x <= W - w && spot.y <= H - h;
}

// ---- Is the pet in a box? ----

test('a pet is in a box when its middle is inside the box', function () {
  const box: Box = { x: 100, y: 100, w: 200, h: 200 };
  assert.equal(centerInBox(150, 150, PET, PET, [box]), true);
  // Only the picture's corner overlaps the box. Its middle is outside, so it is not in it.
  assert.equal(centerInBox(60, 60, PET, PET, [box]), false);
  assert.equal(centerInBox(500, 500, PET, PET, [box]), false);
  assert.equal(centerInBox(150, 150, PET, PET, []), false);
});

test('a middle exactly on a box edge is not in the box, so a pet put there stays put', function () {
  const box: Box = { x: 100, y: 100, w: 200, h: 200 };
  // Middle at x = 100, the left edge.
  assert.equal(centerInBox(100 - PET / 2, 150, PET, PET, [box]), false);
  // Middle at y = 300, the bottom edge.
  assert.equal(centerInBox(150, 300 - PET / 2, PET, PET, [box]), false);
});

// ---- Where does it go? ----

test('a pet just inside the left edge of a box lands just outside that edge', function () {
  const box: Box = { x: 300, y: 200, w: 300, h: 200 };
  const spot = nearestClearSpot(290, 250, PET, PET, [box], W, H)!;
  assert.ok(spot, 'there is room');
  assert.equal(rectHitsBox(spot.x, spot.y, PET, PET, [box]), false);
  // Straight out to the left: the row doesn't change, and the right side touches the box edge.
  assert.equal(spot.y, 250);
  assert.ok(Math.abs(spot.x + PET - 300) < 0.1, 'right side at the box edge, got x = ' + spot.x);
});

test('a pet deep in a box takes the shortest way out', function () {
  // A wide box. The pet is near its top, so up is much shorter than any other way out.
  const box: Box = { x: 100, y: 200, w: 600, h: 300 };
  const spot = nearestClearSpot(380, 230, PET, PET, [box], W, H)!;
  assert.equal(rectHitsBox(spot.x, spot.y, PET, PET, [box]), false);
  assert.equal(spot.x, 380);
  assert.ok(Math.abs(spot.y + PET - 200) < 0.1, 'bottom at the box top, got y = ' + spot.y);
});

test('a pet does not land on the stage edge side when that way is off the screen', function () {
  // The box touches the top of the stage. The pet is near the box top, but there is no room
  // above it, so it must go down instead.
  const box: Box = { x: 0, y: 0, w: W, h: 200 };
  const spot = nearestClearSpot(300, 10, PET, PET, [box], W, H)!;
  assert.ok(onStage(spot, PET, PET));
  assert.equal(rectHitsBox(spot.x, spot.y, PET, PET, [box]), false);
  assert.ok(spot.y >= 200);
});

test('a pet between two boxes is not put into the other box', function () {
  // The pet is in the left box, close to its right edge. Right next to it is a second box,
  // so stepping right would land in that one.
  const left: Box = { x: 100, y: 100, w: 200, h: 400 };
  const right: Box = { x: 300, y: 100, w: 200, h: 400 };
  const spot = nearestClearSpot(260, 250, PET, PET, [left, right], W, H)!;
  assert.ok(onStage(spot, PET, PET));
  assert.equal(rectHitsBox(spot.x, spot.y, PET, PET, [left, right]), false);
});

test('when no spot fits the whole pet, it goes where at least its middle is clear', function () {
  // Boxes fill the stage except a 20 px strip down the middle, narrower than the pet.
  const boxes: Box[] = [{ x: 0, y: 0, w: 390, h: H }, { x: 410, y: 0, w: 390, h: H }];
  const spot = nearestClearSpot(100, 200, PET, PET, boxes, W, H)!;
  assert.ok(spot, 'the strip is room enough for the middle');
  assert.equal(centerInBox(spot.x, spot.y, PET, PET, boxes), false);
  assert.ok(onStage(spot, PET, PET));
});

test('when boxes cover the whole stage, there is nowhere to go', function () {
  const boxes: Box[] = [{ x: 0, y: 0, w: W, h: H }];
  assert.equal(nearestClearSpot(300, 300, PET, PET, boxes, W, H), null);
});

test('a pet that is already clear stays where it is', function () {
  const box: Box = { x: 500, y: 400, w: 100, h: 100 };
  assert.deepEqual(nearestClearSpot(10, 10, PET, PET, [box], W, H), { x: 10, y: 10 });
});

// Check the answer against slow, simple search: try every spot on a 2 px grid. Nothing on
// the grid may be closer than the answer (allowing for the grid being 2 px coarse).
test('the spot found is never farther than the closest spot a slow full search finds', function () {
  const rng = seeded(42);
  let moved = 0;
  for (let round = 0; round < 60; round++) {
    const boxes: Box[] = [];
    const count = 1 + Math.floor(rng() * 5);
    for (let i = 0; i < count; i++) {
      boxes.push({
        x: Math.floor(rng() * 600), y: Math.floor(rng() * 450),
        w: 40 + Math.floor(rng() * 300), h: 40 + Math.floor(rng() * 250)
      });
    }
    // Every other layout puts the pet in the first box, so plenty of them need a move.
    let x = Math.floor(rng() * (W - PET));
    let y = Math.floor(rng() * (H - PET));
    if (round % 2 === 0) {
      x = Math.min(W - PET, boxes[0].x + Math.floor(rng() * boxes[0].w) - PET / 2);
      y = Math.min(H - PET, boxes[0].y + Math.floor(rng() * boxes[0].h) - PET / 2);
      x = Math.max(0, x);
      y = Math.max(0, y);
    }
    if (rectHitsBox(x, y, PET, PET, boxes)) moved++;
    const spot = nearestClearSpot(x, y, PET, PET, boxes, W, H);

    let slowBest = Infinity;
    for (let gx = 0; gx <= W - PET; gx += 2) {
      for (let gy = 0; gy <= H - PET; gy += 2) {
        if (rectHitsBox(gx, gy, PET, PET, boxes)) continue;
        slowBest = Math.min(slowBest, Math.hypot(gx - x, gy - y));
      }
    }
    if (slowBest === Infinity) continue;   // no whole-pet room on the grid: covered by the test above
    assert.ok(spot, 'layout ' + round + ': a spot exists');
    assert.ok(onStage(spot!, PET, PET), 'layout ' + round + ': on the stage');
    assert.equal(rectHitsBox(spot!.x, spot!.y, PET, PET, boxes), false, 'layout ' + round + ': clear of every box');
    const found = Math.hypot(spot!.x - x, spot!.y - y);
    assert.ok(found <= slowBest + 0.1, 'layout ' + round + ': found ' + found.toFixed(2) + ', slow search ' + slowBest.toFixed(2));
  }
  assert.ok(moved >= 30, 'only ' + moved + ' layouts started in a box');
});

// ---- The poof itself ----

test('only a pet whose middle is in a box gets a poof target', function () {
  const box: Box = { x: 100, y: 100, w: 300, h: 300 };
  assert.equal(poofTarget(600, 450, PET, PET, [box], W, H), null);
  const to = poofTarget(200, 200, PET, PET, [box], W, H);
  assert.ok(to);
  assert.equal(rectHitsBox(to!.x, to!.y, PET, PET, [box]), false);
  assert.equal(poofTarget(200, 200, PET, PET, [{ x: 0, y: 0, w: W, h: H }], W, H), null);
});

test('the pet stays at the old spot until the swap, then is at the new spot', function () {
  const poof = startPoof(10, 20, 300, 400, 1000);
  assert.deepEqual(poofSpot(poof, 1000), { x: 10, y: 20 });
  assert.deepEqual(poofSpot(poof, 1000 + POOF_SWAP_MS - 1), { x: 10, y: 20 });
  assert.deepEqual(poofSpot(poof, 1000 + POOF_SWAP_MS), { x: 300, y: 400 });
  assert.deepEqual(poofSpot(poof, 1000 + POOF_MS + 500), { x: 300, y: 400 });
});

test('the pet is held still, then let go, then the poof ends, in that order', function () {
  assert.ok(POOF_SWAP_MS < POOF_RELEASE_MS && POOF_RELEASE_MS < POOF_MS);
  const poof = startPoof(0, 0, 100, 100, 0);
  assert.equal(poofHolds(poof, 0), true);
  assert.equal(poofHolds(poof, POOF_SWAP_MS), true);
  assert.equal(poofHolds(poof, POOF_RELEASE_MS), false);
  assert.equal(poofDone(poof, POOF_RELEASE_MS), false);
  assert.equal(poofDone(poof, POOF_MS), true);
});

test('the pet fades out into the cloud and back in, and is fully drawn before and after', function () {
  const poof = startPoof(0, 0, 100, 100, 0);
  assert.equal(poofPetAlpha(poof, 0), 1);
  assert.equal(poofPetAlpha(poof, POOF_SWAP_MS), 0, 'invisible at the moment it moves');
  assert.equal(poofPetAlpha(poof, POOF_MS), 1);
  for (let t = 0; t <= POOF_MS; t += 5) {
    const a = poofPetAlpha(poof, t);
    assert.ok(a >= 0 && a <= 1, 'alpha ' + a + ' at ' + t);
  }
});

test('clouds have sensible sizes, show at the right spots, and are gone when the poof ends', function () {
  const poof = startPoof(100, 100, 500, 300, 0);
  const fromMiddle = { x: 100 + PET / 2, y: 100 + PET / 2 };
  const toMiddle = { x: 500 + PET / 2, y: 300 + PET / 2 };
  for (let t = 0; t < POOF_MS; t += 5) {
    const puffs = poofPuffs(poof, t, PET, PET);
    assert.ok(puffs.length > 0, 'a cloud shows at ' + t);
    for (const puff of puffs) {
      assert.ok(Number.isFinite(puff.x) && Number.isFinite(puff.y), 'finite at ' + t);
      assert.ok(puff.r > 0 && puff.r < PET, 'radius ' + puff.r + ' at ' + t);
      assert.ok(puff.alpha >= 0 && puff.alpha <= 1, 'alpha ' + puff.alpha + ' at ' + t);
      // Every puff is close to one of the two spots.
      const near = Math.min(Math.hypot(puff.x - fromMiddle.x, puff.y - fromMiddle.y), Math.hypot(puff.x - toMiddle.x, puff.y - toMiddle.y));
      assert.ok(near < PET, 'puff near a spot at ' + t);
    }
  }
  // Before the swap, only the old spot has a cloud.
  for (const puff of poofPuffs(poof, POOF_SWAP_MS - 10, PET, PET)) {
    assert.ok(Math.hypot(puff.x - fromMiddle.x, puff.y - fromMiddle.y) < PET);
  }
  // Near the end, only the new spot has a cloud.
  for (const puff of poofPuffs(poof, POOF_MS - 10, PET, PET)) {
    assert.ok(Math.hypot(puff.x - toMiddle.x, puff.y - toMiddle.y) < PET);
  }
  assert.deepEqual(poofPuffs(poof, POOF_MS, PET, PET), []);
  assert.deepEqual(poofPuffs(poof, -1, PET, PET), []);
});

test('a routed pet walks a short gap to its new start and poofs across a long one', function () {
  assert.equal(jumpsTooFar(100, 100, 100 + 20, 100), false, 'one square');
  assert.equal(jumpsTooFar(100, 100, 100 + POOF_JUMP, 100), false, 'right at the limit');
  assert.equal(jumpsTooFar(100, 100, 100 + POOF_JUMP + 1, 100), true);
  assert.equal(jumpsTooFar(0, 0, 200, 200), true);
});

// ---- Landing clear of the box, and walking away from it ----

// The gap between a w by h picture at (x, y) and a box. 0 or less means touching or overlapping.
function gapTo(x: number, y: number, w: number, h: number, box: Box): number {
  const dx = Math.max(box.x - (x + w), x - (box.x + box.w), 0);
  const dy = Math.max(box.y - (y + h), y - (box.y + box.h), 0);
  if (dx === 0 && dy === 0) return rectHitsBox(x, y, w, h, [box]) ? -1 : 0;
  return Math.hypot(dx, dy);
}

test('a poofed pet lands a few pixels clear of the box, not touching it', function () {
  const box: Box = { x: 300, y: 200, w: 300, h: 200 };
  for (const start of [{ x: 310, y: 250 }, { x: 450, y: 210 }, { x: 520, y: 330 }, { x: 400, y: 300 }]) {
    const to = poofTarget(start.x, start.y, PET, PET, [box], W, H)!;
    assert.ok(to);
    const gap = gapTo(to.x, to.y, PET, PET, box);
    assert.ok(gap >= POOF_GAP - 0.1, 'gap ' + gap.toFixed(2) + ' from ' + JSON.stringify(start));
  }
});

test('when there is no room for the gap, the pet still gets out, just closer to the box', function () {
  // A 66 px strip between two boxes: room for the 64 px pet, but not for a 6 px gap on both sides.
  const boxes: Box[] = [{ x: 0, y: 0, w: 367, h: H }, { x: 433, y: 0, w: 367, h: H }];
  const to = poofTarget(300, 200, PET, PET, boxes, W, H)!;
  assert.ok(to);
  assert.equal(rectHitsBox(to.x, to.y, PET, PET, boxes), false);
});

test('a poofed pet faces the way it moved, which is away from the box', function () {
  assert.equal(awayHeading(0, 0, 10, 0), 0, 'moved right, faces right');
  assert.ok(Math.abs(awayHeading(0, 0, 0, 10) - Math.PI / 2) < 1e-9, 'moved down, faces down');
  assert.ok(Math.abs(Math.abs(awayHeading(10, 0, 0, 0)) - Math.PI) < 1e-9, 'moved left, faces left');
  assert.equal(awayHeading(5, 5, 5, 5), 0, 'no move gives a plain number');
});

test('the way out of a bump points straight away from the box that was hit', function () {
  const box: Box = { x: 100, y: 100, w: 100, h: 100 };
  const close = function (a: number | null, b: number): boolean { return a !== null && Math.abs(a - b) < 1e-9; };
  assert.ok(close(awayFromBoxes(80, 150, [box]), Math.PI), 'left of the box: go left');
  assert.ok(close(awayFromBoxes(230, 150, [box]), 0), 'right of the box: go right');
  assert.ok(close(awayFromBoxes(150, 60, [box]), -Math.PI / 2), 'above the box: go up');
  assert.ok(close(awayFromBoxes(250, 250, [box]), Math.PI / 4), 'off the bottom-right corner: go down and right');
  assert.equal(awayFromBoxes(150, 150, [box]), null, 'inside the box: no answer');
  assert.equal(awayFromBoxes(150, 150, []), null, 'no boxes: no answer');
  // Squeezed between two boxes, left and right: the pushes cancel out.
  assert.equal(awayFromBoxes(150, 150, [{ x: 0, y: 0, w: 100, h: 300 }, { x: 200, y: 0, w: 100, h: 300 }]), null);
});

test('only the boxes a step runs into count', function () {
  const a: Box = { x: 100, y: 100, w: 50, h: 50 };
  const b: Box = { x: 500, y: 500, w: 50, h: 50 };
  assert.deepEqual(boxesHit(90, 90, PET, PET, [a, b]), [a]);
  assert.deepEqual(boxesHit(300, 300, PET, PET, [a, b]), []);
});

// One wandering pet, stepped the way stage.ts steps it: Mo's stepPets, then Mo's rule that a
// step into a box is undone, then (when `fix` is on) the turn away from the box. Returns the
// longest run of frames in a row where it kept walking into the box and being stepped back.
function longestPush(shape: string, box: Box, start: { x: number; y: number }, fix: boolean, rng: () => number): number {
  const to = fix ? poofTarget(start.x, start.y, PET, PET, [box], W, H)! : nearestClearSpot(start.x, start.y, PET, PET, [box], W, H)!;
  const pet = blankPet({ shape: shape, x: to.x, y: to.y, homeX: to.x, homeY: to.y, state: 'wander', stateUntil: 0 });
  // Without the fix it keeps whatever way it was facing. With it, it faces away from the box.
  pet.heading = fix ? awayHeading(start.x, start.y, to.x, to.y) : Math.atan2(150 + box.y - to.y, 150 + box.x - to.x);
  pet.wanderTarget = pet.heading;
  let now = 1000;
  let run = 0;
  let longest = 0;
  for (let frame = 0; frame < 60 * 15; frame++) {
    const before = { x: pet.x, y: pet.y };
    stepPets([pet], { width: W, height: H }, 1 / 60, now, rng);
    const tried = { x: pet.x, y: pet.y };
    // Mo's step-back, as in stage.ts.
    if (!rectHitsBox(before.x, before.y, PET, PET, [box]) && rectHitsBox(pet.x, pet.y, PET, PET, [box])) {
      pet.x = before.x; pet.y = before.y; pet.vx = 0; pet.vy = 0;
    }
    if (pet.x !== tried.x || pet.y !== tried.y) {
      run++;
      longest = Math.max(longest, run);
      if (fix) {
        const away = awayFromBoxes(pet.x + PET / 2, pet.y + PET / 2, boxesHit(tried.x, tried.y, PET, PET, [box]));
        if (away !== null) { pet.heading = away + (rng() - 0.5) * BUMP_SPREAD; pet.wanderTarget = pet.heading; }
      }
    } else {
      run = 0;
    }
    now += 1000 / 60;
  }
  return longest;
}

test('after a poof or a bump, a wandering pet walks away instead of pushing into the box', function () {
  const rng = seeded(11);
  const box: Box = { x: 300, y: 200, w: 200, h: 200 };
  let worstBefore = 0;
  let worstAfter = 0;
  for (const shape of ['cat', 'dog', 'ghost', 'fire', 'star', 'heart']) {
    for (let trial = 0; trial < 15; trial++) {
      const start = { x: 300 + rng() * 136, y: 200 + rng() * 136 };
      worstBefore = Math.max(worstBefore, longestPush(shape, box, start, false, rng));
      worstAfter = Math.max(worstAfter, longestPush(shape, box, start, true, rng));
    }
  }
  // Without the fix, some pets push into the box for many frames in a row (half a second is 30).
  assert.ok(worstBefore >= 30, 'the old way should show the problem, longest push ' + worstBefore);
  // With it, a pet is stepped back at most a couple of frames in a row before it has turned.
  assert.ok(worstAfter <= 3, 'longest push with the fix: ' + worstAfter + ' frames');
});
