import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHideShortcut, petsToDraw } from '../src/shared/hide.js';
import type { KeyInfo } from '../src/shared/hide.js';

function press(overrides: Partial<KeyInfo>): KeyInfo {
  return {
    key: 'h',
    repeat: false,
    ctrl: false,
    meta: false,
    alt: false,
    inTypingBox: false,
    ...overrides
  };
}

test('H toggles hiding, in either case, when no box has focus', function () {
  assert.equal(isHideShortcut(press({ key: 'h' })), true);
  assert.equal(isHideShortcut(press({ key: 'H' })), true);
});

test('H does nothing while typing in a box, held down, or with a modifier', function () {
  assert.equal(isHideShortcut(press({ inTypingBox: true })), false);
  assert.equal(isHideShortcut(press({ repeat: true })), false);
  assert.equal(isHideShortcut(press({ ctrl: true })), false);
  assert.equal(isHideShortcut(press({ meta: true })), false);
  assert.equal(isHideShortcut(press({ alt: true })), false);
  assert.equal(isHideShortcut(press({ key: 'j' })), false);
});

test('hidden screens draw no pets, and shown screens draw all of them', function () {
  const pets = ['cat', 'dog', 'star'];
  assert.deepEqual(petsToDraw(pets, false), ['cat', 'dog', 'star']);
  assert.deepEqual(petsToDraw(pets, true), []);
  assert.deepEqual(petsToDraw([], false), []);
});
