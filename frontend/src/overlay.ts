// Full-page pet window at /overlay.
//
// Same server, same room. This page joins as an overlay, so it is not
// listed as another person. It reads the same save as the room page, so
// your pet starts where you dropped it. Dragging here writes that spot
// back, and the room page moves to match.

import { attach, type BoxChange } from './stage.js';
import { createChatPanel, type ChatPanel } from './chat-panel.js';
import { extraKindFor } from '../../shared/reactions.js';
import { myHippoShape } from '../../shared/sprites.js';
import { loadState, updateState, watchSave } from '../../shared/save.js';
import { socketUrl } from '../../shared/server-url.js';
import type { Pet, RoomMessage } from '../../shared/types.js';

let socket: WebSocket | null = null;
// The sign-in token this window last joined with. The server pairs a signed-in
// overlay with that account's room window, so a new token means joining again.
let joinedToken = '';

function mustEl(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing page element: ' + id);
  return el;
}

// In the desktop app, add the "desktop" class to <html>.
if (window.overlayApp) {
  document.documentElement.classList.add('desktop');
}

const canvas = mustEl('overlay') as HTMLCanvasElement;
const hideAllBtn = mustEl('hide-all');
const doneBtn = mustEl('done-edit');
// True while the desktop app has drawing or homes on, so the window takes the mouse.
let editing = false;
// The chat box, in the desktop app only. A browser tab at /overlay has the room page
// next to it, and that page has its own chat box.
let chat: ChatPanel | null = null;

const view = attach(canvas, {
  note: mustEl('stage-note'),
  onHidden: function (hiddenNow: boolean) {
    hideAllBtn.textContent = hiddenNow ? 'Show pets' : 'Hide all pets';
  },
  homeFor: function (msg) {
    const state = loadState();
    if (!state || !state.home) return null;
    if (msg.userId !== state.userId) return null;
    return state.home;
  },
  onHome: function (pet: Pet) {
    const state = loadState();
    if (!state || !state.userId) return;
    if (pet.userId !== state.userId) return;
    updateState({ home: { x: pet.x, y: pet.y } });
  },
  onRemove: function (pet: Pet) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: 'remove', id: pet.id }));
  },
  onBoxChange: sendBoxChange,
  onHomeChange: sendHomeChange
});

// Desktop app: the window lets clicks through to the apps underneath,
// except while the pointer is on a pet (or dragging one). Main still
// sends mousemove while clicks pass through, so we can tell.
const desktop = window.overlayApp;
if (desktop) {
  const control = desktop;
  let holding = false;

  // Drawing and homes need the whole screen, so the main process has already
  // stopped the click-through. Turn the edit modes on here and off again.
  // Lines typed here go to the room window, which is signed in and sends them. The
  // app gives this window the keyboard only after a click on the typing line, and only
  // while the pointer is on the chat box, so keys meant for other apps stay there.
  const panel = createChatPanel({
    storageKey: 'overlay-chat-desktop',
    onSend: function (text, to) {
      control.sendChat(text, to);
      return true;
    },
    keyboard: {
      request: function () { return control.requestKeyboard(); },
      release: function () { control.releaseKeyboard(); }
    },
    // Forgotten typing hands the keyboard back after half a minute.
    idleReleaseMs: 30000,
    // Runs during createChatPanel too, before `chat` is set; the area is sent just below.
    onLayout: function () { if (chat) control.setChatArea(chat.area()); }
  });
  chat = panel;
  // The room page saves which hippo they picked. Draw that one, including the one
  // already saved from last time.
  const savedHippo = loadState();
  panel.setHippo(savedHippo && savedHippo.shape ? savedHippo.shape : 'cat');
  control.setChatArea(panel.area());
  control.onChatNote(function (text) { panel.showNote(text); });

  control.onEditMode(function (mode) {
    editing = mode !== 'off';
    view.setDrawMode(mode === 'draw');
    view.setHomesMode(mode === 'homes');
    doneBtn.hidden = !editing;
    doneBtn.textContent = mode === 'draw' ? 'Done drawing' : 'Done setting homes';
    // Drawing and homes use the whole screen, so the chat box steps aside meanwhile.
    panel.setVisible(!editing);
  });
  doneBtn.addEventListener('click', function () {
    control.setEditMode('off');
  });

  const check = function (event: MouseEvent): void {
    if (editing) return;
    // The window takes the mouse only over a pet or the chat box. Everywhere else,
    // clicks go to the apps underneath.
    const holds = view.holdsPointer(event) || panel.isDragging() || panel.contains(event.clientX, event.clientY);
    if (holds === holding) return;
    holding = holds;
    control.setClickThrough(!holds);
  };

  window.addEventListener('mousemove', check);
  // The stage's own mouseup listener runs first and ends the drag, so
  // this sees the pointer as it is after the drop.
  window.addEventListener('mouseup', check);
}

