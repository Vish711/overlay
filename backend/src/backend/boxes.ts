// Each account's boxes, saved through the store.
//
// A box is {x, y, w, h} in pixels. Fractions come later, when the
// desktop overlay needs them.

import { randomUUID } from 'node:crypto';
import type { Store } from './store.js';

export interface StoredBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

// One account can have this many boxes. This keeps one person from filling the database.
export const MAX_BOXES = 50;

// Boxes cannot reach past this many pixels. Anything bigger is a bad message.
const MAX_PIXELS = 10000;

// Checks a box that a browser sent. Returns the numbers, or null if they make no sense.
export function checkBox(value: unknown): { x: number; y: number; w: number; h: number } | null {
  if (!value || typeof value !== 'object') return null;
  const box = value as { x?: unknown; y?: unknown; w?: unknown; h?: unknown };
  if (typeof box.x !== 'number' || typeof box.y !== 'number') return null;
  if (typeof box.w !== 'number' || typeof box.h !== 'number') return null;
  const x = box.x;
  const y = box.y;
  const w = box.w;
  const h = box.h;
  if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return null;
  if (x < 0 || y < 0 || x > MAX_PIXELS || y > MAX_PIXELS) return null;
  if (w < 1 || h < 1 || w > MAX_PIXELS || h > MAX_PIXELS) return null;
  return { x: x, y: y, w: w, h: h };
}

export function listBoxes(store: Store, accountId: string): Promise<StoredBox[]> {
  return store.listBoxes(accountId);
}

export async function addBox(store: Store, accountId: string, box: { x: number; y: number; w: number; h: number }): Promise<StoredBox> {
  const existing = await store.listBoxes(accountId);
  if (existing.length >= MAX_BOXES) throw new Error('You can draw up to ' + MAX_BOXES + ' boxes.');
  const saved: StoredBox = { id: randomUUID(), x: box.x, y: box.y, w: box.w, h: box.h };
  await store.insertBox(accountId, saved);
  return saved;
}

// Changes a box, but only if this account owns it. Returns false if nothing changed.
export function updateBox(store: Store, accountId: string, box: StoredBox): Promise<boolean> {
  return store.updateBox(accountId, box);
}

// Deletes a box, but only if this account owns it.
export function removeBox(store: Store, accountId: string, boxId: string): Promise<boolean> {
  return store.removeBox(accountId, boxId);
}

export function clearBoxes(store: Store, accountId: string): Promise<void> {
  return store.clearBoxes(accountId);
}
