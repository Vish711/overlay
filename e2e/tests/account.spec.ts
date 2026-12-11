// Accounts: signing up, the password rules, logging in, staying signed in, and signing out.
// Each test opens its own window, so they don't depend on each other.

import { test, expect, type Page } from '@playwright/test';
import { joinRoom, openRoomPage, PASSWORD, reload, signUp, uniqueName } from './helpers';

const note = (page: Page) => page.locator('#account-note');
const signedIn = (page: Page) => page.locator('#account-signed-in');
const signedOut = (page: Page) => page.locator('#account-signed-out');

async function tryAccount(page: Page, button: '#sign-up' | '#log-in', username: string, password: string): Promise<void> {
  // The sign-in card has two tabs, and only the chosen one's button is shown.
  await page.click(button === '#sign-up' ? '#tab-signup' : '#tab-login');
  await page.fill('#account-name', username);
  await page.fill('#account-pass', password);
  await page.click(button);
}

test('a new account signs in straight away and shows its name', async function ({ browser }) {
  const page = await openRoomPage(browser);
  const name = uniqueName('newbie');
  await expect(signedOut(page)).toBeVisible();
  await signUp(page, name);
  await expect(page.locator('#account-who')).toHaveText(name);
  await expect(signedOut(page)).toBeHidden();
  // The password box is cleared once it has been used.
  await expect(page.locator('#account-pass')).toHaveValue('');
  await page.context().close();
});

test('sign-up refuses weak passwords and says why, and stays signed out', async function ({ browser }) {
  const page = await openRoomPage(browser);
  const name = uniqueName('picky');
  const cases: Array<[string, string]> = [
    ['short', 'Passwords need at least 8 characters.'],
    ['password123', 'That password is too easy to guess.'],
    ['qwertyuiop', 'That password is too easy to guess.'],
    [name + ' rocks', 'The password cannot include your username.'],
    ['i love mottomotto', 'The password cannot include MottoMotto.'],
  ];
  for (const [password, why] of cases) {
    await tryAccount(page, '#sign-up', name, password);
    await expect(note(page), 'password ' + JSON.stringify(password)).toHaveText(why);
    await expect(signedIn(page)).toBeHidden();
  }
  await page.context().close();
});

test('sign-up refuses a bad username, and one that is already taken', async function ({ browser }) {
  const page = await openRoomPage(browser);
  await tryAccount(page, '#sign-up', 'no spaces!', PASSWORD);
  await expect(note(page)).toHaveText('Usernames are 3 to 20 letters, numbers, or underscores.');
  await expect(signedIn(page)).toBeHidden();

  const name = uniqueName('taken');
  const first = await openRoomPage(browser);
  await signUp(first, name);
  await tryAccount(page, '#sign-up', name, PASSWORD);
  await expect(note(page)).toHaveText('That username is taken.');
  await expect(signedIn(page)).toBeHidden();
  await page.context().close();
  await first.context().close();
});

test('logging in needs the right password', async function ({ browser }) {
  const name = uniqueName('returning');
  const maker = await openRoomPage(browser);
  await signUp(maker, name);
  await maker.context().close();

  const page = await openRoomPage(browser);
  await tryAccount(page, '#log-in', name, 'not the right one');
  await expect(note(page)).toHaveText('Wrong username or password.');
  await expect(signedIn(page)).toBeHidden();

  await tryAccount(page, '#log-in', name, PASSWORD);
  await expect(signedIn(page)).toBeVisible();
  await expect(page.locator('#account-who')).toHaveText(name);
  await expect(note(page)).toHaveText('');
  await page.context().close();
});

test('an empty username or password is caught before anything is sent', async function ({ browser }) {
  const page = await openRoomPage(browser);
  await tryAccount(page, '#log-in', '', '');
  await expect(note(page)).toHaveText('Type a username and password.');
  await page.context().close();
});

test('you stay signed in after a reload', async function ({ browser }) {
  const page = await openRoomPage(browser);
  const name = uniqueName('stays');
  await signUp(page, name);
  await reload(page);
  await expect(signedIn(page)).toBeVisible();
  await expect(page.locator('#account-who')).toHaveText(name);
  await page.context().close();
});

test('signing out leaves the room, clears the page, and stays signed out after a reload', async function ({ browser }) {
  const page = await openRoomPage(browser);
  await signUp(page, uniqueName('leaver'));
  await joinRoom(page);
  await expect(page.locator('#room-info')).toContainText('In room');

  await page.click('#sign-out');
  await expect(signedOut(page)).toBeVisible();
  await expect(page.locator('#note')).toHaveText('You signed out.');
  await expect(page.locator('#room-info')).toHaveText('');
  await expect(page.locator('.mm-chat-form input')).toBeDisabled();

  await reload(page);
  await expect(signedOut(page)).toBeVisible();
  await page.context().close();
});
