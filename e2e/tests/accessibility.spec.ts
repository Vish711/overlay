// Labels, live regions, the room's chat history, and voice mode.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp, uniqueName } from './helpers';
import { recordSpeech, spokenLines, start, startInRoom, startSignedIn } from './steps';

test('every box on the page has a label', async ({ page }) => {
  await start(page);
  await expect(page.getByLabel(/Username/)).toBeVisible();
  await expect(page.getByLabel(/Password/)).toBeVisible();

  await startSignedIn(page, 'labels');
  await expect(page.getByLabel('Your name')).toBeVisible();
  await expect(page.getByLabel(/Room ID/)).toBeVisible();
});

test('notes and the chat history are announced as they change', async ({ page }) => {
  await startSignedIn(page, 'live');
  await expect(page.locator('#note')).toHaveAttribute('role', 'status');
  await expect(page.locator('#note')).toHaveAttribute('aria-live', 'polite');

  await joinRoom(page);
  await expect(page.locator('#chat-log')).toHaveAttribute('role', 'log');
  await expect(page.locator('#chat-log')).toHaveAttribute('aria-live', 'polite');
});

test('the tabs and the chosen hippo say which one is picked', async ({ page }) => {
  await start(page);
  await expect(page.locator('#tab-login')).toHaveAttribute('aria-selected', 'true');
  await page.click('#tab-signup');
  await expect(page.locator('#tab-signup')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tab-login')).toHaveAttribute('aria-selected', 'false');

  await startInRoom(page, 'pressed');
  const floaty = page.locator('#pet-list .pet-item[data-shape="ghost"]');
  await floaty.click();
  await expect(floaty).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pet-list .pet-item[data-shape="dog"]')).toHaveAttribute('aria-pressed', 'false');
});

test('moving to the next step puts the focus on its heading', async ({ page }) => {
  await startSignedIn(page, 'focus');
  await expect(page.locator('#join-heading')).toBeFocused();
  await joinRoom(page);
  await expect(page.locator('#room-heading')).toBeFocused();
});

test('the chat history records joining and what is said', async ({ page }) => {
  const { roomId } = await startInRoom(page, 'history');
  await expect(page.locator('#chat-log')).toContainText('You joined room ' + roomId);

  await page.fill('.mm-chat-form input', 'hello room');
  await page.click('.mm-chat-send');
  await expect(page.locator('#chat-log')).toContainText('You: hello room');
});

test('the chat history names the other person and records them leaving', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    const { roomId } = await startInRoom(ana, 'anahist');
    await start(bo);
    const boName = uniqueName('bohist');
    await signUp(bo, boName);
    await joinRoom(bo, roomId);

    await expect(ana.locator('#chat-log')).toContainText(boName + ' joined the room.');

    await bo.fill('.mm-chat-form input', 'hi there');
    await bo.click('.mm-chat-send');
    await expect(ana.locator('#chat-log')).toContainText(boName + ': hi there');

    await bo.click('#leave');
    await expect(ana.locator('#chat-log')).toContainText(boName + ' left the room.');
  } finally {
    await first.close();
    await second.close();
  }
});

test('voice mode is off until it is turned on, and then it reads the room', async ({ page }) => {
  await recordSpeech(page);
  await startInRoom(page, 'voice');

  // Off by default: someone already running a screen reader would hear two voices.
  await expect(page.locator('#voice-toggle')).toHaveAttribute('aria-pressed', 'false');
  await page.fill('.mm-chat-form input', 'quiet line');
  await page.click('.mm-chat-send');
  await expect(page.locator('#chat-log')).toContainText('You: quiet line');
  expect(await spokenLines(page)).toHaveLength(0);

  await page.click('#voice-toggle');
  await expect(page.locator('#voice-toggle')).toHaveText('Voice on');

  await page.fill('.mm-chat-form input', 'spoken line');
  await page.click('.mm-chat-send');
  await expect.poll(function () { return spokenLines(page); }).toContain('You: spoken line');
});

test('voice mode reads a box when you tab into it', async ({ page }) => {
  await recordSpeech(page);
  await startSignedIn(page, 'voicebox');
  await page.click('#voice-toggle');

  await page.locator('#room').focus();
  await expect.poll(async function () {
    return (await spokenLines(page)).join(' | ');
  }).toContain('Room ID');
});

test('voice mode never reads a password back', async ({ page }) => {
  await recordSpeech(page);
  await start(page);
  await page.click('#voice-toggle');

  await page.fill('#account-pass', 'violet harbor kite 42');
  await page.locator('#account-name').focus();
  await page.locator('#account-pass').focus();

  const said = (await spokenLines(page)).join(' | ');
  expect(said).toContain('Password');
  expect(said).toContain('filled in');
  expect(said).not.toContain('violet harbor kite 42');
});

test('turning voice off stops it reading', async ({ page }) => {
  await recordSpeech(page);
  await startInRoom(page, 'voiceoff');

  await page.click('#voice-toggle');
  await page.click('#voice-toggle');
  await expect(page.locator('#voice-toggle')).toHaveText('Voice off');

  await page.fill('.mm-chat-form input', 'after it is off');
  await page.click('.mm-chat-send');
  await expect(page.locator('#chat-log')).toContainText('after it is off');
  expect((await spokenLines(page)).join(' | ')).not.toContain('after it is off');
});
