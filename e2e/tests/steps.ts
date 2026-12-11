// Steps for the tests that cover the page's three views, the hippo controls,
// and accessibility. The chat box and the poof have their own files.

import { expect, type Page } from '@playwright/test';
import { joinRoom, PASSWORD, recordMessages, signUp, uniqueName } from './helpers';

// Opens the page and waits until the socket is up.
export async function start(page: Page): Promise<void> {
  // joinRoom reads the messages this records, so it has to run before the page loads.
  await recordMessages(page);
  await page.goto('/');
  await expect(page.locator('#status')).toHaveText('Connected', { timeout: 8000 });
}

// Opens the page, makes an account, and waits for the room step.
export async function startSignedIn(page: Page, base = 'step'): Promise<string> {
  await start(page);
  const username = uniqueName(base);
  await signUp(page, username);
  await expect(page.locator('#view-join')).toBeVisible();
  return username;
}

// Opens the page, makes an account, and joins a room. Returns the name and room id.
export async function startInRoom(page: Page, base = 'step'): Promise<{ username: string; roomId: string }> {
  const username = await startSignedIn(page, base);
  const roomId = await joinRoom(page);
  await expect(page.locator('#view-room')).toBeVisible();
  return { username: username, roomId: roomId };
}

export { PASSWORD, uniqueName };

// True when anything at all is painted on the pet layer. With the hippos hidden,
// only obstacle boxes and home circles are drawn, so this says whether one is there.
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

// Drags a box on the empty strip left of the cards.
export async function dragBox(page: Page): Promise<void> {
  await page.mouse.move(120, 300);
  await page.mouse.down();
  await page.mouse.move(260, 440, { steps: 12 });
  await page.mouse.up();
}

// Swaps the browser's speech engine for one that records what was said, so the
// tests can check voice mode without a word being spoken out loud.
export async function recordSpeech(page: Page): Promise<void> {
  await page.addInitScript(function () {
    const spoken: string[] = [];
    (window as unknown as { spokenLines: string[] }).spokenLines = spoken;
    function FakeUtterance(this: { text: string }, text: string) {
      this.text = text;
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: FakeUtterance, configurable: true, writable: true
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

export function spokenLines(page: Page): Promise<string[]> {
  return page.evaluate(function () {
    return (window as unknown as { spokenLines: string[] }).spokenLines.slice();
  });
}
