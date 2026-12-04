// Finds collisions between pets' planned paths.
//
// Two kinds (see Conflict in types.ts):
//   vertex: two pets in the same cell at the same tick.
//   swap:   two pets trade cells in one move, passing through each other.
//
// A pet that reached its goal stays there, so its last cell still counts.

import { sameCell } from './grid.js';
import type { Cell, Conflict, Plan } from './types.js';

// A route is a list of cells, where the index is the tick:
//   route[0] = where the pet starts, route[1] = where it is after one tick, and so on.
//   The last entry is the goal. Routes can have different lengths.
//   Example: [A, B, C] means A at tick 0, B at tick 1, C at tick 2 (the goal).
//
// The cell a pet is in at this tick. Past the end of its route, it stays at the last cell.
// The last cell is the goal, since a route only ends once it reaches the goal.
function cellAt(route: Cell[], tick: number): Cell {
  return route[Math.min(tick, route.length - 1)];
}

// Returns the earliest collision in the plan, or null if no pets collide.
export function findFirstConflict(plan: Plan): Conflict | null {
  // The longest route sets how many ticks to check.
  let longest = 0;
  for (const route of plan.values()) {
    longest = Math.max(longest, route.length);
  }

  const ids = [...plan.keys()];

  // Go tick by tick, so the earliest conflict is found first.
  for (let tick = 0; tick < longest; tick++) {
    // Compare each pair of pets once.
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const petA = ids[i];
        const petB = ids[j];
        const routeA = plan.get(petA)!;
        const routeB = plan.get(petB)!;
        const nowA = cellAt(routeA, tick);
        const nowB = cellAt(routeB, tick);

        // Vertex conflict: both pets are in the same cell now.
        if (sameCell(nowA, nowB)) {
          return { kind: 'vertex', petA: petA, petB: petB, tick: tick, cellA: nowA, cellB: nowB };
        }

        // Swap conflict: they traded cells on this tick.
        // Only possible after tick 0, since there's no earlier tick to trade from.
        if (tick > 0) {
          const beforeA = cellAt(routeA, tick - 1);
          const beforeB = cellAt(routeB, tick - 1);
          const traded = sameCell(beforeA, nowB) && sameCell(beforeB, nowA);
          const aMoved = !sameCell(beforeA, nowA);
          if (traded && aMoved) {
            // cellA is where petA was, and cellB is where it went.
            return { kind: 'swap', petA: petA, petB: petB, tick: tick, cellA: beforeA, cellB: nowA };
          }
        }
      }
    }
  }

  // No collisions anywhere in the plan.
  return null;
}
