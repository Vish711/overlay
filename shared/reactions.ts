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
  // Width and height compared with the normal drawing. 1 is unchanged.
  sx: number;
  sy: number;
  // Lean, in radians. Positive tips to the right.
  tilt: number;
  // Pictures drawn around the hippo: a puddle, stars, dust, and so on.
  effects: Mark[];
}

export interface Mark {
  kind: 'puddle' | 'star' | 'dust' | 'squiggle' | 'speed' | 'moon' | 'mini-heart';
  // From the hippo's feet on the ground. Up is negative.
  dx: number;
  dy: number;
  size: number;
  alpha: number;
  rot: number;
}

const STILL: Reaction = { dx: 0, lift: 0, flip: false, fast: false, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };

// Pick one of 10 animations by hashing the chat text.
// Same text always produces the same index, no randomness or clock involved.
function pickAnimation(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 10;
}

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

// A pose that is exactly still at the start and fades out at the end.
// sx and sy are the finished scale (1 is normal). tilt is radians.
function shaped(
  dx: number,
  lift: number,
  fade: number,
  more?: { flip?: boolean; fast?: boolean; sx?: number; sy?: number; tilt?: number }
): { dx: number; lift: number; flip: boolean; fast: boolean; sx: number; sy: number; tilt: number } {
  const extra = more || {};
  return {
    dx: dx * fade,
    lift: lift * fade,
    flip: extra.flip || false,
    fast: extra.fast || false,
    sx: 1 + ((extra.sx ?? 1) - 1) * fade,
    sy: 1 + ((extra.sy ?? 1) - 1) * fade,
    tilt: (extra.tilt ?? 0) * fade,
  };
}

const wave = Math.sin;
const pi = Math.PI;

// Snoozy (cat): slow, low, and sleepy. None of these hurry.
const snoozyAnims = [
  // 0 yawn: stretch tall and tip the head back
  (p: number, f: number) => shaped(0, wave(p * pi) * 8, f, { sy: 1 + wave(p * pi) * 0.34, tilt: wave(p * pi) * -0.28 }),
  // 1 nod off: two heavy nods
  (p: number, f: number) => shaped(wave(p * pi * 2) * 3, wave(p * pi) * 3, f, { tilt: wave(p * pi * 2) * 0.55, sy: 1 - Math.abs(wave(p * pi * 2)) * 0.12 }),
  // 2 snore: a slow rise and fall, body puffing
  (p: number, f: number) => shaped(wave(p * pi * 2) * 3, Math.abs(wave(p * pi)) * 11, f, { sx: 1 + wave(p * pi) * 0.12, sy: 1 + wave(p * pi) * 0.08 }),
  // 3 slow sway: one lazy rock to each side
  (p: number, f: number) => shaped(wave(p * pi * 2) * 16, 0, f, { tilt: wave(p * pi * 2) * 0.38 }),
  // 4 droop: slump to the right and go flat
  (p: number, f: number) => shaped((1 - Math.cos(p * pi)) * 14, 0, f, { tilt: (1 - Math.cos(p * pi)) * 0.42, sy: 1 - (1 - Math.cos(p * pi)) * 0.16, sx: 1 + (1 - Math.cos(p * pi)) * 0.12 }),
  // 5 stretch: spread wide, barely leaving the ground
  (p: number, f: number) => shaped(0, wave(p * pi) * 5, f, { sx: 1 + wave(p * pi) * 0.42, sy: 1 - wave(p * pi) * 0.16 }),
  // 6 blink-dip: three quick flattenings
  (p: number, f: number) => shaped(0, 0, f, { sy: 1 - Math.abs(wave(p * pi * 3)) * 0.28, sx: 1 + Math.abs(wave(p * pi * 3)) * 0.14 }),
  // 7 curl: a small tight circle
  (p: number, f: number) => shaped(wave(p * pi * 2) * 10, (1 - Math.cos(p * pi * 2)) * 7, f, { tilt: wave(p * pi * 2) * 0.4 }),
  // 8 settle: one soft hop that lands in a squash
  (p: number, f: number) => shaped(0, wave(p * pi) * 8, f, { sy: 1 - wave(p * pi) * 0.2, sx: 1 + wave(p * pi) * 0.1 }),
  // 9 dream-drift: a slow arc up and across
  (p: number, f: number) => shaped(wave(p * pi) * 12, wave(p * pi) * 12, f, { tilt: wave(p * pi) * 0.16 }),
];

