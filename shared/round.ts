// How a round's routes map onto the screen. Shared by the server and the browser,
// so both agree on the square size and on which square a pet is on.

// One planner square is this many pixels on a side.
export const CELL_SIZE = 20;

// One square on a route.
export interface RouteCell {
  col: number;
  row: number;
}

// One round of routes. Each route has one square per tick, starting at tick 0.
export interface Round {
  // How long one tick lasts, in milliseconds.
  tickMs: number;
  // The tick when the last pet arrives.
  endTick: number;
  routes: Array<{ petId: string; cells: RouteCell[] }>;
}

// Which tick a round is on, counting from when it started.
// A time before the start counts as tick 0.
export function tickAt(startedAt: number, now: number, tickMs: number): number {
  return Math.max(0, Math.floor((now - startedAt) / tickMs));
}

// The square a pet is on at a tick. After its route ends, it stays on the last square.
export function cellAtTick(cells: RouteCell[], tick: number): RouteCell {
  return cells[Math.min(tick, cells.length - 1)];
}

// Where a sprite's top-left corner goes so the sprite is centered on the square.
export function pixelFor(cell: RouteCell, spriteSize: number): { x: number; y: number } {
  const inset = (CELL_SIZE - spriteSize) / 2;
  return { x: cell.col * CELL_SIZE + inset, y: cell.row * CELL_SIZE + inset };
}
