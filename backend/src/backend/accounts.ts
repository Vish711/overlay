// Accounts: sign up, log in, and turn a saved sign-in token back into an account.
//
// Passwords are never stored. We store a random salt and a scrypt hash of
// the password plus the salt. Login hashes the typed password the same way
// and compares the two hashes.

import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { MAX_PASSWORD, passwordError } from '../../../shared/limits.js';
import type { Store } from './store.js';

export interface Account {
  id: string;
  username: string;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

// A sign-in lasts one day. After that the person signs in again.
// A copied token dies then too, or sooner when they sign in again.
export const SESSION_MS = 24 * 60 * 60 * 1000;

// Used when the username does not exist, so a wrong username takes as long
// to refuse as a wrong password. Otherwise the delay would reveal which names exist.
const DUMMY_SALT = '0'.repeat(32);

// scrypt hashes the password with the salt. Returns the hash as raw bytes.
function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise(function (resolve, reject) {
    scrypt(password, salt, 64, function (err, key) {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

// Makes a new account. Throws an Error with a readable message if the
// username or password is not allowed, or if the username is taken.
export async function createAccount(store: Store, username: string, password: string): Promise<Account> {
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('Usernames are 3 to 20 letters, numbers, or underscores.');
  }
  // Length, the username, MottoMotto, and easy guesses.
  // The page uses this same check, so the sentence matches.
  // We do not ask for a password hint or a security question.
  const lengthProblem = passwordError(password, username);
  if (lengthProblem) throw new Error(lengthProblem);
  if (await store.findAccountByName(username)) throw new Error('That username is taken.');

  const id = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  const saved = await store.insertAccount({
    id: id,
    username: username,
    passwordSalt: salt,
    passwordHash: hash.toString('hex'),
    createdAt: Date.now()
  });
  // Two sign-ups with the same name at the same moment: the store refuses the second one.
  if (!saved) throw new Error('That username is taken.');
  return { id: id, username: username };
}

// Checks the username and password. Returns the account, or null if either is wrong.
export async function checkLogin(store: Store, username: string, password: string): Promise<Account | null> {
  // Refuse a huge password before hashing, so it cannot slow the server down.
  // A short one still falls through and is just a wrong password.
  if (password.length > MAX_PASSWORD) {
    throw new Error(passwordError(password) || 'Passwords can be at most ' + MAX_PASSWORD + ' characters.');
  }
  const row = await store.findAccountByName(username);
  if (!row) {
    await hashPassword(password, DUMMY_SALT);
    return null;
  }

  const hash = await hashPassword(password, row.passwordSalt);
  const stored = Buffer.from(row.passwordHash, 'hex');
  // timingSafeEqual takes time that does not depend on where the bytes differ.
  if (stored.length !== hash.length || !timingSafeEqual(stored, hash)) return null;
  return { id: row.id, username: row.username };
}

// Makes a sign-in token for an account. The browser keeps it and sends it when it joins.
// One sign-in per account. Any token from before this one stops working.
export async function createSession(store: Store, accountId: string): Promise<string> {
  await store.deleteSessionsFor(accountId);
  const token = randomBytes(32).toString('hex');
  await store.insertSession(token, accountId, Date.now());
  return token;
}

// Turns a token back into the account it belongs to. Returns null for an
// unknown token or one that has expired.
export async function accountForToken(store: Store, token: string): Promise<Account | null> {
  if (!token) return null;
  const session = await store.findSession(token);
  if (!session) return null;
  if (session.createdAt < Date.now() - SESSION_MS) return null;
  const row = await store.findAccountById(session.accountId);
  return row ? { id: row.id, username: row.username } : null;
}
