// Conflict-Based Search (CBS): plan all pets together with no collisions.
//
// The idea:
//   - Plan each pet alone with A* (astar.ts). Pets ignore each other at first.
//   - Find the first collision in the combined plan (conflicts.ts).
//   - Split into two branches. Each branch forbids one of the two pets from that
//     collision, then replans that one pet. Other pets keep their paths.
//   - Explore the branch with the lowest total cost first, until a branch has no conflicts.
//
// The search tree:
//   node = { constraints, plan, cost }
//   cost = total ticks across all pets' paths

import { Heap } from 'heap-js';
import { findPath } from './astar.js';
import { findFirstConflict } from './conflicts.js';
import type { Grid } from './grid.js';
import type { Conflict, Constraint, Pet, Plan } from './types.js';

// One node in the search tree: a full plan for all pets, plus the constraints behind it.
interface TreeNode {
  constraints: Constraint[];
  plan: Plan;
  cost: number;   // total ticks across all pets' routes
}

// Total ticks across all pets' routes. Lower is better.
function planCost(plan: Plan): number {
  let total = 0;
  for (const route of plan.values()) {
    total += route.length;
  }
  return total;
}

// The open list puts the cheapest node on top.
function compareTreeNodes(a: TreeNode, b: TreeNode): number {
  return a.cost - b.cost;
}

export interface PlanBudget {
  // How many tree nodes to expand before giving up.
  maxNodes: number;
  // The longest a route may run, in ticks. Passed to findPath.
  maxTick: number;
}

// The constraint that stops one pet from taking part in a conflict.
// A vertex conflict is the same for both pets: keep the pet out of the cell at that tick.
// A swap conflict is directional: each pet is kept off its own move.
function constraintFor(conflict: Conflict, petId: string): Constraint {
  if (conflict.kind === 'vertex') {
    return { kind: 'vertex', petId: petId, cell: conflict.cellA, tick: conflict.tick };
  }
  if (petId === conflict.petA) {
    // petA was moving cellA -> cellB.
    return { kind: 'edge', petId: petId, from: conflict.cellA, to: conflict.cellB, tick: conflict.tick };
  }
  // petB was moving cellB -> cellA.
  return { kind: 'edge', petId: petId, from: conflict.cellB, to: conflict.cellA, tick: conflict.tick };
}

// Builds a child node: the parent's constraints plus one new one, with only this pet replanned.
// Returns null if this pet has no route under the new constraint, so the branch is dead.
function makeChild(
  grid: Grid,
  pets: Pet[],
  parent: TreeNode,
  petId: string,
  constraint: Constraint,
  maxTick: number
): TreeNode | null {
  const pet = pets.find(function (p) { return p.id === petId; })!;
  const constraints = [...parent.constraints, constraint];
  const route = findPath(grid, petId, pet.start, pet.goal, constraints, maxTick);
  if (route === null) return null;

  // Copy the parent's plan, then swap in the one new route. The other routes are shared.
  const plan: Plan = new Map(parent.plan);
  plan.set(petId, route);
  return { constraints: constraints, plan: plan, cost: planCost(plan) };
}

// Plans each pet alone, with no constraints, to build the root node.
// Returns null if any pet has no route, since no plan can work then.
function planEachPetAlone(grid: Grid, pets: Pet[], maxTick: number): Plan | null {
  const plan: Plan = new Map();
  for (const pet of pets) {
    const route = findPath(grid, pet.id, pet.start, pet.goal, [], maxTick);
    if (route === null) return null;
    plan.set(pet.id, route);
  }
  return plan;
}

export function planAll(grid: Grid, pets: Pet[], budget: PlanBudget): Plan | null {
  // Root node: no constraints yet, so every pet plans alone.
  const rootPlan = planEachPetAlone(grid, pets, budget.maxTick);
  if (rootPlan === null) return null;

  // The open list of tree nodes, cheapest first.
  const open = new Heap<TreeNode>(compareTreeNodes);
  open.add({ constraints: [], plan: rootPlan, cost: planCost(rootPlan) });

  let expanded = 0;
  while (!open.isEmpty() && expanded < budget.maxNodes) {
    // The cheapest node so far.
    const node = open.pop()!;
    expanded++;

    // No collisions means this plan is valid.
    const conflict = findFirstConflict(node.plan);
    if (conflict === null) return node.plan;

    // Split the conflict into two children. One forbids petA, the other forbids petB.
    for (const petId of [conflict.petA, conflict.petB]) {
      const child = makeChild(grid, pets, node, petId, constraintFor(conflict, petId), budget.maxTick);
      if (child !== null) open.add(child);
    }
  }

  // Out of budget, or the open list is empty: no plan found.
  return null;
}