// Zoomy (dog): fast, high, and often turning around.
const zoomyAnims = [
  // 0 dash: shoot sideways, feet blurring, then face back
  (p: number, f: number) => shaped(wave(p * pi) * 24, Math.abs(wave(p * pi * 3)) * 12, f, { flip: p > 0.18 && p < 0.72, fast: true, sx: 1 + wave(p * pi) * 0.22, sy: 1 - wave(p * pi) * 0.1 }),
  // 1 spin: hop in place while turning left and right
  (p: number, f: number) => shaped(wave(p * pi * 2) * 8, Math.abs(wave(p * pi * 4)) * 14, f, { flip: p > 0.12 && p < 0.88 && Math.floor(p * 8) % 2 === 1, fast: true }),
  // 2 skid: a long slide with the body tipped
  (p: number, f: number) => shaped(wave(p * pi) * 26, wave(p * pi) * 4, f, { fast: true, tilt: wave(p * pi) * -0.45, sx: 1 + wave(p * pi) * 0.2 }),
  // 3 zigzag: four sharp cuts, flipping each way
  (p: number, f: number) => shaped(wave(p * pi * 4) * 16, Math.abs(wave(p * pi * 4)) * 10, f, { flip: p > 0.08 && wave(p * pi * 4) < 0, fast: true }),
  // 4 pogo: four tall bounces
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 4)) * 24, f, { fast: true, sy: 1 + Math.abs(wave(p * pi * 4)) * 0.2, sx: 1 - Math.abs(wave(p * pi * 4)) * 0.08 }),
  // 5 whip-turn: lean into a turn and come back the other way
  (p: number, f: number) => shaped(wave(p * pi * 2) * 18, Math.abs(wave(p * pi * 2)) * 10, f, { flip: p > 0.42 && p < 0.88, fast: true, tilt: wave(p * pi) * 0.4 }),
  // 6 scramble: a flurry of little hops
  (p: number, f: number) => shaped(wave(p * pi * 6) * 10, Math.abs(wave(p * pi * 6)) * 16, f, { fast: true, sx: 1 + wave(p * pi * 6) * 0.08 }),
  // 7 leap: one big arc
  (p: number, f: number) => shaped(wave(p * pi) * 20, wave(p * pi) * 28, f, { fast: true, sy: 1 + wave(p * pi) * 0.24, sx: 1 - wave(p * pi) * 0.08 }),
  // 8 bounce: three even bounces, squashing on the way down
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 3)) * 20, f, { fast: true, sy: 1 - Math.abs(wave(p * pi * 6)) * 0.18, sx: 1 + Math.abs(wave(p * pi * 6)) * 0.1 }),
  // 9 victory hop: two hops and a turn in the middle
  (p: number, f: number) => shaped(wave(p * pi) * 6, Math.abs(wave(p * pi * 2)) * 18, f, { flip: p > 0.28 && p < 0.62, fast: true, sy: 1 + Math.abs(wave(p * pi * 2)) * 0.12 }),
];

