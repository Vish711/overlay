// The Firestore version of the storage: Google's cloud database.
// The server signs in with a service account. Locally, set GOOGLE_APPLICATION_CREDENTIALS to the
// key file's path. On a host (Fly.io), set FIREBASE_SERVICE_ACCOUNT_JSON to the key file's contents.
//
// Layout:
//   usernames/{username in lowercase}    -> { accountId }   (keeps usernames unique)
//   accounts/{accountId}                 -> { username, passwordSalt, passwordHash, createdAt }
//   accounts/{accountId}/boxes/{boxId}   -> { x, y, w, h, createdAt }
//   accounts/{accountId}/homes/{slot}    -> { slot, x, y }
//   sessions/{token}                     -> { accountId, createdAt }

import { initializeApp, applicationDefault, cert, getApps, type Credential } from 'firebase-admin/app';
import { getFirestore, type CollectionReference, type Firestore } from 'firebase-admin/firestore';
import type { StoredBox } from './boxes.js';
import type { StoredHome } from './homes.js';
import type { AccountRecord, Store } from './store.js';

// Box ids come from the browser on updates. A Firestore id may not contain "/", so check first.
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

async function accountById(accounts: CollectionReference, id: string): Promise<AccountRecord | null> {
  const snap = await accounts.doc(id).get();
  if (!snap.exists) return null;
  const data = snap.data()!;
  return {
    id: id,
    username: data.username,
    passwordSalt: data.passwordSalt,
    passwordHash: data.passwordHash,
    createdAt: data.createdAt
  };
}

// The key's contents, if given in the environment, else the key file named by GOOGLE_APPLICATION_CREDENTIALS.
function firebaseCredential(): Credential {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!json) return applicationDefault();
  try {
    return cert(JSON.parse(json));
  } catch (err) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not a valid service account key (JSON).');
  }
}

export function openFirestoreStore(): Store {
  if (getApps().length === 0) initializeApp({ credential: firebaseCredential() });
  const db: Firestore = getFirestore();
  const accounts = db.collection('accounts');
  const usernames = db.collection('usernames');
  const sessions = db.collection('sessions');

  function boxesOf(accountId: string): CollectionReference {
    return accounts.doc(accountId).collection('boxes');
  }

  function homesOf(accountId: string): CollectionReference {
    return accounts.doc(accountId).collection('homes');
  }

  return {
    async findAccountByName(username) {
      const name = await usernames.doc(username.toLowerCase()).get();
      if (!name.exists) return null;
      return accountById(accounts, name.data()!.accountId);
    },

    async findAccountById(id) {
      return accountById(accounts, id);
    },

    async insertAccount(account) {
      const nameRef = usernames.doc(account.username.toLowerCase());
      // The transaction makes "check the name is free, then take it" one step.
      return db.runTransaction(async function (t) {
        const taken = await t.get(nameRef);
        if (taken.exists) return false;
        t.set(nameRef, { accountId: account.id });
        t.set(accounts.doc(account.id), {
          username: account.username,
          passwordSalt: account.passwordSalt,
          passwordHash: account.passwordHash,
          createdAt: account.createdAt
        });
        return true;
      });
    },

    async insertSession(token, accountId, createdAt) {
      await sessions.doc(token).set({ accountId: accountId, createdAt: createdAt });
    },

    async findSession(token) {
      if (!SAFE_ID.test(token)) return null;   // tokens are 64 hex characters
      const snap = await sessions.doc(token).get();
      if (!snap.exists) return null;
      const data = snap.data()!;
      return { accountId: data.accountId, createdAt: data.createdAt };
    },

    // A new sign-in forgets the older ones for this account.
    async deleteSessionsFor(accountId) {
      const snap = await sessions.where('accountId', '==', accountId).get();
      for (let i = 0; i < snap.docs.length; i++) await snap.docs[i].ref.delete();
    },

    // Sign-out removes the token document. A bad id is ignored, same as a lookup.
    async deleteSession(token) {
      if (!SAFE_ID.test(token)) return;
      await sessions.doc(token).delete();
    },

    async listBoxes(accountId) {
      const snap = await boxesOf(accountId).orderBy('createdAt').get();
      return snap.docs.map(function (doc) {
        const data = doc.data();
        return { id: doc.id, x: data.x, y: data.y, w: data.w, h: data.h };
      });
    },

    async insertBox(accountId, box) {
      await boxesOf(accountId).doc(box.id).set({ x: box.x, y: box.y, w: box.w, h: box.h, createdAt: Date.now() });
    },

    async updateBox(accountId, box) {
      if (!SAFE_ID.test(box.id)) return false;
      const ref = boxesOf(accountId).doc(box.id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.update({ x: box.x, y: box.y, w: box.w, h: box.h });
      return true;
    },

    async removeBox(accountId, boxId) {
      if (!SAFE_ID.test(boxId)) return false;
      const ref = boxesOf(accountId).doc(boxId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    },

    async clearBoxes(accountId) {
      const snap = await boxesOf(accountId).get();
      const batch = db.batch();
      for (const doc of snap.docs) batch.delete(doc.ref);
      await batch.commit();
    },

    async listHomes(accountId) {
      const snap = await homesOf(accountId).get();
      const homes: StoredHome[] = snap.docs.map(function (doc) {
        const data = doc.data();
        return { slot: data.slot, x: data.x, y: data.y };
      });
      return homes.sort(function (a, b) { return a.slot - b.slot; });
    },

    async setHome(accountId, home) {
      await homesOf(accountId).doc(String(home.slot)).set({ slot: home.slot, x: home.x, y: home.y });
    }
  };
}
