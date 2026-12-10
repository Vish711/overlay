// The chat bar: one line to type a message for your pet to say, and who it goes to.
// Messages show up as your pet's speech bubble; the bar keeps no history.
//
// It starts in the bottom-left corner of the screen. Drag it by the hippo (or focus the
// hippo and use the arrow keys) to move it out of the way of a popup; the arrow button
// puts it back in the corner. The browser remembers where you left it.
//
// The room page uses it in a browser. The desktop app shows it on the full-screen
// overlay, which floats above every other app, so it is built to be safe there:
//  - It is always clearly a MottoMotto box: a hippo and a "Message your room" prompt.
//  - It stays fully on the screen and is never see-through, so it can't take clicks
//    from where it can't be seen.
//  - On the desktop it takes the keyboard only when you click in its typing line, shows
//    that it has it, and lets go on Esc, after a quiet spell, or when you click anywhere
//    else. Keys meant for another app don't end up in the chat.

import { clampSpot, cleanChatText, CORNER_SPOT, parseSpot, type ChatSpot } from '../../shared/chat.js';
import { drawPet } from '../../shared/sprites.js';

const LINE_MAX = 80;
const KEY_STEP = 16;

export interface ChatPanelOptions {
  // Where to remember the bar's spot. The room page and the overlay use different keys,
  // because they cover different areas of the screen.
  storageKey: string;
  // Sends one line. Returns true when it went out, so the typing line can be cleared.
  onSend: (text: string, to: string) => boolean;
  // Called when typing starts or stops (the room page holds your pet still meanwhile).
  onTyping?: (typing: boolean) => void;
  // Desktop overlay only. Asks the app for the keyboard, or gives it back. Without
  // this, the page already has the keyboard, as any web page does.
  keyboard?: {
    request: () => Promise<boolean>;
    release: () => void;
  };
  // Let go of the keyboard after this long without a key press. Desktop overlay only.
  idleReleaseMs?: number;
  // Called whenever the bar moves, changes size, or is shown or hidden.
  onLayout?: () => void;
}

export interface ChatPanel {
  element: HTMLElement;
  setPeople: (users: Array<{ id: string; name: string }>, myId: string) => void;
  getTo: () => string;
  setTo: (id: string) => void;
  onToChange: (callback: () => void) => void;
  setReady: (ready: boolean, why: string) => void;
  showNote: (text: string) => void;
  setVisible: (visible: boolean) => void;
  contains: (x: number, y: number) => boolean;
  isDragging: () => boolean;
  area: () => { x: number; y: number; w: number; h: number } | null;
  releaseKeyboard: () => void;
}

const STYLE = `
.mm-chat {
  position: fixed;
  z-index: 20;
  width: 400px;
  max-width: calc(100vw - 24px);
  font-family: ui-rounded, "Nunito", "Quicksand", "Segoe UI Rounded", system-ui, sans-serif;
  font-size: 13px;
  color: #4a3f38;
  pointer-events: auto;
  user-select: none;
}
.mm-chat[hidden] { display: none; }
.mm-chat-note {
  margin: 0 0 6px 8px;
  padding: 4px 10px;
  width: fit-content;
  max-width: calc(100% - 16px);
  background: #fffaf3;
  border: 1.5px solid #e8dccb;
  border-radius: 10px;
  color: #a0703f;
  font-size: 12px;
  box-shadow: 0 4px 12px rgba(74, 63, 56, 0.14);
}
.mm-chat-note:empty { display: none; }
.mm-chat-form {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px;
  background: #fffaf3;
  border: 2px solid #e8dccb;
  border-radius: 999px;
  box-shadow: 0 8px 24px rgba(74, 63, 56, 0.2);
}
.mm-chat.typing .mm-chat-form { border-color: #d9a5a0; box-shadow: 0 0 0 3px #f3dcd7, 0 8px 24px rgba(74, 63, 56, 0.2); }
.mm-chat-grip {
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: #f3dcd7;
  cursor: grab;
  touch-action: none;
}
.mm-chat.dragging .mm-chat-grip { cursor: grabbing; }
.mm-chat-grip canvas { width: 26px; height: 26px; margin: 3px; display: block; image-rendering: pixelated; pointer-events: none; }
.mm-chat-form select {
  flex: none;
  width: 92px;
  padding: 6px 8px;
  border: 1.5px solid #e8dccb;
  border-radius: 999px;
  background: #f4ebe0;
  color: #4a3f38;
  font: inherit;
  font-size: 12px;
}
.mm-chat-form input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 7px 10px;
  border: 1.5px solid #e8dccb;
  border-radius: 999px;
  background: #f4ebe0;
  color: #4a3f38;
  font: inherit;
  font-size: 13px;
}
.mm-chat-form input:focus { outline: none; border-color: #d9a5a0; background: #fff; }
.mm-chat-send {
  flex: none;
  padding: 7px 12px;
  border: 1.5px solid #a0826d;
  border-radius: 999px;
  background: #a0826d;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.mm-chat-corner {
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1.5px solid #e8dccb;
  border-radius: 999px;
  background: #f4ebe0;
  color: #4a3f38;
  font: inherit;
  font-size: 14px;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
}
.mm-chat-corner:hover { background: #f3dcd7; }
.mm-chat-form :disabled { opacity: 0.5; cursor: default; }
`;

