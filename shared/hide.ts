// Hiding every pet on one screen.
//
// Hiding only changes what this screen draws. Nothing is sent to the room,
// so friends keep seeing their pets. These helpers hold the rules so they
// can be tested without a browser.

export interface KeyInfo {
  key: string;
  repeat: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  inTypingBox: boolean;
}

// The H key toggles hiding. Ignored while typing, on key repeat, and when
// a modifier key is held (so Ctrl+H or Cmd+H still work for the browser).
export function isHideShortcut(info: KeyInfo): boolean {
  if (info.repeat || info.ctrl || info.meta || info.alt) return false;
  if (info.inTypingBox) return false;
  return info.key.toLowerCase() === 'h';
}

// The pets this screen should draw. While hidden, none are drawn.
export function petsToDraw<T>(pets: T[], hidden: boolean): T[] {
  return hidden ? [] : pets;
}
