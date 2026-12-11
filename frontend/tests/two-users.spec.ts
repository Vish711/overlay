// Two people in one room. Each window is its own browser profile, so they have
// their own account and their own saved state.

import { expect, test } from '@playwright/test';
import { joinRoom, signUp } from './helpers.js';

// The server names each person by their account, so these tests use the
// username each window signed up with.

test('two people in the same room see each other', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    const anaName = await signUp(ana);
    const roomId = await joinRoom(ana);

    const boName = await signUp(bo);
    await joinRoom(bo, roomId);

    await expect(ana.locator('#friends .friend')).toHaveCount(2);
    await expect(ana.locator('#friends')).toContainText(anaName + ' (you)');
    await expect(ana.locator('#friends')).toContainText(boName);
    await expect(bo.locator('#friends')).toContainText(boName + ' (you)');
    await expect(bo.locator('#friends')).toContainText(anaName);

    // Each window can now pick the other person in its chat box.
    await expect(bo.locator('.mm-chat-form select option')).toHaveCount(2);
  } finally {
    await first.close();
    await second.close();
  }
});

test('leaving a room takes you off the other person list', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    await signUp(ana);
    const roomId = await joinRoom(ana);
    const boName = await signUp(bo);
    await joinRoom(bo, roomId);
    await expect(ana.locator('#friends .friend')).toHaveCount(2);

    await bo.locator('#leave').click();
    await expect(ana.locator('#friends .friend')).toHaveCount(1);
    await expect(ana.locator('#note')).toContainText(boName + ' left');
  } finally {
    await first.close();
    await second.close();
  }
});

test('people in different rooms do not see each other', async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const ana = await first.newPage();
  const bo = await second.newPage();

  try {
    await signUp(ana);
    await joinRoom(ana);
    await signUp(bo);
    await joinRoom(bo);

    await expect(ana.locator('#friends .friend')).toHaveCount(1);
    await expect(bo.locator('#friends .friend')).toHaveCount(1);
  } finally {
    await first.close();
    await second.close();
  }
});
