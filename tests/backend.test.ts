import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/backend/db.js';
import { createAccount, checkLogin, createSession, accountForToken } from '../src/backend/accounts.js';
import { addBox, listBoxes, updateBox, removeBox, clearBoxes, MAX_BOXES } from '../src/backend/boxes.js';
import { checkHome, listHomes, setHome } from '../src/backend/homes.js';

// Each test gets its own empty database in memory.
function fresh() {
  return openDatabase(':memory:');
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
});

test('login works with the right password and fails with a wrong one', async function () {
  const db = fresh();
  await createAccount(db, 'mohamed', 'correct horse');
  assert.equal((await checkLogin(db, 'mohamed', 'correct horse'))?.username, 'mohamed');
  assert.equal(await checkLogin(db, 'mohamed', 'wrong guess!!'), null);
  assert.equal(await checkLogin(db, 'nobody', 'correct horse'), null);
});

test('the password itself is not stored in the database', async function () {
  const db = fresh();
  await createAccount(db, 'mohamed', 'correct horse');
  const row = db.prepare('SELECT password_hash, password_salt FROM accounts').get() as { password_hash: string; password_salt: string };
  assert.ok(!row.password_hash.includes('correct horse'));
  assert.ok(!row.password_salt.includes('correct horse'));
});

test('a sign-in token leads back to its account, and a fake token does not', async function () {
  const db = fresh();
  const account = await createAccount(db, 'mohamed', 'correct horse');
  const token = createSession(db, account.id);
  assert.equal(accountForToken(db, token)?.id, account.id);
  assert.equal(accountForToken(db, 'not-a-real-token'), null);
  assert.equal(accountForToken(db, ''), null);
});

test('boxes are saved per account and other accounts cannot change them', async function () {
  const db = fresh();
  const a = await createAccount(db, 'alice', 'password one');
  const b = await createAccount(db, 'bobby', 'password two');
  const box = addBox(db, a.id, { x: 10, y: 20, w: 100, h: 50 });

  assert.equal(listBoxes(db, a.id).length, 1);
  assert.equal(listBoxes(db, b.id).length, 0);

  // Bob cannot move or delete Alice's box.
  assert.equal(updateBox(db, b.id, { id: box.id, x: 0, y: 0, w: 1, h: 1 }), false);
  assert.equal(removeBox(db, b.id, box.id), false);
  assert.equal(listBoxes(db, a.id).length, 1);

  // Alice can change and remove her own box.
  assert.equal(updateBox(db, a.id, { id: box.id, x: 5, y: 6, w: 70, h: 80 }), true);
  assert.deepEqual(listBoxes(db, a.id)[0], { id: box.id, x: 5, y: 6, w: 70, h: 80 });
  assert.equal(removeBox(db, a.id, box.id), true);
  assert.equal(listBoxes(db, a.id).length, 0);
});

test('an account cannot save more boxes than the limit', async function () {
  const db = fresh();
  const a = await createAccount(db, 'alice', 'password one');
  for (let i = 0; i < MAX_BOXES; i++) addBox(db, a.id, { x: i, y: i, w: 20, h: 20 });
  assert.throws(function () { addBox(db, a.id, { x: 0, y: 0, w: 20, h: 20 }); }, /up to 50/);
  clearBoxes(db, a.id);
  assert.equal(listBoxes(db, a.id).length, 0);
});

test('deleting an account also removes its boxes and sign-in tokens', async function () {
  const db = fresh();
  const a = await createAccount(db, 'alice', 'password one');
  addBox(db, a.id, { x: 1, y: 1, w: 20, h: 20 });
  const token = createSession(db, a.id);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(a.id);
  assert.equal(listBoxes(db, a.id).length, 0);
  assert.equal(accountForToken(db, token), null);
});

test('a home is saved in its slot, and only for its own account', async function () {
  const db = fresh();
  const ann = await createAccount(db, 'ann_homes', 'long enough pass');
  const bob = await createAccount(db, 'bob_homes', 'long enough pass');
  setHome(db, ann.id, { slot: 0, x: 0.25, y: 0.5 });
  setHome(db, ann.id, { slot: 3, x: 0.9, y: 0.1 });
  assert.deepEqual(listHomes(db, ann.id), [
    { slot: 0, x: 0.25, y: 0.5 },
    { slot: 3, x: 0.9, y: 0.1 }
  ]);
  assert.deepEqual(listHomes(db, bob.id), []);
});

test('saving a slot again replaces the home in it', async function () {
  const db = fresh();
  const ann = await createAccount(db, 'ann_replace', 'long enough pass');
  setHome(db, ann.id, { slot: 2, x: 0.1, y: 0.1 });
  setHome(db, ann.id, { slot: 2, x: 0.7, y: 0.8 });
  assert.deepEqual(listHomes(db, ann.id), [{ slot: 2, x: 0.7, y: 0.8 }]);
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
