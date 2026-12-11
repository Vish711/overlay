// The storage interface. The server talks to this, and never to Firestore directly.
// firestore-store.ts is the real version; tests/memory-store.ts is the fake one for tests.

import type { StoredBox } from './boxes.js';
import type { StoredHome } from './homes.js';

// An account as saved. The password itself is never saved: only a random salt and a scrypt hash.
export interface AccountRecord {
  id: string;
  username: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
}

export interface Store {
  // Finds an account by its username. Capital letters do not matter.
  findAccountByName(username: string): Promise<AccountRecord | null>;
  findAccountById(id: string): Promise<AccountRecord | null>;
  // Saves a new account. Returns false if the username is already taken.
  insertAccount(account: AccountRecord): Promise<boolean>;

  insertSession(token: string, accountId: string, createdAt: number): Promise<void>;
  findSession(token: string): Promise<{ accountId: string; createdAt: number } | null>;
  // Forgets every sign-in for this account. A new sign-in calls this first,
  // so a copied token from before stops working.
  deleteSessionsFor(accountId: string): Promise<void>;
  // Forgets a sign-in token. Sign-out calls this, so a copied token stops working.
  deleteSession(token: string): Promise<void>;

  listBoxes(accountId: string): Promise<StoredBox[]>;
  insertBox(accountId: string, box: StoredBox): Promise<void>;
  // Returns false if nothing changed, which also happens when this account does not own the box.
  updateBox(accountId: string, box: StoredBox): Promise<boolean>;
  removeBox(accountId: string, boxId: string): Promise<boolean>;
  clearBoxes(accountId: string): Promise<void>;

  listHomes(accountId: string): Promise<StoredHome[]>;
  // Saves a home in its slot, replacing whatever was there.
  setHome(accountId: string, home: StoredHome): Promise<void>;
}
