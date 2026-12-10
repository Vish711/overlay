// Rules for the chat box, shared by the server, the room page and the desktop overlay.
//
// The chat box floats over other apps in the desktop app, so a message must not be able
// to pass for something else on the screen. Text is cleaned the same way everywhere, and
// the box always stays fully on the screen, where the person can see it and move it.

// Characters that change how text is drawn without showing up themselves: control
// characters, the marks that reverse the reading direction (a name like "moc.elgoog"
// can be made to read "google.com"), and zero-width spaces that hide words from a
// reader. The zero-width joiners (U+200C, U+200D) stay, because emoji and some
// languages need them.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​‎‏‪-‮⁠-⁤⁦-⁩﻿￹-￻]/g;

// Removes hidden characters, turns any run of spaces or line breaks into one space, and
// keeps at most `max` characters. Counting by code point never splits an emoji in half.
export function cleanChatText(value: unknown, max: number): string {
  const text = String(value == null ? '' : value)
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(text).slice(0, max).join('').trim();
}

// Flood limit: at most LINE_LIMIT lines in any LINE_WINDOW_MS. A room's chat box sits on
// top of everyone's screen, so one person must not be able to fill it.
export const LINE_LIMIT = 5;
export const LINE_WINDOW_MS = 5000;

// `times` holds when this person's recent lines were sent. Returns true and records `now`
// when one more line is allowed, and false (recording nothing) when it is not.
export function allowLine(times: number[], now: number, limit: number = LINE_LIMIT, windowMs: number = LINE_WINDOW_MS): boolean {
  while (times.length > 0 && now - times[0] >= windowMs) times.shift();
  if (times.length >= limit) return false;
  times.push(now);
  return true;
}

// A line the room should not see. Null means it is fine.
// The same words three times in a row, a line of one character, or two links.
// Capitals do not make a different line. `recent` is the last lines that were sent.
export function spamNote(text: string, recent: string[]): string | null {
  const line = cleanChatText(text, 200).toLowerCase();
  if (!line) return null;
  if (oneCharacter(line)) return 'That line is just the same character.';
  if (linkCount(line) > 1) return 'Send one link at a time.';
  const last = recent.length - 1;
  if (last >= 1 && recent[last] === line && recent[last - 1] === line) {
    return 'You already said that.';
  }
  return null;
}

// Keep the last two lines that were actually sent. A refused line is not recorded,
// so the person can say something else right away.
export function rememberLine(recent: string[], text: string): void {
  const line = cleanChatText(text, 200).toLowerCase();
  if (!line) return;
  recent.push(line);
  if (recent.length > 2) recent.shift();
}

// Eight or more of one character, like aaaaaaaa. Spaces in between do not hide it.
function oneCharacter(line: string): boolean {
  const chars = Array.from(line).filter(function (ch) { return ch !== ' '; });
  if (chars.length < 8) return false;
  for (let i = 1; i < chars.length; i++) {
    if (chars[i] !== chars[0]) return false;
  }
  return true;
}

// http, https, or www. "https://www.example.com" is one link, not two.
function linkCount(line: string): number {
  const found = line.match(/https?:\/\/\S+|www\.\S+/gi);
  return found ? found.length : 0;
}

// Where the chat box sits: its distance from the left edge and from the bottom edge of
// the window. Measuring from the bottom-left keeps it in that corner when the window
// changes size.
export interface ChatSpot {
  left: number;
  bottom: number;
}

export interface Size {
  w: number;
  h: number;
}

export const CHAT_MARGIN = 12;
export const CORNER_SPOT: ChatSpot = { left: CHAT_MARGIN, bottom: CHAT_MARGIN };

// Keeps the whole box on the screen. A box pushed past an edge could hide its own
// messages, or leave a strip that takes clicks without being seen.
export function clampSpot(spot: ChatSpot, box: Size, view: Size, margin: number = CHAT_MARGIN): ChatSpot {
  const maxLeft = Math.max(margin, view.w - box.w - margin);
  const maxBottom = Math.max(margin, view.h - box.h - margin);
  return {
    left: Math.round(Math.min(maxLeft, Math.max(margin, spot.left))),
    bottom: Math.round(Math.min(maxBottom, Math.max(margin, spot.bottom)))
  };
}

// A spot read back from storage. Anything that is not two ordinary numbers is ignored,
// and the box goes back to the corner.
export function parseSpot(value: unknown): ChatSpot | null {
  if (!value || typeof value !== 'object') return null;
  const spot = value as { left?: unknown; bottom?: unknown };
  if (typeof spot.left !== 'number' || typeof spot.bottom !== 'number') return null;
  if (!isFinite(spot.left) || !isFinite(spot.bottom)) return null;
  if (Math.abs(spot.left) > 100000 || Math.abs(spot.bottom) > 100000) return null;
  return { left: spot.left, bottom: spot.bottom };
}

// A rectangle on the screen, in pixels from the top-left corner.
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function pointInArea(area: Area, x: number, y: number): boolean {
  return x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h;
}
