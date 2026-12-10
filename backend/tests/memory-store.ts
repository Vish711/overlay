// An in-memory store for the tests. It keeps everything in plain Maps, so the tests
// need no database and no network. Each call to openMemoryStore() is empty.

import type { StoredBox } from '../src/backend/boxes.js';
import type { StoredHome } from '../src/backend/homes.js';
import type { AccountRecord, Store } from '../src/backend/store.js';

export function openMemoryStore(): Store {
  const accounts = new Map<string, AccountRecord>();   // by account id
  const usernames = new Map<string, string>();         // lowercase username -> account id
  const sessions = new Map<string, { accountId: string; createdAt: number }>();
  const boxes = new Map<string, Array<StoredBox & { accountId: string }>>();
  const homes = new Map<string, Map<number, StoredHome>>();

  function boxList(accountId: string): Array<StoredBox & { accountId: string }> {
    let list = boxes.get(accountId);
    if (!list) {
      list = [];
      boxes.set(accountId, list);
    }
    return list;
  }

  return {
    async findAccountByName(username) {
      const id = usernames.get(username.toLowerCase());
      return id === undefined ? null : accounts.get(id) || null;
    },

    async findAccountById(id) {
      return accounts.get(id) || null;
    },

    async insertAccount(account) {
      const key = account.username.toLowerCase();
      if (usernames.has(key)) return false;
      usernames.set(key, account.id);
      accounts.set(account.id, { ...account });
      return true;
    },

    async insertSession(token, accountId, createdAt) {
      sessions.set(token, { accountId: accountId, createdAt: createdAt });
    },

    async findSession(token) {
      return sessions.get(token) || null;
    },

    // A new sign-in forgets the older ones for this account.
    async deleteSessionsFor(accountId) {
      const gone: string[] = [];
      sessions.forEach(function (row, token) {
        if (row.accountId === accountId) gone.push(token);
      });
      for (let i = 0; i < gone.length; i++) sessions.delete(gone[i]);
    },

    // Sign-out removes the token. A later check then finds nothing.
    async deleteSession(token) {
      sessions.delete(token);
    },

    async listBoxes(accountId) {
      return boxList(accountId).map(function (box) {
        return { id: box.id, x: box.x, y: box.y, w: box.w, h: box.h };
      });
    },

    async insertBox(accountId, box) {
      boxList(accountId).push({ accountId: accountId, id: box.id, x: box.x, y: box.y, w: box.w, h: box.h });
    },

    async updateBox(accountId, box) {
      const found = boxList(accountId).find(function (b) { return b.id === box.id; });
      if (!found) return false;
      found.x = box.x;
      found.y = box.y;
      found.w = box.w;
      found.h = box.h;
      return true;
    },

    async removeBox(accountId, boxId) {
      const list = boxList(accountId);
      const index = list.findIndex(function (b) { return b.id === boxId; });
      if (index === -1) return false;
      list.splice(index, 1);
      return true;
    },

    async clearBoxes(accountId) {
      boxes.set(accountId, []);
    },

    async listHomes(accountId) {
      const saved = homes.get(accountId);
      if (!saved) return [];
      return Array.from(saved.values())
        .map(function (home) { return { slot: home.slot, x: home.x, y: home.y }; })
        .sort(function (a, b) { return a.slot - b.slot; });
    },

    async setHome(accountId, home) {
      let saved = homes.get(accountId);
      if (!saved) {
        saved = new Map<number, StoredHome>();
        homes.set(accountId, saved);
      }
      saved.set(home.slot, { slot: home.slot, x: home.x, y: home.y });
    }
  };
}