// Floaty (ghost): leaves the ground. Higher than Snoozy on every matching move.
const floatyAnims = [
  // 0 rise: straight up, almost off the card
  (p: number, f: number) => shaped(0, wave(p * pi) * 30, f, { sy: 1 + wave(p * pi) * 0.1 }),
  // 1 drift: a high sideways float
  (p: number, f: number) => shaped(wave(p * pi * 2) * 16, wave(p * pi) * 26, f, { tilt: wave(p * pi * 2) * 0.22 }),
  // 2 sway: rock while hanging in the air
  (p: number, f: number) => shaped(wave(p * pi * 2) * 18, wave(p * pi) * 22, f, { tilt: wave(p * pi * 2) * 0.36 }),
  // 3 hover: stay up, with a small wander
  (p: number, f: number) => shaped(wave(p * pi * 2) * 6, wave(p * pi) * 24, f),
  // 4 sink: drop below the line, then come back
  (p: number, f: number) => shaped(0, -wave(p * pi) * 20, f, { sy: 1 - wave(p * pi) * 0.18, sx: 1 + wave(p * pi) * 0.12 }),
  // 5 glide: a long smooth crossing
  (p: number, f: number) => shaped(wave(p * pi) * 22, wave(p * pi) * 22, f, { tilt: wave(p * pi) * -0.25 }),
  // 6 bob: two lifts
  (p: number, f: number) => shaped(wave(p * pi * 2) * 8, Math.abs(wave(p * pi * 2)) * 18, f),
  // 7 tilt: tip hard while rising
  (p: number, f: number) => shaped(wave(p * pi) * 14, wave(p * pi) * 20, f, { tilt: wave(p * pi) * 0.5 }),
  // 8 loop: a tall circle
  (p: number, f: number) => shaped(wave(p * pi * 2) * 14, (1 - Math.cos(p * pi * 2)) * 14, f),
  // 9 settle: ease down from a float
  (p: number, f: number) => shaped(wave(p * pi * 2) * 8, wave(p * pi) * 18, f, { tilt: wave(p * pi) * 0.12 }),
];

// Wiggles (fire): feet stay on the ground. The body shakes, squashes, and tips.
const wigglesAnims = [
  // 0 shake: a fast rattle
  (p: number, f: number) => shaped(wave(p * pi * 8) * 14, 0, f, { fast: true, tilt: wave(p * pi * 8) * 0.22 }),
  // 1 shimmy: a wider sway that also stretches
  (p: number, f: number) => shaped(wave(p * pi * 6) * 20, 0, f, { fast: true, sx: 1 + wave(p * pi * 6) * 0.22 }),
  // 2 jiggle: tiny and very fast, bouncing in height
  (p: number, f: number) => shaped(wave(p * pi * 10) * 8, 0, f, { fast: true, sy: 1 + wave(p * pi * 10) * 0.2 }),
  // 3 side-step: one big step, then look back
  (p: number, f: number) => shaped(wave(p * pi) * 26, 0, f, { fast: true, flip: p > 0.46 && p < 0.82, tilt: wave(p * pi) * 0.2 }),
  // 4 squirm: four wiggles tipped the other way
  (p: number, f: number) => shaped(wave(p * pi * 4) * 16, 0, f, { fast: true, tilt: wave(p * pi * 4) * -0.42 }),
  // 5 tremor: a shiver, legs quiet
  (p: number, f: number) => shaped(wave(p * pi * 12) * 7, 0, f, { sx: 1 + wave(p * pi * 12) * 0.1, sy: 1 - wave(p * pi * 12) * 0.08 }),
  // 6 wiggle: the classic wide wag
  (p: number, f: number) => shaped(wave(p * pi * 3) * 18, 0, f, { fast: true, tilt: wave(p * pi * 3) * 0.36 }),
  // 7 twist: turn to face each way and lean
  (p: number, f: number) => shaped(wave(p * pi * 2) * 8, 0, f, { flip: (p > 0.22 && p < 0.46) || (p > 0.58 && p < 0.82), tilt: wave(p * pi * 2) * 0.5 }),
  // 8 quick step: two hurried steps
  (p: number, f: number) => shaped(wave(p * pi * 2) * 22, 0, f, { fast: true, sy: 1 - Math.abs(wave(p * pi * 2)) * 0.14, sx: 1 + Math.abs(wave(p * pi * 2)) * 0.08 }),
  // 9 settle: a small slide that ends in a sigh
  (p: number, f: number) => shaped(wave(p * pi) * 8, 0, f, { sy: 1 - wave(p * pi) * 0.22, sx: 1 + wave(p * pi) * 0.16, tilt: wave(p * pi) * 0.1 }),
];

