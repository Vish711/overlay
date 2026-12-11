// Step 1 of the page: making an account and signing in.

import { expect, test } from '@playwright/test';
import { freshName, logIn, PASSWORD, SETTLED, signUp } from './helpers.js';

test('a new window starts at the sign-in step', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#view-auth')).toBeVisible();
  await expect(page.locator('#view-join')).toBeHidden();
  await expect(page.locator('#view-room')).toBeHidden();
  await expect(page.locator('#account-signed-in')).toBeHidden();
});

test('the tabs swap which button is offered', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#log-in')).toBeVisible();
  await expect(page.locator('#sign-up')).toBeHidden();

  await page.locator('#tab-signup').click();
  await expect(page.locator('#sign-up')).toBeVisible();
  await expect(page.locator('#log-in')).toBeHidden();
  await expect(page.locator('#account-pass')).toHaveAttribute('autocomplete', 'new-password');

  await page.locator('#tab-login').click();
  await expect(page.locator('#log-in')).toBeVisible();
  await expect(page.locator('#account-pass')).toHaveAttribute('autocomplete', 'current-password');
});

test('a short password is refused on the page', async ({ page }) => {
  await page.goto('/');
  await page.locator('#account-name').fill(freshName());
  await page.locator('#account-pass').fill('short');
  await page.locator('#log-in').click();
  await expect(page.locator('#account-note')).toContainText('at least 8 characters');
  await expect(page.locator('#view-auth')).toBeVisible();
});

test('an empty form says what is missing', async ({ page }) => {
  await page.goto('/');
  await page.locator('#log-in').click();
  await expect(page.locator('#account-note')).toContainText('username and password');
});

test('signing up moves to the room step and names the account', async ({ page }) => {
  const name = await signUp(page);
  await expect(page.locator('#account-who')).toHaveText(name);
  await expect(page.locator('#account-signed-in')).toBeVisible();
  await expect(page.locator('#view-auth')).toBeHidden();
});

test('the same username cannot be taken twice', async ({ page }) => {
  const name = await signUp(page);
  await page.locator('#sign-out').click();
  await expect(page.locator('#view-auth')).toBeVisible();

  await page.locator('#tab-signup').click();
  await page.locator('#account-name').fill(name);
  await page.locator('#account-pass').fill(PASSWORD);
  await page.locator('#sign-up').click();
  await expect(page.locator('#account-note')).not.toBeEmpty();
  await expect(page.locator('#view-auth')).toBeVisible();
});

test('a wrong password does not sign you in', async ({ page }) => {
  const name = await signUp(page);
  await page.locator('#sign-out').click();

  await page.locator('#account-name').fill(name);
  await page.locator('#account-pass').fill('not-the-password');
  await page.locator('#log-in').click();
  await expect(page.locator('#account-note')).not.toBeEmpty();
  await expect(page.locator('#view-auth')).toBeVisible();
});

test('logging back in works, and the password box is emptied', async ({ page }) => {
  const name = await signUp(page);
  await page.locator('#sign-out').click();

  await page.locator('#account-name').fill(name);
  await page.locator('#account-pass').fill(PASSWORD);
  await page.locator('#log-in').click();
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#account-pass')).toHaveValue('');
});

test('Enter in the password box signs you in', async ({ page }) => {
  const name = freshName();
  await page.goto('/');
  await page.locator('#tab-signup').click();
  await page.locator('#account-name').fill(name);
  await page.locator('#account-pass').fill(PASSWORD);
  await page.locator('#account-pass').press('Enter');
  await expect(page.locator('#view-join')).toBeVisible();
});

test('an account the server already has can log in', async ({ page }) => {
  await logIn(page, SETTLED);
  await expect(page.locator('#account-who')).toHaveText(SETTLED);
  await expect(page.locator('#view-join')).toBeVisible();
});

test('a reload keeps you signed in', async ({ page }) => {
  const name = await signUp(page);
  await page.reload();
  await expect(page.locator('#view-join')).toBeVisible();
  await expect(page.locator('#account-who')).toHaveText(name);
});

test('signing out goes back to the sign-in step', async ({ page }) => {
  await signUp(page);
  await page.locator('#sign-out').click();
  await expect(page.locator('#view-auth')).toBeVisible();
  await expect(page.locator('#account-signed-in')).toBeHidden();
  await page.reload();
  await expect(page.locator('#view-auth')).toBeVisible();
});
