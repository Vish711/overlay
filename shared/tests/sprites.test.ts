import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArt, hippoByShape, myHippoShape, PETS, frameCount } from '../sprites.js';

test('a shape finds that hippo, and an unknown shape is Snoozy', function () {
  for (let i = 0; i < PETS.length; i++) {
    const pet = hippoByShape(PETS[i].shape);
    assert.equal(pet.name, PETS[i].name);
    assert.equal(pet.color, PETS[i].color);
  }
  assert.equal(hippoByShape('dog').name, 'Zoomy');
  assert.equal(hippoByShape('heart').name, 'Huggy');
  assert.notEqual(hippoByShape('dog').color, hippoByShape('heart').color);
  // A blank or made-up id still draws Snoozy, so the circle is not empty.
  assert.equal(hippoByShape('').shape, 'cat');
  assert.equal(hippoByShape('nope').shape, 'cat');
});

test('my pet changes the circle, and a friend\'s pet does not', function () {
  // A new pick with no words still counts. That is how picking a hippo is sent.
  assert.equal(myHippoShape('me', { type: 'pet', userId: 'me', shape: 'dog', text: '' }), 'dog');
  assert.equal(myHippoShape('me', { type: 'pet', userId: 'me', shape: 'heart', text: 'hi' }), 'heart');
  // Picking again is that new hippo, not the one from before.
  assert.equal(myHippoShape('me', { type: 'pet', userId: 'me', shape: 'star' }), 'star');
  assert.equal(myHippoShape('me', { type: 'pet', userId: 'friend', shape: 'dog' }), null);
  assert.equal(myHippoShape('me', { type: 'pet', shape: 'dog' }), null);
  assert.equal(myHippoShape('', { type: 'pet', userId: 'me', shape: 'dog' }), null);
  // A shape we do not know still becomes Snoozy.
  assert.equal(myHippoShape('me', { type: 'pet', userId: 'me', shape: 'nope' }), 'cat');
});

test('joining uses my pet from the room list, and skips a friend', function () {
  const pets = [
    { userId: 'friend', shape: 'heart' },
    { userId: 'me', shape: 'ghost' }
  ];
  assert.equal(myHippoShape('me', { type: 'snapshot', pets: pets }), 'ghost');
  assert.equal(myHippoShape('me', { type: 'snapshot', pets: [{ userId: 'friend', shape: 'dog' }] }), null);
  assert.equal(myHippoShape('me', { type: 'snapshot' }), null);
  assert.equal(myHippoShape('me', { type: 'presence' }), null);
  assert.equal(myHippoShape('me', { type: 'remove', userId: 'me' }), null);
});

test('every pet frame is a 16 by 16 picture', function () {
  assert.deepEqual(checkArt(), []);
  assert.equal(PETS.length, 6);
  for (let i = 0; i < PETS.length; i++) {
    assert.ok(frameCount(PETS[i].shape) >= 2);
  }
});
