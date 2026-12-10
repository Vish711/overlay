// Where each pet starts a round.
//
// Usually a pet starts on its home's square. Two things change that:
//   - `at`: the pet is somewhere else (it wandered last round, or a box change stopped the
//     round partway). It starts where it is. See ../round-state.ts.
//   - A box now covers the pet's square. It starts on the closest free square instead, and
//     the browser shows that move as a poof (shared/poof.ts).
//
// rounds.ts (runRound) calls startCells. Nothing else in the planner changes: A*, CBS, the
// grid, and wandering get a start square, the same as before.

import { cellKey, inBounds, isBlocked, type Grid } from './grid.js';
import type { RoundPet } from './rounds.js';
import type { Cell } from './types.js';

// The closest square to `from` that no box covers and that is not in `taken`, counting
// squares in steps up, down, left, and right. Null if there is none.
export function nearestOpenCell(grid: Grid, from: Cell, taken: Set<string>): Cell | null {
  const seen = new Set<string>([cellKey(from)]);
  const queue: Cell[] = [from];
  const steps = [{ col: 1, row: 0 }, { col: -1, row: 0 }, { col: 0, row: 1 }, { col: 0, row: -1 }];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    if (!isBlocked(grid, cell) && !taken.has(cellKey(cell))) return cell;
    for (const step of steps) {
      const next = { col: cell.col + step.col, row: cell.row + step.row };
      // Walk through boxes too: the point is to find the way out of one.
      if (!inBounds(grid, next) || seen.has(cellKey(next))) continue;
      seen.add(cellKey(next));
      queue.push(next);
    }
  }
  return null;
}

// The square each pet starts the round on: where it is now (`at`, else its home), unless a
// box covers that square. Then it is the closest free square that no other pet starts on.
// If the boxes leave no free square, the pet stays where it is.
export function startCells(grid: Grid, pets: RoundPet[], cellOf: Map<number, Cell>): Map<string, Cell> {
  const starts = new Map<string, Cell>();
  const taken = new Set<string>();
  const covered: RoundPet[] = [];
  for (const pet of pets) {
    const here = pet.at || cellOf.get(pet.slot);
    if (!here) continue;
    starts.set(pet.id, here);
    if (isBlocked(grid, here)) covered.push(pet);
    else taken.add(cellKey(here));
  }
  for (const pet of covered) {
    const out = nearestOpenCell(grid, starts.get(pet.id)!, taken);
    if (!out) continue;
    starts.set(pet.id, out);
    taken.add(cellKey(out));
  }
  return starts;
}
