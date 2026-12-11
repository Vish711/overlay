// Picking a hippo, and the two hide buttons.

import { expect, test } from '@playwright/test';
import { startInRoom } from './steps';

test('six hippos are offered, with one picked already', async ({ page }) => {
  await startInRoom(page, 'pets');
  await expect(page.locator('#pet-list .pet-item')).toHaveCount(6);
  await expect(page.locator('#pet-list .pet-item.selected')).toHaveCount(1);
});

test('clicking a hippo picks it, and the pick survives a reload', async ({ page }) => {
  await startInRoom(page, 'pick');
  const dreamy = page.locator('#pet-list .pet-item[data-shape="star"]');
  await dreamy.click();
  await expect(dreamy).toHaveClass(/selected/);
  await expect(page.locator('#pet-list .pet-item.selected')).toHaveCount(1);

  await page.reload();
  await expect(page.locator('#pet-list .pet-item[data-shape="star"]')).toHaveClass(/selected/);
});

test('hide my pet turns into show my pet', async ({ page }) => {
  await startInRoom(page, 'hide');
  const button = page.locator('#clear-pets');
  await expect(button).toHaveText('Hide my pet');
  await button.click();
  await expect(button).toHaveText('Show my pet');
  await button.click();
  await expect(button).toHaveText('Hide my pet');
});

test('hide all pets clears this screen only, and H does the same', async ({ page }) => {
  await startInRoom(page, 'hideall');
  const button = page.locator('#hide-all');
  await expect(button).toHaveText('Hide all pets');
  await button.click();
  await expect(button).toHaveText('Show pets');
  await button.click();
  await expect(button).toHaveText('Hide all pets');

  await page.locator('body').press('h');
  await expect(button).toHaveText('Show pets');
  await page.locator('body').press('h');
  await expect(button).toHaveText('Hide all pets');
});
