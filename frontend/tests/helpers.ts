// Steps that most tests need: make an account, and join a room.

import { expect, type Page } from '@playwright/test';
import { PASSWORD, SETTLED } from './fixtures.mjs';

export { PASSWORD, SETTLED };

let made = 0;

// A username no other test has used. The server keeps accounts for the whole run.
export function freshName(): string {
  made += 1;
  return 'e2e' + Date.now().toString(36).slice(-6) + made;
}

// Sign up, and wait for the page to reach the room-picking step.
export async function signUp(page: Page, username = freshName()): Promise<string> {
  await page.goto('/');
  await page.locator('#tab-signup').click();
  await page.locator('#account-name').fill(username);
  await page.locator('#account-pass').fill(PASSWORD);
  await page.locator('#sign-up').click();
  await expect(page.locator('#view-join')).toBeVisible();
  return username;
}

// Sign in to an account the server already has, rather than making a new one.
export async function logIn(page: Page, username: string): Promise<void> {
  await page.goto('/');
  await page.locator('#account-name').fill(username);
  await page.locator('#account-pass').fill(PASSWORD);
  await page.locator('#log-in').click();
  await expect(page.locator('#view-join')).toBeVisible();
}

// Join a room and return its id. A blank id asks the server for a new room.
export async function joinRoom(page: Page, roomId = ''): Promise<string> {
  await page.locator('#room').fill(roomId);
  await page.locator('#join').click();
  await expect(page.locator('#view-room')).toBeVisible();
  const shown = await page.locator('#room-info strong').textContent();
  return (shown || '').trim();
}

// True when anything at all is painted on the pet layer. With the pets hidden,
// only the obstacle boxes are drawn, so this says whether a box is on screen.
export function stageHasInk(page: Page): Promise<boolean> {
  return page.evaluate(function () {
    const canvas = document.getElementById('stage');
    if (!(canvas instanceof HTMLCanvasElement)) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx || canvas.width === 0 || canvas.height === 0) return false;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] !== 0) return true;
    }
    return false;
  });
}

// Drags a rectangle on the empty part of the page, to the left of the cards.
export async function dragBox(page: Page): Promise<void> {
  await page.mouse.move(120, 320);
  await page.mouse.down();
  await page.mouse.move(260, 460, { steps: 12 });
  await page.mouse.up();
}
