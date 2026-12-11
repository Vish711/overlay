// The full-screen overlay page. In the desktop app this is the clear window
// that floats above everything; in a browser it is a second tab.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

test('the overlay page opens with its own controls', async ({ page, context }) => {
  await signUp(page);
  await joinRoom(page);

  const overlay = await context.newPage();
  await overlay.goto('/overlay');
  await expect(overlay.locator('#overlay')).toBeAttached();
  await expect(overlay.locator('#hide-all')).toBeVisible();
  await expect(overlay.locator('#fill-screen')).toBeVisible();
  // Done only shows while the desktop app has an edit mode on.
  await expect(overlay.locator('#done-edit')).toBeHidden();
  await overlay.close();
});

test('the room page offers a link to the overlay', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await expect(page.locator('#fullpage-link')).toHaveAttribute('href', '/overlay');
});

test('the overlay hides and shows the pets on its own screen', async ({ page, context }) => {
  await signUp(page);
  await joinRoom(page);

  const overlay = await context.newPage();
  await overlay.goto('/overlay');
  const button = overlay.locator('#hide-all');
  await expect(button).toHaveText('Hide all pets');
  await button.click();
  await expect(button).toHaveText('Show pets');
  await overlay.close();
});
