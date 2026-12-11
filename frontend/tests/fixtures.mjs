// The mock data the test server starts with.
//
// Plain JavaScript, so both the server script (run by node) and the specs
// (transpiled by Playwright) read the same values. Change it in one place.

export const PASSWORD = 'hippo-password-1';

// An account that already has obstacles and homes saved, the way someone's
// account looks when they come back to the app.
export const SETTLED = 'settled';

// Two boxes in the empty strip on the left of the page, well away from the cards.
export const SETTLED_BOXES = [
  { x: 90, y: 200, w: 150, h: 110 },
  { x: 90, y: 430, w: 190, h: 90 }
];

// Two of the six home slots, as fractions of the screen.
export const SETTLED_HOMES = [
  { slot: 0, x: 0.12, y: 0.25 },
  { slot: 1, x: 0.12, y: 0.70 }
];
