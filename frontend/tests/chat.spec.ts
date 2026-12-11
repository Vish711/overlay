// The chat box in the bottom-left corner.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

test('the chat box waits for a room, then opens', async ({ page }) => {
  await signUp(page);
  const input = page.locator('.mm-chat-form input');
  await expect(input).toHaveAttribute('placeholder', 'Join a room to chat');
  await joinRoom(page);
  await expect(input).toHaveAttribute('placeholder', 'Message your room');
});

test('a sent line says who it went to', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await page.locator('.mm-chat-form input').fill('hello room');
  await page.locator('.mm-chat-send').click();
  await expect(page.locator('#note')).toContainText('Sending to everyone');
  await expect(page.locator('.mm-chat-form input')).toHaveValue('');
});

test('the chat box cannot send until you are in a room', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('.mm-chat-form input')).toBeDisabled();
  await expect(page.locator('.mm-chat-send')).toBeDisabled();
  await joinRoom(page);
  await expect(page.locator('.mm-chat-form input')).toBeEnabled();
  await expect(page.locator('.mm-chat-send')).toBeEnabled();
});

test('an empty line is not sent', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);

  // The chat box turns an empty line down itself, in its own note. The server
  // writes to that note too (it warns about homes), so watch every note the box
  // shows instead of only the one left at the end.
  await page.evaluate(function () {
    const note = document.querySelector('.mm-chat-note');
    if (!note) return;
    const seen: string[] = [];
    (window as unknown as { noteLog: string[] }).noteLog = seen;
    new MutationObserver(function () {
      seen.push(note.textContent || '');
    }).observe(note, { childList: true, characterData: true, subtree: true });
  });

  await page.locator('.mm-chat-send').click();
  await expect.poll(function () {
    return page.evaluate(function () {
      return (window as unknown as { noteLog: string[] }).noteLog.join(' | ');
    });
  }).toContain('Type a message first');

  // Nothing went to the room: the pet never said anything.
  await expect(page.locator('#note')).not.toContainText('is saying it');
});

test('the send list starts at Everyone', async ({ page }) => {
  await signUp(page);
  await joinRoom(page);
  await expect(page.locator('.mm-chat-form select option').first()).toHaveText('Everyone');
});
