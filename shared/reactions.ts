// How each hippo reacts when it gets a new line to say.
//
// Every screen works this out for itself from the hippo's shape and how long ago the
// line arrived, so friends see the same reaction without the server sending anything.
// A reaction only moves where the hippo is drawn. Its real spot (x, y) is untouched,
// so it never fights a route from the server, a drag, or a bump with another pet.
//
// Shape ids are older than the hippos: cat = Snoozy, dog = Zoomy, ghost = Floaty,
// fire = Wiggles, star = Dreamy, heart = Huggy.

import { TALK_MS } from './session.js';

// How long the reaction itself lasts. After it, the hippo does the small idle hop it
// always did while its bubble shows.
export const REACT_MS = TALK_MS;
// How long a little extra (Snoozy's "z", Huggy's heart) stays on the screen.
export const EXTRA_MS = 2400;

export interface Extra {
  kind: 'z' | 'heart';
  // Where to draw it, from the top of the hippo's head: right of centre, and how high.
  dx: number;
  rise: number;
  // 1 is solid, 0 is gone.
  alpha: number;
}

export interface Reaction {
  // Draw the hippo this far to the right (negative is left).
  dx: number;
  // Draw the hippo this far up.
  lift: number;
  // Draw the hippo facing the other way for this frame. Its real facing doesn't change.
  flip: boolean;
  // Animate its legs quickly, as if excited.
  fast: boolean;
  extra: Extra | null;
}

const STILL: Reaction = { dx: 0, lift: 0, flip: false, fast: false, extra: null };

// The little extra a hippo shows with a new line, if it has one: Snoozy's "z" and
// Huggy's heart. The chat box shows the same extra when you send a line.
export function extraKindFor(shape: string): 'z' | 'heart' | null {
  if (shape === 'cat') return 'z';
  if (shape === 'heart') return 'heart';
  return null;
}

// 1 for most of the reaction, easing to 0 over its last fifth, so it ends smoothly
// instead of snapping back.
function fadeOut(progress: number): number {
  if (progress <= 0.8) return 1;
  return Math.max(0, (1 - progress) / 0.2);
}

function extraFor(kind: 'z' | 'heart', age: number): Extra | null {
  if (age >= EXTRA_MS) return null;
  const progress = age / EXTRA_MS;
  if (kind === 'z') {
    // A "z" drifts up and to the side, like a snore.
    return { kind: 'z', dx: 22 + Math.sin(age / 300) * 3, rise: 6 + progress * 18, alpha: 1 - progress };
  }
  // A heart floats straight up and fades.
  return { kind: 'heart', dx: 0, rise: 8 + progress * 26, alpha: 1 - progress };
}

// The reaction `ageMs` after the line arrived. Same inputs, same answer: no clock and no
// randomness, so every screen draws it alike and the tests can check it.
export function reactionFor(shape: string, ageMs: number): Reaction {
  const age = Math.max(0, ageMs);
  if (age >= REACT_MS) {
    // The movement is over. A little extra may still be fading out.
    const kind = extraKindFor(shape);
    return kind ? { dx: 0, lift: 0, flip: false, fast: false, extra: extraFor(kind, age) } : STILL;
  }
  const progress = age / REACT_MS;
  const fade = fadeOut(progress);

  if (shape === 'cat') {
    // Snoozy: one slow, lazy bob, then a sleepy sway.
    const lift = progress < 0.5 ? Math.sin((progress / 0.5) * Math.PI) * 10 : 0;
    const dx = progress < 0.5 ? 0 : Math.sin((progress - 0.5) * Math.PI * 4) * 3 * fade;
    return { dx: dx, lift: lift, flip: false, fast: false, extra: extraFor('z', age) };
  }
  if (shape === 'dog') {
    // Zoomy: quick excited hops, turning left and right as if spinning round.
    const lift = Math.abs(Math.sin((age / 110) * Math.PI)) * 18 * fade;
    const flip = progress < 0.85 && Math.floor(age / 180) % 2 === 1;
    return { dx: 0, lift: lift, flip: flip, fast: true, extra: null };
  }
  if (shape === 'ghost') {
    // Floaty: drifts up, sways gently, and settles back down.
    const lift = Math.sin(progress * Math.PI) * 20;
    const dx = Math.sin(progress * Math.PI * 2) * 4;
    return { dx: dx, lift: lift, flip: false, fast: false, extra: null };
  }
  if (shape === 'fire') {
    // Wiggles: a fast side-to-side shake with its feet on the ground.
    return { dx: Math.sin(age / 35) * 6 * fade, lift: 0, flip: false, fast: true, extra: null };
  }
  if (shape === 'star') {
    // Dreamy: one slow little loop, ending where it started.
    const turn = progress * Math.PI * 2;
    return { dx: Math.sin(turn) * 10, lift: (1 - Math.cos(turn)) * 8, flip: false, fast: false, extra: null };
  }
  if (shape === 'heart') {
    // Huggy: two happy bounces, and a heart floats up.
    const lift = Math.abs(Math.sin(progress * Math.PI * 2)) * 16;
    return { dx: 0, lift: lift, flip: false, fast: true, extra: extraFor('heart', age) };
  }
  // Any other shape: the excited hop every hippo used to do.
  const lift = Math.abs(Math.sin((age / 150) * Math.PI)) * 28;
  return { dx: Math.sin(age / 70) * 4, lift: lift, flip: false, fast: true, extra: null };
}
