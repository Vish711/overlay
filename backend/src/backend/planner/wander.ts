// Wandering: a pet with no home it can reach walks free squares for the whole round.
// It never steps onto a box, never onto a square another pet is on, and never swaps places with one.

import { neighbors, sameCell, type Grid } from './grid.js';
import type { Cell, Plan } from './types.js';

// The square a route is on at a tick. A route stays on its last square after it ends.
function squareAt(route: Cell[], tick: number): Cell {
  return route[Math.min(tick, route.length - 1)];
}

// True if no other pet is on this square at this tick, and none swaps into it from `here`.
function isFree(others: Plan, cell: Cell, here: Cell, tick: number): boolean {
  for (const route of others.values()) {
    if (sameCell(squareAt(route, tick), cell)) return false;
    // A swap: the other pet moves from `cell` to `here` on this same tick.
    if (sameCell(squareAt(route, tick - 1), cell) && sameCell(squareAt(route, tick), here)) return false;
  }
  return true;
}

// A walk of `ticks` steps from `start`, one square per tick.
// Each tick the pet steps to a random free neighbor, or waits. If every choice is taken, it waits.
export function wanderRoute(grid: Grid, start: Cell, others: Plan, ticks: number, rng: () => number): Cell[] {
  const route: Cell[] = [start];
  for (let tick = 1; tick <= ticks; tick++) {
    const here = route[tick - 1];
    const choices = neighbors(grid, here).concat([here]).filter(function (cell) {
      return isFree(others, cell, here, tick);
    });
    const next = choices.length > 0 ? choices[Math.floor(rng() * choices.length)] : here;
    route.push(next);
  }
  return route;
}
