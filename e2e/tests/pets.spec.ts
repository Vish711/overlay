// Hippos: picking one, clicking yours to switch, commands, and hiding every hippo on your screen.
// Ann (window A) and Bea (window B) share one room. The tests run in order.

import { test, expect, type Page } from '@playwright/test';
import {
  HIPPO_COLORS, hippoShown, joinRoom, lookAtStage, messages, myUserId, openRoomPage, pickHippo, say,
  signUp, uniqueName, waitForMessage,
} from './helpers';

test.describe.configure({ mode: 'serial' });

let A: Page;
let B: Page;
let aId = '';

test.beforeAll(async function ({ browser }) {
  A = await openRoomPage(browser);
  B = await openRoomPage(browser);
  await signUp(A, uniqueName('ann'));
  const roomId = await joinRoom(A);
  await signUp(B, uniqueName('bea'));
  await joinRoom(B, roomId);
  aId = await myUserId(A);
  await pickHippo(B, 'cat');
});

test.afterAll(async function () {
  await A.context().close();
  await B.context().close();
});

test('the hippo list has all six hippos', async function () {
  const shapes = await A.locator('.pet-item').evaluateAll(function (items) {
    return items.map(function (el) { return (el as HTMLElement).dataset.shape; });
  });
  expect(shapes.sort()).toEqual(['cat', 'dog', 'fire', 'ghost', 'heart', 'star']);
  await expect(A.locator('.pet-item[data-shape=star] .pet-name')).toHaveText('Dreamy');
});

test('picking a hippo marks it, and your friend sees that hippo', async function () {
  await pickHippo(A, 'fire');
  await expect(A.locator('.pet-item[data-shape=fire]')).toHaveClass(/selected/);
  await expect(A.locator('.pet-item.selected')).toHaveCount(1);
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.userId === aId && m.shape === 'fire'; });
  await expect.poll(function () { return hippoShown(B, 'fire'); }, { message: 'Bea sees Wiggles' }).toBe(true);
});

test('clicking your own hippo on the screen switches to the next one', async function () {
  await expect.poll(function () { return hippoShown(A, 'fire'); }).toBe(true);
  // A quick click (no drag) on the hippo itself. The page ignores a press on a hippo that is
  // over a button or text box (that keeps the button working), and Bea's hippo could be on
  // top of Ann's, so wait for a moment when it is over open space, and retry.
  const star = A.locator('.pet-item[data-shape=star]');
  for (let attempt = 0; attempt < 40; attempt++) {
    const seen = await lookAtStage(A, HIPPO_COLORS.fire);
    if (seen.pet) {
      const open = await A.evaluate(function (p) {
        const el = document.elementFromPoint(p.x, p.y);
        return !!el && !el.closest('button, input, select, textarea, a, .mm-chat');
      }, seen.pet);
      if (open) await A.mouse.click(seen.pet.x, seen.pet.y);
    }
    if (await star.evaluate(function (el) { return el.classList.contains('selected'); })) break;
    await A.waitForTimeout(250);
  }
  await expect(star).toHaveClass(/selected/);
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.userId === aId && m.shape === 'star'; });
});

test('a command word goes to the room as an order, and other lines as plain talk', async function () {
  await B.evaluate(function () { window.__msgs.length = 0; });
  await say(A, 'dance');
  const order = await waitForMessage(B, function (m) { return m.type === 'pet' && m.userId === aId && m.text === 'dance'; });
  expect(order.action).toBe('dance');
  await say(A, 'what a nice day');
  const talk = await waitForMessage(B, function (m) { return m.type === 'pet' && m.text === 'what a nice day'; });
  expect(talk.action || 'say').toBe('say');
});

test('Hide all pets clears every hippo from your screen only, and brings them back', async function () {
  await B.evaluate(function () { window.__msgs.length = 0; });
  await expect.poll(function () { return hippoShown(A, 'cat'); }, { message: 'Ann sees Bea\'s Snoozy first' }).toBe(true);
  await A.click('#hide-all');
  await expect(A.locator('#hide-all')).toHaveText('Show pets');
  await expect.poll(async function () {
    return (await hippoShown(A, 'cat')) || (await hippoShown(A, 'star'));
  }, { message: 'no hippo on Ann\'s screen' }).toBe(false);
  // Bea still sees Ann's hippo, and nothing was sent to the room.
  expect(await hippoShown(B, 'star')).toBe(true);
  expect((await messages(B)).some(function (m) { return m.type === 'remove'; })).toBe(false);

  await A.click('#hide-all');
  await expect(A.locator('#hide-all')).toHaveText('Hide all pets');
  await expect.poll(function () { return hippoShown(A, 'cat'); }).toBe(true);
});

test('the H key hides and shows every hippo, but typing an h in the chat box does not', async function () {
  await A.locator('body').click({ position: { x: 5, y: 5 } });
  await A.keyboard.press('h');
  await expect(A.locator('#hide-all')).toHaveText('Show pets');
  await A.keyboard.press('h');
  await expect(A.locator('#hide-all')).toHaveText('Hide all pets');

  await A.locator('.mm-chat-form input').fill('');
  await A.locator('.mm-chat-form input').press('h');
  await expect(A.locator('.mm-chat-form input')).toHaveValue('h');
  await expect(A.locator('#hide-all')).toHaveText('Hide all pets');
  await A.keyboard.press('Escape');
});
