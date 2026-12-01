// Accounts: sign up, log in, and turn a saved sign-in token back into an account.
//
// Passwords are never stored. We store a random salt and a scrypt hash of
// the password plus the salt. Login hashes the typed password the same way
// and compares the two hashes.

import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface Account {
  id: string;
  username: string;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const MIN_PASSWORD = 8;

// A sign-in token stops working after 30 days, and the person signs in again.
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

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
export async function createAccount(db: DatabaseSync, username: string, password: string): Promise<Account> {
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('Usernames are 3 to 20 letters, numbers, or underscores.');
  }
  if (password.length < MIN_PASSWORD) {
    throw new Error('Passwords need at least ' + MIN_PASSWORD + ' characters.');
  }
  const taken = db.prepare('SELECT id FROM accounts WHERE username = ?').get(username);
  if (taken) throw new Error('That username is taken.');

  const id = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  try {
    db.prepare(
      'INSERT INTO accounts (id, username, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, username, salt, hash.toString('hex'), Date.now());
  } catch (err) {
    // Two sign-ups with the same name at the same moment: the database refuses the second one.
    if (String((err as Error).message).indexOf('UNIQUE') !== -1) {
      throw new Error('That username is taken.');
    }
    throw err;
  }
  return { id: id, username: username };
}

// Checks the username and password. Returns the account, or null if either is wrong.
export async function checkLogin(db: DatabaseSync, username: string, password: string): Promise<Account | null> {
  const row = db.prepare(
    'SELECT id, username, password_salt, password_hash FROM accounts WHERE username = ?'
  ).get(username) as { id: string; username: string; password_salt: string; password_hash: string } | undefined;
  if (!row) {
    await hashPassword(password, DUMMY_SALT);
    return null;
  }

  const hash = await hashPassword(password, row.password_salt);
  const stored = Buffer.from(row.password_hash, 'hex');
  // timingSafeEqual takes time that does not depend on where the bytes differ.
  if (stored.length !== hash.length || !timingSafeEqual(stored, hash)) return null;
  return { id: row.id, username: row.username };
}

// Makes a sign-in token for an account. The browser keeps it and sends it when it joins.
export function createSession(db: DatabaseSync, accountId: string): string {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)').run(token, accountId, Date.now());
  return token;
}

// Turns a token back into the account it belongs to. Returns null for an
// unknown token or one that has expired.
export function accountForToken(db: DatabaseSync, token: string): Account | null {
  if (!token) return null;
  const row = db.prepare(
    'SELECT accounts.id AS id, accounts.username AS username, sessions.created_at AS created FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE sessions.token = ?'
  ).get(token) as { id: string; username: string; created: number } | undefined;
  if (!row) return null;
  if (row.created < Date.now() - SESSION_MS) return null;
  return { id: row.id, username: row.username };
}
