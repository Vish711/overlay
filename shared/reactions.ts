// A line used to pick one of 10 moves for that hippo. We do not do that anymore.
// Every hippo stays put, including one added later. The speech bubble is separate,
// and it does not move the pet.

import { TALK_MS } from './session.js';

// Kept so a caller can still ask how long a line is on screen.
export const REACT_MS = TALK_MS;
export const EXTRA_MS = 2400;

export interface Extra {
  kind: 'z' | 'heart';
  dx: number;
  rise: number;
  alpha: number;
}

export interface Reaction {
  dx: number;
  lift: number;
  flip: boolean;
  fast: boolean;
  extra: Extra | null;
  sx: number;
  sy: number;
  tilt: number;
  effects: Mark[];
}

export interface Mark {
  kind: 'puddle' | 'star' | 'dust' | 'squiggle' | 'speed' | 'moon' | 'mini-heart';
  dx: number;
  dy: number;
  size: number;
  alpha: number;
  rot: number;
}

// No picture floats up beside the chat box.
export function extraKindFor(_shape: string): 'z' | 'heart' | null {
  return null;
}

// The same still pose for every hippo, every line, and every saved move number.
export function reactionFor(
  _shape: string,
  _ageMs: number,
  _talk?: string,
  _pick?: { index?: number; effect?: boolean }
): Reaction {
  return {
    dx: 0,
    lift: 0,
    flip: false,
    fast: false,
    extra: null,
    sx: 1,
    sy: 1,
    tilt: 0,
    effects: []
  };
}
