// The grid: the screen cut into squares. Squares that a box covers are blocked,
// and pets can never step onto them.

import type { Box } from '../../../../shared/obstacles.js';
import type { Cell } from './types.js';
import { CELL_SIZE } from '../../../../shared/round.js';

// Size of one square, in pixels.
// The square size is shared with the browser, so it is defined once in shared/round.ts.
export { CELL_SIZE };

export interface Grid {
  cols: number;
  rows: number;
  // blocked[row * cols + col] is true when a box covers that square.
  blocked: boolean[];
}

// Small helpers. These are done; use them freely.

export function sameCell(a: Cell, b: Cell): boolean {
  return a.col === b.col && a.row === b.row;
}

// A string key for a cell, handy for Maps and Sets.
export function cellKey(cell: Cell): string {
  return cell.col + ',' + cell.row;
}

export function inBounds(grid: Grid, cell: Cell): boolean {
  return cell.col >= 0 && cell.row >= 0 && cell.col < grid.cols && cell.row < grid.rows;
}

export function isBlocked(grid: Grid, cell: Cell): boolean {
  return grid.blocked[cell.row * grid.cols + cell.col] === true;
}

//// basically we set up the grid given the boundary boxes drawn by the user at setup and mark every cell that those boxes touch as blocked

// Build the grid for a screen of this size, with boxes marked as blocked.
export function buildGrid(width: number, height: number, boxes: Box[]): Grid {
  // Enough squares to cover the whole screen, even a partial last row or column.
  const cols = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);

  // Start with every square open.
  const blocked = new Array<boolean>(cols * rows).fill(false);

  for (const box of boxes) {
    // A square at column c covers pixels c * CELL_SIZE up to (c + 1) * CELL_SIZE.
    // The box covers pixels box.x up to box.x + box.w, so the first square is the
    // one holding box.x, and the last is the one holding the final pixel, box.x + box.w - 1.
    const firstCol = Math.max(0, Math.floor(box.x / CELL_SIZE));
    const lastCol = Math.min(cols - 1, Math.floor((box.x + box.w - 1) / CELL_SIZE));
    const firstRow = Math.max(0, Math.floor(box.y / CELL_SIZE));
    const lastRow = Math.min(rows - 1, Math.floor((box.y + box.h - 1) / CELL_SIZE));

    // Mark every square in that range as blocked.
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) {
        blocked[row * cols + col] = true;
      }
    }
  }

  return { cols: cols, rows: rows, blocked: blocked };
}

//// get the neighboring cells of a pet such that the next position is in-bounds and not inside a boundary box set up by the user 

// The squares a pet can step to from `cell` in one move: right, left, down, and up.
// The cell itself is not included, because waiting is handled by the search.
export function neighbors(grid: Grid, cell: Cell): Cell[] {
  const steps = [
    { col: 1, row: 0 },
    { col: -1, row: 0 },
    { col: 0, row: 1 },
    { col: 0, row: -1 }
  ];

  const open: Cell[] = [];
  for (const step of steps) {
    const next = { col: cell.col + step.col, row: cell.row + step.row };
    // Skip squares off the screen, and squares a box covers.
    if (inBounds(grid, next) && !isBlocked(grid, next)) open.push(next);
  }
  return open;
}
