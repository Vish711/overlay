// Obstacles and homes. The pets are hidden first, so the only thing left on the
// pet layer is what these modes draw.

import { expect, test } from '@playwright/test';
import { dragBox, joinRoom, logIn, SETTLED, signUp, stageHasInk } from './helpers.js';

test('drawing mode turns on and off', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  const draw = page.locator('#draw-obstacles');
  await draw.click();
  await expect(draw).toHaveText('Done drawing');
  await expect(page.locator('#stage-note')).toContainText('Drag empty space');
  await draw.click();
  await expect(draw).toHaveText('Draw obstacles');
});

test('homes mode turns on and off', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  const homes = page.locator('#set-homes');
  await homes.click();
  await expect(homes).toHaveText('Done setting homes');
  await expect(page.locator('#stage-note')).toContainText('numbered circles');
  await homes.click();
  await expect(homes).toHaveText('Set homes');
});

test('only one of the two modes runs at a time', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('#draw-obstacles').click();
  await page.locator('#set-homes').click();
  await expect(page.locator('#set-homes')).toHaveText('Done setting homes');
  await expect(page.locator('#draw-obstacles')).toHaveText('Draw obstacles');
});

test('a drawn box appears, and is still there after a reload', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);

  // With the pets hidden, anything painted is an obstacle box.
  await page.locator('#hide-all').click();
  await page.locator('#draw-obstacles').click();
  await expect.poll(() => stageHasInk(page)).toBe(false);

  await dragBox(page);
  await expect.poll(() => stageHasInk(page)).toBe(true);

  // The server saved it to the account, so it comes back with the page.
  await page.reload();
  await expect(page.locator('#view-room')).toBeVisible();
  await page.locator('#hide-all').click();
  await page.locator('#draw-obstacles').click();
  await expect.poll(() => stageHasInk(page)).toBe(true);
});

test('an account that already has obstacles shows them', async ({ page }) => {
  // The test server starts with obstacles saved for this account, so they come
  // down from the server rather than being drawn here first.
  await logIn(page, SETTLED);
  await joinRoom(page);
  await page.locator('#hide-all').click();
  await page.locator('#draw-obstacles').click();
  await expect.poll(() => stageHasInk(page)).toBe(true);
});

test('the six home circles are drawn in homes mode', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('#hide-all').click();
  await expect.poll(() => stageHasInk(page)).toBe(false);
  await page.locator('#set-homes').click();
  await expect.poll(() => stageHasInk(page)).toBe(true);
});
