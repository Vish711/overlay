// The chat box and hippo reactions, with two people in one room: Ann (window A) and Bea (window B).
// The tests run in order and share the two windows.

import { test, expect, type Page } from '@playwright/test';
import {
  joinRoom, lookAtStage, messages, openRoomPage, pickHippo, reload, say, signUp, uniqueName, waitForMessage,
} from './helpers';

test.describe.configure({ mode: 'serial' });

let A: Page;
let B: Page;
let aId = '';
let bId = '';
let roomId = '';
const annName = uniqueName('ann');
const beaName = uniqueName('bea');

const chatBox = (page: Page) => page.locator('.mm-chat');
const chatInput = (page: Page) => page.locator('.mm-chat-form input');
const chatNote = (page: Page) => page.locator('.mm-chat-note');

// The chat box's spot, as its style says: left and bottom, in pixels.
async function chatSpot(page: Page): Promise<string> {
  return chatBox(page).evaluate(function (el) { return (el as HTMLElement).style.left + '/' + (el as HTMLElement).style.bottom; });
}

test.beforeAll(async function ({ browser }) {
  A = await openRoomPage(browser);
  B = await openRoomPage(browser);
});

test.afterAll(async function () {
  await A.context().close();
  await B.context().close();
});

test('the chat box starts in the bottom-left corner, turned off until you join a room', async function () {
  const box = await chatBox(A).boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.x - 12)).toBeLessThanOrEqual(1);
  expect(Math.abs(800 - (box!.y + box!.height) - 12)).toBeLessThanOrEqual(1);
  await expect(chatInput(A)).toBeDisabled();
});

test('two people sign up and join the same room, and the chat box turns on', async function () {
  await signUp(A, annName);
  roomId = await joinRoom(A);
  expect(roomId).toMatch(/^room-[0-9a-f]+$/);
  await signUp(B, beaName);
  expect(await joinRoom(B, roomId)).toBe(roomId);
  await expect(chatInput(A)).toBeEnabled();
  aId = await A.evaluate(function () { return JSON.parse(localStorage.getItem('overlay-state') || '{}').userId; });
  bId = await B.evaluate(function () { return JSON.parse(localStorage.getItem('overlay-state') || '{}').userId; });
  // The To menu offers the other person, for a private line.
  await expect(A.locator('.mm-chat-form option[value="' + bId + '"]')).toHaveCount(1);
});

test('Huggy: a line reaches the other person, and hearts float up beside the chat box', async function () {
  await pickHippo(A, 'heart');
  await A.waitForTimeout(300);
  await say(A, 'hello friends');
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.userId === aId && m.text === 'hello friends'; });
  await expect(A.locator('.mm-chat-float.heart svg')).toHaveCount(3, { timeout: 1500 });
  await expect(chatInput(A)).toHaveValue('');
});

test('Snoozy: z\'s float up beside the chat box, and every float is cleaned up afterwards', async function () {
  await say(B, 'nap time');
  await expect(B.locator('.mm-chat-float.z')).toHaveCount(3, { timeout: 1500 });
  await expect(A.locator('.mm-chat-float')).toHaveCount(0, { timeout: 4000 });
});

test('picking a different hippo does not send your last line again', async function () {
  await B.evaluate(function () { window.__msgs.length = 0; });
  await pickHippo(A, 'dog');
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.userId === aId && m.shape === 'dog'; });
  expect((await messages(B)).some(function (m) { return m.text === 'hello friends'; })).toBe(false);
});

test('Zoomy: no floats beside the chat box', async function () {
  await say(A, 'woof');
  await waitForMessage(B, function (m) { return m.text === 'woof'; });
  await A.waitForTimeout(400);
  await expect(A.locator('.mm-chat-float')).toHaveCount(0);
});

test('a private line reaches the chosen person, marked as private', async function () {
  await say(A, 'just for you', bId);
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.text === 'just for you' && m.toName === beaName; });
});

test('hidden and text-reversing characters are taken out of a line', async function () {
  await say(A, 'pay​pal ‮abc');
  await waitForMessage(B, function (m) { return m.type === 'pet' && m.text === 'paypal abc'; });
});

