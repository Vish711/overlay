// Rounds: every pet picks one home to visit, then the planner routes all pets together.
//
// One round:
//   1. Each pet picks a destination home, using the rules below.
//   2. A pet with no home it can reach wanders free squares until the round ends.
//   3. planAll routes the pets that have a destination, from where they are to their homes.
//   4. If no plan is found, the round is skipped and the pets wait.
//
// Rules for picking a destination:
//   - Two pets can't pick the same home in one round.
//   - A pet can't pick the home it is at now, since that's the one it just visited.
//   - A pet can pick its own home only after it has been away for OWN_HOME_WAIT rounds.
//   - A pet can only pick a home it can walk to through free squares (boxes may wall it off).

import { cellKey, isBlocked, neighbors, type Grid } from './grid.js';
import { planAll, type PlanBudget } from './cbs.js';
import { startCells } from './starts.js';
import { wanderRoute } from './wander.js';
import type { Cell, Pet, Plan } from './types.js';

// Rounds a pet must be away before it can pick its own home again.
export const OWN_HOME_WAIT = 2;

// How many random picks to try in one round before settling for the best one.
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
  // The square the pet is on when that isn't its home's square (see starts.ts). Without it,
  // the pet is at its home.
  at?: Cell;
}

export interface RoundResult {
  ok: boolean;                        // false means no plan: the pets wait this round
  destinations: Map<string, number>;  // pet id -> slot it is heading to (wanderers are not listed)
  wanderers: string[];                // pet ids with no home to reach this round
  plan: Plan | null;
  // The tick the round ends: the arrival tick of the last pet, or the full budget if anyone wanders.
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

// Every free square a pet can walk to from this square.
function reachableFrom(grid: Grid, start: Cell): Set<string> {
  const seen = new Set<string>([cellKey(start)]);
  const queue: Cell[] = [start];
  for (let i = 0; i < queue.length; i++) {
    const next = neighbors(grid, queue[i]);
    for (let j = 0; j < next.length; j++) {
      const key = cellKey(next[j]);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(next[j]);
    }
  }
  return seen;
}

// The homes each pet picked, and the pets that have no home to go to.
interface Picks {
  destinations: Map<string, number>;
  wanderers: string[];
}

// One try at picking a home for every pet.
function tryPickDestinations(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  reach: Map<string, Set<string>>,
  rng: () => number
): Picks {
  const taken = new Set<number>();
  const destinations = new Map<string, number>();
  const wanderers: string[] = [];

  for (const pet of shuffled(pets, rng)) {
    const reachable = reach.get(pet.id) || new Set<string>();
    const options = homes.filter(function (home) {
      if (home.slot === pet.slot) return false;   // not the home it's at now
      if (taken.has(home.slot)) return false;     // not a home another pet has picked
      if (home.slot === pet.ownSlot && pet.roundsAway < OWN_HOME_WAIT) return false;
      if (isBlocked(grid, home.cell)) return false;   // a box may cover the home
      return reachable.has(cellKey(home.cell));       // a box may wall the home off
    });
    if (options.length === 0) {
      wanderers.push(pet.id);
      continue;
    }
    const choice = options[Math.floor(rng() * options.length)];
    taken.add(choice.slot);
    destinations.set(pet.id, choice.slot);
  }
  return { destinations: destinations, wanderers: wanderers };
}

// Picks a home for every pet. Tries a few times, since a random try can leave a pet without
// a home. Keeps the try with the fewest wanderers.
function pickDestinations(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  starts: Map<string, Cell>,
  rng: () => number
): Picks {
  const reach = new Map<string, Set<string>>();
  for (const pet of pets) {
    const start = starts.get(pet.id);
    reach.set(pet.id, start ? reachableFrom(grid, start) : new Set<string>());
  }

  let best: Picks | null = null;
  for (let attempt = 0; attempt < PICK_TRIES; attempt++) {
    const picks = tryPickDestinations(grid, pets, homes, reach, rng);
    if (best === null || picks.wanderers.length < best.wanderers.length) best = picks;
    if (best.wanderers.length === 0) break;
  }
  return best!;
}

// Runs one round: picks homes, plans the pets that have one, and sends the rest wandering.
export function runRound(
  grid: Grid,
  pets: RoundPet[],
  homes: HomeSpot[],
  budget: PlanBudget,
  rng: () => number = Math.random
): RoundResult {
  // Look up each home's cell by its slot.
  const cellOf = new Map<number, Cell>();
  for (const home of homes) {
    cellOf.set(home.slot, home.cell);
  }

  // Where each pet starts: its home, or the square it is on (starts.ts).
  const starts = startCells(grid, pets, cellOf);
  const picks = pickDestinations(grid, pets, homes, starts, rng);

  // Only pets with a home are planned against the homes.
  const plannerPets: Pet[] = pets
    .filter(function (pet) { return picks.destinations.has(pet.id) && starts.has(pet.id); })
    .map(function (pet) {
      return {
        id: pet.id,
        start: starts.get(pet.id)!,
        goal: cellOf.get(picks.destinations.get(pet.id)!)!,
      };
    });

  const planned = planAll(grid, plannerPets, budget);
  if (planned === null) {
    return { ok: false, destinations: new Map(), wanderers: [], plan: null, endTick: 0 };
  }

  // Each wandering pet walks free squares for the whole budget, avoiding the routes already planned.
  const plan: Plan = new Map(planned);
  for (const id of picks.wanderers) {
    const start = starts.get(id);
    if (!start) continue;
    plan.set(id, wanderRoute(grid, start, plan, budget.maxTick, rng));
  }

  // The round ends when the last pet arrives. A wanderer's route runs the full budget.
  let endTick = 0;
  for (const route of plan.values()) {
    endTick = Math.max(endTick, route.length - 1);
  }
  return {
    ok: true,
    destinations: picks.destinations,
    wanderers: picks.wanderers,
    plan: plan,
    endTick: endTick,
  };
}

// Moves each pet to the home it went to, and updates how long it has been away.
// A pet that wandered has no destination, so it stays where it is.
// Call this after a round that ran, to get the pets for the next round.
export function advancePets(pets: RoundPet[], destinations: Map<string, number>): RoundPet[] {
  return pets.map(function (pet) {
    const slot = destinations.get(pet.id);
    if (slot === undefined) return { ...pet };
    const atOwnHome = slot === pet.ownSlot;
    return {
      id: pet.id,
      ownSlot: pet.ownSlot,
      slot: slot,
      roundsAway: atOwnHome ? 0 : pet.roundsAway + 1,
    };
  });
}
