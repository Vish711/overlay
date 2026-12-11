// The drawing tools: drawing, moving, resizing, and deleting boxes with the mouse, and dragging
// a home circle. Everything is checked against what the server saved, which it sends back to
// the page after every change. The tests run in order and share one window.

import { test, expect, type Page } from '@playwright/test';
import {
  dragMouse, emptyArea, joinRoom, messages, openRoomPage, pickHippo, reload, signUp, uniqueName,
  waitForMessage, type Area, type Spot,
} from './helpers';
import type { RoomMessage } from '../../shared/types.js';

test.describe.configure({ mode: 'serial' });

let A: Page;
let spot: Spot;
const name = uniqueName('drawer');

type SavedBox = { id: string; x: number; y: number; w: number; h: number };

// The boxes the server last said this account has.
async function savedBoxes(page: Page): Promise<SavedBox[]> {
  const lists = (await messages(page)).filter(function (m: RoomMessage) { return m.type === 'boxes'; });
  return lists.length ? (lists[lists.length - 1].boxes as SavedBox[]) || [] : [];
}

// Waits until the server's list of boxes passes the check, and returns it.
async function boxesWhen(page: Page, check: (boxes: SavedBox[]) => boolean): Promise<SavedBox[]> {
  let latest: SavedBox[] = [];
  await expect.poll(async function () {
    latest = await savedBoxes(page);
    return check(latest);
  }, { timeout: 5000 }).toBe(true);
  return latest;
}

const near = (a: number, b: number) => Math.abs(a - b) <= 2;
const sameBox = (box: SavedBox, want: Area) => near(box.x, want.x) && near(box.y, want.y) && near(box.w, want.w) && near(box.h, want.h);

test.beforeAll(async function ({ browser }) {
  A = await openRoomPage(browser);
  await signUp(A, name);
  await joinRoom(A);
  await pickHippo(A, 'cat');
  await waitForMessage(A, function (m) { return m.type === 'boxes'; });
  // Room for a 160 by 120 box, plus space around it to move and resize it.
  spot = await emptyArea(A, 260, 200);
});

test.afterAll(async function () {
  await A.context().close();
});

test('Draw obstacles turns drawing on and off, and the button says so', async function () {
  await A.click('#draw-obstacles');
  await expect(A.locator('#draw-obstacles')).toHaveText('Done drawing');
  await expect(A.locator('#stage-note')).toContainText('Drag empty space to draw a box');
  await A.click('#draw-obstacles');
  await expect(A.locator('#draw-obstacles')).toHaveText('Draw obstacles');
});

test('dragging on empty space draws a box, and it is saved to the account', async function () {
  await A.click('#draw-obstacles');
  await dragMouse(A, { x: spot.x, y: spot.y }, { x: spot.x + 160, y: spot.y + 120 });
  const boxes = await boxesWhen(A, function (list) { return list.length === 1; });
  expect(sameBox(boxes[0], { x: spot.x, y: spot.y, w: 160, h: 120 }), JSON.stringify(boxes[0])).toBe(true);
});

test('a drag too small to be a box (like a stray click) is not kept', async function () {
  const before = (await messages(A)).length;
  await dragMouse(A, { x: spot.x + 200, y: spot.y + 150 }, { x: spot.x + 210, y: spot.y + 158 });
  await A.waitForTimeout(500);
  expect((await savedBoxes(A)).length).toBe(1);
  expect((await messages(A)).slice(before).some(function (m) { return m.type === 'boxes'; })).toBe(false);
});

test('dragging the middle of a box moves it, and keeps the same box', async function () {
  const [box] = await savedBoxes(A);
  await dragMouse(A, { x: box.x + box.w / 2, y: box.y + box.h / 2 }, { x: box.x + box.w / 2 + 60, y: box.y + box.h / 2 + 40 });
  const [moved] = await boxesWhen(A, function (list) { return list.length === 1 && near(list[0].x, box.x + 60); });
  expect(moved.id).toBe(box.id);
  expect(sameBox(moved, { x: box.x + 60, y: box.y + 40, w: box.w, h: box.h }), JSON.stringify(moved)).toBe(true);
});