test('a flood of lines: only 5 of 7 arrive, and only the sender is told to slow down', async function () {
  await A.waitForTimeout(5200);   // let the last few lines age out of the limit
  await B.evaluate(function () { window.__msgs.length = 0; });
  for (let i = 0; i < 7; i++) await say(A, 'flood ' + i);
  await A.waitForTimeout(800);
  const arrived = (await messages(B)).filter(function (m) { return m.type === 'pet' && /^flood /.test(m.text || ''); });
  expect(arrived.length).toBe(5);
  await expect(chatNote(A)).toContainText(/slow down/i);
});

test('Esc stops typing', async function () {
  await chatInput(A).focus();
  await expect(chatBox(A)).toHaveClass(/typing/);
  await A.keyboard.press('Escape');
  await expect(chatBox(A)).not.toHaveClass(/typing/);
  await expect(chatInput(A)).not.toBeFocused();
});

test('dragging the hippo on the chat box moves it, and it cannot leave the screen', async function () {
  const grip = (await A.locator('.mm-chat-grip').boundingBox())!;
  const gx = grip.x + grip.width / 2;
  const gy = grip.y + grip.height / 2;
  await A.mouse.move(gx, gy);
  await A.mouse.down();
  for (let i = 1; i <= 5; i++) await A.mouse.move(gx + i * 60, gy - i * 40);
  await A.mouse.up();
  const moved = await chatSpot(A);
  const [left, bottom] = moved.split('/').map(function (v) { return parseInt(v, 10); });
  expect(Math.abs(left - 312)).toBeLessThanOrEqual(2);
  expect(Math.abs(bottom - 212)).toBeLessThanOrEqual(2);

  // Drag to the top-right corner of the window: that asks for a spot off the screen, since
  // the grip is at the box's left end. (Firefox drops a mouse release far outside the window,
  // so the drag stays inside it.)
  const grip2 = (await A.locator('.mm-chat-grip').boundingBox())!;
  await A.mouse.move(grip2.x + grip2.width / 2, grip2.y + grip2.height / 2);
  await A.mouse.down();
  for (let i = 1; i <= 5; i++) await A.mouse.move(grip2.x + (1279 - grip2.x) * i / 5, grip2.y + (1 - grip2.y) * i / 5);
  await A.mouse.up();
  const box = (await chatBox(A).boundingBox())!;
  expect(box.x + box.width, 'pulled back to the right edge').toBeGreaterThan(1280 - 40);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  expect(box.y + box.height).toBeLessThanOrEqual(800);
});

test('the chat box remembers its spot after a reload, comes back after a note, and goes back to the corner', async function () {
  const before = await chatSpot(A);
  const saved = await A.evaluate(function () { return localStorage.getItem('overlay-chat-room'); });
  await reload(A);
  // The page rejoins the room (Bea is still in it, so it is still open).
  await expect(chatInput(A)).toBeEnabled({ timeout: 6000 });
  // A note above the bar can push it while it shows. Wait for any note to clear.
  await expect(chatNote(A)).toHaveText('', { timeout: 7000 });
  expect(await chatSpot(A)).toBe(before);
  expect(await A.evaluate(function () { return localStorage.getItem('overlay-chat-room'); })).toBe(saved);

  // Sending an empty line shows a note. When it goes, the box is back where it was.
  await A.locator('.mm-chat-form').evaluate(function (form) { (form as HTMLFormElement).requestSubmit(); });
  await expect(chatNote(A)).not.toHaveText('', { timeout: 1000 });
  await expect(chatNote(A)).toHaveText('', { timeout: 7000 });
  expect(await chatSpot(A)).toBe(before);

  await A.click('.mm-chat-corner');
  expect(await chatSpot(A)).toBe('12px/12px');
});

test('right-clicking your hippo hides it, the button says "Show my pet", and clicking it brings it back', async function () {
  await expect(A.locator('#room-info')).toContainText(roomId, { timeout: 6000 });
  await A.waitForTimeout(1500);
  // Zoomy's body color, so the click lands on Ann's own hippo.
  const seen = await lookAtStage(A, [0x9c, 0x7e, 0x6a]);
  expect(seen.pet, 'Ann\'s hippo is on the stage').not.toBeNull();
  await A.mouse.click(seen.pet!.x, seen.pet!.y, { button: 'right' });
  await expect(A.locator('#clear-pets')).toHaveText('Show my pet', { timeout: 2000 });
  await waitForMessage(B, function (m) { return m.type === 'remove' && m.id === aId; });
  await A.click('#clear-pets');
  await expect(A.locator('#clear-pets')).toHaveText('Hide my pet');
});
