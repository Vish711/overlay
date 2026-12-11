// Picking a hippo, and the two hide buttons.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

test('six hippos are offered, with one picked already', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await expect(page.locator('#pet-list .pet-item')).toHaveCount(6);
  await expect(page.locator('#pet-list .pet-item.selected')).toHaveCount(1);
});

test('clicking a hippo picks it', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  const zoomy = page.locator('#pet-list .pet-item[data-shape="dog"]');
  await zoomy.click();
  await expect(zoomy).toHaveClass(/selected/);
  await expect(page.locator('#pet-list .pet-item.selected')).toHaveCount(1);
});

test('the picked hippo survives a reload', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('#pet-list .pet-item[data-shape="star"]').click();
  await page.reload();
  await expect(page.locator('#pet-list .pet-item[data-shape="star"]')).toHaveClass(/selected/);
});

test('hide my pet turns into show my pet', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  const button = page.locator('#clear-pets');
  await expect(button).toHaveText('Hide my pet');
  await button.click();
  await expect(button).toHaveText('Show my pet');
  await button.click();
  await expect(button).toHaveText('Hide my pet');
});

test('hide all pets turns into show pets', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  const button = page.locator('#hide-all');
  await expect(button).toHaveText('Hide all pets');
  await button.click();
  await expect(button).toHaveText('Show pets');
  await button.click();
  await expect(button).toHaveText('Hide all pets');
});

test('the H key hides and shows the pets too', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('body').press('h');
  await expect(page.locator('#hide-all')).toHaveText('Show pets');
  await page.locator('body').press('h');
  await expect(page.locator('#hide-all')).toHaveText('Hide all pets');
});
