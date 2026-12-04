// The SQLite version of the storage: one file that holds accounts, sign-in tokens, boxes, and homes.
// Node has SQLite built in, so there is nothing to install.
// Pass ':memory:' for a database that disappears when the process ends (used in tests).

import { DatabaseSync } from 'node:sqlite';
import type { StoredBox } from './boxes.js';
import type { StoredHome } from './homes.js';
import type { AccountRecord, Store } from './store.js';

interface AccountRow {
  id: string;
  username: string;
  password_salt: string;
  password_hash: string;
  created_at: number;
}

function toAccount(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    username: row.username,
    passwordSalt: row.password_salt,
    passwordHash: row.password_hash,
    createdAt: row.created_at
  };
}

export function openSqliteStore(file: string): Store {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS boxes (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      x REAL NOT NULL,
      y REAL NOT NULL,
      w REAL NOT NULL,
      h REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS homes (
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      PRIMARY KEY (account_id, slot)
    );
  `);

  return {
    async findAccountByName(username) {
      const row = db.prepare(
        'SELECT id, username, password_salt, password_hash, created_at FROM accounts WHERE username = ?'
      ).get(username) as unknown as AccountRow | undefined;
      return row ? toAccount(row) : null;
    },

    async findAccountById(id) {
      const row = db.prepare(
        'SELECT id, username, password_salt, password_hash, created_at FROM accounts WHERE id = ?'
      ).get(id) as unknown as AccountRow | undefined;
      return row ? toAccount(row) : null;
    },

    async insertAccount(account) {
      try {
        db.prepare(
          'INSERT INTO accounts (id, username, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(account.id, account.username, account.passwordSalt, account.passwordHash, account.createdAt);
        return true;
      } catch (err) {
        // The database refuses a second account with the same name, even if two sign-ups race.
        if (String((err as Error).message).indexOf('UNIQUE') !== -1) return false;
        throw err;
      }
    },

    async insertSession(token, accountId, createdAt) {
      db.prepare('INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)').run(token, accountId, createdAt);
    },

    async findSession(token) {
      const row = db.prepare('SELECT account_id, created_at FROM sessions WHERE token = ?').get(token) as
        | { account_id: string; created_at: number }
        | undefined;
      return row ? { accountId: row.account_id, createdAt: row.created_at } : null;
    },

    async listBoxes(accountId) {
      const rows = db.prepare('SELECT id, x, y, w, h FROM boxes WHERE account_id = ? ORDER BY rowid').all(accountId);
      // Copy each row into a plain object, so it looks the same as any other object.
      return rows.map(function (row) {
        const r = row as unknown as StoredBox;
        return { id: r.id, x: r.x, y: r.y, w: r.w, h: r.h };
      });
    },

    async insertBox(accountId, box) {
      db.prepare('INSERT INTO boxes (id, account_id, x, y, w, h) VALUES (?, ?, ?, ?, ?, ?)').run(
        box.id, accountId, box.x, box.y, box.w, box.h
      );
    },

    async updateBox(accountId, box) {
      const result = db.prepare(
        'UPDATE boxes SET x = ?, y = ?, w = ?, h = ? WHERE id = ? AND account_id = ?'
      ).run(box.x, box.y, box.w, box.h, box.id, accountId);
      return Number(result.changes) > 0;
    },

    async removeBox(accountId, boxId) {
      const result = db.prepare('DELETE FROM boxes WHERE id = ? AND account_id = ?').run(boxId, accountId);
      return Number(result.changes) > 0;
    },

    async clearBoxes(accountId) {
      db.prepare('DELETE FROM boxes WHERE account_id = ?').run(accountId);
    },

    async listHomes(accountId) {
      const rows = db.prepare('SELECT slot, x, y FROM homes WHERE account_id = ? ORDER BY slot').all(accountId);
      return rows.map(function (row) {
        const r = row as unknown as StoredHome;
        return { slot: r.slot, x: r.x, y: r.y };
      });
    },

    async setHome(accountId, home) {
      db.prepare('INSERT OR REPLACE INTO homes (account_id, slot, x, y) VALUES (?, ?, ?, ?)').run(
        accountId, home.slot, home.x, home.y
      );
    }
  };
}
