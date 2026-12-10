// The pet stage drawn in the browser.
//
// The canvas covers the whole window. The canvas itself does not take
// clicks. A click counts only when it lands on a pet or its bubble.
// Everything else falls through to the page. That is the overlay.
//
// x and y are pixels on this canvas.

import { DANCE_MS } from '../../shared/actions.js';
import { stepPets } from '../../shared/movement.js';
import { cellAtTick, pixelFor, tickAt } from '../../shared/round.js';
import type { Round } from '../../shared/round.js';
import { HOME_SLOTS, homeSpotFor, toFractions } from '../../shared/home-spots.js';
import { awayFromBoxes, boxesHit, centerInBox, rectHitsBox } from '../../shared/obstacles.js';
import {
  awayHeading, jumpsTooFar, poofDone, poofHolds, poofPetAlpha, poofPuffs, poofSpot, poofTarget, startPoof,
  BUMP_SPREAD, POOF_RELEASE_MS
} from '../../shared/poof.js';
import type { Poof } from '../../shared/poof.js';
import type { SavedHome } from '../../shared/home-spots.js';
import { applyMessage, createSession, SPEECH_MS, TALK_MS } from '../../shared/session.js';
import type { ScreenEnv } from '../../shared/session.js';
import { drawMarks, drawPet, frameCount } from '../../shared/sprites.js';
import { reactionFor, type Extra, type Mark } from '../../shared/reactions.js';
import type { Pet, PetNote, RoomMessage, Spot } from '../../shared/types.js';
import { boxFromCorners, findBoxAt, withoutBox, partAt, moveBox, resizeBox } from '../../shared/obstacles.js';
import type { Box, Part } from '../../shared/obstacles.js';

// A change to one box, sent to the page so it can save it.
export type BoxChange =
  | { type: 'add'; box: Box }
  | { type: 'update'; box: Box }
  | { type: 'remove'; id: string };

export interface StageOptions {
  note?: HTMLElement | null;
  // Called when the user adds, moves, resizes, or deletes a box.
  onBoxChange?: (change: BoxChange) => void;
  // Called when the user drops a home circle in a new spot.
  onHomeChange?: (home: SavedHome) => void;
  homeFor?: (msg: PetNote) => Spot | null;
  hold?: (pet: Pet) => boolean;
  onFrame?: (pets: Pet[]) => void;
  onCycle?: (pet: Pet) => void;
  onHome?: (pet: Pet) => void;
  onRemove?: (pet: Pet) => void;
  onHidden?: (hidden: boolean) => void;
}

export interface StageView {
  session: { roomId: string | null; pets: Pet[] };
  apply: (msg: RoomMessage) => void;
  setHidden: (hidden: boolean) => void;
  isHidden: () => boolean;
  holdsPointer: (event: MouseEvent) => boolean;
  setDrawMode: (on: boolean) => void;
  isDrawMode: () => boolean;
  getObstacles: () => Box[];
  // Replace the boxes with a list from the server.
  setObstacles: (list: Box[]) => void;
  // Start a new round from the server. Pets walk its routes.
  setRound: (round: Round | null) => void;
  // The saved homes from the server.
  setHomes: (list: SavedHome[]) => void;
  setHomesMode: (on: boolean) => void;
  isHomesMode: () => boolean;
}

// Press H to hide or show every pet on this screen. Typing in a box
// (like the line under your pet) does not trigger it.
const HIDE_KEY = 'h';

// The radius of a home circle, and how close a press must be to grab it.
const HOME_RADIUS = 18;
const HOME_GRAB = 22;

interface Press {
  pet: Pet;
  x: number;
  y: number;
  moved: boolean;
}

interface Bounce {
  hop: number;
  wiggle: number;
  excited: boolean;
  // Draw the hippo turned the other way this frame (Zoomy spinning round).
  flip: boolean;
  // A "z" or a heart to draw by the hippo's head.
  extra: Extra | null;
  // Squash and lean for the talk animations. 1 and 0 leave the drawing alone.
  sx: number;
  sy: number;
  tilt: number;
  effects: Mark[];
}

