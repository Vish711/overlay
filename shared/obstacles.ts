// Rectangles the user draws for pets to avoid.
//
// A box is described by its top-left corner (x, y) and its size (w, h),
// in pixels on the stage.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  // The id the server gave this box. A box drawn but not yet saved has no id.
  id?: string;
}

// Boxes smaller than this are too small to bother with.
export const MIN_SIZE = 20;

// The parts of a box the user can grab.
// "move" is the middle, "nw", "ne", "sw", "se" are the corners, "delete" is the × button.
export type Part = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'delete';

// How close (in pixels) the mouse must be to a corner to grab it.
const CORNER_REACH = 8;

// Turn the two corners of a mouse drag into a box.
// The user can drag in any direction, so we take the smallest x and y.
// Returns null when the box is too small to keep.
export function boxFromCorners(x1: number, y1: number, x2: number, y2: number): Box | null {
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  if (w < MIN_SIZE || h < MIN_SIZE) return null;
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: w, h: h };
}

// Is the point inside the box? Points exactly on the edge count as inside.
export function isInside(box: Box, x: number, y: number): boolean {
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
}

// Find the box under the mouse.
// Boxes are drawn in list order, so the last box in the list is on top.
// Returns the box's position in the list, or -1 if nothing is under the point.
export function findBoxAt(boxes: Box[], x: number, y: number): number {
  for (let i = boxes.length - 1; i >= 0; i--) {
    if (isInside(boxes[i], x, y)) return i;
  }
  return -1;
}

// Which part of a box is under the mouse? Assumes the point is inside the box.
// The × button is checked first, because it sits on the top edge.
export function partAt(box: Box, x: number, y: number): Part {
  // The × button: a 16 pixel square in the middle of the top edge.
  // It is in the middle, not a corner, so the corners stay free for resizing.
  const middle = box.x + box.w / 2;
  const onDelete = x >= middle - 8 && x <= middle + 8 &&
                   y >= box.y + 2 && y <= box.y + 18;
  if (onDelete) return 'delete';

  const left = x - box.x <= CORNER_REACH;
  const right = box.x + box.w - x <= CORNER_REACH;
  const top = y - box.y <= CORNER_REACH;
  const bottom = box.y + box.h - y <= CORNER_REACH;
  if (top && left) return 'nw';
  if (top && right) return 'ne';
  if (bottom && left) return 'sw';
  if (bottom && right) return 'se';
  return 'move';
}

// Return a new list without the box at this position.
export function withoutBox(boxes: Box[], index: number): Box[] {
  return boxes.filter(function (_box, i) { return i !== index; });
}

// Move a box by dx and dy, but keep it fully on the stage.
export function moveBox(box: Box, dx: number, dy: number, stageW: number, stageH: number): Box {
  const x = Math.max(0, Math.min(box.x + dx, stageW - box.w));
  const y = Math.max(0, Math.min(box.y + dy, stageH - box.h));
  return { x: x, y: y, w: box.w, h: box.h };
}

