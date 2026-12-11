// Step 2 and 3: picking a room, and the room itself.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

test('a blank room id makes a new room', async ({ page }) => {
  await signUp(page);
  const roomId = await joinRoom(page);
  expect(roomId.length).toBeGreaterThan(0);
  await expect(page.locator('#room-info')).toContainText('In room');
  await expect(page.locator('#view-join')).toBeHidden();
});

test('the online list shows you in the room', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await expect(page.locator('#friends .friend')).toHaveCount(1);
  await expect(page.locator('#friends .friend')).toContainText('(you)');
});

test('the status says connected', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await expect(page.locator('#status')).toHaveText('Connected');
  await expect(page.locator('#status-dot')).toHaveClass(/connected/);
});

test('a bad room id is refused and the step does not change', async ({ page }) => {
  await signUp(page);
  await page.locator('#room').fill('a b');
  await page.locator('#join').click();
  await expect(page.locator('#note')).toContainText('4 to 32 letters');
  await expect(page.locator('#view-join')).toBeVisible();
});

test('Enter in the room box joins', async ({ page }) => {
  await signUp(page);
  await page.locator('#room').press('Enter');
  await expect(page.locator('#view-room')).toBeVisible();
});

test('leaving goes back to the room-picking step', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('#leave').click();
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#view-room')).toBeHidden();
  await expect(page.locator('#note')).toContainText('left the room');
});

test('a reload puts you back in the same room', async ({ page }) => {
  await signUp(page);
  const roomId = await joinRoom(page);
  await page.reload();
  await expect(page.locator('#view-room')).toBeVisible();
  await expect(page.locator('#room-info')).toContainText(roomId);
});

test('the server box is folded away until you open it', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('#server')).toBeHidden();
  await page.locator('#view-join details.advanced summary').click();
  await expect(page.locator('#server')).toBeVisible();
});
