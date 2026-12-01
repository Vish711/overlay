// Low-level search: one pet's path from its start to its goal.
//
// Time is part of the search. A state is (cell, tick), not just a cell.
// That lets a pet wait, and lets a constraint say "not in this cell at tick 5".

import { Heap } from 'heap-js';
import { cellKey, neighbors, sameCell, type Grid } from './grid.js';
import type { Cell, Constraint } from './types.js';

// One state the search has reached: a cell at a tick, plus the state it came from.
// Following `parent` links from the goal back to the start gives the path.
interface SearchNode {
  cell: Cell;
  tick: number;
  f: number;                 // priority: ticks so far + estimated ticks left
  parent: SearchNode | null;
}

// Decides which node the heap puts on top. A negative result means `a` goes first.
// Smaller f goes first. If f ties, the larger tick goes first (it's further along).
function compareNodes(a: SearchNode, b: SearchNode): number {
  if (a.f !== b.f) return a.f - b.f;
  return b.tick - a.tick;
}

// How this search works:
// 1. Keep a min-heap of states, ordered by f = tick + Manhattan distance to the goal.
// 2. While the heap is not empty and the goal is not reached:
//    - Pop the best state.
//    - Get its valid moves: each neighbor, or wait in place.
//    - Skip a move if its (cell, tick) is already queued, or a vertex or edge constraint forbids it.
//    - Otherwise queue it.
// 3. When the popped state is the goal, and the goal stays safe afterward,
//    walk the parent links back to the start.
//
// Finds one pet's route from start to goal, from tick 0, avoiding the constraints.
// Returns one cell per tick (entry 0 is the start), or null if no route fits in maxTick.
export function findPath(
  grid: Grid,
  petId: string,
  start: Cell,
  goal: Cell,
  constraints: Constraint[],
  maxTick: number
): Cell[] | null {
  // The states this pet may not be in, and the moves it may not make.
  const { vertex, edge } = buildForbidden(petId, constraints);

  // The states to explore, best first, and the keys of states already queued.
  const open = new Heap<SearchNode>(compareNodes);
  const queued = new Set<string>();

  open.add({ cell: start, tick: 0, f: manhattan(start, goal), parent: null });
  queued.add(vertexKey(start, 0));

  while (!open.isEmpty()) {
    const node = open.pop()!;

    // Reaching the goal counts only if no later constraint pushes the pet off it.
    if (sameCell(node.cell, goal) && goalIsSafe(goal, node.tick, maxTick, vertex)) {
      return buildPath(node);
    }

    // Out of time on this branch.
    if (node.tick >= maxTick) continue;

    const nextTick = node.tick + 1;

    // Every neighbor, plus staying put for one tick.
    const moves: Cell[] = [...neighbors(grid, node.cell), node.cell];

    for (const move of moves) {
      // Skip a state a vertex constraint forbids.
      if (vertex.has(vertexKey(move, nextTick))) continue;

      // Skip a move an edge constraint forbids. Waiting doesn't move, so it skips this check.
      const waiting = sameCell(move, node.cell);
      if (!waiting && edge.has(edgeKey(node.cell, move, nextTick))) continue;

      // Skip a state that's already queued. The key is cell@tick, so the same key
      // always means the same cost. The origin doesn't change it.
      const key = vertexKey(move, nextTick);
      if (queued.has(key)) continue;

      // add a state to both the queued set and open minHeap
      queued.add(key);

      open.add({
        cell: move,
        tick: nextTick,
        f: nextTick + manhattan(move, goal),
        parent: node
      });
    }
  }

  // Nothing left to explore: no route fits in time.
  return null;
}

// True if no vertex constraint pushes the pet off the goal after tick `fromTick`.
// A pet that reaches its goal stays there, so every later tick must be free.
function goalIsSafe(goal: Cell, fromTick: number, maxTick: number, vertex: Set<string>): boolean {
  for (let t = fromTick + 1; t <= maxTick; t++) {
    if (vertex.has(vertexKey(goal, t))) return false;
  }
  return true;
}

// Straight-line steps between two cells, ignoring boxes.
// It never overestimates the real route, which is what A* needs.
function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

// Walks the parent links back from the goal state to the start,
// then reverses them, so the result is in tick order.
function buildPath(goalNode: SearchNode): Cell[] {
  const cells: Cell[] = [];
  for (let node: SearchNode | null = goalNode; node !== null; node = node.parent) {
    cells.push(node.cell);
  }
  return cells.reverse();
}


// "col,row@tick" for a vertex, e.g. "3,4@7".
function vertexKey(cell: Cell, tick: number): string {
  return cellKey(cell) + '@' + tick;
}

// "fromCol,fromRow>toCol,toRow@tick" for an edge.
function edgeKey(from: Cell, to: Cell, tick: number): string {
  return cellKey(from) + '>' + cellKey(to) + '@' + tick;
}

// Turn this pet's constraints into two Sets of keys, so the search can check
// "is this state forbidden?" in constant time.
//
// Time complexity: O(k) to build, where k is the number of constraints.
// Each lookup after that is O(1) on average. So a search that checks S states
// costs O(S + k) in total, not O(S * k) as it would with a plain scan of the list.
function buildForbidden(petId: string, constraints: Constraint[]): {
  vertex: Set<string>;
  edge: Set<string>;
} {
  const vertex = new Set<string>();
  const edge = new Set<string>();

  for (const c of constraints) {
    // Constraints for all pets arrive in one list. This search only needs its own pet's.
    if (c.petId !== petId) continue;

    if (c.kind === 'vertex') {
      vertex.add(vertexKey(c.cell, c.tick));
    } else {
      edge.add(edgeKey(c.from, c.to, c.tick));
    }
  }

  return { vertex: vertex, edge: edge };
}