import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountFailureText, socketNotice } from '../security-notes.js';

// The page and the desktop overlay show these sentences.
// A missing reply still gets a short note.

test('a password that matches the username is shown as the server wrote it', function () {
  const text = accountFailureText(400, 'The password cannot be the username.');
  assert.equal(text, 'The password cannot be the username.');
});

test('a paused login still says to wait when the reply has no sentence', function () {
  assert.equal(accountFailureText(429, ''), 'Try again in a minute.');
  assert.equal(accountFailureText(429, 'Try again in a minute.'), 'Try again in a minute.');
});

test('a full room and a bad sign-in keep the server sentence', function () {
  assert.equal(socketNotice('error', 'This room is full (6 people).'), 'This room is full (6 people).');
  assert.equal(socketNotice('error', 'Sign in before you join a room.'), 'Sign in before you join a room.');
});

test('a long password, a full server, and a short room id keep their sentences', function () {
  assert.equal(accountFailureText(400, 'Passwords can be at most 72 characters.'), 'Passwords can be at most 72 characters.');
  assert.equal(accountFailureText(429, 'Try again in a minute.'), 'Try again in a minute.');
  assert.equal(socketNotice('error', 'Too many rooms are open right now.'), 'Too many rooms are open right now.');
  assert.equal(socketNotice('error', 'Room ids are 4 to 32 letters, numbers, and dashes.'), 'Room ids are 4 to 32 letters, numbers, and dashes.');
});

test('signing out and a blank error still get a sentence', function () {
  assert.equal(socketNotice('signed-out', ''), 'You signed out.');
  assert.equal(accountFailureText(400, ''), 'Something went wrong.');
  assert.equal(socketNotice('error', ''), 'Something went wrong.');
});
