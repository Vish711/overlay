// The obstacle and home modes. What a drawn box does to a hippo is in poof.spec.ts;
// this file covers the controls and that a box is saved to the account.

import { expect, test } from '@playwright/test';
import { dragBox, stageHasInk, startInRoom } from './steps';

test('drawing mode turns on and off', async ({ page }) => {
  await startInRoom(page, 'draw');
  const draw = page.locator('#draw-obstacles');
  await draw.click();
  await expect(draw).toHaveText('Done drawing');
  await expect(page.locator('#stage-note')).toContainText('Drag empty space');
  await draw.click();
  await expect(draw).toHaveText('Draw obstacles');
});

test('homes mode turns on and off, and only one mode runs at a time', async ({ page }) => {
  await startInRoom(page, 'homes');
  const homes = page.locator('#set-homes');
  await homes.click();
  await expect(homes).toHaveText('Done setting homes');
  await expect(page.locator('#stage-note')).toContainText('numbered circles');

  await page.click('#draw-obstacles');
  await expect(page.locator('#draw-obstacles')).toHaveText('Done drawing');
  await expect(homes).toHaveText('Set homes');
});

test('the six home circles are drawn in homes mode', async ({ page }) => {
  await startInRoom(page, 'circles');
  // With the hippos hidden, whatever is painted is what the mode draws.
  await page.click('#hide-all');
  await expect.poll(function () { return stageHasInk(page); }).toBe(false);
  await page.click('#set-homes');
  await expect.poll(function () { return stageHasInk(page); }).toBe(true);
});

test('a drawn box is saved to the account and comes back after a reload', async ({ page }) => {
  await startInRoom(page, 'boxsave');
  await page.click('#hide-all');
  await page.click('#draw-obstacles');
  await expect.poll(function () { return stageHasInk(page); }).toBe(false);

  await dragBox(page);
  await expect.poll(function () { return stageHasInk(page); }).toBe(true);

  // The server saved it, so the page gets it back on its own.
  await page.reload();
  await expect(page.locator('#view-room')).toBeVisible();
  await page.click('#hide-all');
  await page.click('#draw-obstacles');
  await expect.poll(function () { return stageHasInk(page); }).toBe(true);
});