// Drag one corner by dx and dy. The opposite corner stays where it is.
// The box cannot shrink below MIN_SIZE or grow past the stage.
export function resizeBox(box: Box, corner: Part, dx: number, dy: number, stageW: number, stageH: number): Box {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;

  if (corner === 'nw' || corner === 'sw') {
    left = Math.max(0, Math.min(left + dx, right - MIN_SIZE));
  }
  if (corner === 'ne' || corner === 'se') {
    right = Math.min(stageW, Math.max(right + dx, left + MIN_SIZE));
  }
  if (corner === 'nw' || corner === 'ne') {
    top = Math.max(0, Math.min(top + dy, bottom - MIN_SIZE));
  }
  if (corner === 'sw' || corner === 'se') {
    bottom = Math.min(stageH, Math.max(bottom + dy, top + MIN_SIZE));
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

// True if a rectangle at (x, y) with this size overlaps any box. Touching an edge is not overlapping.
export function rectHitsBox(x: number, y: number, w: number, h: number, boxes: Box[]): boolean {
  for (const box of boxes) {
    if (x < box.x + box.w && x + w > box.x && y < box.y + box.h && y + h > box.y) return true;
  }
  return false;
}

// True if the middle of a w by h picture at (x, y) is inside a box. This is what "the pet is
// in a box" means. A middle exactly on a box's edge is not inside, so a pet moved to the edge
// is not moved again.
//
// The middle is used, not the whole picture, because a pet walking a route stands on a 20 px
// square but is 64 px wide. Next to a box, its picture can overlap the box a little while
// its square is free.
export function centerInBox(x: number, y: number, w: number, h: number, boxes: Box[]): boolean {
  const cx = x + w / 2;
  const cy = y + h / 2;
  for (const box of boxes) {
    if (cx > box.x && cx < box.x + box.w && cy > box.y && cy < box.y + box.h) return true;
  }
  return false;
}

// A tiny step past a box edge, so a spot placed against an edge is not inside the box
// because of a rounding error.
const EDGE_GAP = 0.01;

// The closest spot to (x, y), measured in a straight line, where a w by h picture is on the
// stage and passes the check. Returns null if no spot passes.
//
// Why only these spots are tried: the closest clear spot is either where the picture already
// is, or it is pushed against something, a box edge or a stage edge, on one or both sides.
// So each side only needs to try its own spot, each stage edge, and the spots that just
// clear each box edge.
function nearestWhere(
  x: number, y: number, w: number, h: number, boxes: Box[], stageW: number, stageH: number,
  fits: (px: number, py: number) => boolean
): { x: number; y: number } | null {
  const maxX = Math.max(0, stageW - w);
  const maxY = Math.max(0, stageH - h);
  const xs = [x, 0, maxX];
  const ys = [y, 0, maxY];
  for (const box of boxes) {
    // Picture fully left, fully right, or with its middle just past the left or right edge.
    xs.push(box.x - w - EDGE_GAP, box.x + box.w + EDGE_GAP, box.x - w / 2 - EDGE_GAP, box.x + box.w - w / 2 + EDGE_GAP);
    ys.push(box.y - h - EDGE_GAP, box.y + box.h + EDGE_GAP, box.y - h / 2 - EDGE_GAP, box.y + box.h - h / 2 + EDGE_GAP);
  }
  let best: { x: number; y: number } | null = null;
  let bestDist = Infinity;
  for (const tryX of xs) {
    const px = Math.min(Math.max(tryX, 0), maxX);
    for (const tryY of ys) {
      const py = Math.min(Math.max(tryY, 0), maxY);
      const dist = Math.hypot(px - x, py - y);
      if (dist >= bestDist) continue;
      if (!fits(px, py)) continue;
      best = { x: px, y: py };
      bestDist = dist;
    }
  }
  return best;
}

// Where to put a pet that is in a box: the closest spot on the stage where no part of the
// picture is within `gap` pixels of a box. Failing that, the closest spot where the picture
// at least doesn't touch a box, and failing that, where its middle is clear. Returns null if
// even that is impossible (boxes cover the whole stage).
export function nearestClearSpot(
  x: number, y: number, w: number, h: number, boxes: Box[], stageW: number, stageH: number, gap?: number
): { x: number; y: number } | null {
  const room = gap && gap > 0 ? gap : 0;
  if (room > 0) {
    const padded = boxes.map(function (box) {
      return { x: box.x - room, y: box.y - room, w: box.w + room * 2, h: box.h + room * 2 };
    });
    const spaced = nearestWhere(x, y, w, h, padded, stageW, stageH, function (px, py) {
      return !rectHitsBox(px, py, w, h, padded);
    });
    if (spaced) return spaced;
  }
  const whole = nearestWhere(x, y, w, h, boxes, stageW, stageH, function (px, py) {
    return !rectHitsBox(px, py, w, h, boxes);
  });
  if (whole) return whole;
  return nearestWhere(x, y, w, h, boxes, stageW, stageH, function (px, py) {
    return !centerInBox(px, py, w, h, boxes);
  });
}

// The boxes a w by h rectangle at (x, y) overlaps.
export function boxesHit(x: number, y: number, w: number, h: number, boxes: Box[]): Box[] {
  return boxes.filter(function (box) { return rectHitsBox(x, y, w, h, [box]); });
}

// The direction (an angle in radians, 0 is right, down is positive) pointing straight away
// from these boxes, seen from the point (cx, cy) outside them: from the closest point of each
// box toward (cx, cy), added together. Null if the point is on or inside a box, or if the
// directions cancel out.
export function awayFromBoxes(cx: number, cy: number, boxes: Box[]): number | null {
  let ax = 0;
  let ay = 0;
  for (const box of boxes) {
    const nx = Math.min(Math.max(cx, box.x), box.x + box.w);
    const ny = Math.min(Math.max(cy, box.y), box.y + box.h);
    const dx = cx - nx;
    const dy = cy - ny;
    const d = Math.hypot(dx, dy);
    if (d === 0) return null;
    ax += dx / d;
    ay += dy / d;
  }
  if (Math.abs(ax) < 1e-9 && Math.abs(ay) < 1e-9) return null;
  return Math.atan2(ay, ax);
}
