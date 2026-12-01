// Each account's home spots, saved in the database.
//
// A home is a spot on the screen where a friend's pet lives. It's stored as
// fractions of the screen (0 to 1), so it lands in the same place at any screen size.
// Each account has six slots, numbered 0 to 5. Saving a slot replaces what was there.

import type { DatabaseSync } from 'node:sqlite';

export interface StoredHome {
  slot: number;
  x: number;   // 0 is the left edge of the screen, 1 is the right edge
  y: number;   // 0 is the top edge, 1 is the bottom edge
}

// The number of home slots. It matches the six-person room limit.
export const HOME_SLOTS = 6;

// Checks a home that a browser sent. Returns the numbers, or null if they make no sense.
export function checkHome(value: unknown): StoredHome | null {
  if (!value || typeof value !== 'object') return null;
  const home = value as { slot?: unknown; x?: unknown; y?: unknown };
  if (typeof home.slot !== 'number' || !Number.isInteger(home.slot)) return null;
  if (home.slot < 0 || home.slot >= HOME_SLOTS) return null;
  if (typeof home.x !== 'number' || typeof home.y !== 'number') return null;
  if (!isFinite(home.x) || !isFinite(home.y)) return null;
  if (home.x < 0 || home.x > 1 || home.y < 0 || home.y > 1) return null;
  return { slot: home.slot, x: home.x, y: home.y };
}

// All of an account's saved homes, in slot order. Empty slots are left out.
export function listHomes(db: DatabaseSync, accountId: string): StoredHome[] {
  const rows = db.prepare('SELECT slot, x, y FROM homes WHERE account_id = ? ORDER BY slot').all(accountId);
  // Copy each row into a plain object, so it looks the same as any other object.
  return rows.map(function (row) {
    const r = row as unknown as StoredHome;
    return { slot: r.slot, x: r.x, y: r.y };
  });
}

// Saves a home in its slot, replacing whatever was there.
export function setHome(db: DatabaseSync, accountId: string, home: StoredHome): void {
  db.prepare('INSERT OR REPLACE INTO homes (account_id, slot, x, y) VALUES (?, ?, ?, ?)').run(
    accountId, home.slot, home.x, home.y
  );
}