function addStyle(): void {
  if (document.getElementById('mm-chat-style')) return;
  const style = document.createElement('style');
  style.id = 'mm-chat-style';
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function loadSpot(key: string): ChatSpot {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return parseSpot(JSON.parse(raw)) || CORNER_SPOT;
  } catch (err) {
    // A broken or blocked save puts the bar back in the corner.
  }
  return CORNER_SPOT;
}

function saveSpot(key: string, spot: ChatSpot): void {
  try {
    localStorage.setItem(key, JSON.stringify(spot));
  } catch (err) {
    // A private window may block storage. The bar still works.
  }
}

export function createChatPanel(options: ChatPanelOptions): ChatPanel {
  addStyle();
  let spot = loadSpot(options.storageKey);
  let ready = false;
  let readyWhy = '';
  let typing = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let noteTimer: ReturnType<typeof setTimeout> | null = null;
  let drag: { pointerId: number; startX: number; startY: number; from: ChatSpot } | null = null;
  const toListeners: Array<() => void> = [];

  const box = make('section', 'mm-chat');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'MottoMotto chat');

  // A note above the bar (sent, slow down, join a room first). Empty hides it.
  const note = make('div', 'mm-chat-note');
  note.setAttribute('aria-live', 'polite');

  const form = make('form', 'mm-chat-form');

  const grip = make('button', 'mm-chat-grip');
  grip.type = 'button';
  grip.title = 'Drag to move. Arrow keys move it too.';
  grip.setAttribute('aria-label', 'Move the chat box. Use the arrow keys, or Home to put it back in the corner.');
  const icon = make('canvas', '');
  icon.width = 64;
  icon.height = 64;
  icon.setAttribute('aria-hidden', 'true');
  const iconCtx = icon.getContext('2d');
  if (iconCtx) drawPet(iconCtx, 'heart', 0, '#d4a59c', 0, 0, 1);
  grip.appendChild(icon);

  const toSelect = make('select', '');
  toSelect.setAttribute('aria-label', 'Send to');
  const input = make('input', '');
  input.maxLength = LINE_MAX;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Message your room');
  const sendBtn = make('button', 'mm-chat-send', 'Send');
  sendBtn.type = 'submit';
  const cornerBtn = make('button', 'mm-chat-corner', '↙');
  cornerBtn.type = 'button';
  cornerBtn.title = 'Put the chat box back in the corner';
  cornerBtn.setAttribute('aria-label', 'Put the chat box back in the bottom-left corner');

  form.appendChild(grip);
  form.appendChild(toSelect);
  form.appendChild(input);
  form.appendChild(sendBtn);
  form.appendChild(cornerBtn);
  box.appendChild(note);
  box.appendChild(form);
  document.body.appendChild(box);

  setPeople([], '');

  function layoutChanged(): void {
    if (options.onLayout) options.onLayout();
  }

  // Puts the bar at `next`, kept fully on the screen.
  function place(next: ChatSpot): void {
    const rect = box.getBoundingClientRect();
    spot = clampSpot(next, { w: rect.width, h: rect.height }, { w: window.innerWidth, h: window.innerHeight });
    box.style.left = spot.left + 'px';
    box.style.bottom = spot.bottom + 'px';
    layoutChanged();
  }

  // ----- Moving the bar -----

  grip.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, from: spot };
    // Capture keeps the drag going even if the pointer slips off the bar, and ends it
    // (lostpointercapture) however the press ends, so the bar can't stay stuck holding
    // the mouse.
    try { grip.setPointerCapture(event.pointerId); } catch (err) { /* already released */ }
    box.classList.add('dragging');
    event.preventDefault();
  });
  grip.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    place({
      left: drag.from.left + (event.clientX - drag.startX),
      bottom: drag.from.bottom - (event.clientY - drag.startY)
    });
  });
  function endDrag(): void {
    if (!drag) return;
    drag = null;
    box.classList.remove('dragging');
    saveSpot(options.storageKey, spot);
    layoutChanged();
  }
  grip.addEventListener('pointerup', endDrag);
  grip.addEventListener('pointercancel', endDrag);
  grip.addEventListener('lostpointercapture', endDrag);

  grip.addEventListener('keydown', function (event) {
    const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    let next: ChatSpot | null = null;
    if (event.key === 'ArrowLeft') next = { left: spot.left - step, bottom: spot.bottom };
    if (event.key === 'ArrowRight') next = { left: spot.left + step, bottom: spot.bottom };
    if (event.key === 'ArrowUp') next = { left: spot.left, bottom: spot.bottom + step };
    if (event.key === 'ArrowDown') next = { left: spot.left, bottom: spot.bottom - step };
    if (event.key === 'Home') next = CORNER_SPOT;
    if (!next) return;
    event.preventDefault();
    place(next);
    saveSpot(options.storageKey, spot);
  });

  cornerBtn.addEventListener('click', function () {
    place(CORNER_SPOT);
    saveSpot(options.storageKey, spot);
  });

  window.addEventListener('resize', function () { place(spot); });

  // ----- Typing -----

  function setTyping(on: boolean): void {
    if (typing === on) return;
    typing = on;
    box.classList.toggle('typing', on);
    showPrompt();
    if (options.onTyping) options.onTyping(on);
  }

  function showPrompt(): void {
    if (!ready) {
      input.placeholder = 'Join a room to chat';
      return;
    }
    input.placeholder = typing ? 'Typing to ' + toName() + ' (Esc to stop)' : 'Message your room';
  }

  function toName(): string {
    const option = toSelect.options[toSelect.selectedIndex];
    return option && option.value ? option.text : 'everyone';
  }

  function armIdle(): void {
    if (!options.idleReleaseMs) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      idleTimer = null;
      if (document.activeElement === input) input.blur();
    }, options.idleReleaseMs);
  }

  function stopTyping(): void {
    if (document.activeElement === input) input.blur();
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    setTyping(false);
    if (options.keyboard) options.keyboard.release();
  }

  // On the desktop the overlay can't take keys until the app allows it. Ask on a real
  // click in the typing line only.
  const keyboard = options.keyboard;
  if (keyboard) {
    input.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || !ready) return;
      event.preventDefault();
      keyboard.request().then(function (granted) {
        if (granted) input.focus();
      });
    });
  }

  input.addEventListener('focus', function () {
    setTyping(true);
    armIdle();
  });
  input.addEventListener('blur', function () {
    stopTyping();
  });
  input.addEventListener('keydown', function (event) {
    armIdle();
    if (event.key === 'Escape') {
      event.preventDefault();
      stopTyping();
    }
  });
  // The app window losing focus (a click in another app) ends typing too.
  window.addEventListener('blur', function () {
    if (typing) stopTyping();
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!ready) return;
    const text = cleanChatText(input.value, LINE_MAX);
    if (!text) {
      showNote('Type a message first.');
      return;
    }
    if (options.onSend(text, toSelect.value)) input.value = '';
    armIdle();
  });

  toSelect.addEventListener('change', function () {
    showPrompt();
    for (let i = 0; i < toListeners.length; i++) toListeners[i]();
  });

  // ----- People and notes -----

  function setPeople(users: Array<{ id: string; name: string }>, myId: string): void {
    const current = toSelect.value;
    toSelect.textContent = '';
    const everyone = make('option', '', 'Everyone');
    everyone.value = '';
    toSelect.appendChild(everyone);
    for (let i = 0; i < users.length; i++) {
      if (users[i].id === myId) continue;
      const option = make('option', '', cleanChatText(users[i].name || users[i].id, 24));
      option.value = users[i].id;
      toSelect.appendChild(option);
    }
    setTo(current);
  }

  function setTo(id: string): void {
    let found = false;
    for (let i = 0; i < toSelect.options.length; i++) {
      if (toSelect.options[i].value === id) found = true;
    }
    toSelect.value = found ? id : '';
    showPrompt();
  }

  function setReady(on: boolean, why: string): void {
    ready = on;
    readyWhy = why;
    input.disabled = !on;
    sendBtn.disabled = !on;
    toSelect.disabled = !on;
    if (!on) stopTyping();
    showPrompt();
    note.textContent = on ? '' : readyWhy;
    place(spot);
  }

  function showNote(text: string): void {
    note.textContent = cleanChatText(text, 200);
    place(spot);
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(function () {
      noteTimer = null;
      note.textContent = ready ? '' : readyWhy;
      place(spot);
    }, 5000);
  }

  setReady(false, 'Join a room to chat.');
  // Placing needs the bar's size, which is known once it is in the page.
  requestAnimationFrame(function () { place(spot); });

  return {
    element: box,
    setPeople: setPeople,
    getTo: function () { return toSelect.value; },
    setTo: setTo,
    onToChange: function (callback) { toListeners.push(callback); },
    setReady: setReady,
    showNote: showNote,
    setVisible: function (visible: boolean) {
      if (!visible) stopTyping();
      box.hidden = !visible;
      if (visible) place(spot);
      else layoutChanged();
    },
    contains: function (x: number, y: number) {
      if (box.hidden) return false;
      const rect = box.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    },
    isDragging: function () { return drag !== null; },
    area: function () {
      if (box.hidden) return null;
      const rect = box.getBoundingClientRect();
      return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
    },
    releaseKeyboard: stopTyping
  };
}
