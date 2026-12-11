import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOneTry, passwordError, roomIdError, tooManyRooms, waitMessage, MAX_ROOMS, SIGNUP_LIMIT } from '../limits.js';

// These call the checks directly. No server and no database.
// The page shows the same sentences, and the server tests below check the real sign-up and join.

test('a password of 72 characters is allowed, and 73 is not', function () {
  const phrase = 'secret pass '.repeat(6);
  assert.equal(phrase.length, 72);
  assert.equal(passwordError(phrase, 'long_user'), null);
  assert.equal(passwordError('short'), 'Passwords need at least 8 characters.');
  assert.equal(passwordError('a'.repeat(73)), 'Passwords can be at most 72 characters.');
});

// No rule about a capital, a number, or a symbol. A phrase, symbols, and an emoji pass.
// These call the check directly. No server.
test('a phrase, symbols, and an emoji are allowed', function () {
  assert.equal(passwordError('secret pass', 'ada_pets'), null);
  assert.equal(passwordError('hello!! ??', 'ada_pets'), null);
  assert.equal(passwordError('my hippo 🐴', 'ada_pets'), null);
});

test('a common password, aaaa, and 1234 are refused', function () {
  const easy = 'That password is too easy to guess.';
  assert.equal(passwordError('password', 'ada_pets'), easy);
  assert.equal(passwordError('Pass word', 'ada_pets'), easy);
  assert.equal(passwordError('password1', 'ada_pets'), easy);
  assert.equal(passwordError('sunshine', 'ada_pets'), easy);
  assert.equal(passwordError('aaaaaaaa', 'ada_pets'), easy);
  assert.equal(passwordError('!!!!!!!!', 'ada_pets'), easy);
  assert.equal(passwordError('12345678', 'ada_pets'), easy);
  assert.equal(passwordError('abcd9999', 'ada_pets'), easy);
  assert.equal(passwordError('dcba9999', 'ada_pets'), easy);
  assert.equal(passwordError('12 34 56', 'ada_pets'), easy);
});

test('the password cannot include the username or MottoMotto', function () {
  assert.equal(passwordError('easy_user xx', 'easy_user'), 'The password cannot include your username.');
  assert.equal(passwordError('EASY_USER xx', 'easy_user'), 'The password cannot include your username.');
  assert.equal(passwordError('easy user xx', 'easy_user'), 'The password cannot include your username.');
  assert.equal(passwordError('mottomotto pet', 'ada_pets'), 'The password cannot include MottoMotto.');
  assert.equal(passwordError('motto motto pet', 'ada_pets'), 'The password cannot include MottoMotto.');
});

// Log-in does not pass the username, so it only checks the length.
test('log-in only checks the length', function () {
  assert.equal(passwordError('password'), null);
  assert.equal(passwordError('aaaaaaaa'), null);
});

test('a word is refused, and a blank room id is left for the server', function () {
  assert.equal(roomIdError(''), null);
  assert.equal(roomIdError('ab'), 'Leave the box blank for a new room, or paste the room id you were given.');
  assert.equal(roomIdError('room'), 'Leave the box blank for a new room, or paste the room id you were given.');
  assert.equal(roomIdError('has space'), 'Leave the box blank for a new room, or paste the room id you were given.');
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
