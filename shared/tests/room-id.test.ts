import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomIdError, roomKey, ROOM_ID_HEX } from '../limits.js';
import { makeRoomId } from '../room-id.js';

// No server. These check the id itself, and which typed names are refused.

test('a new room id is long, lowercase, and different every time', function () {
  const first = makeRoomId();
  const second = makeRoomId();
  assert.equal(roomIdError(first), null);
  assert.equal(first.length, 'room-'.length + ROOM_ID_HEX);
  assert.equal(first, first.toLowerCase());
  assert.notEqual(first, second);
});

test('a word is refused, and a pasted id is allowed in either case', function () {
  assert.equal(roomIdError(''), null);
  assert.equal(roomIdError('test'), 'Leave the box blank for a new room, or paste the room id you were given.');
  assert.equal(roomIdError('room'), 'Leave the box blank for a new room, or paste the room id you were given.');
  const id = makeRoomId();
  assert.equal(roomIdError(id.toUpperCase()), null);
  assert.equal(roomKey(id.toUpperCase()), id);
  // One character short, or a letter hex does not use.
  assert.notEqual(roomIdError(id.slice(0, -1)), null);
  assert.notEqual(roomIdError('room-' + 'g'.repeat(ROOM_ID_HEX)), null);
});
