// The poof: how a pet leaves a box it should not be in.
//
// 1. The pet stops, and a cloud puffs up around it.
// 2. At POOF_SWAP_MS, hidden by the cloud, the pet moves to its new spot.
// 3. A smaller cloud puffs where it lands, and the pet fades back in.
// 4. At POOF_RELEASE_MS the pet may walk again. The last cloud is gone at POOF_MS.
//
// Everything here is plain numbers, so the tests can check it with a made-up clock.
// stage.ts does the drawing.

import { centerInBox, nearestClearSpot } from './obstacles.js';
import type { Box } from './obstacles.js';

export const POOF_SWAP_MS = 320;
export const POOF_RELEASE_MS = 520;
export const POOF_MS = 820;

// How long the pet takes to fade out before the swap, and to fade in after it.
const FADE_OUT_MS = 120;
const FADE_IN_MS = 160;

// How long the first cloud takes to fade after the swap.
const FIRST_CLOUD_FADE_MS = 320;

// A poofed pet lands at least this many pixels from every box when there is room, so it
// isn't touching the box it just left.
export const POOF_GAP = 6;

// A wandering pet that bumps into a box turns to face away from it, give or take up to half
// of this many radians either way (about 34 degrees), so it doesn't keep pushing into the box.
export const BUMP_SPREAD = 1.2;

// A pet on a route that would have to jump farther than this, in pixels, to reach the first
// square of a new round poofs there instead of sliding across. A shorter gap is walked.
export const POOF_JUMP = 48;

// One poof. The spots are the top-left corner of the pet's picture.
export interface Poof {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startedAt: number;
}

// One round puff of cloud, centered at (x, y).
export interface Puff {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

// The puffs of one cloud, as offsets from its middle and sizes, in parts of the cloud's radius.
const CLOUD_SHAPE = [
  { dx: 0, dy: 0, r: 1 },
  { dx: -0.6, dy: 0.15, r: 0.72 },
  { dx: 0.6, dy: 0.12, r: 0.75 },
  { dx: -0.28, dy: -0.45, r: 0.68 },
  { dx: 0.32, dy: -0.42, r: 0.7 },
  { dx: 0, dy: 0.42, r: 0.62 }
];

export function startPoof(fromX: number, fromY: number, toX: number, toY: number, now: number): Poof {
  return { fromX: fromX, fromY: fromY, toX: toX, toY: toY, startedAt: now };
}

// Where the pet is during the poof: at the old spot until the swap, then at the new one.
export function poofSpot(poof: Poof, now: number): { x: number; y: number } {
  if (now - poof.startedAt < POOF_SWAP_MS) return { x: poof.fromX, y: poof.fromY };
  return { x: poof.toX, y: poof.toY };
}

// True while the pet must stay still. After this, it walks again while the cloud clears.
export function poofHolds(poof: Poof, now: number): boolean {
  return now - poof.startedAt < POOF_RELEASE_MS;
}

// True once the last cloud is gone.
export function poofDone(poof: Poof, now: number): boolean {
  return now - poof.startedAt >= POOF_MS;
}

// How visible the pet is, from 0 to 1: it fades out just before the swap and back in after.
export function poofPetAlpha(poof: Poof, now: number): number {
  const age = now - poof.startedAt;
  if (age < POOF_SWAP_MS - FADE_OUT_MS) return 1;
  if (age < POOF_SWAP_MS) return (POOF_SWAP_MS - age) / FADE_OUT_MS;
  if (age < POOF_SWAP_MS + FADE_IN_MS) return (age - POOF_SWAP_MS) / FADE_IN_MS;
  return 1;
}

function cloud(cx: number, cy: number, radius: number, alpha: number): Puff[] {
  return CLOUD_SHAPE.map(function (part) {
    return { x: cx + part.dx * radius, y: cy + part.dy * radius, r: part.r * radius, alpha: alpha };
  });
}

// Eases a number from 0 to 1 so it starts fast and slows at the end.
function easeOut(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) * (1 - clamped);
}

// The cloud puffs to draw now, for a pet picture of this size. Empty once the poof is done.
export function poofPuffs(poof: Poof, now: number, w: number, h: number): Puff[] {
  const age = now - poof.startedAt;
  if (age < 0 || age >= POOF_MS) return [];
  const size = Math.max(w, h) * 0.42;
  const puffs: Puff[] = [];

  // The first cloud, at the old spot: grows until the swap, then spreads a little and fades.
  const firstFade = age < POOF_SWAP_MS ? 1 : 1 - (age - POOF_SWAP_MS) / FIRST_CLOUD_FADE_MS;
  if (firstFade > 0) {
    const grow = easeOut(age / POOF_SWAP_MS);
    const spread = age < POOF_SWAP_MS ? 0 : (age - POOF_SWAP_MS) / FIRST_CLOUD_FADE_MS;
    const radius = size * (0.35 + 0.65 * grow + 0.25 * spread);
    puffs.push.apply(puffs, cloud(poof.fromX + w / 2, poof.fromY + h / 2, radius, 0.95 * firstFade));
  }

  // The second cloud, at the new spot: a smaller puff that pops out and fades.
  if (age >= POOF_SWAP_MS) {
    const t = (age - POOF_SWAP_MS) / (POOF_MS - POOF_SWAP_MS);
    const radius = size * 0.75 * (0.55 + 0.45 * easeOut(t * 2));
    puffs.push.apply(puffs, cloud(poof.toX + w / 2, poof.toY + h / 2, radius, 0.9 * (1 - t)));
  }
  return puffs;
}

// Where a pet at (x, y) should poof to: null when its middle is not in a box (it can stay),
// or when the boxes leave no room anywhere on the stage.
export function poofTarget(
  x: number, y: number, w: number, h: number, boxes: Box[], stageW: number, stageH: number
): { x: number; y: number } | null {
  if (!centerInBox(x, y, w, h, boxes)) return null;
  return nearestClearSpot(x, y, w, h, boxes, stageW, stageH, POOF_GAP);
}

// The way a pet faces after a poof: straight on from where it was to where it landed, which
// is away from the box. A pet that lands facing the box would walk right back into it.
export function awayHeading(fromX: number, fromY: number, toX: number, toY: number): number {
  if (fromX === toX && fromY === toY) return 0;
  return Math.atan2(toY - fromY, toX - fromX);
}

// True if a pet on a route is too far from the first square of a new round to walk there.
export function jumpsTooFar(fromX: number, fromY: number, toX: number, toY: number): boolean {
  return Math.hypot(toX - fromX, toY - fromY) > POOF_JUMP;
}
