// Rounds: every pet picks one home to visit, then the planner routes all pets together.
//
// One round:
//   1. Each pet picks a destination home, using the rules below.
//   2. planAll routes all the pets from where they are to their destinations.
//   3. If no plan is found, the round is skipped and the pets wait.
//
// Rules for picking a destination:
//   - Two pets can't pick the same home in one round.
//   - A pet can't pick the home it is at now, since that's the one it just visited.
//   - A pet can pick its own home only after it has been away for OWN_HOME_WAIT rounds.

import { isBlocked, type Grid } from './grid.js';
import { planAll, type PlanBudget } from './cbs.js';
import type { Cell, Pet, Plan } from './types.js';

// Rounds a pet must be away before it can pick its own home again.
export const OWN_HOME_WAIT = 2;

// How many random picks to try in one round before giving up on it.
const PICK_TRIES = 20;

// A home spot on the grid. `slot` identifies it, and `cell` is where it sits.
export interface HomeSpot {
  slot: number;
  cell: Cell;
}

// What a round needs to know about one pet.
export interface RoundPet {
  id: string;
  ownSlot: number;     // the slot of this pet's own home
  slot: number;        // the slot of the home it is at now
  roundsAway: number;  // rounds since it was last at its own home
}

export interface RoundResult {
  ok: boolean;                        // false means no plan: the pets wait this round
  destinations: Map<string, number>;  // pet id -> slot it is heading to
  plan: Plan | null;
  // The tick the round ends: the arrival tick of the last pet.
  // Pets wait at their destinations until then.
  endTick: number;
}

// Converts a home stored as fractions of the screen (0 to 1) into a grid cell.
export function homeCell(grid: Grid, x: number, y: number): Cell {
  const col = Math.min(grid.cols - 1, Math.floor(x * grid.cols));
  const row = Math.min(grid.rows - 1, Math.floor(y * grid.rows));
  return { col: col, row: row };
}

// Shuffles a copy of the list, so each try goes through the pets in a different order.
function shuffled<T>(items: T[], rng: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const held = copy[i];
    copy[i] = copy[j];
    copy[j] = held;
  }
  return copy;
}

// One try at picking a home for every pet. Returns null if some pet has no choice left.
function tryPickDestinations(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  rng: () => number
): Map<string, number> | null {
  const taken = new Set<number>();
  const picks = new Map<string, number>();

  for (const pet of shuffled(pets, rng)) {
    const options = homes.filter(function (home) {
      if (home.slot === pet.slot) return false;   // not the home it's at now
      if (taken.has(home.slot)) return false;     // not a home another pet has picked
      if (home.slot === pet.ownSlot && pet.roundsAway < OWN_HOME_WAIT) return false;
      return !isBlocked(grid, home.cell);         // a box may cover the home
    });
    if (options.length === 0) return null;

    const choice = options[Math.floor(rng() * options.length)];
    taken.add(choice.slot);
    picks.set(pet.id, choice.slot);
  }
  return picks;
}

// Picks a destination for every pet. Tries a few times, since a random try can get stuck.
function pickDestinations(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  rng: () => number
): Map<string, number> | null {
  for (let attempt = 0; attempt < PICK_TRIES; attempt++) {
    const picks = tryPickDestinations(grid, pets, homes, rng);
    if (picks !== null) return picks;
  }
  return null;
}

// Runs one round: picks destinations, then plans every pet's route at once.
export function runRound(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  budget: PlanBudget,
  rng: () => number = Math.random
): RoundResult {
  const destinations = pickDestinations(grid, pets, homes, rng);
  if (destinations === null) return { ok: false, destinations: new Map(), plan: null, endTick: 0 };

  // Look up each home's cell by its slot.
  const cellOf = new Map<number, Cell>();
  for (const home of homes) {
    cellOf.set(home.slot, home.cell);
  }

  const plannerPets: Pet[] = pets.map(function (pet) {
    return {
      id: pet.id,
      start: cellOf.get(pet.slot)!,
      goal: cellOf.get(destinations.get(pet.id)!)!,
    };
  });

  const plan = planAll(grid, plannerPets, budget);
  if (plan === null) return { ok: false, destinations: destinations, plan: null, endTick: 0 };

  // The round ends when the last pet arrives. Each route's last tick is its arrival tick.
  let endTick = 0;
  for (const route of plan.values()) {
    endTick = Math.max(endTick, route.length - 1);
  }
  return { ok: true, destinations: destinations, plan: plan, endTick: endTick };
}

// Moves each pet to the home it went to, and updates how long it has been away.
// Call this after a round that ran, to get the pets for the next round.
export function advancePets(pets: RoundPet[], destinations: Map<string, number>): RoundPet[] {
  return pets.map(function (pet) {
    const slot = destinations.get(pet.id)!;
    const atOwnHome = slot === pet.ownSlot;
    return {
      id: pet.id,
      ownSlot: pet.ownSlot,
      slot: slot,
      roundsAway: atOwnHome ? 0 : pet.roundsAway + 1,
    };
  });
}
