import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryStore } from './memory-store.js';
import { createAccount, checkLogin, createSession, accountForToken, SESSION_MS } from '../src/backend/accounts.js';
import { addBox, listBoxes, updateBox, removeBox, clearBoxes, MAX_BOXES } from '../src/backend/boxes.js';
import { checkHome, listHomes, setHome } from '../src/backend/homes.js';

// Each test gets its own empty store in memory.
function fresh() {
  return openMemoryStore();
}

test('signing up makes an account, and the same name cannot be used twice', async function () {
  const db = fresh();
  const account = await createAccount(db, 'mohamed', 'correct horse');
  assert.equal(account.username, 'mohamed');
  // Usernames ignore capital letters, so this is the same name.
  await assert.rejects(createAccount(db, 'MOHAMED', 'another pass'), /taken/);
});

test('bad usernames and short passwords are refused', async function () {
  const db = fresh();
  await assert.rejects(createAccount(db, 'ab', 'long enough'), /3 to 20/);
  await assert.rejects(createAccount(db, 'has space', 'long enough'), /3 to 20/);
  await assert.rejects(createAccount(db, 'okname', 'short'), /8 characters/);
  await assert.rejects(createAccount(db, 'okname', 'x'.repeat(73)), /72 characters/);
});

test('login works with the right password and fails with a wrong one', async function () {
  const db = fresh();
  await createAccount(db, 'mohamed', 'correct horse');
  assert.equal((await checkLogin(db, 'mohamed', 'correct horse'))?.username, 'mohamed');
  assert.equal(await checkLogin(db, 'mohamed', 'wrong guess!!'), null);
  assert.equal(await checkLogin(db, 'nobody', 'correct horse'), null);
});

test('the password itself is not stored', async function () {
  const db = fresh();
  await createAccount(db, 'mohamed', 'correct horse');
  const row = await db.findAccountByName('mohamed');
  assert.ok(row);
  assert.ok(!row.passwordHash.includes('correct horse'));
  assert.ok(!row.passwordSalt.includes('correct horse'));
});

test('a new sign-in replaces the old token, and a day-old token stops working', async function () {
  const db = fresh();
  const account = await createAccount(db, 'mohamed', 'correct horse');
  const first = await createSession(db, account.id);
  const second = await createSession(db, account.id);
  assert.equal(await accountForToken(db, first), null);
  assert.equal((await accountForToken(db, second))?.id, account.id);
  await db.insertSession('old-token', account.id, Date.now() - SESSION_MS - 1000);
  assert.equal(await accountForToken(db, 'old-token'), null);
});

test('a sign-in token leads back to its account, and a fake token does not', async function () {
  const db = fresh();
  const account = await createAccount(db, 'mohamed', 'correct horse');
  const token = await createSession(db, account.id);
  assert.equal((await accountForToken(db, token))?.id, account.id);
  assert.equal(await accountForToken(db, 'not-a-real-token'), null);
  assert.equal(await accountForToken(db, ''), null);
});

test('boxes are saved per account and other accounts cannot change them', async function () {
  const db = fresh();
  const a = await createAccount(db, 'alice', 'password one');
  const b = await createAccount(db, 'bobby', 'password two');
  const box = await addBox(db, a.id, { x: 10, y: 20, w: 100, h: 50 });

  assert.equal((await listBoxes(db, a.id)).length, 1);
  assert.equal((await listBoxes(db, b.id)).length, 0);

  // Bob cannot move or delete Alice's box.
  assert.equal(await updateBox(db, b.id, { id: box.id, x: 0, y: 0, w: 1, h: 1 }), false);
  assert.equal(await removeBox(db, b.id, box.id), false);
  assert.equal((await listBoxes(db, a.id)).length, 1);

  // Alice can change and remove her own box.
  assert.equal(await updateBox(db, a.id, { id: box.id, x: 5, y: 6, w: 70, h: 80 }), true);
  assert.deepEqual((await listBoxes(db, a.id))[0], { id: box.id, x: 5, y: 6, w: 70, h: 80 });
  assert.equal(await removeBox(db, a.id, box.id), true);
  assert.equal((await listBoxes(db, a.id)).length, 0);
});

test('an account cannot save more boxes than the limit', async function () {
  const db = fresh();
  const a = await createAccount(db, 'alice', 'password one');
  for (let i = 0; i < MAX_BOXES; i++) await addBox(db, a.id, { x: i, y: i, w: 20, h: 20 });
  await assert.rejects(addBox(db, a.id, { x: 0, y: 0, w: 20, h: 20 }), /up to 50/);
  await clearBoxes(db, a.id);
  assert.equal((await listBoxes(db, a.id)).length, 0);
});

test('a home is saved in its slot, and only for its own account', async function () {
  const db = fresh();
  const ann = await createAccount(db, 'ann_homes', 'long enough pass');
  const bob = await createAccount(db, 'bob_homes', 'long enough pass');
  await setHome(db, ann.id, { slot: 0, x: 0.25, y: 0.5 });
  await setHome(db, ann.id, { slot: 3, x: 0.9, y: 0.1 });
  assert.deepEqual(await listHomes(db, ann.id), [
    { slot: 0, x: 0.25, y: 0.5 },
    { slot: 3, x: 0.9, y: 0.1 }
  ]);
  assert.deepEqual(await listHomes(db, bob.id), []);
});

test('saving a slot again replaces the home in it', async function () {
  const db = fresh();
  const ann = await createAccount(db, 'ann_replace', 'long enough pass');
  await setHome(db, ann.id, { slot: 2, x: 0.1, y: 0.1 });
  await setHome(db, ann.id, { slot: 2, x: 0.7, y: 0.8 });
  assert.deepEqual(await listHomes(db, ann.id), [{ slot: 2, x: 0.7, y: 0.8 }]);
});

test('bad homes are refused', function () {
  assert.equal(checkHome({ slot: 6, x: 0.5, y: 0.5 }), null);
  assert.equal(checkHome({ slot: -1, x: 0.5, y: 0.5 }), null);
  assert.equal(checkHome({ slot: 1.5, x: 0.5, y: 0.5 }), null);
  assert.equal(checkHome({ slot: 0, x: 1.2, y: 0.5 }), null);
  assert.equal(checkHome({ slot: 0, x: 0.5 }), null);
  assert.equal(checkHome(null), null);
  assert.deepEqual(checkHome({ slot: 5, x: 1, y: 0 }), { slot: 5, x: 1, y: 0 });
});
