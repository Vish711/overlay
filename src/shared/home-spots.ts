// Where an account's six homes sit on the screen.
// A home is stored as a fraction of the screen (0 to 1), so it lands in the
// same place when the window is resized.

// The six home slots, numbered 0 to 5 (shown to the user as 1 to 6).
export const HOME_SLOTS = 6;

// One saved home, as the server stores it.
export interface SavedHome {
  slot: number;
  x: number;
  y: number;
}

// Where each slot's circle starts before it is saved. Spread out, so the six are easy to tell apart.
const DEFAULT_SPOTS = [
  { x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.9, y: 0.2 },
  { x: 0.1, y: 0.8 }, { x: 0.5, y: 0.8 }, { x: 0.9, y: 0.8 }
];

// Where to draw a slot: its saved spot if it has one, otherwise its default spot.
export function homeSpotFor(slot: number, saved: SavedHome[]): { x: number; y: number } {
  for (let i = 0; i < saved.length; i++) {
    if (saved[i].slot === slot) return { x: saved[i].x, y: saved[i].y };
  }
  const spot = DEFAULT_SPOTS[slot] || DEFAULT_SPOTS[0];
  return { x: spot.x, y: spot.y };
}

// Turns a point in pixels on a screen of this size into fractions, kept between 0 and 1.
export function toFractions(px: number, py: number, width: number, height: number): { x: number; y: number } {
  return {
    x: clamp01(px / Math.max(1, width)),
    y: clamp01(py / Math.max(1, height))
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
