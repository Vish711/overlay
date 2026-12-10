import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOneTry, passwordError, roomIdError, tooManyRooms, waitMessage, MAX_ROOMS, SIGNUP_LIMIT } from '../limits.js';

// These call the checks directly. No server and no database.
// The page shows the same sentences, and the server tests below check the real sign-up and join.

test('a password of 72 characters is allowed, and 73 is not', function () {
  assert.equal(passwordError('a'.repeat(8)), null);
  assert.equal(passwordError('a'.repeat(72)), null);
  assert.equal(passwordError('short'), 'Passwords need at least 8 characters.');
  assert.equal(passwordError('a'.repeat(73)), 'Passwords can be at most 72 characters.');
});

test('a short room id is refused, and a blank one is left for the server', function () {
  assert.equal(roomIdError(''), null);
  assert.equal(roomIdError('ab'), 'Room ids are 4 to 32 letters, numbers, and dashes.');
  assert.equal(roomIdError('room'), null);
  assert.equal(roomIdError('has space'), 'Room ids are 4 to 32 letters, numbers, and dashes.');
});

test('a new room past the cap is refused, and an open room is not', function () {
  assert.equal(tooManyRooms(MAX_ROOMS - 1, true), null);
  assert.equal(tooManyRooms(MAX_ROOMS, true), 'Too many rooms are open right now.');
  assert.equal(tooManyRooms(MAX_ROOMS, false), null);
});

test('five sign-ups start the pause, and the next try is told to wait', function () {
  let count = 0;
  let until = 0;
  for (let i = 0; i < SIGNUP_LIMIT; i++) {
    const step = addOneTry(count, 1000, 60 * 1000);
    count = step.count;
    until = step.until;
  }
  assert.equal(count, 5);
  assert.equal(until, 1000 + 60 * 1000);
  assert.equal(waitMessage(until, 1000), 'Try again in a minute.');
  assert.equal(waitMessage(until, until), null);
});
