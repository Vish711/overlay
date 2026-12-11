// The poof: a box drawn on a hippo moves it out with a cloud.
//
// The hippo is found on the canvas by its body color (Snoozy's), and the cloud by its white.
// The checks watch the real page as it animates, so they wait and look a few times.

import { test, expect, type Page } from '@playwright/test';
import {
  distance, inside, joinRoom, lookAtStage, messages, openRoomPage, pickHippo, reload, sendOnSocket,
  signUp, uniqueName, waitForMessage, type Area, type Spot,
} from './helpers';

const SNOOZY: [number, number, number] = [0xb3, 0xa7, 0x9c];

const look = (page: Page) => lookAtStage(page, SNOOZY);

// A square box around a spot, kept on the 1280 by 800 page.
function boxAround(p: Spot, half: number): Area {
  const x = Math.max(0, Math.round(p.x - half));
  const y = Math.max(0, Math.round(p.y - half));
  return { x: x, y: y, w: Math.min(1280 - x, half * 2), h: Math.min(800 - y, half * 2) };
}

// Draws a box with the mouse, like a person: Draw obstacles, drag, Done. The drag starts at a
// corner that isn't on a button or text box (those keep their own clicks). Returns false if
// every corner is on one.
async function drawBoxWithMouse(page: Page, box: Area): Promise<boolean> {
  const corners = [[box.x, box.y], [box.x + box.w, box.y + box.h], [box.x + box.w, box.y], [box.x, box.y + box.h]];
  const free = await page.evaluate(function (points) {
    return points.map(function (p) {
      const el = document.elementFromPoint(p[0], p[1]);
      return !!el && !el.closest('button, input, select, textarea, a, .mm-chat, #draw-obstacles');
    });
  }, corners);
  const start = free.indexOf(true);
  if (start < 0) return false;
  const from = corners[start];
  const to = corners[[1, 0, 3, 2][start]];
  await page.click('#draw-obstacles');
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / 4, from[1] + (to[1] - from[1]) * i / 4);
  await page.mouse.up();
  await page.click('#draw-obstacles');
  return true;
}

// Watches the frames right after a box lands on the hippo: the most cloud seen, and where.
async function watchPoof(page: Page, ms: number): Promise<{ peak: number; at: Spot | null }> {
  let peak = 0;
  let at: Spot | null = null;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const seen = await look(page);
    if (seen.cloud > peak) { peak = seen.cloud; at = seen.cloudAt; }
    await page.waitForTimeout(30);
  }
  return { peak: peak, at: at };
}

// Follows the hippo for a while: how many looks found it, how many found it in the box,
// and how many didn't find it at all.
async function watchStaysOut(page: Page, box: Area, ms: number): Promise<{ looks: number; inBox: number; lost: number }> {
  let looks = 0;
  let inBox = 0;
  let lost = 0;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const seen = await look(page);
    if (seen.pet) {
      looks++;
      if (inside(seen.pet, box)) inBox++;
    } else {
      lost++;
    }
    await page.waitForTimeout(100);
  }
  return { looks: looks, inBox: inBox, lost: lost };
}

async function snoozyAppears(page: Page): Promise<void> {
  await expect.poll(async function () { return (await look(page)).pet !== null; }, { timeout: 4000 }).toBe(true);
}

