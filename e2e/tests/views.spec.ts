// The page's three steps: sign in, pick a room, then the room itself.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp, uniqueName } from './helpers';
import { PASSWORD, start, startInRoom, startSignedIn } from './steps';

test('a new window starts at the sign-in step', async ({ page }) => {
  await start(page);
  await expect(page.locator('#view-auth')).toBeVisible();
  await expect(page.locator('#view-join')).toBeHidden();
  await expect(page.locator('#view-room')).toBeHidden();
  await expect(page.locator('#account-signed-in')).toBeHidden();
});

test('the tabs swap which button is offered', async ({ page }) => {
  await start(page);
  await expect(page.locator('#log-in')).toBeVisible();
  await expect(page.locator('#sign-up')).toBeHidden();

  await page.click('#tab-signup');
  await expect(page.locator('#sign-up')).toBeVisible();
  await expect(page.locator('#log-in')).toBeHidden();

  await page.click('#tab-login');
  await expect(page.locator('#log-in')).toBeVisible();
});

test('an empty form says what is missing', async ({ page }) => {
  await start(page);
  await page.click('#log-in');
  await expect(page.locator('#account-note')).toContainText('username and password');
  await expect(page.locator('#view-auth')).toBeVisible();
});

test('signing up moves to the room step and names the account', async ({ page }) => {
  const username = await startSignedIn(page, 'signup');
  await expect(page.locator('#account-who')).toHaveText(username);
  await expect(page.locator('#view-auth')).toBeHidden();
});

test('a wrong password does not sign you in', async ({ page }) => {
  const username = await startSignedIn(page, 'wrongpw');
  await page.click('#sign-out');
  await expect(page.locator('#view-auth')).toBeVisible();

  await page.fill('#account-name', username);
  await page.fill('#account-pass', 'not the right phrase at all');
  await page.click('#log-in');
  await expect(page.locator('#account-note')).not.toBeEmpty();
  await expect(page.locator('#view-auth')).toBeVisible();
});

test('logging back in works, and the password box is emptied', async ({ page }) => {
  const username = await startSignedIn(page, 'relogin');
  await page.click('#sign-out');

  await page.fill('#account-name', username);
  await page.fill('#account-pass', PASSWORD);
  await page.click('#log-in');
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#account-pass')).toHaveValue('');
});

test('a reload keeps you signed in, and signing out goes back to the start', async ({ page }) => {
  const username = await startSignedIn(page, 'reload');
  await page.reload();
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#account-who')).toHaveText(username);

  await page.click('#sign-out');
  await expect(page.locator('#view-auth')).toBeVisible();
  await expect(page.locator('#account-signed-in')).toBeHidden();
});

test('joining a room moves to the last step, and the online list shows you', async ({ page }) => {
  const { roomId } = await startInRoom(page, 'joined');
  expect(roomId.length).toBeGreaterThan(0);
  await expect(page.locator('#room-info')).toContainText('In room');
  await expect(page.locator('#view-join')).toBeHidden();
  await expect(page.locator('#friends .friend')).toHaveCount(1);
  await expect(page.locator('#friends .friend')).toContainText('(you)');
});

test('a bad room id is refused and the step does not change', async ({ page }) => {
  await startSignedIn(page, 'badroom');
  await page.fill('#room', 'a b');
  await page.click('#join');
  await expect(page.locator('#note')).not.toBeEmpty();
  await expect(page.locator('#view-join')).toBeVisible();
});

test('leaving goes back to the room-picking step', async ({ page }) => {
  await startInRoom(page, 'leaving');
  await page.click('#leave');
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#view-room')).toBeHidden();
  await expect(page.locator('#note')).toContainText('left the room');
});

test('a reload puts you back in the room you were in', async ({ page }) => {
  const { roomId } = await startInRoom(page, 'backagain');
  await page.reload();
  await expect(page.locator('#view-room')).toBeVisible();
  await expect(page.locator('#room-info')).toContainText(roomId);
});

test('the server box is folded away until you open it', async ({ page }) => {
  await startSignedIn(page, 'server');
  await expect(page.locator('#server')).toBeHidden();
  await page.click('#view-join details.advanced summary');
  await expect(page.locator('#server')).toBeVisible();
});

test('two people in one room see each other, and people in other rooms do not', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    const { roomId } = await startInRoom(ana, 'ana');
    await start(bo);
    const boName = uniqueName('bo');
    await signUp(bo, boName);
    await joinRoom(bo, roomId);

    await expect(ana.locator('#friends .friend')).toHaveCount(2);
    await expect(ana.locator('#friends')).toContainText(boName);

    await bo.click('#leave');
    await expect(ana.locator('#friends .friend')).toHaveCount(1);

    // A new room of its own: neither window sees the other.
    await joinRoom(bo);
    await expect(bo.locator('#friends .friend')).toHaveCount(1);
    await expect(ana.locator('#friends .friend')).toHaveCount(1);
  } finally {
    await first.close();
    await second.close();
  }
});
