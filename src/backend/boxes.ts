// Each account's boxes, stored in the database.
//
// A box is {x, y, w, h} in pixels. Fractions come later, when the
// desktop overlay needs them.

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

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

export function listBoxes(db: DatabaseSync, accountId: string): StoredBox[] {
  const rows = db.prepare('SELECT id, x, y, w, h FROM boxes WHERE account_id = ? ORDER BY rowid').all(accountId);
  // Copy each row into a plain object, so it looks the same as any other object.
  return rows.map(function (row) {
    const r = row as unknown as StoredBox;
    return { id: r.id, x: r.x, y: r.y, w: r.w, h: r.h };
  });
}

export function addBox(db: DatabaseSync, accountId: string, box: { x: number; y: number; w: number; h: number }): StoredBox {
  const count = db.prepare('SELECT COUNT(*) AS n FROM boxes WHERE account_id = ?').get(accountId) as { n: number };
  if (count.n >= MAX_BOXES) throw new Error('You can draw up to ' + MAX_BOXES + ' boxes.');
  const id = randomUUID();
  db.prepare('INSERT INTO boxes (id, account_id, x, y, w, h) VALUES (?, ?, ?, ?, ?, ?)').run(
    id, accountId, box.x, box.y, box.w, box.h
  );
  return { id: id, x: box.x, y: box.y, w: box.w, h: box.h };
}

// Changes a box, but only if this account owns it. Returns false if nothing changed.
export function updateBox(db: DatabaseSync, accountId: string, box: StoredBox): boolean {
  const result = db.prepare(
    'UPDATE boxes SET x = ?, y = ?, w = ?, h = ? WHERE id = ? AND account_id = ?'
  ).run(box.x, box.y, box.w, box.h, box.id, accountId);
  return Number(result.changes) > 0;
}

// Deletes a box, but only if this account owns it.
export function removeBox(db: DatabaseSync, accountId: string, boxId: string): boolean {
  const result = db.prepare('DELETE FROM boxes WHERE id = ? AND account_id = ?').run(boxId, accountId);
  return Number(result.changes) > 0;
}

export function clearBoxes(db: DatabaseSync, accountId: string): void {
  db.prepare('DELETE FROM boxes WHERE account_id = ?').run(accountId);
}