// Dreamy (star): every move travels to both sides, or at least well off center.
const dreamyAnims = [
  // 0 slow loop
  (p: number, f: number) => shaped(wave(p * pi * 2) * 16, (1 - Math.cos(p * pi * 2)) * 12, f, { tilt: wave(p * pi * 2) * 0.2 }),
  // 1 figure-eight
  (p: number, f: number) => shaped(wave(p * pi * 2) * 18, wave(p * pi * 4) * 12, f),
  // 2 moon bob: rise while sliding
  (p: number, f: number) => shaped(wave(p * pi) * 14, wave(p * pi) * 18, f, { tilt: wave(p * pi) * 0.22 }),
  // 3 spin-drift: three tight turns across
  (p: number, f: number) => shaped(wave(p * pi * 3) * 14, (1 - Math.cos(p * pi * 3)) * 8, f, { tilt: wave(p * pi * 3) * 0.45 }),
  // 4 float up, weaving
  (p: number, f: number) => shaped(wave(p * pi * 2) * 12, wave(p * pi) * 22, f, { sy: 1 + wave(p * pi) * 0.1 }),
  // 5 sway: wide, barely up
  (p: number, f: number) => shaped(wave(p * pi * 2) * 20, wave(p * pi) * 4, f, { tilt: wave(p * pi * 2) * 0.32 }),
  // 6 twirl
  (p: number, f: number) => shaped(wave(p * pi * 2) * 14, (1 - Math.cos(p * pi * 2)) * 11, f, { tilt: wave(p * pi * 4) * 0.48 }),
  // 7 dip: swing across and duck
  (p: number, f: number) => shaped(wave(p * pi) * 16, -wave(p * pi) * 10, f, { tilt: wave(p * pi) * -0.3 }),
  // 8 circle
  (p: number, f: number) => shaped(wave(p * pi * 2) * 15, (1 - Math.cos(p * pi * 2)) * 11, f),
  // 9 settle: a last gentle loop
  (p: number, f: number) => shaped(wave(p * pi * 2) * 12, wave(p * pi) * 6, f, { sy: 1 - wave(p * pi) * 0.08 }),
];

// Huggy (heart): bouncy. Hearts are added for moves 2, 3, 5, and 8.
const huggyAnims = [
  // 0 bounce
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 2)) * 20, f, { fast: true, sy: 1 + Math.abs(wave(p * pi * 2)) * 0.18, sx: 1 - Math.abs(wave(p * pi * 2)) * 0.06 }),
  // 1 double bounce: four quick hops
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 4)) * 16, f, { fast: true, sy: 1 - Math.abs(wave(p * pi * 8)) * 0.14 }),
  // 2 lean in
  (p: number, f: number) => shaped(-wave(p * pi) * 16, wave(p * pi) * 6, f, { tilt: -wave(p * pi) * 0.36, sx: 1 + wave(p * pi) * 0.14 }),
  // 3 squeeze
  (p: number, f: number) => shaped(wave(p * pi * 2) * 4, 0, f, { fast: true, sx: 1 - wave(p * pi) * 0.32, sy: 1 + wave(p * pi) * 0.28 }),
  // 4 hop
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 2)) * 14, f, { fast: true }),
  // 5 nuzzle
  (p: number, f: number) => shaped(-wave(p * pi) * 18, 0, f, { fast: true, tilt: -wave(p * pi) * 0.42 }),
  // 6 sway
  (p: number, f: number) => shaped(wave(p * pi * 2) * 16, 0, f, { tilt: wave(p * pi * 2) * 0.28 }),
  // 7 jump: one big happy jump
  (p: number, f: number) => shaped(0, wave(p * pi) * 28, f, { fast: true, sy: 1 + wave(p * pi) * 0.26, sx: 1 - wave(p * pi) * 0.1 }),
  // 8 heart pop
  (p: number, f: number) => shaped(0, Math.abs(wave(p * pi * 2)) * 14, f, { fast: true, sy: 1 + Math.abs(wave(p * pi * 2)) * 0.3, sx: 1 + Math.abs(wave(p * pi * 2)) * 0.08 }),
  // 9 settle
  (p: number, f: number) => shaped(wave(p * pi * 2) * 8, wave(p * pi) * 6, f, { sy: 1 - wave(p * pi) * 0.12 }),
];

const ALL_ANIMS: { [shape: string]: Array<(p: number, f: number, a: number) => { dx: number; lift: number; flip: boolean; fast: boolean; sx: number; sy: number; tilt: number }> } = {
  cat: snoozyAnims,
  dog: zoomyAnims,
  ghost: floatyAnims,
  fire: wigglesAnims,
  star: dreamyAnims,
  heart: huggyAnims,
};