test('dragging a corner resizes the box from that corner', async function () {
  const [box] = await savedBoxes(A);
  // The bottom-right corner, just inside it.
  await dragMouse(A, { x: box.x + box.w - 2, y: box.y + box.h - 2 }, { x: box.x + box.w - 2 - 50, y: box.y + box.h - 2 - 30 });
  const [resized] = await boxesWhen(A, function (list) { return list.length === 1 && near(list[0].w, box.w - 50); });
  expect(resized.id).toBe(box.id);
  expect(sameBox(resized, { x: box.x, y: box.y, w: box.w - 50, h: box.h - 30 }), JSON.stringify(resized)).toBe(true);
});

test('boxes are still there after a reload', async function () {
  const [box] = await savedBoxes(A);
  await reload(A);
  const after = await boxesWhen(A, function (list) { return list.length === 1; });
  expect(after[0].id).toBe(box.id);
  // Ann was alone, so her room closed when the page left it. Join a new one for what's next.
  await joinRoom(A);
  await pickHippo(A, 'cat');
});

test('clicking the × on a box deletes it', async function () {
  // The reload turned drawing off, so turn it on again.
  await A.click('#draw-obstacles');
  const [box] = await boxesWhen(A, function (list) { return list.length === 1; });
  // The × sits in the middle of the top edge.
  await A.mouse.click(box.x + box.w / 2, box.y + 10);
  await boxesWhen(A, function (list) { return list.length === 0; });
});

test('the Delete key deletes the box you pressed last', async function () {
  await dragMouse(A, { x: spot.x, y: spot.y }, { x: spot.x + 120, y: spot.y + 100 });
  const [box] = await boxesWhen(A, function (list) { return list.length === 1; });
  // Press on the box (without moving it) to pick it, then press Delete.
  await A.mouse.click(box.x + box.w / 2, box.y + box.h / 2 + 20);
  await A.keyboard.press('Delete');
  await boxesWhen(A, function (list) { return list.length === 0; });
  await A.click('#draw-obstacles');
  await expect(A.locator('#draw-obstacles')).toHaveText('Draw obstacles');
});

test('Set homes shows the home circles, and dragging one saves that home', async function () {
  await A.click('#set-homes');
  await expect(A.locator('#set-homes')).toHaveText('Done setting homes');
  await expect(A.locator('#stage-note')).toContainText('Drag the numbered circles');

  // The six circles start at these spots, as parts of the canvas's width and height.
  const defaults = [[0.1, 0.2], [0.5, 0.2], [0.9, 0.2], [0.1, 0.8], [0.5, 0.8], [0.9, 0.8]];
  const size = await A.evaluate(function () {
    const c = document.getElementById('stage') as HTMLCanvasElement;
    const r = c.getBoundingClientRect();
    return { w: c.width, h: c.height, left: r.left, top: r.top };
  });
  // A circle whose middle isn't under a button or text box (those keep their own clicks).
  const free = await A.evaluate(function (points) {
    return points.map(function (p) {
      const el = document.elementFromPoint(p[0], p[1]);
      return !!el && !el.closest('button, input, select, textarea, a, .mm-chat');
    });
  }, defaults.map(function (d) { return [size.left + d[0] * size.w, size.top + d[1] * size.h]; }));
  const slot = free.indexOf(true);
  expect(slot, 'one home circle is on open space').toBeGreaterThanOrEqual(0);
  const from = { x: size.left + defaults[slot][0] * size.w, y: size.top + defaults[slot][1] * size.h };
  const to = { x: spot.x + 100, y: spot.y + 80 };
  await dragMouse(A, from, to);

  const saved = await waitForMessage(A, function (m) {
    return m.type === 'homes' && !!m.homes && m.homes.some(function (h) { return h.slot === slot; });
  });
  const home = saved.homes!.find(function (h) { return h.slot === slot; })!;
  expect(Math.abs(home.x - (to.x - size.left) / size.w)).toBeLessThan(0.01);
  expect(Math.abs(home.y - (to.y - size.top) / size.h)).toBeLessThan(0.01);
});

test('with a home set, the server starts planning hippo routes for this window', async function () {
  await waitForMessage(A, function (m) { return m.type === 'round' && !!m.round && m.round.routes.length === 1; }, 5000);
  await A.click('#set-homes');
  await expect(A.locator('#set-homes')).toHaveText('Set homes');
});
