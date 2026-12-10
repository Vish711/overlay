import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountFailureText, socketNotice } from '../security-notes.js';

// The page and the desktop overlay show these sentences.
// A missing reply still gets a short note.

test('a password that matches the username is shown as the server wrote it', function () {
  const text = accountFailureText(400, 'The password cannot include your username.');
  assert.equal(text, 'The password cannot include your username.');
  assert.equal(accountFailureText(400, 'That password is too easy to guess.'), 'That password is too easy to guess.');
  assert.equal(accountFailureText(400, 'The password cannot include MottoMotto.'), 'The password cannot include MottoMotto.');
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
  assert.equal(socketNotice('error', 'Leave the box blank for a new room, or paste the room id you were given.'), 'Leave the box blank for a new room, or paste the room id you were given.');
  assert.equal(socketNotice('error', 'That room is not open.'), 'That room is not open.');
  assert.equal(socketNotice('error', 'You already said that.'), 'You already said that.');
  assert.equal(socketNotice('error', 'That line is just the same character.'), 'That line is just the same character.');
  assert.equal(socketNotice('error', 'Send one link at a time.'), 'Send one link at a time.');
});

test('signing out and a blank error still get a sentence', function () {
  assert.equal(socketNotice('signed-out', ''), 'You signed out.');
  assert.equal(accountFailureText(400, ''), 'Something went wrong.');
  assert.equal(socketNotice('error', ''), 'Something went wrong.');
});