// The reaction `ageMs` after the line arrived. Same inputs, same answer, so every screen
// draws it alike. The room chooses `index` once per line. With no index, the words pick
// the move. Pass '' (empty) for the legacy single animation per shape.
function buildReaction(shape: string, ageMs: number, talk?: string, index?: number): Reaction {
  const age = Math.max(0, ageMs);
  if (age >= REACT_MS) {
    // The movement is over. A little extra may still be fading out.
    const kind = extraKindFor(shape);
    return kind ? { dx: 0, lift: 0, flip: false, fast: false, extra: extraFor(kind, age), sx: 1, sy: 1, tilt: 0, effects: [] } : STILL;
  }
  const progress = age / REACT_MS;
  const fade = fadeOut(progress);

  // Use the old single animation per shape when no text is given (legacy).
  if (!talk || talk === '') {
    if (shape === 'cat') {
      // Snoozy: one slow, lazy bob, then a sleepy sway.
      const lift = progress < 0.5 ? Math.sin((progress / 0.5) * Math.PI) * 10 : 0;
      const dx = progress < 0.5 ? 0 : Math.sin((progress - 0.5) * Math.PI * 4) * 3 * fade;
      return { dx: dx, lift: lift, flip: false, fast: false, extra: extraFor('z', age), sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (shape === 'dog') {
      // Zoomy: quick excited hops, turning left and right as if spinning round.
      const lift = Math.abs(Math.sin((age / 110) * Math.PI)) * 18 * fade;
      const flip = progress < 0.85 && Math.floor(age / 180) % 2 === 1;
      return { dx: 0, lift: lift, flip: flip, fast: true, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (shape === 'ghost') {
      // Floaty: drifts up, sways gently, and settles back down.
      const lift = Math.sin(progress * Math.PI) * 20;
      const dx = Math.sin(progress * Math.PI * 2) * 4;
      return { dx: dx, lift: lift, flip: false, fast: false, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (shape === 'fire') {
      // Wiggles: a fast side-to-side shake with its feet on the ground.
      return { dx: Math.sin(age / 35) * 6 * fade, lift: 0, flip: false, fast: true, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (shape === 'star') {
      // Dreamy: one slow little loop, ending where it started.
      const turn = progress * Math.PI * 2;
      return { dx: Math.sin(turn) * 10, lift: (1 - Math.cos(turn)) * 8, flip: false, fast: false, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (shape === 'heart') {
      // Huggy: two happy bounces, and a heart floats up.
      const lift = Math.abs(Math.sin(progress * Math.PI * 2)) * 16;
      return { dx: 0, lift: lift, flip: false, fast: true, extra: extraFor('heart', age), sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    // Any other shape: the excited hop every hippo used to do.
    const lift = Math.abs(Math.sin((age / 150) * Math.PI)) * 28;
    return { dx: Math.sin(age / 70) * 4, lift: lift, flip: false, fast: true, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
  }

  // Unknown shape: keep the old excited hop regardless of text.
  if (!ALL_ANIMS[shape]) {
    const lift = Math.abs(Math.sin((age / 150) * Math.PI)) * 28;
    return { dx: Math.sin(age / 70) * 4, lift, flip: false, fast: true, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
  }

  // The room's pick when it sent one. Otherwise the words decide, and the same words
  // always decide the same way.
  const animIndex = animIndexOf(talk, index);
  const anims = ALL_ANIMS[shape];
  const fn = anims[animIndex];
  const result = fn(progress, fade, age);

  // Build the final Reaction. Snoozy always gets 'z' on its animations.
  // Huggy gets 'heart' on animations 2, 3, 5, and 8 (affection-themed).
  let extraKind: 'z' | 'heart' | null = null;
  if (shape === 'cat') {
    extraKind = 'z';
  } else if (shape === 'heart') {
    if ([2, 3, 5, 8].includes(animIndex)) {
      extraKind = 'heart';
    }
  }

  return {
    dx: result.dx,
    lift: result.lift,
    flip: result.flip || false,
    fast: result.fast || false,
    extra: extraKind ? extraFor(extraKind, age) : null,
    sx: result.sx,
    sy: result.sy,
    tilt: result.tilt,
    effects: [],
  };
}

// The little picture that belongs to each hippo. Same inputs, same picture.
function marksFor(shape: string, progress: number, fade: number, age: number, lift: number, dx: number): Mark[] {
  if (shape === 'ghost') {
    // The puddle shows up as Floaty comes back down, then sits where it landed.
    if (progress < 0.38) return [];
    const land = Math.min(1, (progress - 0.38) / 0.42);
    const down = 1 - Math.min(1, Math.abs(lift) / 22);
    const alpha = land * (0.3 + 0.7 * down);
    return [
      { kind: 'puddle', dx: dx * 0.2, dy: 2, size: 14 + land * 24, alpha: alpha, rot: 0 },
      { kind: 'puddle', dx: dx * 0.2, dy: 2, size: 26 + land * 16, alpha: alpha * 0.4, rot: 0 },
    ];
  }
  if (shape === 'star') {
    const marks: Mark[] = [];
    for (let i = 0; i < 3; i++) {
      const ang = age / 240 + i * 2.094;
      const rad = 18 + i * 6;
      marks.push({
        kind: 'star',
        dx: Math.cos(ang) * rad,
        dy: -50 + Math.sin(ang) * 14,
        size: 5 + i,
        alpha: 0.45 + fade * 0.55,
        rot: ang,
      });
    }
    return marks;
  }
  if (shape === 'dog') {
    const dir = dx >= 0 ? -1 : 1;
    return [
      { kind: 'dust', dx: dir * 16, dy: -3, size: 8, alpha: fade * 0.75, rot: 0 },
      { kind: 'dust', dx: dir * 28, dy: -7, size: 5, alpha: fade * 0.45, rot: 0 },
      { kind: 'speed', dx: dir * 24, dy: -30, size: 18, alpha: fade * 0.85, rot: dir },
    ];
  }
  if (shape === 'fire') {
    return [
      { kind: 'squiggle', dx: -24, dy: -34, size: 16, alpha: 0.35 + fade * 0.55, rot: -1 },
      { kind: 'squiggle', dx: 24, dy: -28, size: 14, alpha: 0.35 + fade * 0.55, rot: 1 },
    ];
  }
  if (shape === 'cat') {
    return [{ kind: 'moon', dx: 30, dy: -62 - progress * 8, size: 7, alpha: 0.9, rot: 0 }];
  }
  if (shape === 'heart') {
    return [
      { kind: 'mini-heart', dx: -18, dy: -36 - (age % 500) / 16, size: 5, alpha: fade, rot: 0 },
      { kind: 'mini-heart', dx: 20, dy: -50 - (age % 420) / 14, size: 4, alpha: fade * 0.8, rot: 0 },
    ];
  }
  return [];
}

function animIndexOf(talk: string, index: number | undefined): number {
  if (typeof index === 'number' && isFinite(index)) {
    const n = Math.floor(index);
    if (n >= 0 && n < 10) return n;
  }
  return pickAnimation(talk);
}

// The reaction `ageMs` after the line arrived, plus that hippo's pictures when this
// line was rolled to show them. Leave `pick` off and the pictures show, which is what
// the checks use. A live line passes the room's roll.
export function reactionFor(shape: string, ageMs: number, talk?: string, pick?: { index?: number; effect?: boolean }): Reaction {
  const reaction = buildReaction(shape, ageMs, talk, pick && pick.index);
  if (pick && pick.effect === false) return reaction;
  const age = Math.max(0, ageMs);
  if (age >= REACT_MS + 800) return reaction;
  const progress = Math.min(1, age / REACT_MS);
  const fade = age >= REACT_MS ? Math.max(0, 1 - (age - REACT_MS) / 800) : fadeOut(progress);
  const marks = marksFor(shape, progress, fade, age, reaction.lift, reaction.dx);
  reaction.effects = marks.map(function (mark) {
    return { kind: mark.kind, dx: mark.dx, dy: mark.dy, size: mark.size, alpha: mark.alpha * (age >= REACT_MS ? fade : 1), rot: mark.rot };
  }).filter(function (mark) { return mark.alpha > 0.04; });
  return reaction;
}
