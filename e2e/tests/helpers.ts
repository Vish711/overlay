// Helpers shared by the browser tests.
//
// The page's security policy blocks eval, so nothing here compiles code inside the page:
// checks run through page.evaluate with real functions, and waits use expect.poll.

import { expect, type Browser, type Page } from '@playwright/test';
import type { RoomMessage } from '../../shared/types.js';

declare global {
  interface Window {
    __msgs: RoomMessage[];
    __sock: WebSocket;
  }
}

// Passes the sign-up rules (long enough, not an easy guess, not the username).
export const PASSWORD = 'violet harbor kite 42';

// A username no other test uses. Usernames are 3 to 20 letters, digits, or underscores.
export function uniqueName(base: string): string {
  return base.slice(0, 12) + '_' + Math.random().toString(16).slice(2, 8);
}

// Each hippo's body color, for finding it on a canvas.
export const HIPPO_COLORS: { [shape: string]: [number, number, number] } = {
  cat: [0xff, 0x80, 0x00],    // Snoozy
  dog: [0x47, 0x98, 0x5b],    // Zoomy
  ghost: [0x98, 0xa4, 0xad],  // Floaty
  fire: [0xd8, 0xc3, 0xa0],   // Wiggles
  star: [0x8d, 0x6f, 0xc1],   // Dreamy
  heart: [0xc9, 0x8b, 0x8b],  // Huggy
};

// Opens the room page in a fresh browser profile (its own storage), and waits until it has
// connected. Every WebSocket message the page receives is kept in window.__msgs, and the
// page's socket in window.__sock, so tests can see what the server sent.
export async function openRoomPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await recordMessages(page);
  await page.goto('/');
  await expect(page.locator('#status')).toHaveText('Connected', { timeout: 8000 });
  return page;
}

// Opens another page in the same browser profile as `page` (so it shares its sign-in), with
// its messages recorded too. For example the /overlay page next to the room page.
export async function openPageBeside(page: Page, url: string): Promise<Page> {
  const other = await page.context().newPage();
  await recordMessages(other);
  await other.goto(url);
  return other;
}

// Keeps every WebSocket message the page receives in window.__msgs, and its socket in
// window.__sock. Call before the page loads.
export async function recordMessages(page: Page): Promise<void> {
  await page.addInitScript(function () {
    const Real = window.WebSocket;
    window.__msgs = [];
    const Recording = function (this: unknown, url: string | URL, protocols?: string | string[]) {
      const socket = protocols ? new Real(url, protocols) : new Real(url);
      window.__sock = socket;
      socket.addEventListener('message', function (event) {
        try { window.__msgs.push(JSON.parse(String(event.data))); } catch (err) { /* not JSON */ }
      });
      return socket;
    } as unknown as typeof WebSocket;
    Object.assign(Recording, { OPEN: Real.OPEN, CONNECTING: Real.CONNECTING, CLOSING: Real.CLOSING, CLOSED: Real.CLOSED });
    Recording.prototype = Real.prototype;
    window.WebSocket = Recording;
  });
}

// Reloads the page and waits until it has connected again.
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await expect(page.locator('#status')).toHaveText('Connected', { timeout: 8000 });
}

export async function signUp(page: Page, username: string): Promise<void> {
  // The sign-in card has two tabs, and Create account is the second one.
  await page.click('#tab-signup');
  await page.fill('#account-name', username);
  await page.fill('#account-pass', PASSWORD);
  await page.click('#sign-up');
  await expect(page.locator('#account-signed-in')).toBeVisible();
}

// Types a line in the chat box and presses Enter, to everyone or to one person (their id).
export async function say(page: Page, text: string, to?: string): Promise<void> {
  await page.selectOption('.mm-chat-form select', to || '');
  await page.locator('.mm-chat-form input').fill(text);
  await page.locator('.mm-chat-form input').press('Enter');
}

// This page's own user id, from its save.
export function myUserId(page: Page): Promise<string> {
  return page.evaluate(function () { return JSON.parse(localStorage.getItem('overlay-state') || '{}').userId || ''; });
}

// Joins a room: a blank id asks the server for a new room. Returns the room's id.
export async function joinRoom(page: Page, roomId?: string): Promise<string> {
  // The room boxes live on the room-picking step, so a window already in a room has
  // to step out first. A reload puts the page straight back into its room, which is
  // how a test can arrive here still in one.
  if (await page.locator('#view-room').isVisible()) {
    await page.click('#leave');
    await expect(page.locator('#view-join')).toBeVisible();
  }
  await page.evaluate(function () { window.__msgs.length = 0; });
  await page.fill('#room', roomId || '');
  await page.click('#join');
  const joined = await waitForMessage(page, function (m) { return m.type === 'joined'; });
  return joined.roomId || '';
}

