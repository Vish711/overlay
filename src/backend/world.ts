// The pets one window sees, planned round by round from its account's boxes and homes.
//
// For a window in a room:
//   - Each client in the room is a pet.
//   - Each pet gets one of the account's home slots: the first free one, in order.
//   - Boxes and homes come from the account. The screen size comes from the window.

import type { DatabaseSync } from 'node:sqlite';
import { listBoxes } from './boxes.js';
import { listHomes } from './homes.js';
import { buildGrid, type Grid } from './planner/grid.js';
import { homeCell, runRound, type HomeSpot, type RoundPet, type RoundResult } from './planner/rounds.js';
import type { PlanBudget } from './planner/cbs.js';
import type { Cell, Plan } from './planner/types.js';

// The window's size in pixels. Boxes are in the same pixels.
export interface Screen {
  width: number;
  height: number;
}

// How long one tick lasts on screen, in milliseconds.
export const TICK_MS = 250;

// How long to wait before trying again after a round with no plan.
export const RETRY_MS = 1000;

// How hard the planner may work in one round.
export const ROUND_BUDGET: PlanBudget = { maxNodes: 2000, maxTick: 200 };

// Checks a screen size that a browser sent. Returns it, or null if it makes no sense.
export function checkScreen(value: unknown): Screen | null {
  if (!value || typeof value !== 'object') return null;
  const screen = value as { width?: unknown; height?: unknown };
  if (typeof screen.width !== 'number' || typeof screen.height !== 'number') return null;
  if (!(screen.width >= 1 && screen.width <= 10000)) return null;
  if (!(screen.height >= 1 && screen.height <= 10000)) return null;
  return { width: screen.width, height: screen.height };
}

// The home slots an account has saved, in order.
export async function homeSlots(db: DatabaseSync, accountId: string): Promise<number[]> {
  const homes = await listHomes(db, accountId);
  return homes.map(function (home) { return home.slot; });
}

// Updates the pets for a new round. Pets already in the room keep their place.
// A new member gets the first home slot that no current pet is using.
// A member who left is dropped.
export function syncPets(previous: RoundPet[], memberIds: string[], slots: number[]): RoundPet[] {
  const pets = previous.filter(function (pet) { return memberIds.includes(pet.id); });
  const used = new Set(pets.map(function (pet) { return pet.ownSlot; }));

  for (const id of memberIds) {
    if (pets.some(function (pet) { return pet.id === id; })) continue;
    const slot = slots.find(function (s) { return !used.has(s); });
    if (slot === undefined) break;   // no home left for this member
    used.add(slot);
    pets.push({ id: id, ownSlot: slot, slot: slot, roundsAway: 0 });
  }
  return pets;
}

// Plans the next round for one window, against its account's boxes and homes.
// Also returns the grid and homes, so the caller can draw the result.
export async function planRound(
  db: DatabaseSync,
  accountId: string,
  screen: Screen,
  pets: RoundPet[]
): Promise<{ grid: Grid; homes: HomeSpot[]; result: RoundResult }> {
  const boxes = await listBoxes(db, accountId);
  const grid = buildGrid(screen.width, screen.height, boxes);
  const savedHomes = await listHomes(db, accountId);
  const homes: HomeSpot[] = savedHomes.map(function (home) {
    return { slot: home.slot, cell: homeCell(grid, home.x, home.y) };
  });
  const result = runRound(grid, pets, homes, ROUND_BUDGET);
  return { grid: grid, homes: homes, result: result };
}

// A warning for when a room has more pets than the account has homes. Null if there are enough.
export function homesShortMessage(pets: number, homes: number): string | null {
  if (pets <= homes) return null;
  const missing = pets - homes;
  return 'You have ' + homes + ' ' + (homes === 1 ? 'home' : 'homes') + ' for ' + pets + ' pets in this room. '
    + 'Set ' + missing + ' more ' + (missing === 1 ? 'home' : 'homes') + ' so every pet has one.';
}

// A round's routes, in the form the browser receives them.
export function routesOf(plan: Plan): Array<{ petId: string; cells: Cell[] }> {
  const routes: Array<{ petId: string; cells: Cell[] }> = [];
  for (const [petId, cells] of plan) {
    routes.push({ petId: petId, cells: cells });
  }
  return routes;
}
