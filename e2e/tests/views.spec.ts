// The page's three steps and the moves between them. The details of signing up,
// rooms, hippos and boxes are covered by account, rooms, pets and boxes-homes.

import { expect, test } from '@playwright/test';
import { start, startInRoom, startSignedIn } from './steps';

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

test('signing in moves to the room step, and signing out moves back', async ({ page }) => {
  const username = await startSignedIn(page, 'steps');
  await expect(page.locator('#account-who')).toHaveText(username);
  await expect(page.locator('#view-auth')).toBeHidden();

  await page.click('#sign-out');
  await expect(page.locator('#view-auth')).toBeVisible();
  await expect(page.locator('#account-signed-in')).toBeHidden();
});

test('joining a room moves to the last step, and leaving comes back', async ({ page }) => {
  const { roomId } = await startInRoom(page, 'laststep');
  expect(roomId.length).toBeGreaterThan(0);
  await expect(page.locator('#view-join')).toBeHidden();
  await expect(page.locator('#room-info')).toContainText('In room');

  await page.click('#leave');
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#view-room')).toBeHidden();
});

test('a reload puts you back on the step you were on', async ({ page }) => {
  const { roomId } = await startInRoom(page, 'backagain');
  await page.reload();
  await expect(page.locator('#view-room')).toBeVisible();
  await expect(page.locator('#room-info')).toContainText(roomId);

  await page.click('#leave');
  await page.reload();
  await expect(page.locator('#view-join')).toBeVisible();
});

test('the server box is folded away until you open it', async ({ page }) => {
  await startSignedIn(page, 'server');
  await expect(page.locator('#server')).toBeHidden();
  await page.click('#view-join details.advanced summary');
  await expect(page.locator('#server')).toBeVisible();
});