export async function pickHippo(page: Page, shape: string): Promise<void> {
  await page.click('.pet-item[data-shape=' + shape + ']');
}

// Every message the page has received so far.
export function messages(page: Page): Promise<RoomMessage[]> {
  return page.evaluate(function () { return window.__msgs; });
}

// Waits for a message the page received that passes the check, and returns it.
// The check runs here in the test, not in the page.
export async function waitForMessage(page: Page, check: (m: RoomMessage) => boolean, timeout?: number): Promise<RoomMessage> {
  let found: RoomMessage | undefined;
  await expect.poll(async function () {
    found = (await messages(page)).find(check);
    return found !== undefined;
  }, { timeout: timeout || 5000 }).toBe(true);
  return found!;
}

// Sends a message on the page's own socket, as the page would.
export async function sendOnSocket(page: Page, message: object): Promise<void> {
  await page.evaluate(function (text) { window.__sock.send(text); }, JSON.stringify(message));
}

export interface Spot { x: number; y: number }
export interface Area { x: number; y: number; w: number; h: number }

// What is drawn on the pet canvas now, in page coordinates: where a hippo of this body color
// is (the middle of its pixels), and how many pixels of poof cloud there are and where.
// Outside drawing mode the canvas has only hippos, speech bubbles, and clouds on it.
export async function lookAtStage(page: Page, bodyColor: [number, number, number], canvasId?: string): Promise<{
  pet: (Spot & { w: number; h: number }) | null;
  cloud: number;
  cloudAt: Spot | null;
}> {
  return page.evaluate(function (args) {
    const want = args.want;
    const canvas = document.getElementById(args.id) as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, cloud = 0, cx = 0, cy = 0;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < canvas.width; x += 2) {
        const i = (y * canvas.width + x) * 4;
        if (data[i + 3] > 200 && Math.abs(data[i] - want[0]) < 4 && Math.abs(data[i + 1] - want[1]) < 4 && Math.abs(data[i + 2] - want[2]) < 4) {
          minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
        // The cloud's white (#fffaf3).
        if (data[i + 3] > 60 && data[i] > 250 && Math.abs(data[i + 1] - 250) < 5 && Math.abs(data[i + 2] - 243) < 6) {
          cloud++; cx += x; cy += y;
        }
      }
    }
    return {
      pet: maxX < 0 ? null : { x: rect.left + (minX + maxX) / 2, y: rect.top + (minY + maxY) / 2, w: maxX - minX, h: maxY - minY },
      cloud: cloud,
      cloudAt: cloud ? { x: rect.left + cx / cloud, y: rect.top + cy / cloud } : null,
    };
  }, { want: bodyColor, id: canvasId || 'stage' });
}

// True if a hippo of this shape is drawn on the page's pet canvas now.
export async function hippoShown(page: Page, shape: string, canvasId?: string): Promise<boolean> {
  return (await lookAtStage(page, HIPPO_COLORS[shape], canvasId)).pet !== null;
}

// The top-left corner of a w by h area of the page with no button, text box, link, or chat
// box anywhere on its edges or in its middle, so a drag there draws on the pet canvas.
export async function emptyArea(page: Page, w: number, h: number): Promise<Spot> {
  const spot = await page.evaluate(function (size) {
    const blocked = function (x: number, y: number): boolean {
      const el = document.elementFromPoint(x, y);
      return !el || !!el.closest('button, input, select, textarea, a, .mm-chat');
    };
    for (let x = window.innerWidth - size.w - 30; x >= 20; x -= 40) {
      for (let y = 40; y + size.h <= window.innerHeight - 40; y += 40) {
        let clear = true;
        for (let dx = 0; dx <= size.w && clear; dx += size.w / 4) {
          for (let dy = 0; dy <= size.h && clear; dy += size.h / 4) {
            if (blocked(x + dx, y + dy)) clear = false;
          }
        }
        if (clear) return { x: x, y: y };
      }
    }
    return null;
  }, { w: w, h: h });
  if (!spot) throw new Error('No empty area of ' + w + ' by ' + h + ' on the page');
  return spot;
}

// Presses the mouse at one point, moves it in a few steps, and lets go at another.
export async function dragMouse(page: Page, from: Spot, to: Spot): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 5, from.y + (to.y - from.y) * i / 5);
  await page.mouse.up();
}

export function inside(p: Spot, area: Area): boolean {
  return p.x > area.x && p.x < area.x + area.w && p.y > area.y && p.y < area.y + area.h;
}

export function distance(a: Spot, b: Spot): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
