// Accessibility: labels, live regions, the room's chat history, and voice mode.

import { expect, test, type Page } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

// Replaces the browser's speech engine with one that records what was said, so
// the tests assert on the real calls without a word being spoken out loud.
async function recordSpeech(page: Page): Promise<void> {
  await page.addInitScript(function () {
    const spoken: string[] = [];
    (window as unknown as { spokenLines: string[] }).spokenLines = spoken;
    function FakeUtterance(this: { text: string }, text: string) {
      this.text = text;
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: FakeUtterance,
      configurable: true,
      writable: true
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak: function (said: { text: string }) { spoken.push(said.text); },
        cancel: function () { spoken.length = 0; }
      },
      configurable: true,
      writable: true
    });
  });
}

function spokenLines(page: Page): Promise<string[]> {
  return page.evaluate(function () {
    return (window as unknown as { spokenLines: string[] }).spokenLines.slice();
  });
}

test('every box on the page has a label', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel(/Username/)).toBeVisible();
  await expect(page.getByLabel(/Password/)).toBeVisible();

  await signUp(page);
  await expect(page.getByLabel('Your name')).toBeVisible();
  await expect(page.getByLabel(/Room ID/)).toBeVisible();
});

test('notes and the chat history are announced as they change', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('#note')).toHaveAttribute('role', 'status');
  await expect(page.locator('#note')).toHaveAttribute('aria-live', 'polite');

  await joinRoom(page);
  await expect(page.locator('#chat-log')).toHaveAttribute('role', 'log');
  await expect(page.locator('#chat-log')).toHaveAttribute('aria-live', 'polite');
});

test('the tabs and the chosen hippo say which one is picked', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#tab-login')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#tab-signup').click();
  await expect(page.locator('#tab-signup')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#tab-login')).toHaveAttribute('aria-selected', 'false');

  await signUp(page);
  await joinRoom(page);
  const floaty = page.locator('#pet-list .pet-item[data-shape="ghost"]');
  await floaty.click();
  await expect(floaty).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pet-list .pet-item[data-shape="dog"]')).toHaveAttribute('aria-pressed', 'false');
});

test('moving to the next step puts the focus on its heading', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('#join-heading')).toBeFocused();
  await joinRoom(page);
  await expect(page.locator('#room-heading')).toBeFocused();
});

test('the chat history records joining and what is said', async ({ page }) => {
  await signUp(page);
  const roomId = await joinRoom(page);
  await expect(page.locator('#chat-log')).toContainText('You joined room ' + roomId);

  await page.locator('.mm-chat-form input').fill('hello room');
  await page.locator('.mm-chat-send').click();
  await expect(page.locator('#chat-log')).toContainText('You: hello room');
});

test('the chat history names the other person and records them leaving', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    await signUp(ana);
    const roomId = await joinRoom(ana);
    const boName = await signUp(bo);
    await joinRoom(bo, roomId);

    await expect(ana.locator('#chat-log')).toContainText(boName + ' joined the room.');

    await bo.locator('.mm-chat-form input').fill('hi ana');
    await bo.locator('.mm-chat-send').click();
    await expect(ana.locator('#chat-log')).toContainText(boName + ': hi ana');

    await bo.locator('#leave').click();
    await expect(ana.locator('#chat-log')).toContainText(boName + ' left the room.');
  } finally {
    await first.close();
    await second.close();
  }
});

test('voice mode is off until it is turned on, and then it reads the room', async ({ page }) => {
  await recordSpeech(page);
  await signUp(page);
  await joinRoom(page);

  // Off by default: a screen reader user hears the live regions instead, and
  // two voices at once would talk over each other.
  await expect(page.locator('#voice-toggle')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.mm-chat-form input').fill('quiet line');
  await page.locator('.mm-chat-send').click();
  await expect(page.locator('#chat-log')).toContainText('You: quiet line');
  expect(await spokenLines(page)).toHaveLength(0);

  await page.locator('#voice-toggle').click();
  await expect(page.locator('#voice-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#voice-toggle')).toHaveText('Voice on');

  await page.locator('.mm-chat-form input').fill('spoken line');
  await page.locator('.mm-chat-send').click();
  await expect.poll(function () { return spokenLines(page); }).toContain('You: spoken line');
});

test('voice mode reads a box when you tab into it', async ({ page }) => {
  await recordSpeech(page);
  await signUp(page);
  await page.locator('#voice-toggle').click();

  await page.locator('#room').focus();
  await expect.poll(async function () {
    return (await spokenLines(page)).join(' | ');
  }).toContain('Room ID');
});

test('voice mode never reads a password back', async ({ page }) => {
  await recordSpeech(page);
  await page.goto('/');
  await page.locator('#voice-toggle').click();

  await page.locator('#account-pass').fill('hippo-password-1');
  await page.locator('#account-name').focus();
  await page.locator('#account-pass').focus();

  const said = (await spokenLines(page)).join(' | ');
  expect(said).toContain('Password');
  expect(said).toContain('filled in');
  expect(said).not.toContain('hippo-password-1');
});

test('turning voice off stops it reading', async ({ page }) => {
  await recordSpeech(page);
  await signUp(page);
  await joinRoom(page);

  await page.locator('#voice-toggle').click();
  await page.locator('#voice-toggle').click();
  await expect(page.locator('#voice-toggle')).toHaveText('Voice off');

  await page.locator('.mm-chat-form input').fill('after it is off');
  await page.locator('.mm-chat-send').click();
  await expect(page.locator('#chat-log')).toContainText('after it is off');
  expect((await spokenLines(page)).join(' | ')).not.toContain('after it is off');
});
