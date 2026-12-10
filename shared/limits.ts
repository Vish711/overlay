// Small checks the room page and the server both use.
// The page can show the sentence right away. The server says the same thing,
// so skipping the page does not get past the check.

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;
export const MAX_ROOMS = 30;
export const SIGNUP_LIMIT = 5;

// 12 random bytes, written as hex, with "room-" in front. 2^96 tries to guess one.
export const ROOM_ID_HEX = 24;
const ROOM_ID_PATTERN = new RegExp('^room-[0-9a-f]{' + ROOM_ID_HEX + '}$');

// Common passwords and single words people try. This is a short list we keep
// in the app. It is not a dump of every leaked password.
// A phrase like "secret pass" is not on it, so that still works.
const EASY_WORDS = [
  'password', 'password1', 'password12', 'password123', 'passw0rd',
  '12345678', '123456789', '1234567890', '11111111', '00000000',
  'qwertyui', 'qwerty12', 'qwerty123', 'qwertyuiop', '1q2w3e4r', '1qaz2wsx', 'zaq12wsx',
  'abcdefgh', 'abcd1234', 'abc12345',
  'iloveyou', 'trustno1', 'letmein1', 'welcome1', 'admin123', 'login123',
  'sunshine', 'princess', 'football', 'baseball', 'superman', 'starwars',
  'whatever', 'computer', 'internet', 'chocolate', 'butterfly', 'pineapple',
  'jennifer', 'michelle', 'michael1', 'freedom1', 'hello123', 'shadow123',
  'monkey123', 'dragon123', 'master123', 'batman123', 'pepper123',
  'elephant', 'dinosaur', 'mountain', 'rainbow1', 'diamond1'
];

// A new password. Null means it is allowed.
// 8 is the shortest. 72 is past 64, so a long passphrase still fits.
// Spaces, symbols, and emoji are allowed. We do not ask for a capital, a number, or a symbol.
// Pass the username on sign-up. Leave it off on log-in: an old password still works,
// and a wrong guess stays a wrong password.
// We do not ask for an email, a password hint, or a security question.
export function passwordError(password: string, username?: string): string | null {
  if (password.length < MIN_PASSWORD) {
    return 'Passwords need at least ' + MIN_PASSWORD + ' characters.';
  }
  if (password.length > MAX_PASSWORD) {
    return 'Passwords can be at most ' + MAX_PASSWORD + ' characters.';
  }
  if (username === undefined) return null;

  const lower = password.toLowerCase();
  // Spaces and symbols do not hide the username, MottoMotto, or "password".
  const flat = lower.replace(/[^a-z0-9]/g, '');
  const name = username.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (name.length >= 3 && (lower.includes(username.toLowerCase()) || flat.includes(name))) {
    return 'The password cannot include your username.';
  }
  if (lower.includes('mottomotto') || flat.includes('mottomotto')) {
    return 'The password cannot include MottoMotto.';
  }
  if (tooEasy(lower, flat)) return 'That password is too easy to guess.';
  return null;
}

// A listed password, one listed word, aaaa, or 1234.
function tooEasy(lower: string, flat: string): boolean {
  const letters = lower.replace(/[^a-z]/g, '');
  if (EASY_WORDS.indexOf(flat) !== -1) return true;
  if (letters.length >= MIN_PASSWORD && EASY_WORDS.indexOf(letters) !== -1) return true;
  if (easyPattern(lower) || easyPattern(flat)) return true;
  return false;
}

// Four of the same character (aaaa, 1111, !!!!) or four in order (abcd, 4321).
// A symbol starts the count over. The same check on letters and digits
// still catches "1 2 3 4".
function easyPattern(text: string): boolean {
  const chars = Array.from(text);
  let same = 1;
  let up = 1;
  let down = 1;
  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1];
    const cur = chars[i];
    if (cur === prev) {
      same++;
      if (same >= 4) return true;
    } else {
      same = 1;
    }
    const prevCode = prev.codePointAt(0) || 0;
    const curCode = cur.codePointAt(0) || 0;
    const both = wordChar(prev) && wordChar(cur);
    if (both && curCode - prevCode === 1) {
      up++;
      down = 1;
      if (up >= 4) return true;
    } else if (both && prevCode - curCode === 1) {
      down++;
      up = 1;
      if (down >= 4) return true;
    } else {
      up = 1;
      down = 1;
    }
  }
  return false;
}

function wordChar(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
}

// A room id someone typed. Blank is fine: the server picks one.
// Anything else has to be an id the server already handed out. A word like
// "test" is refused, so guessing names does not open a room.
export function roomIdError(value: string | null | undefined): string | null {
  const text = roomKey(value);
  if (!text) return null;
  if (!ROOM_ID_PATTERN.test(text)) {
    return 'Leave the box blank for a new room, or paste the room id you were given.';
  }
  return null;
}

// The id the server stores. Capitals do not make a different room.
export function roomKey(value: string | null | undefined): string {
  return String(value || '').trim().toLowerCase();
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
