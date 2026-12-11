// The /overlay page, opened in a browser tab next to the room page (the desktop app opens the
// same page in its see-through window). It follows the room its account joined, shows the
// same hippos, and isn't counted as another person.

import { test, expect, type Page } from '@playwright/test';
import {
  hippoShown, joinRoom, messages, openPageBeside, openRoomPage, pickHippo, signUp, uniqueName, waitForMessage,
} from './helpers';

test.describe.configure({ mode: 'serial' });

let A: Page;
let overlay: Page;
let roomId = '';

test.beforeAll(async function ({ browser }) {
  A = await openRoomPage(browser);
  await signUp(A, uniqueName('ann'));
  roomId = await joinRoom(A);
  await pickHippo(A, 'ghost');
});

test.afterAll(async function () {
  await A.context().close();
});

test('the overlay tab follows the room its account joined, and shows the same hippo', async function () {
  overlay = await openPageBeside(A, '/overlay');
  await waitForMessage(overlay, function (m) { return m.type === 'watching' && m.roomId === roomId; });
  await expect.poll(function () { return hippoShown(overlay, 'ghost', 'overlay'); }, { message: 'Floaty on the overlay' }).toBe(true);
});

test('the overlay is not counted as another person in the room', async function () {
  await A.waitForTimeout(500);
  const lists = (await messages(A)).filter(function (m) { return m.type === 'presence'; });
  const last = lists[lists.length - 1];
  expect(last.users!.length).toBe(1);
  await expect(A.locator('#friends .friend')).toHaveCount(1);
});

test('picking another hippo on the room page changes it on the overlay too', async function () {
  await pickHippo(A, 'heart');
  await expect.poll(function () { return hippoShown(overlay, 'heart', 'overlay'); }, { message: 'Huggy on the overlay' }).toBe(true);
});

test('the overlay has its own Hide all pets button', async function () {
  await overlay.click('#hide-all');
  await expect(overlay.locator('#hide-all')).toHaveText('Show pets');
  await expect.poll(function () { return hippoShown(overlay, 'heart', 'overlay'); }).toBe(false);
  // The room page still shows it: hiding is for that screen only.
  expect(await hippoShown(A, 'heart')).toBe(true);
  await overlay.click('#hide-all');
  await expect(overlay.locator('#hide-all')).toHaveText('Hide all pets');
});

test('leaving the room on the room page clears the overlay', async function () {
  await A.click('#leave');
  await waitForMessage(overlay, function (m) { return m.type === 'watching' && m.roomId === null; });
  await expect.poll(function () { return hippoShown(overlay, 'heart', 'overlay'); }, { message: 'no hippo on the overlay' }).toBe(false);
});