test.describe('a wandering hippo (no homes set)', function () {
  test.describe.configure({ mode: 'serial' });

  let A: Page;
  let roomId = '';
  let box: Area;

  test.beforeAll(async function ({ browser }) {
    A = await openRoomPage(browser);
    await signUp(A, uniqueName('poe'));
    roomId = await joinRoom(A);
    await pickHippo(A, 'cat');
  });

  test.afterAll(async function () {
    await A.context().close();
  });

  test('a box drawn on the hippo makes it poof out next to the box, and it stays out', async function () {
    await snoozyAppears(A);
    await A.waitForTimeout(800);
    const quiet = await look(A);
    const start = quiet.pet!;
    box = boxAround(start, 100);
    let withMouse = await drawBoxWithMouse(A, box);
    // The box should now be saved. If a button or the chat box covered every corner (so the
    // mouse couldn't draw it), send the box the way the page does instead.
    const saved = async function () {
      return (await messages(A)).some(function (m) { return m.type === 'boxes' && !!m.boxes && m.boxes.length === 1; });
    };
    if (withMouse) {
      await expect.poll(saved, { timeout: 1500 }).toBe(true).catch(function () { withMouse = false; });
    }
    if (!withMouse) await sendOnSocket(A, { type: 'box-add', box: box });
    await expect.poll(saved, { timeout: 2000, message: 'the box is saved' }).toBe(true);
    test.info().annotations.push({ type: 'box', description: withMouse ? 'drawn with the mouse' : 'sent on the socket (something was in the way)' });

    const poof = await watchPoof(A, 700);
    expect(poof.peak, 'a cloud puffs up').toBeGreaterThan(quiet.cloud + 300);
    expect(poof.at, 'the cloud shows').not.toBeNull();
    expect(distance(poof.at!, start), 'the cloud is where the hippo was').toBeLessThan(80);

    await A.waitForTimeout(400);
    const landed = (await look(A)).pet;
    expect(landed, 'the hippo is on the stage').not.toBeNull();
    expect(inside(landed!, box), 'the hippo is out of the box').toBe(false);
    expect(distance(landed!, start), 'it lands right by the box, not across the screen').toBeLessThan(220);
    expect((await look(A)).cloud, 'the cloud is gone').toBeLessThanOrEqual(quiet.cloud + 50);

    const stay = await watchStaysOut(A, box, 4000);
    expect(stay.looks, 'looked at it often enough to tell').toBeGreaterThanOrEqual(10);
    expect(stay.lost, 'the hippo was seen every time').toBe(0);
    expect(stay.inBox, 'it never wandered back into the box').toBe(0);

    await waitForMessage(A, function (m) { return m.type === 'boxes' && !!m.boxes && m.boxes.length === 1; });
  });

  test('after a reload the hippo starts outside the box, because its home moved out with it', async function () {
    await reload(A);
    // It was alone in its room, so the room closed when the page left. Join a new one.
    const again = await joinRoom(A);
    expect(again).not.toBe(roomId);
    await pickHippo(A, 'cat');
    await snoozyAppears(A);
    let firstSeen: Spot | null = null;
    let cloud = 0;
    for (let i = 0; i < 15; i++) {
      const seen = await look(A);
      if (!firstSeen && seen.pet) firstSeen = seen.pet;
      cloud = Math.max(cloud, seen.cloud);
      await A.waitForTimeout(60);
    }
    expect(firstSeen).not.toBeNull();
    expect(inside(firstSeen!, box), 'it starts outside the box').toBe(false);
    expect(cloud, 'no poof was needed').toBeLessThan(300);
  });
});

test.describe('a hippo walking between homes (the server plans its routes)', function () {
  test.describe.configure({ mode: 'serial' });

  let B: Page;

  test.beforeAll(async function ({ browser }) {
    B = await openRoomPage(browser);
    await signUp(B, uniqueName('rue'));
    await joinRoom(B);
    await pickHippo(B, 'cat');
    for (const [slot, x] of [[0, 0.3], [1, 0.5], [2, 0.7]]) {
      await sendOnSocket(B, { type: 'home-set', home: { slot: slot, x: x, y: 0.55 } });
    }
  });

  test.afterAll(async function () {
    await B.context().close();
  });

  test('walking from home to home never poofs', async function () {
    await waitForMessage(B, function (m) { return m.type === 'round'; });
    await B.waitForTimeout(1500);
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      peak = Math.max(peak, (await look(B)).cloud);
      await B.waitForTimeout(100);
    }
    expect(peak).toBeLessThan(300);
  });

  test('a box on a walking hippo: a new route right away, a poof out, and the route keeps it out', async function () {
    const walking = (await look(B)).pet!;
    expect(walking).not.toBeNull();
    const roundsBefore = (await messages(B)).filter(function (m) { return m.type === 'round'; }).length;
    const box = boxAround(walking, 110);
    await sendOnSocket(B, { type: 'box-add', box: box });
    await expect.poll(async function () {
      return (await messages(B)).filter(function (m) { return m.type === 'round'; }).length;
    }, { timeout: 1500, message: 'a new round arrives right away' }).toBeGreaterThan(roundsBefore);

    const poof = await watchPoof(B, 700);
    expect(poof.peak, 'the walking hippo poofs out with a cloud').toBeGreaterThan(300);
    await B.waitForTimeout(400);
    const landed = (await look(B)).pet;
    expect(landed).not.toBeNull();
    expect(inside(landed!, box), 'the hippo is out of the box').toBe(false);

    const stay = await watchStaysOut(B, box, 5000);
    expect(stay.looks, 'looked at it often enough to tell').toBeGreaterThanOrEqual(10);
    expect(stay.lost, 'the hippo was seen every time').toBe(0);
    expect(stay.inBox, 'its routes keep it out of the box').toBe(0);

    // No square of the new route is in the box (a square is 20 px; check its middle).
    const rounds = (await messages(B)).filter(function (m) { return m.type === 'round'; });
    const cells = rounds[rounds.length - 1].round!.routes[0].cells;
    const inBox = cells.filter(function (c) { return inside({ x: c.col * 20 + 10, y: c.row * 20 + 10 }, box); });
    expect(inBox).toEqual([]);
  });
});
