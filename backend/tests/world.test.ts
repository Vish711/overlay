// Tests for the world: which pets a window sees, and planning a round for it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryStore } from './memory-store.js';
import { createAccount } from '../src/backend/accounts.js';
import { setHome } from '../src/backend/homes.js';
import { checkScreen, homesShortMessage, planRound, syncPets } from '../src/backend/world.js';
import type { RoundPet } from '../src/backend/planner/rounds.js';

test('new members get the first free home slots, in order', function () {
  // Only two slots exist, so the third member gets no pet.
  const pets = syncPets([], ['ann', 'bob', 'cy'], [0, 1]);
  assert.deepEqual(pets.map(function (p) { return [p.id, p.ownSlot]; }), [['ann', 0], ['bob', 1]]);
});

test('a pet keeps its place, and a member who left is dropped', function () {
  const before = syncPets([], ['ann', 'bob'], [0, 1, 2]);
  const moved: RoundPet[] = before.map(function (p) { return { ...p, slot: 2, roundsAway: 1 }; });
  const after = syncPets(moved, ['bob', 'cy'], [0, 1, 2]);
  // Ann left. Bob keeps his slot. Cy takes the first slot nobody uses.
  assert.deepEqual(
    after.map(function (p) { return [p.id, p.ownSlot, p.slot, p.roundsAway]; }),
    [['bob', 1, 2, 1], ['cy', 0, 0, 0]]
  );
});

test('a screen size must be a sensible number of pixels', function () {
  assert.deepEqual(checkScreen({ width: 1280, height: 800 }), { width: 1280, height: 800 });
  assert.equal(checkScreen({ width: 0, height: 800 }), null);
  assert.equal(checkScreen({ width: 1280 }), null);
  assert.equal(checkScreen(null), null);
});

test('planRound uses the account boxes and homes', async function () {
  const db = openMemoryStore();
  const ann = await createAccount(db, 'ann_world', 'long enough pass');
  await setHome(db, ann.id, { slot: 0, x: 0.1, y: 0.5 });
  await setHome(db, ann.id, { slot: 1, x: 0.85, y: 0.5 });
  const pets: RoundPet[] = [{ id: 'ann', ownSlot: 0, slot: 0, roundsAway: 0 }];

  const { result, homes } = await planRound(db, ann.id, { width: 200, height: 100 }, pets);
  assert.equal(result.ok, true);
  // A 200 x 100 screen is 10 x 5 squares. The homes land on row 2.
  assert.deepEqual(homes.map(function (h) { return h.cell; }), [{ col: 1, row: 2 }, { col: 8, row: 2 }]);
  assert.equal(result.destinations.get('ann'), 1);
  assert.equal(result.endTick, 7);
});

test('a room with more pets than homes gets a warning', function () {
  assert.equal(homesShortMessage(2, 2), null);
  assert.equal(homesShortMessage(1, 3), null);
  assert.match(homesShortMessage(3, 1)!, /You have 1 home for 3 pets/);
  assert.match(homesShortMessage(3, 1)!, /Set 2 more homes/);
});
