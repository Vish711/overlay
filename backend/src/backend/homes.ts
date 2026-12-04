// Each account's home spots, saved through the store.
//
// A home is a spot on the screen where a friend's pet lives. It's stored as
// fractions of the screen (0 to 1), so it lands in the same place at any screen size.
// Each account has six slots, numbered 0 to 5. Saving a slot replaces what was there.

import type { Store } from './store.js';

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
export function listHomes(store: Store, accountId: string): Promise<StoredHome[]> {
  return store.listHomes(accountId);
}

// Saves a home in its slot, replacing whatever was there.
export function setHome(store: Store, accountId: string, home: StoredHome): Promise<void> {
  return store.setHome(accountId, home);
}