export function attach(canvas: HTMLCanvasElement, options?: StageOptions): StageView {
  const opts = options || {};
  const drawing = canvas.getContext('2d');
  if (!drawing) throw new Error('This browser cannot draw on a canvas.');
  const ctx: CanvasRenderingContext2D = drawing;
  const session = createSession();
  let dragPet: Pet | null = null;
  let press: Press | null = null;
  let noteText = '';
  // Hidden pets are not drawn and take no clicks. They keep walking, so
  // they come back where they would have been.
  let hidden = false;

  // Drawing mode: while it is on, dragging draws a box instead of moving pets.
  let drawMode = false;
  let obstacles: Box[] = [];
  // Where the current drag started and where the mouse is now.
  let drawStart: Spot | null = null;
  let drawNow: Spot | null = null;
  // The box under the mouse, and which part of it (move, corner, or ×).
  let hoverIndex = -1;
  // The box the user has pressed on last. The Delete key removes it.
  let selectedIndex = -1;
  // The box being moved or resized right now. Null when no box is being dragged.
  let boxDrag: { index: number; part: Part; startX: number; startY: number; orig: Box } | null = null;
  // The round the server sent, and when it started on this screen.
  let round: Round | null = null;
  let roundStart = 0;
  // Pets already placed on this round. A pet new to the round starts on its first square.
  let placed = new WeakSet<Pet>();
  // Pets that have walked a route on this screen before. The first time a pet gets a route it
  // just appears on its first square. After that, a far jump to a new round's start is a poof.
  const routed = new WeakSet<Pet>();
  // Pets poofing out of a box right now (shared/poof.ts).
  const poofs = new WeakMap<Pet, Poof>();
  // A pet in a box with no clear spot anywhere is checked again after this time, not every frame.
  const poofRetryAt = new WeakMap<Pet, number>();
  // Animations are kept short and plain for people who ask their system for less motion.
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Homes mode: the six home circles can be dragged. Pets are ignored.
  let homesMode = false;
  let savedHomes: SavedHome[] = [];
  // The home circle being dragged, and where it is now (in pixels).
  let homeDrag: { slot: number; x: number; y: number } | null = null;

  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w < 2 || h < 2) return;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  function env(): ScreenEnv {
    resize();
    return {
      now: Date.now(),
      width: canvas.width || 800,
      height: canvas.height || 600,
      rng: Math.random,
      home: opts.homeFor || null
    };
  }

  function localPoint(event: MouseEvent): Spot {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY
    };
  }

  function pointIn(x: number, y: number, box: { x: number; y: number; w: number; h: number } | null): boolean {
    if (!box) return false;
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }

  function petAt(x: number, y: number): Pet | null {
    if (hidden) return null;
    for (let i = session.pets.length - 1; i >= 0; i--) {
      const pet = session.pets[i];
      const sprite = {
        x: pet.drawX != null ? pet.drawX : pet.x,
        y: pet.drawY != null ? pet.drawY : pet.y,
        w: pet.width,
        h: pet.height
      };
      if (pointIn(x, y, pet.bubble) || pointIn(x, y, sprite)) return pet;
    }
    return null;
  }

  function setNote(text: string): void {
    if (!opts.note || text === noteText) return;
    noteText = text;
    opts.note.textContent = text;
  }

  function onComposer(event: MouseEvent): boolean {
    const el = event.target;
    if (!el || !(el instanceof Element)) return false;
    return !!el.closest('#composer');
  }

  // Capture runs before a button under the pet sees the click.
  // If the pointer is not on a pet, we do nothing and the page gets the click.
  window.addEventListener('mousedown', function (event) {
    if (event.button !== 0) return;
    if (onComposer(event)) return;
    // Buttons (Done, Set homes, and so on) get their own click. Don't draw under them.
    if (event.target instanceof Element && event.target.closest('button, input, select, textarea, a')) return;
    const point = localPoint(event);
    // In drawing mode, the mouse draws boxes. Pets are ignored.
    if (drawMode) {
      // The Done button and text boxes keep working as normal. Everything else draws,
      // because drawing mode covers the whole page, including the pet cards under it.
      if (event.target instanceof Element && event.target.closest('#draw-obstacles, input, select, textarea')) return;
      event.preventDefault();
      // Pressing on a box: delete it, or start moving or resizing it.
      const index = findBoxAt(obstacles, point.x, point.y);
      if (index >= 0) {
        const part = partAt(obstacles[index], point.x, point.y);
        selectedIndex = index;
        if (part === 'delete') {
          const gone = obstacles[index];
          obstacles = withoutBox(obstacles, index);
          if (gone.id) reportBox({ type: 'remove', id: gone.id });
          selectedIndex = -1;
          hoverIndex = -1;
          return;
        }
        boxDrag = { index: index, part: part, startX: point.x, startY: point.y, orig: obstacles[index] };
        return;
      }
      // Pressing on empty space starts a new box.
      selectedIndex = -1;
      drawStart = point;
      drawNow = point;
      return;
    }
    // In homes mode, pressing a home circle picks it up. Pets are ignored.
    if (homesMode) {
      const slot = homeAt(point.x, point.y);
      if (slot >= 0) {
        event.preventDefault();
        const center = homeCenter(slot);
        homeDrag = { slot: slot, x: center.x, y: center.y };
      }
      return;
    }
    const pet = petAt(point.x, point.y);
    if (!pet) return;
    press = { pet: pet, x: point.x, y: point.y, moved: false };
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // Tell the page about a box change, if the page is listening.
  function reportBox(change: BoxChange): void {
    if (opts.onBoxChange) opts.onBoxChange(change);
  }

  // Show which part of a box the mouse is over: move, corner, or ×.
  // The cursor changes to match.
  function updateHover(point: Spot): void {
    hoverIndex = findBoxAt(obstacles, point.x, point.y);
    let cursor = 'crosshair';
    if (hoverIndex >= 0) {
      const part = partAt(obstacles[hoverIndex], point.x, point.y);
      if (part === 'move') cursor = 'move';
      else if (part === 'delete') cursor = 'pointer';
      else if (part === 'nw' || part === 'se') cursor = 'nwse-resize';
      else cursor = 'nesw-resize';
    }
    document.body.style.cursor = cursor;
  }

  window.addEventListener('mousemove', function (event) {
    const here = localPoint(event);
    // Moving a home circle.
    if (homeDrag) {
      homeDrag.x = here.x;
      homeDrag.y = here.y;
      return;
    }
    // Moving or resizing a box: change it by how far the mouse has moved.
    if (boxDrag) {
      const dx = here.x - boxDrag.startX;
      const dy = here.y - boxDrag.startY;
      const changed = boxDrag.part === 'move'
        ? moveBox(boxDrag.orig, dx, dy, canvas.width, canvas.height)
        : resizeBox(boxDrag.orig, boxDrag.part, dx, dy, canvas.width, canvas.height);
      const next = obstacles.slice();
      // Keep the id, so the server knows which box this is.
      next[boxDrag.index] = { x: changed.x, y: changed.y, w: changed.w, h: changed.h, id: boxDrag.orig.id };
      obstacles = next;
      return;
    }
    // While drawing a new box, the box follows the mouse.
    if (drawStart) {
      drawNow = here;
      return;
    }
    if (drawMode) updateHover(here);
    if (!press) return;
    const point = localPoint(event);
    if (!press.moved) {
      if (Math.hypot(point.x - press.x, point.y - press.y) < 5) return;
      press.moved = true;
      dragPet = press.pet;
      dragPet.dragging = true;
      dragPet.vx = 0;
      dragPet.vy = 0;
      dragPet.dragOffsetX = press.x - dragPet.x;
      dragPet.dragOffsetY = press.y - dragPet.y;
    }
    if (!dragPet) return;
    dragPet.x = point.x - dragPet.dragOffsetX;
    dragPet.y = point.y - dragPet.dragOffsetY;
  });

  function endDrag(): void {
    if (!dragPet) return;
    dragPet.homeX = dragPet.x;
    dragPet.homeY = dragPet.y;
    dragPet.state = 'wander';
    dragPet.stateUntil = 0;
    dragPet.dragging = false;
    if (opts.onHome) opts.onHome(dragPet);
    dragPet = null;
  }

  // Finish drawing a new box. A box that is too small is simply not kept.
  function finishDraw(end: Spot): void {
    const start = drawStart;
    drawStart = null;
    drawNow = null;
    if (!start) return;
    const box = boxFromCorners(start.x, start.y, end.x, end.y);
    if (box) {
      obstacles = obstacles.concat([box]);
      reportBox({ type: 'add', box: box });
    }
  }

  window.addEventListener('mouseup', function (event) {
    // Dropping a home circle saves its new spot. The server sends the list back.
    if (homeDrag) {
      const drop = homeDrag;
      homeDrag = null;
      const frac = toFractions(drop.x, drop.y, canvas.width, canvas.height);
      if (opts.onHomeChange) opts.onHomeChange({ slot: drop.slot, x: frac.x, y: frac.y });
      return;
    }
    if (boxDrag) {
      // Save the box only if it actually moved or changed size.
      const before = boxDrag.orig;
      const after = obstacles[boxDrag.index];
      const moved = after && (after.x !== before.x || after.y !== before.y || after.w !== before.w || after.h !== before.h);
      if (moved && after.id) reportBox({ type: 'update', box: after });
      boxDrag = null;
      return;
    }
    if (drawStart) {
      finishDraw(localPoint(event));
      return;
    }
    if (press && !press.moved && opts.onCycle) opts.onCycle(press.pet);
    endDrag();
    press = null;
  });

  function setHidden(value: boolean): void {
    if (hidden === value) return;
    hidden = value;
    if (hidden) {
      endDrag();
      press = null;
    }
    if (opts.onHidden) opts.onHidden(hidden);
  }

  window.addEventListener('keydown', function (event) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.toLowerCase() !== HIDE_KEY) return;
    const el = event.target instanceof Element ? event.target : null;
    if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
    setHidden(!hidden);
  });

  // Delete or Backspace removes the box you pressed last, while drawing.
  window.addEventListener('keydown', function (event) {
    if (!drawMode || selectedIndex < 0) return;
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    const el = event.target instanceof Element ? event.target : null;
    if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    const gone = obstacles[selectedIndex];
    obstacles = withoutBox(obstacles, selectedIndex);
    if (gone && gone.id) reportBox({ type: 'remove', id: gone.id });
    selectedIndex = -1;
    hoverIndex = -1;
  });

  window.addEventListener('contextmenu', function (event) {
    const point = localPoint(event);
    const pet = petAt(point.x, point.y);
    if (!pet) return;
    event.preventDefault();
    event.stopPropagation();
    if (opts.onRemove) opts.onRemove(pet);
  }, true);

  function wrapLines(text: string, maxWidth: number): string[] {
    const words = String(text || '').split(' ');
    const lines: string[] = [];
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const trial = line ? line + ' ' + words[i] : words[i];
      if (line && ctx.measureText(trial).width > maxWidth) {
        lines.push(line);
        line = words[i];
      } else {
        line = trial;
      }
    }
    if (line) lines.push(line);
    return lines.slice(0, 4);
  }

  function drawBubble(pet: Pet, anchorX: number, anchorY: number, now: number): void {
    if (!pet.text || now > pet.speechUntil) {
      pet.bubble = null;
      return;
    }
    let name = pet.userName || 'player';
    if (pet.toName) name = name + ' to ' + pet.toName;
    else name = name + ' · Ready';
    ctx.font = '13px system-ui, sans-serif';
    const lines = wrapLines(pet.text, 180);
    ctx.font = '11px system-ui, sans-serif';
    let widest = ctx.measureText(name).width;
    ctx.font = '13px system-ui, sans-serif';
    for (let i = 0; i < lines.length; i++) {
      const width = ctx.measureText(lines[i]).width;
      if (width > widest) widest = width;
    }
    const pad = 8;
    const bw = Math.ceil(widest + pad * 2);
    const bh = pad * 2 + 14 + lines.length * 16;
    let bx = Math.round(anchorX + pet.width / 2 - bw / 2);
    let by = Math.round(anchorY - bh - 8);
    if (by < 4) by = Math.round(anchorY + pet.height + 8);
    if (bx < 4) bx = 4;
    if (bx + bw > canvas.width - 4) bx = Math.max(4, canvas.width - 4 - bw);

    ctx.fillStyle = 'rgba(255,250,243,0.97)';
    ctx.fillRect(bx, by, bw, bh);
    // A thin edge keeps the bubble readable on a pale wallpaper.
    ctx.strokeStyle = '#e8dccb';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.fillStyle = pet.color || '#a0826d';
    ctx.fillRect(bx, by, bw, 3);
    ctx.fillStyle = '#8a7b6e';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(name, bx + pad, by + pad + 10);
    ctx.fillStyle = '#4a3f38';
    ctx.font = '13px system-ui, sans-serif';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], bx + pad, by + pad + 26 + i * 16);
    }
    pet.bubble = { x: bx, y: by, w: bw, h: bh };
  }

  // A new line makes the pet react in its own way (shared/reactions.ts). Dancing wins
  // over talking. The reaction is only drawn: walking and bumps still use x and y.
  function talkBounce(pet: Pet, now: number): Bounce {
    const dancing = pet.danceUntil > now;
    const talking = pet.speechUntil > now;
    if (!dancing && !talking) {
      return { hop: 0, wiggle: 0, excited: false, flip: false, extra: null, sx: 1, sy: 1, tilt: 0, effects: [] };
    }
    if (dancing) {
      // Dance is the same big, fast hop for every hippo.
      const danceAge = now - (pet.danceUntil - DANCE_MS);
      return {
        hop: Math.abs(Math.sin((danceAge / 150) * Math.PI)) * 28,
        wiggle: Math.sin(danceAge / 70) * 4,
        excited: true,
        flip: false,
        extra: null,
        sx: 1,
        sy: 1,
        tilt: 0,
        effects: []
      };
    }
    const age = now - (pet.speechUntil - SPEECH_MS);
    const reaction = reactionFor(pet.shape, age, pet.text || '', {
      index: pet.anim,
      effect: pet.effect === true
    });
    if (age < TALK_MS) {
      return { hop: reaction.lift, wiggle: reaction.dx, excited: reaction.fast, flip: reaction.flip, extra: reaction.extra, sx: reaction.sx, sy: reaction.sy, tilt: reaction.tilt, effects: reaction.effects };
    }
    // After the reaction, a small idle hop while the bubble shows. A "z" or heart may
    // still be fading out.
    return {
      hop: Math.abs(Math.sin((age / 420) * Math.PI)) * 7,
      wiggle: 0,
      excited: false,
      flip: false,
      extra: reaction.extra,
      sx: 1,
      sy: 1,
      tilt: 0,
      effects: reaction.effects
    };
  }

  // Snoozy's "z" or Huggy's heart, by the hippo's head. Near the head means the front
  // of the hippo, which is the right side when it faces right.
  function drawExtra(pet: Pet, extra: Extra, facing: number): void {
    const centerX = pet.drawX + pet.width / 2;
    const x = centerX + (extra.kind === 'z' ? extra.dx * facing : extra.dx);
    const y = pet.drawY - extra.rise;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, extra.alpha));
    if (extra.kind === 'z') {
      ctx.fillStyle = '#4a3f38';
      ctx.font = '800 15px ui-rounded, "Nunito", "Segoe UI Rounded", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('z', x, y + 12);
      ctx.font = '800 10px ui-rounded, "Nunito", "Segoe UI Rounded", system-ui, sans-serif';
      ctx.fillText('z', x + 8 * facing, y + 2);
    } else {
      // A small heart: two rounded lobes meeting at a point.
      const size = 9;
      ctx.fillStyle = '#d9a5a0';
      ctx.beginPath();
      ctx.moveTo(x, y + size * 0.9);
      ctx.bezierCurveTo(x - size * 1.3, y, x - size * 0.6, y - size * 0.9, x, y - size * 0.25);
      ctx.bezierCurveTo(x + size * 0.6, y - size * 0.9, x + size * 1.3, y, x, y + size * 0.9);
      ctx.fill();
    }
    ctx.restore();
  }

  // Show the handles on a box that the mouse is over or that was pressed last:
  // an outline, a square on each corner, and a × on the top edge.
  function drawHandles(box: Box): void {
    ctx.strokeStyle = '#a0826d';
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]];
    ctx.fillStyle = '#fffaf3';
    for (let i = 0; i < corners.length; i++) {
      ctx.fillRect(corners[i][0] - 4, corners[i][1] - 4, 8, 8);
    }
    // The × delete button, in the middle of the top edge.
    const middle = box.x + box.w / 2;
    ctx.fillStyle = '#c8645a';
    ctx.fillRect(middle - 8, box.y + 2, 16, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('×', middle, box.y + 14);
    ctx.textAlign = 'start';
  }

  // Draw one obstacle box. A preview box (while dragging) looks lighter.
  function drawBox(box: Box, preview: boolean): void {
    ctx.fillStyle = preview ? 'rgba(217,165,160,0.2)' : 'rgba(160,130,109,0.25)';
    ctx.strokeStyle = preview ? '#d9a5a0' : '#a0826d';
    ctx.lineWidth = 2;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.strokeRect(box.x, box.y, box.w, box.h);
  }

  // The center of a home circle, in pixels. A dragged circle sits under the mouse.
  function homeCenter(slot: number): { x: number; y: number } {
    if (homeDrag && homeDrag.slot === slot) return { x: homeDrag.x, y: homeDrag.y };
    const spot = homeSpotFor(slot, savedHomes);
    return { x: spot.x * canvas.width, y: spot.y * canvas.height };
  }

  // The slot whose circle is under this point, or -1.
  function homeAt(x: number, y: number): number {
    for (let slot = 0; slot < HOME_SLOTS; slot++) {
      const center = homeCenter(slot);
      if (Math.hypot(x - center.x, y - center.y) <= HOME_GRAB) return slot;
    }
    return -1;
  }

  // Draws the six home circles. Saved ones are solid, unsaved ones are dashed.
  function drawHomeMarkers(): void {
    for (let slot = 0; slot < HOME_SLOTS; slot++) {
      const center = homeCenter(slot);
      const saved = savedHomes.some(function (home) { return home.slot === slot; });
      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, HOME_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 250, 243, 0.92)';
      ctx.fill();
      ctx.setLineDash(saved ? [] : [6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#a0826d';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#4a3f38';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(slot + 1), center.x, center.y);
      ctx.restore();
    }
  }

  // Starts a new round. Pets walk its routes from now on.
  function applyRound(next: Round | null): void {
    round = next;
    roundStart = Date.now();
    placed = new WeakSet<Pet>();
  }

  // Starts a poof that takes this pet to `to`. It stops where it is until the cloud hides it.
  function beginPoof(pet: Pet, to: Spot, now: number): void {
    poofs.set(pet, startPoof(pet.x, pet.y, to.x, to.y, now));
    pet.vx = 0;
    pet.vy = 0;
  }

  // A wandering pet whose middle is in a box poofs to the closest clear spot. If the pet's
  // home spot is in a box too, its home moves to where it lands, or it would walk back in.
  function poofIfInBox(pet: Pet, now: number): void {
    if (pet.dragging || poofs.has(pet)) return;
    if ((poofRetryAt.get(pet) || 0) > now) return;
    if (!centerInBox(pet.x, pet.y, pet.width, pet.height, obstacles)) return;
    const to = poofTarget(pet.x, pet.y, pet.width, pet.height, obstacles, canvas.width, canvas.height);
    if (!to) {
      // The boxes leave no room anywhere. Leave the pet, and look again in a second.
      poofRetryAt.set(pet, now + 1000);
      return;
    }
    beginPoof(pet, to, now);
    // Land facing away from the box, still wandering, so it walks off rather than into it.
    const away = awayHeading(pet.x, pet.y, to.x, to.y);
    pet.heading = away;
    pet.wanderTarget = away;
    pet.state = 'wander';
    pet.stateUntil = now + POOF_RELEASE_MS + 1500;
    if (pet.homeX != null && pet.homeY != null && centerInBox(pet.homeX, pet.homeY, pet.width, pet.height, obstacles)) {
      pet.homeX = to.x;
      pet.homeY = to.y;
      if (opts.onHome) opts.onHome(Object.assign({}, pet, { x: to.x, y: to.y }));
    }
  }

  // A wandering pet bumped into a box at `tried` and was stepped back. Point it away from the
  // box it hit, give or take a little so pets don't all bounce the same way.
  function turnAwayFromBox(pet: Pet, tried: Spot): void {
    const hit = boxesHit(tried.x, tried.y, pet.width, pet.height, obstacles);
    const away = awayFromBoxes(pet.x + pet.width / 2, pet.y + pet.height / 2, hit);
    if (away === null) return;
    const heading = away + (Math.random() - 0.5) * BUMP_SPREAD;
    pet.heading = heading;
    pet.wanderTarget = heading;
  }

  // Draws the poof clouds for one pet: soft round puffs with a thin warm edge.
  function drawPuffs(pet: Pet, poof: Poof, now: number): void {
    if (calm) return;
    const puffs = poofPuffs(poof, now, pet.width, pet.height);
    if (puffs.length === 0) return;
    ctx.save();
    // The edge first, a little bigger, then the white on top, so the puffs read as one cloud.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < puffs.length; i++) {
        const puff = puffs[i];
        ctx.globalAlpha = Math.max(0, Math.min(1, puff.alpha));
        ctx.fillStyle = pass === 0 ? '#e8dccb' : '#fffaf3';
        ctx.beginPath();
        ctx.arc(puff.x, puff.y, puff.r + (pass === 0 ? 2 : 0), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Moves one pet along its route for this round. Returns false if the pet has no
  // route (or is being dragged), so the caller lets it wander as before.
  function walkRound(pet: Pet, now: number, dt: number): boolean {
    if (!round || pet.dragging) return false;
    const route = round.routes.find(function (r) { return r.petId === pet.userId; });
    if (!route || route.cells.length === 0) return false;
    const cell = cellAtTick(route.cells, tickAt(roundStart, now, round.tickMs));
    const spot = pixelFor(cell, pet.width);
    if (!placed.has(pet)) {
      placed.add(pet);
      if (!routed.has(pet)) {
        // A pet's first route on this screen: it starts on its first square, with no walk across.
        routed.add(pet);
        pet.x = spot.x;
        pet.y = spot.y;
        pet.vx = 0;
        pet.vy = 0;
        return true;
      }
      // The new round starts this pet somewhere else: the server moved it out of a box.
      // Poof there, rather than slide through the box. A short gap is walked as usual.
      if (jumpsTooFar(pet.x, pet.y, spot.x, spot.y)) {
        beginPoof(pet, spot, now);
        return true;
      }
    }
    // Ease toward the square. This keeps up with a pet that falls behind,
    // and it looks like walking rather than jumping.
    const step = 1 - Math.exp(-dt * 12);
    const moveX = (spot.x - pet.x) * step;
    const moveY = (spot.y - pet.y) * step;
    pet.x += moveX;
    pet.y += moveY;
    pet.vx = dt > 0 ? moveX / dt : 0;
    pet.vy = dt > 0 ? moveY / dt : 0;
    if (Math.abs(pet.vx) > 1) pet.facing = pet.vx < 0 ? -1 : 1;
    return true;
  }

  function drawFrame(nowMs: number): void {
    const now = Date.now();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Boxes are drawn only while you are in drawing mode. Otherwise the screen
    // stays clear, so you can see and click your desktop. The boxes still
    // exist, so pets can avoid them.
    if (drawMode) {
      for (let i = 0; i < obstacles.length; i++) {
        drawBox(obstacles[i], false);
        if (i === hoverIndex || i === selectedIndex) drawHandles(obstacles[i]);
      }
      if (drawStart && drawNow) {
        const preview = boxFromCorners(drawStart.x, drawStart.y, drawNow.x, drawNow.y);
        if (preview) drawBox(preview, true);
      }
    }

    if (homesMode) drawHomeMarkers();

    if (hidden) {
      // Nothing is drawn, so no pet or bubble shows.
      setNote('Pets are hidden. Press H to show them.');
      if (opts.onFrame) opts.onFrame([]);
      return;
    }
    for (let i = 0; i < session.pets.length; i++) {
      const pet = session.pets[i];
      const bounce = talkBounce(pet, now);
      const moving = Math.hypot(pet.vx, pet.vy) > 8 || bounce.excited;
      const count = frameCount(pet.shape);
      const frameMs = bounce.excited ? 90 : (moving ? 140 : 420);
      const frame = Math.floor(nowMs / frameMs) % count;
      const floatY = pet.shape === 'ghost' ? Math.sin(nowMs / 380 + (pet.phase || 0)) * 8 : 0;
      pet.drawX = pet.x + bounce.wiggle;
      pet.drawY = pet.y - bounce.hop + floatY;
      // A flip turns the drawing only. The pet's real facing doesn't change.
      const facing = (pet.facing || 1) * (bounce.flip ? -1 : 1);
      // A poofing pet fades out inside its cloud and back in where it lands, with its marks.
      const poof = poofs.get(pet);
      ctx.save();
      if (poof) ctx.globalAlpha = Math.max(0, Math.min(1, poofPetAlpha(poof, now)));
      const groundX = pet.drawX + pet.width / 2;
      const groundY = pet.drawY + pet.height + bounce.hop - (pet.shape === 'ghost' ? Math.sin(nowMs / 380 + (pet.phase || 0)) * 8 : 0);
      drawMarks(ctx, bounce.effects, groundX, groundY, 'under');
      const sx = bounce.sx || 1;
      const sy = bounce.sy || 1;
      const tilt = bounce.tilt || 0;
      const shaped = sx !== 1 || sy !== 1 || tilt !== 0;
      if (shaped) {
        // Scale from the feet so a squash stays on the ground and a stretch grows upward.
        const footX = pet.drawX + pet.width / 2;
        const footY = pet.drawY + pet.height;
        ctx.save();
        ctx.translate(footX, footY);
        ctx.rotate(tilt);
        ctx.scale(sx, sy);
        ctx.translate(-footX, -footY);
      }
      drawPet(ctx, pet.shape, frame, pet.color, pet.drawX, pet.drawY, facing);
      if (bounce.extra) drawExtra(pet, bounce.extra, facing);
      if (shaped) ctx.restore();
      drawMarks(ctx, bounce.effects, groundX, groundY, 'over');
      ctx.restore();
    }
    // Clouds go over the pets, and speech bubbles over the clouds.
    for (let i = 0; i < session.pets.length; i++) {
      const poof = poofs.get(session.pets[i]);
      if (poof) drawPuffs(session.pets[i], poof, now);
    }
    for (let i = 0; i < session.pets.length; i++) {
      drawBubble(session.pets[i], session.pets[i].drawX, session.pets[i].drawY, now);
    }

    if (homesMode) {
      setNote('Drag the numbered circles to where each home is. Pets walk to them.');
    } else if (drawMode) {
      setNote('Drag empty space to draw a box. Drag a box to move it, drag a corner to resize, or click × to delete.');
    } else if (!session.roomId) {
      setNote('Join a room, then pick a pet.');
    } else if (session.pets.length === 0) {
      setNote('Pick a pet. It floats over the whole screen. Type messages in the chat box in the corner.');
    } else {
      setNote('Drag your pet anywhere. Click it to pick another hippo. Right-click it to hide it.');
    }
    if (opts.onFrame) opts.onFrame(session.pets);
  }

  let last = performance.now();
  function loop(nowMs: number): void {
    resize();
    const dt = (nowMs - last) / 1000;
    last = nowMs;
    if (opts.hold) {
      const now = Date.now();
      for (let i = 0; i < session.pets.length; i++) {
        if (!opts.hold(session.pets[i])) continue;
        session.pets[i].state = 'sit';
        session.pets[i].stateUntil = now + 800;
        session.pets[i].vx = 0;
        session.pets[i].vy = 0;
      }
    }
    // Pets on a round walk their route. Held pets sit, and pets with no route wander as before.
    // A poofing pet stays put until the cloud has hidden it and it has landed.
    const wanderers: Pet[] = [];
    const nowWall = Date.now();
    for (let i = 0; i < session.pets.length; i++) {
      const pet = session.pets[i];
      const poof = poofs.get(pet);
      if (poof) {
        if (pet.dragging) {
          // Picked up mid-poof: the person moves it themselves.
          poofs.delete(pet);
        } else if (poofDone(poof, nowWall)) {
          poofs.delete(pet);
        } else if (poofHolds(poof, nowWall)) {
          const spot = poofSpot(poof, nowWall);
          pet.x = spot.x;
          pet.y = spot.y;
          pet.vx = 0;
          pet.vy = 0;
          continue;
        }
      }
      const held = opts.hold ? opts.hold(pet) : false;
      if (!held && walkRound(pet, nowWall, Math.min(dt, 0.05))) continue;
      wanderers.push(pet);
    }
    // Remember where each wanderer was, so a step into a box can be undone.
    const before = wanderers.map(function (pet) { return { x: pet.x, y: pet.y }; });
    stepPets(wanderers, {
      width: canvas.width || 800,
      height: canvas.height || 600
    }, dt, nowWall, Math.random);
    // A wandering pet can't walk into a box. If this step put it in one, step back.
    // A pet that already started inside a box is allowed to move out.
    for (let i = 0; i < wanderers.length; i++) {
      const pet = wanderers[i];
      const tried = { x: pet.x, y: pet.y };
      const wasInside = rectHitsBox(before[i].x, before[i].y, pet.width, pet.height, obstacles);
      if (!wasInside && rectHitsBox(pet.x, pet.y, pet.width, pet.height, obstacles)) {
        pet.x = before[i].x;
        pet.y = before[i].y;
        pet.vx = 0;
        pet.vy = 0;
      }
      // The step was undone: turn the pet away from the box, or it keeps walking into it.
      if (pet.x !== tried.x || pet.y !== tried.y) turnAwayFromBox(pet, tried);
      // A box drawn (or moved) on top of a pet: poof it out. Wait until the person lets go
      // of a box they are moving, so a box dragged across the screen doesn't scatter pets.
      if (!boxDrag) poofIfInBox(pet, nowWall);
    }
    drawFrame(nowMs);
    requestAnimationFrame(loop);
  }

  resize();
  requestAnimationFrame(loop);

  return {
    session: session,
    apply: function (msg: RoomMessage) {
      applyMessage(session, msg, env());
    },
    setHidden: setHidden,
    isHidden: function () { return hidden; },
    holdsPointer: function (event: MouseEvent): boolean {
      // While a press or drag is in progress, always return true.
      if (press || dragPet) return true;
      if (hidden) return false;
      const point = localPoint(event);
      return petAt(point.x, point.y) !== null;
    },
    // Turn drawing mode on or off. Turning it off ends any drag in progress.
    setDrawMode: function (on: boolean) {
      drawMode = on;
      if (on) homesMode = false;
      drawStart = null;
      drawNow = null;
      boxDrag = null;
      hoverIndex = -1;
      selectedIndex = -1;
      document.body.style.cursor = on ? 'crosshair' : '';
    },
    isDrawMode: function () { return drawMode; },
    // The current obstacle boxes. Step 2 (pet avoidance) will read these.
    getObstacles: function () { return obstacles; },
    // Replace the boxes with the list from the server.
    setObstacles: function (list: Box[]) {
      obstacles = list.slice();
      boxDrag = null;
      selectedIndex = -1;
      hoverIndex = -1;
    },
    setRound: applyRound,
    setHomes: function (list: SavedHome[]) {
      savedHomes = list.slice();
    },
    setHomesMode: function (on: boolean) {
      homesMode = on;
      if (on) drawMode = false;
      homeDrag = null;
    },
    isHomesMode: function () { return homesMode; }
  };
}
