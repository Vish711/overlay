// Small checks the room page and the server both use.
// The page can show the sentence right away. The server says the same thing,
// so skipping the page does not get past the check.

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;
export const MAX_ROOMS = 30;
export const SIGNUP_LIMIT = 5;

const ROOM_ID_PATTERN = /^[a-zA-Z0-9-]{4,32}$/;

// A password that is too short or too long. Null means the length is fine.
// A very long one is refused before the slow hash runs.
export function passwordError(password: string): string | null {
  if (password.length < MIN_PASSWORD) {
    return 'Passwords need at least ' + MIN_PASSWORD + ' characters.';
  }
  if (password.length > MAX_PASSWORD) {
    return 'Passwords can be at most ' + MAX_PASSWORD + ' characters.';
  }
  return null;
}

// A room id someone typed. Blank is fine: the server picks an id.
// A typed one has to be long enough that it is not easy to guess.
export function roomIdError(value: string | null | undefined): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  if (!ROOM_ID_PATTERN.test(text)) {
    return 'Room ids are 4 to 32 letters, numbers, and dashes.';
  }
  return null;
}

// A brand new room when the server already has as many as it keeps.
// Joining a room that is already open is still allowed.
export function tooManyRooms(openRooms: number, isNew: boolean): string | null {
  if (isNew && openRooms >= MAX_ROOMS) return 'Too many rooms are open right now.';
  return null;
}

// One more sign-up from this address. The fifth one starts the wait.
// until is 0 while we are still counting.
export function addOneTry(count: number, now: number, pauseMs: number): { count: number; until: number } {
  const next = count + 1;
  if (next >= SIGNUP_LIMIT) return { count: next, until: now + pauseMs };
  return { count: next, until: 0 };
}

// The sentence to show when a pause is running, or null when a try is allowed.
export function waitMessage(until: number, now: number): string | null {
  if (until > now) return 'Try again in a minute.';
  return null;
}
