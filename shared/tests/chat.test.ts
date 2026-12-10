import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowLine, clampSpot, cleanChatText, CORNER_SPOT, parseSpot, pointInArea, rememberLine, spamNote } from '../chat.js';

test('chat text loses characters that reverse or hide text', function () {
  // U+202E reverses the reading direction, so this would show as "google.com".
  assert.equal(cleanChatText('‮moc.elgoog', 80), 'moc.elgoog');
  assert.equal(cleanChatText('pay​pal', 80), 'paypal');
  assert.equal(cleanChatText('a⁦b⁩c﻿', 80), 'abc');
  assert.equal(cleanChatText('bell\u0007 and\u0000 null', 80), 'bell and null');
});

test('chat text keeps ordinary words, emoji and the joiners they need', function () {
  assert.equal(cleanChatText('  hi   there\n\nfriend ', 80), 'hi there friend');
  assert.equal(cleanChatText('family \u{1F468}‍\u{1F469}‍\u{1F467}', 80), 'family \u{1F468}‍\u{1F469}‍\u{1F467}');
  assert.equal(cleanChatText(undefined, 80), '');
  assert.equal(cleanChatText(42, 80), '42');
});

test('chat text is cut by character, never through the middle of an emoji', function () {
  assert.equal(cleanChatText('abcdef', 3), 'abc');
  assert.equal(cleanChatText('\u{1F99B}\u{1F99B}\u{1F99B}', 2), '\u{1F99B}\u{1F99B}');
});

test('the same line three times, one character, and two links are refused', function () {
  const recent: string[] = [];
  assert.equal(spamNote('Hello', recent), null);
  rememberLine(recent, 'Hello');
  assert.equal(spamNote('HELLO', recent), null);
  rememberLine(recent, 'HELLO');
  assert.equal(spamNote('hello', recent), 'You already said that.');
  // A refused line is not recorded, so a different line is still allowed.
  assert.equal(spamNote('a different line', recent), null);
  rememberLine(recent, 'a different line');
  assert.equal(spamNote('hello', recent), null);

  assert.equal(spamNote('aaaaaaaa', []), 'That line is just the same character.');
  assert.equal(spamNote('aaaa aaaa', []), 'That line is just the same character.');
  assert.equal(spamNote('🐴🐴🐴🐴🐴🐴🐴🐴', []), 'That line is just the same character.');
  assert.equal(spamNote('hello!!!', []), null);

  assert.equal(spamNote('see https://one.test/a', []), null);
  assert.equal(spamNote('see https://www.example.com', []), null);
  assert.equal(spamNote('see https://one.test/a and https://two.test/b', []), 'Send one link at a time.');
});

test('the flood limit allows a burst, then waits for the window to pass', function () {
  const times: number[] = [];
  for (let i = 0; i < 5; i++) assert.equal(allowLine(times, 1000 + i, 5, 5000), true);
  assert.equal(allowLine(times, 1010, 5, 5000), false);
  assert.equal(times.length, 5);
  assert.equal(allowLine(times, 6000, 5, 5000), true);
});

test('the chat box stays fully on the screen', function () {
  const box = { w: 300, h: 200 };
  const view = { w: 1000, h: 800 };
  assert.deepEqual(clampSpot({ left: -500, bottom: -40 }, box, view), CORNER_SPOT);
  assert.deepEqual(clampSpot({ left: 5000, bottom: 5000 }, box, view), { left: 688, bottom: 588 });
  assert.deepEqual(clampSpot({ left: 100, bottom: 50 }, box, view), { left: 100, bottom: 50 });
});

test('a screen smaller than the box keeps the box in the corner', function () {
  assert.deepEqual(clampSpot({ left: 300, bottom: 300 }, { w: 300, h: 200 }, { w: 200, h: 100 }), CORNER_SPOT);
});

test('a saved spot is used only when it is two ordinary numbers', function () {
  assert.deepEqual(parseSpot({ left: 40, bottom: 60 }), { left: 40, bottom: 60 });
  assert.equal(parseSpot(null), null);
  assert.equal(parseSpot('40,60'), null);
  assert.equal(parseSpot({ left: '40', bottom: 60 }), null);
  assert.equal(parseSpot({ left: NaN, bottom: 60 }), null);
  assert.equal(parseSpot({ left: Infinity, bottom: 60 }), null);
  assert.equal(parseSpot({ left: 1e9, bottom: 60 }), null);
});

test('a point is inside an area up to and including its edges', function () {
  const area = { x: 10, y: 20, w: 100, h: 50 };
  assert.equal(pointInArea(area, 10, 20), true);
  assert.equal(pointInArea(area, 110, 70), true);
  assert.equal(pointInArea(area, 111, 70), false);
  assert.equal(pointInArea(area, 50, 19), false);
});
