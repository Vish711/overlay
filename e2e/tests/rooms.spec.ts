// Rooms: making one, joining a friend's, the room id rules, the Online list, and leaving.
// Ann (window A) and Bea (window B) share one room. The tests run in order.

import { test, expect, type Page } from '@playwright/test';
import { hippoShown, joinRoom, openRoomPage, pickHippo, signUp, uniqueName, waitForMessage } from './helpers';

test.describe.configure({ mode: 'serial' });

let A: Page;
let B: Page;
let roomId = '';
const annName = uniqueName('ann');
const beaName = uniqueName('bea');

const note = (page: Page) => page.locator('#note');
const friends = (page: Page) => page.locator('#friends');

test.beforeAll(async function ({ browser }) {
  A = await openRoomPage(browser);
  B = await openRoomPage(browser);
});

test.afterAll(async function () {
  await A.context().close();
  await B.context().close();
});

test('a signed-out window is not offered a room to join', async function () {
  // The page now asks for a sign-in first and only then shows the room step, so
  // the join controls are not reachable at all until that is done.
  await expect(A.locator('#view-auth')).toBeVisible();
  await expect(A.locator('#view-join')).toBeHidden();
  await expect(A.locator('#join')).toBeHidden();
  await expect(A.locator('#room-info')).toHaveText('');
});

// A room id is typed on the room-picking step, so the two refusals below happen
// there, before this window has a room of its own to stay in.
test('a made-up room name is refused on the page', async function () {
  await signUp(A, annName);
  await A.fill('#room', 'my-cool-room');
  await A.click('#join');
  await expect(note(A)).toHaveText('Leave the box blank for a new room, or paste the room id you were given.');
  await expect(A.locator('#view-join')).toBeVisible();
  await expect(A.locator('#room-info')).toHaveText('');
});

test('a room id that looks right but isn\'t open is refused by the server', async function () {
  await A.fill('#room', 'room-' + '0'.repeat(24));
  await A.click('#join');
  await expect(note(A)).toHaveText('That room is not open.');
  await expect(A.locator('#view-join')).toBeVisible();
  await expect(A.locator('#room-info')).toHaveText('');
});

test('a blank room id makes a new room, and the page shows its id to share', async function () {
  roomId = await joinRoom(A);
  expect(roomId).toMatch(/^room-[0-9a-f]{24}$/);
  await expect(A.locator('#room-info')).toContainText('In room ' + roomId);
  await expect(A.locator('#room')).toHaveValue(roomId);
  await expect(friends(A)).toContainText(annName + ' (you)');
});

test('a friend joins by pasting the id (capitals don\'t matter), and both see each other', async function () {
  await signUp(B, beaName);
  expect(await joinRoom(B, roomId.toUpperCase())).toBe(roomId);
  await expect(friends(A)).toContainText(beaName);
  await expect(friends(B)).toContainText(annName);
  await expect(friends(B)).toContainText(beaName + ' (you)');
  // Ann is told. (Her page shows one note at a time, and a server notice like the homes
  // warning can replace this one straight away, so check the message she was sent.)
  await waitForMessage(A, function (m) { return m.type === 'user_joined' && !!m.user && m.user.name === beaName; });
});

test('each person sees the other\'s hippo on their screen', async function () {
  await pickHippo(A, 'ghost');
  await pickHippo(B, 'fire');
  await expect.poll(function () { return hippoShown(B, 'ghost'); }, { message: 'Bea sees Ann\'s Floaty' }).toBe(true);
  await expect.poll(function () { return hippoShown(A, 'fire'); }, { message: 'Ann sees Bea\'s Wiggles' }).toBe(true);
});

test('leaving: you are told, and your friend is told and no longer lists you', async function () {
  await B.click('#leave');
  await expect(note(B)).toHaveText('You left the room. Your pet is hidden.');
  await expect(B.locator('#room-info')).toHaveText('');
  await expect(B.locator('.mm-chat-form input')).toBeDisabled();
  await waitForMessage(A, function (m) { return m.type === 'user_left' && !!m.user && m.user.name === beaName; });
  await expect(friends(A)).not.toContainText(beaName);
});

// KNOWN BUG. When someone leaves, the server tells the room "user_left" but doesn't remove
// their hippo or tell the other screens to, so friends keep seeing it. (docs/algorithm.md
// lists this under Known limits.) test.fail means this test is expected to fail for now.
// Once the bug is fixed it will pass, Playwright will report that, and test.fail should go.
test('KNOWN BUG: a hippo should leave friends\' screens when its owner leaves', async function () {
  test.fail(true, 'The server does not remove a pet when its owner leaves the room.');
  await expect.poll(function () { return hippoShown(A, 'fire'); }, {
    timeout: 3000, message: 'Bea\'s hippo is gone from Ann\'s screen',
  }).toBe(false);
});

test('after leaving, you can come back to the same room while it is still open', async function () {
  expect(await joinRoom(B, roomId)).toBe(roomId);
  await waitForMessage(B, function (m) { return m.type === 'presence' && !!m.users && m.users.length === 2; });
  await expect(friends(B)).toContainText(annName);
});