// The chat box needs to know whether its owner is in a room, and who else is, so a
// line can go to one person.
function showChat(panel: ChatPanel, msg: RoomMessage): void {
  const saved = loadState();
  const myId = saved ? saved.userId : '';
  if (msg.type === 'watching') {
    panel.setReady(!!msg.roomId, 'Join a room in the MottoMotto window to chat.');
    if (!msg.roomId) panel.setPeople([], myId);
  }
  if (msg.type === 'presence') panel.setPeople(msg.users || [], myId);
  // Their hippo, from a new pick or from the list sent when this window joins.
  // A friend's pet does not change the circle. A line with words also floats the extra.
  const mine = myHippoShape(myId, msg);
  if (mine) {
    panel.setHippo(mine);
    if (msg.type === 'pet' && msg.text) panel.celebrate(extraKindFor(mine));
  }
}

function sendJson(msg: object): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(msg));
}

// Boxes and homes are saved to the signed-in account, the same way the room page saves them.
function sendHomeChange(home: { slot: number; x: number; y: number }): void {
  const state = loadState();
  if (!state || !state.token) return;
  sendJson({ type: 'home-set', home: home });
}

function sendBoxChange(change: BoxChange): void {
  const state = loadState();
  if (!state || !state.token) return;
  if (change.type === 'add') {
    sendJson({ type: 'box-add', box: boxShape(change.box) });
  } else if (change.type === 'update') {
    sendJson({ type: 'box-update', id: change.box.id, box: boxShape(change.box) });
  } else {
    sendJson({ type: 'box-remove', id: change.id });
  }
}

function boxShape(box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return { x: box.x, y: box.y, w: box.w, h: box.h };
}

function moveSavedPet(userId: string, x: number, y: number): void {
  const pets = view.session.pets;
  for (let i = 0; i < pets.length; i++) {
    if (pets[i].userId !== userId) continue;
    pets[i].x = x;
    pets[i].y = y;
    pets[i].homeX = x;
    pets[i].homeY = y;
  }
}

watchSave(function (state) {
  if (!state.home || !state.userId) return;
  moveSavedPet(state.userId, state.home.x, state.home.y);
});

// Picking a different hippo on the room page writes the save. This window hears it
// and draws that hippo in the pink circle.
watchSave(function (state) {
  if (chat && state.shape) chat.setHippo(state.shape);
});

// Signing in or out on the room page changes the saved token. Join again with
// the new one, so this window follows the right account's room.
watchSave(function (state) {
  const token = state.token || '';
  if (socket && token !== joinedToken) connect();
});

function connect(): void {
  if (socket) {
    socket.onclose = null;
    socket.close();
  }
  socket = new WebSocket(socketUrl(location));
  socket.onopen = function () {
    if (!socket) return;
    const saved = loadState();
    joinedToken = saved && saved.token ? saved.token : '';
    socket.send(JSON.stringify({
      type: 'join',
      role: 'overlay',
      token: joinedToken,
      screen: { width: window.innerWidth, height: window.innerHeight }
    }));
  };
  socket.onmessage = function (event) {
    let msg: RoomMessage;
    try {
      msg = JSON.parse(String(event.data)) as RoomMessage;
    } catch (err) {
      return;
    }
    // The server sends the account's homes after every change. The stage needs them
    // to keep a dropped home where it was dropped.
    if (msg.type === 'homes') view.setHomes(msg.homes || []);
    if (chat) showChat(chat, msg);
    view.apply(msg);
  };
  socket.onclose = function () {
    setTimeout(connect, 1000);
  };
}

// Same as the room page: hides every pet on this screen only.
hideAllBtn.addEventListener('click', function () {
  view.setHidden(!view.isHidden());
});

const fillBtn = mustEl('fill-screen');
fillBtn.addEventListener('click', function () {
  if (document.fullscreenElement) {
    document.exitFullscreen();
    return;
  }
  document.documentElement.requestFullscreen();
});
document.addEventListener('fullscreenchange', function () {
  fillBtn.textContent = document.fullscreenElement ? 'Exit full screen' : 'Cover the screen';
});

connect();
