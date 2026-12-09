// Full-page pet window at /overlay.
//
// Same server, same room. This page joins as an overlay, so it is not
// listed as another person. It reads the same save as the room page, so
// your pet starts where you dropped it. Dragging here writes that spot
// back, and the room page moves to match.

import { attach, type BoxChange } from './stage.js';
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
  control.onEditMode(function (mode) {
    editing = mode !== 'off';
    view.setDrawMode(mode === 'draw');
    view.setHomesMode(mode === 'homes');
    doneBtn.hidden = !editing;
    doneBtn.textContent = mode === 'draw' ? 'Done drawing' : 'Done setting homes';
  });
  doneBtn.addEventListener('click', function () {
    control.setEditMode('off');
  });

  const check = function (event: MouseEvent): void {
    if (editing) return;
    const holds = view.holdsPointer(event);
    if (holds === holding) return;
    holding = holds;
    control.setClickThrough(!holds);
  };

  window.addEventListener('mousemove', check);
  // The stage's own mouseup listener runs first and ends the drag, so
  // this sees the pointer as it is after the drop.
  window.addEventListener('mouseup', check);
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
