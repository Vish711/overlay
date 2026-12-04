// Shared shapes for the pet planner.
//
// A cell is one square of the screen grid. One tick is one move: up, down,
// left, right, or wait. A plan gives each pet a list of cells, one per tick.

export interface Cell {
  col: number;
  row: number;
}

export interface Pet {
  id: string;
  start: Cell;
  goal: Cell;
}

// Each pet's cells, indexed by tick. Entry 0 is the start.
// After a pet reaches its goal, its last cell repeats (it stays put).
export type Plan = Map<string, Cell[]>;

// "This pet may not be in this cell at this tick."
export interface VertexConstraint {
  kind: 'vertex';
  petId: string;
  cell: Cell;
  tick: number;
}

// "This pet may not move from one cell to the other, arriving at this tick."
export interface EdgeConstraint {
  kind: 'edge';
  petId: string;
  from: Cell;
  to: Cell;
  tick: number;
}

export type Constraint = VertexConstraint | EdgeConstraint;

// A collision between two pets.
//   vertex: both pets are in cellA at tick. cellB is the same cell.
//   swap:   at tick, petA moves cellA -> cellB while petB moves cellB -> cellA.
export interface Conflict {
  kind: 'vertex' | 'swap';
  petA: string;
  petB: string;
  tick: number;
  cellA: Cell;
  cellB: Cell;
}
