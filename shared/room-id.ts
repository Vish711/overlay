// A new room's name. The page asks for one by leaving the box blank.
// Friends paste the id they were given. They do not pick a word.

import { randomBytes } from 'node:crypto';
import { ROOM_ID_HEX } from './limits.js';

// randomBytes, not Math.random. The same kind of random the passwords use.
export function makeRoomId(): string {
  return 'room-' + randomBytes(ROOM_ID_HEX / 2).toString('hex');
}
