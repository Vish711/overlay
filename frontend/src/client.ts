// The room page.
//
// Each person has one pet. The pet is drawn on a clear layer that covers
// the window, so it can sit anywhere on the screen. Picking an animal
// sends { type: 'pet' } with no line. The box under your pet sends the
// same message with text. The server keeps one pet per person and sends
// it to the room. Ready on the bubble means that pet has a new line.
//
// The browser remembers your name, room, animal, and the spot you dropped
// the pet. Refreshing the page puts you back in that room. The /overlay
// page reads the same save, so the pet starts in the same place there.

import { attach } from './stage.js';
import type { BoxChange } from './stage.js';
import type { SavedHome } from '../../shared/home-spots.js';
import { drawPet, frameCount, PETS } from '../../shared/sprites.js';
import type { Animal } from '../../shared/sprites.js';
import { loadState, updateState, watchSave } from '../../shared/save.js';
import { serverPageUrl, socketUrl } from '../../shared/server-url.js';
import type { Pet, RoomMessage } from '../../shared/types.js';

const pets = PETS;
const roomInput = mustInput('room');
const nameInput = mustInput('name');
const serverInput = mustInput('server');
const joinBtn = mustEl('join');
const accountName = mustInput('account-name');
const accountPass = mustInput('account-pass');
const logInBtn = mustEl('log-in');
const signUpBtn = mustEl('sign-up');
const signOutBtn = mustEl('sign-out');
const accountSignedOut = mustEl('account-signed-out');
const accountSignedIn = mustEl('account-signed-in');
const accountWho = mustEl('account-who');
const accountNote = mustEl('account-note');
const leaveBtn = mustEl('leave');
const useServerBtn = mustEl('use-server');
const roomInfo = mustEl('room-info');
const note = mustEl('note');
const friendsDiv = mustEl('friends');
const chatLog = mustEl('chat-log');
const statusDot = mustEl('status-dot');
const statusText = mustEl('status');
const clearBtn = mustEl('clear-pets');
// True after Hide my pet, until the pet comes back.
let petHidden = false;
const hideAllBtn = mustEl('hide-all');
const drawBtn = mustEl('draw-obstacles');
const homesBtn = mustEl('set-homes');
const fillBtn = mustEl('fill-screen');
const petList = mustEl('pet-list');
const composer = mustEl('composer') as HTMLFormElement;
const lineInput = mustInput('pet-line');
const toSelect = mustEl('pet-to') as HTMLSelectElement;
const stageCanvas = mustEl('stage') as HTMLCanvasElement;

const remembered = loadState();
let socket: WebSocket | null = null;
let joinedRoom: string | null = remembered && remembered.roomId ? remembered.roomId : null;
let myId = remembered && remembered.userId ? remembered.userId : ('user-' + Math.random().toString(36).slice(2, 8));
// The sign-in token from the server. Joining a room needs it.
let myToken = remembered && remembered.token ? remembered.token : '';
let lanHint = '';
let chosen = pets[0];
let lineFocused = false;

if (remembered && remembered.name) nameInput.value = remembered.name;
if (remembered && remembered.roomId) roomInput.value = remembered.roomId;
if (remembered && remembered.shape) {
  for (let i = 0; i < pets.length; i++) {
    if (pets[i].shape === remembered.shape) chosen = pets[i];
  }
}

const stage = attach(stageCanvas, {
  note: mustEl('stage-note'),
  onBoxChange: sendBoxChange,
  onHomeChange: sendHomeChange,
  homeFor: function (msg) {
    if (msg.userId !== myId) return null;
    return loadHome();
  },
  onHidden: function (hiddenNow) {
    hideAllBtn.textContent = hiddenNow ? 'Show pets' : 'Hide all pets';
  },
  hold: function (pet) {
    // Typing holds your pet still, unless a line just told it to move or dance.
    if (pet.state === 'run' || pet.state === 'come' || pet.state === 'dance') {
      if (pet.stateUntil > Date.now()) return false;
    }
    return lineFocused && pet.userId === myId;
  },
  onFrame: function (list) {
    placeComposer(findMine(list));
  },
  onCycle: function (pet) {
    if (pet.userId !== myId) return;
    const index = indexOfShape(pet.shape);
    choosePet(pets[(index + 1) % pets.length]);
  },
  onHome: function (pet) {
    if (pet.userId !== myId) return;
    saveHome(pet.x, pet.y);
  },
  onRemove: function (pet) {
    if (pet.userId !== myId) return;
    sendJson({ type: 'remove', id: pet.id });
  }
});

serverInput.value = location.host;

for (let i = 0; i < pets.length; i++) {
  const pet = pets[i];
  const wrapper = document.createElement('button');
  wrapper.type = 'button';
  wrapper.className = 'pet-item';
  wrapper.dataset.shape = pet.shape;

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'pet-canvas-wrap';
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  canvasWrap.appendChild(canvas);

  const name = document.createElement('div');
  name.className = 'pet-name';
  name.textContent = pet.name;

  wrapper.appendChild(canvasWrap);
  wrapper.appendChild(name);
  petList.appendChild(wrapper);

  wrapper.addEventListener('click', function () {
    choosePet(pet);
  });
}
markSelected();

// The logo next to the heading is Huggy, drawn from the same pixel art as the pets.
const logo = document.getElementById('logo-canvas');
if (logo instanceof HTMLCanvasElement) {
  const logoCtx = logo.getContext('2d');
  const huggy = pets.find(function (pet) { return pet.shape === 'heart'; }) || pets[0];
  if (logoCtx) drawPet(logoCtx, huggy.shape, 0, huggy.color, 0, 0, 1);
}

function tick(now: number): void {
  const items = petList.children;
  for (let i = 0; i < pets.length; i++) {
    const item = items[i];
    if (!(item instanceof HTMLElement)) continue;
    const canvas = item.querySelector('canvas');
    if (!(canvas instanceof HTMLCanvasElement)) continue;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    const frame = Math.floor(now / 280) % frameCount(pets[i].shape);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPet(ctx, pets[i].shape, frame, pets[i].color, 0, 0, 1);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function mustEl(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing page element: ' + id);
  return el;
}

function mustInput(id: string): HTMLInputElement {
  const el = mustEl(id);
  if (!(el instanceof HTMLInputElement)) throw new Error('Expected an input: ' + id);
  return el;
}

function indexOfShape(shape: string): number {
  for (let i = 0; i < pets.length; i++) {
    if (pets[i].shape === shape) return i;
  }
  return 0;
}

function findMine(list: Pet[]): Pet | null {
  for (let i = 0; i < list.length; i++) {
    if (list[i].userId === myId) return list[i];
  }
  return null;
}

function markSelected(): void {
  const items = petList.children;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!(item instanceof HTMLElement)) continue;
    item.classList.toggle('selected', item.dataset.shape === chosen.shape);
  }
}

function loadHome(): { x: number; y: number } | null {
  const state = loadState();
  if (!state || !state.home) return null;
  return state.home;
}

function saveHome(x: number, y: number): void {
  updateState({
    userId: myId,
    name: nameInput.value.trim(),
    roomId: joinedRoom || '',
    shape: chosen.shape,
    home: { x: x, y: y }
  });
}

function placeComposer(pet: Pet | null): void {
  if (!pet) {
    composer.hidden = true;
    return;
  }
  const canvas = stageCanvas;
  const drawX = pet.drawX != null ? pet.drawX : pet.x;
  const drawY = pet.drawY != null ? pet.drawY : pet.y;
  const left = Math.max(8, Math.min(canvas.width - 360, drawX + pet.width / 2 - 170));
  const top = Math.max(8, Math.min(canvas.height - 52, drawY + pet.height - 18));
  composer.hidden = false;
  composer.style.left = left + 'px';
  composer.style.top = top + 'px';
}

function setConnected(on: boolean): void {
  statusDot.className = on ? 'dot connected' : 'dot disconnected';
  statusText.textContent = on ? 'Connected' : 'Disconnected';
}

function showNote(text: string): void {
  note.textContent = text || '';
}

function inRoom(): boolean {
  return !!(joinedRoom && socket && socket.readyState === WebSocket.OPEN);
}

function requireRoom(): boolean {
  if (inRoom()) {
    showNote('');
    return true;
  }
  showNote('Join a room first.');
  return false;
}

function sendJson(payload: RoomMessage): boolean {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    showNote('Not connected to the server.');
    return false;
  }
  socket.send(JSON.stringify(payload));
  return true;
}

// Box changes go to the server, which saves them to this account.
// Saves one home's new spot on the server. The server sends the list back.
function sendHomeChange(home: SavedHome): void {
  if (!myToken) {
    showNote('Sign in to save your homes.');
    return;
  }
  sendJson({ type: 'home-set', home: home });
}

function sendBoxChange(change: BoxChange): void {
  if (!myToken) {
    showNote('Sign in to save your boxes.');
    return;
  }
  if (change.type === 'add') {
    sendJson({ type: 'box-add', box: boxShape(change.box) });
  } else if (change.type === 'update') {
    sendJson({ type: 'box-update', id: change.box.id, box: boxShape(change.box) });
  } else {
    sendJson({ type: 'box-remove', id: change.id });
  }
}

// Only the numbers go to the server, not the id.
function boxShape(box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return { x: box.x, y: box.y, w: box.w, h: box.h };
}

function sendJoin(roomId: string): void {
  if (!myToken) {
    showNote('Sign in first.');
    return;
  }
  sendJson({
    type: 'join',
    roomId: roomId || '',
    name: nameInput.value,
    id: myId,
    token: myToken,
    role: 'client'
  });
}

// Tell the server which person this window is, so it sends that person's boxes.
// This works even when the window is not in a room.
function sendAccountBind(): void {
  if (myToken) {
    sendJson({
      type: 'account',
      token: myToken,
      screen: { width: window.innerWidth, height: window.innerHeight }
    });
  }
}

// Sign-up or log-in. The server answers with a token, which this browser keeps.
async function sendAccount(path: string): Promise<void> {
  const username = accountName.value.trim();
  const password = accountPass.value;
  if (!username || !password) {
    accountNote.textContent = 'Type a username and password.';
    return;
  }
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username, password: password })
    });
    const data = (await res.json()) as { token?: string; userId?: string; username?: string; error?: string };
    if (!res.ok || !data.token || !data.userId) {
      accountNote.textContent = data.error || 'Something went wrong.';
      return;
    }
    keepAccount(data.token, data.userId, data.username || username);
    accountPass.value = '';
    accountNote.textContent = '';
  } catch (err) {
    accountNote.textContent = 'Could not reach the server.';
  }
}

// Remember the account in this browser, and show who is signed in.
function keepAccount(token: string, userId: string, username: string): void {
  myToken = token;
  myId = userId;
  updateState({ token: token, userId: userId, username: username });
  showAccount();
  sendAccountBind();
}

function showAccount(): void {
  const signedIn = !!myToken;
  accountSignedOut.hidden = signedIn;
  accountSignedIn.hidden = !signedIn;
  const state = loadState();
  accountWho.textContent = state && state.username ? state.username : '';
}

logInBtn.addEventListener('click', function () { sendAccount('/api/login'); });
signUpBtn.addEventListener('click', function () { sendAccount('/api/signup'); });
signOutBtn.addEventListener('click', function () {
  // Leave the room first. Then throw this sign-in token away on the server,
  // while this page still has it. An empty token only unties this window.
  if (inRoom()) leaveBtn.click();
  if (myToken) sendJson({ type: 'logout', token: myToken });
  sendJson({ type: 'account', token: '' });
  myToken = '';
  myId = 'user-' + Math.random().toString(36).slice(2, 8);
  stage.setObstacles([]);
  updateState({ token: '', username: '', userId: '' });
  showAccount();
});
showAccount();

function showPet(text: string): boolean {
  if (!requireRoom()) return false;
  const payload: RoomMessage = {
    type: 'pet',
    text: text || '',
    name: chosen.name,
    shape: chosen.shape,
    color: chosen.color
  };
  if (text && toSelect.value) payload.to = toSelect.value;
  return sendJson(payload);
}

function choosePet(pet: Animal): void {
  chosen = pet;
  if (petHidden) {
    petHidden = false;
    clearBtn.textContent = 'Hide my pet';
  }
  markSelected();
  updateState({
    userId: myId,
    name: nameInput.value.trim(),
    roomId: joinedRoom || '',
    shape: pet.shape
  });
  if (inRoom()) showPet('');
}

function sendLine(): void {
  const text = lineInput.value.trim();
  if (!text) {
    showNote('Type a line for your pet to say.');
    return;
  }
  if (showPet(text)) {
    lineInput.value = '';
    showNote(chosen.name + ' is saying it. ' + sendToNote());
  }
}

function addChat(msg: RoomMessage): void {
  const row = document.createElement('div');
  row.className = 'chat-line';
  const who = document.createElement('span');
  who.className = 'who';
  let title = msg.userName || 'player';
  if (msg.pet) title = title + ' · ' + msg.pet.name;
  if (msg.toName) title = title + ' to ' + msg.toName;
  else if (msg.pet) title = title + ' · Ready';
  if (msg.action && msg.action !== 'say') title = title + ' · ' + msg.action;
  who.textContent = title;
  const body = document.createElement('span');
  body.textContent = msg.text || '';
  row.appendChild(who);
  row.appendChild(body);
  chatLog.appendChild(row);
  while (chatLog.children.length > 80) {
    const first = chatLog.firstChild;
    if (first) chatLog.removeChild(first);
  }
  chatLog.scrollTop = chatLog.scrollHeight;
}

function sendToNote(): string {
  if (!toSelect.value) return 'Sending to everyone.';
  const option = toSelect.options[toSelect.selectedIndex];
  const name = option ? option.text : 'them';
  return 'Sending to ' + name + '.';
}

function markSendTo(): void {
  const chips = friendsDiv.querySelectorAll('button');
  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i];
    chip.classList.toggle('selected', !!toSelect.value && chip.dataset.id === toSelect.value);
  }
}

function renderFriends(users: Array<{ id: string; name: string }> | undefined): void {
  const list = users || [];
  const current = toSelect.value;
  toSelect.textContent = '';
  const everyone = document.createElement('option');
  everyone.value = '';
  everyone.textContent = 'Everyone';
  toSelect.appendChild(everyone);
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === myId) continue;
    const option = document.createElement('option');
    option.value = list[i].id;
    option.textContent = list[i].name || list[i].id;
    toSelect.appendChild(option);
  }
  let stillThere = false;
  for (let i = 0; i < toSelect.options.length; i++) {
    if (toSelect.options[i].value === current) stillThere = true;
  }
  toSelect.value = stillThere ? current : '';

  friendsDiv.textContent = '';
  if (list.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'empty';
    empty.textContent = 'Nobody in the room yet.';
    friendsDiv.appendChild(empty);
    return;
  }
  for (let i = 0; i < list.length; i++) {
    const user = list[i];
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'friend';
    chip.dataset.id = user.id;
    const label = user.name || user.id || 'player';
    chip.textContent = user.id === myId ? label + ' (you)' : label;
    if (user.id !== myId) {
      chip.addEventListener('click', function () {
        if (toSelect.value === user.id) toSelect.value = '';
        else toSelect.value = user.id;
        markSendTo();
        showNote(sendToNote());
      });
    }
    friendsDiv.appendChild(chip);
  }
  markSendTo();
}

function describeRoom(): void {
  if (!joinedRoom) {
    roomInfo.textContent = '';
    return;
  }
  roomInfo.textContent = '';
  roomInfo.appendChild(document.createTextNode('In room '));
  const code = document.createElement('strong');
  code.textContent = joinedRoom;
  roomInfo.appendChild(code);
  roomInfo.appendChild(document.createTextNode('. Share that id. '));
  if (lanHint) {
    roomInfo.appendChild(document.createTextNode('From another computer, open http://' + lanHint + ' and join the same room.'));
  } else {
    roomInfo.appendChild(document.createTextNode('Anyone who opens this page and joins the same room will see your pet.'));
  }
}

function connect(): void {
  socket = new WebSocket(socketUrl(location));
  socket.addEventListener('open', function () {
    setConnected(true);
    showNote('');
    sendAccountBind();
    if (joinedRoom) sendJoin(joinedRoom);
  });
  socket.addEventListener('close', function () {
    setConnected(false);
    setTimeout(connect, 1000);
  });
  socket.addEventListener('message', function (event) {
    let msg: RoomMessage;
    try {
      msg = JSON.parse(String(event.data)) as RoomMessage;
    } catch (err) {
      return;
    }
    onMessage(msg);
  });
}

function onMessage(msg: RoomMessage): void {
  if (msg.type === 'joined') {
    joinedRoom = msg.roomId || joinedRoom;
    myId = msg.userId || myId;
    stage.session.roomId = msg.roomId || null;
    if (msg.roomId) roomInput.value = msg.roomId;
    updateState({
      userId: myId,
      name: nameInput.value.trim() || 'player',
      roomId: joinedRoom || '',
      shape: chosen.shape
    });
    describeRoom();
    showNote('');
    showPet('');
  }
  if (msg.type === 'pet' || msg.type === 'snapshot' || msg.type === 'remove') {
    stage.apply(msg);
  }
  if (msg.type === 'presence') {
    renderFriends(msg.users);
  }
  if (msg.type === 'send') {
    addChat(msg);
  }
  if (msg.type === 'user_joined' && msg.user && msg.user.id !== myId) {
    showNote(msg.user.name + ' joined.');
  }
  if (msg.type === 'user_left' && msg.user) {
    showNote(msg.user.name + ' left.');
  }
  if (msg.type === 'error') showNote(msg.text || 'Something went wrong.');
  // The server's list of this account's boxes, sent on join and after every change.
  if (msg.type === 'boxes') stage.setObstacles(msg.boxes || []);
  // The server's saved homes for this account, sent on sign-in and after every change.
  if (msg.type === 'homes') stage.setHomes(msg.homes || []);
  // The server's pet routes for this round, sent to each window in the room.
  if (msg.type === 'round' && msg.round) stage.setRound(msg.round);
}

joinBtn.addEventListener('click', function () {
  const typed = roomInput.value.trim();
  if (typed && !/^[a-zA-Z0-9-]{1,32}$/.test(typed)) {
    showNote('Room ids use letters, numbers, and dashes.');
    return;
  }
  sendJoin(typed);
});

leaveBtn.addEventListener('click', function () {
  if (!inRoom()) return;
  sendJson({ type: 'leave' });
  joinedRoom = null;
  stage.session.roomId = null;
  stage.session.pets = [];
  stage.setRound(null);
  composer.hidden = true;
  updateState({ roomId: '' });
  describeRoom();
  renderFriends([]);
  showNote('You left the room. Your pet is hidden.');
});

composer.addEventListener('submit', function (event) {
  event.preventDefault();
  sendLine();
});
toSelect.addEventListener('change', function () {
  markSendTo();
  showNote(sendToNote());
});
lineInput.addEventListener('focus', function () { lineFocused = true; });
lineInput.addEventListener('blur', function () { lineFocused = false; });

clearBtn.addEventListener('click', function () {
  if (!requireRoom()) return;
  if (petHidden) {
    // Bring the pet back with the animal you already picked.
    petHidden = false;
    clearBtn.textContent = 'Hide my pet';
    showPet('');
    showNote('Your pet is back.');
    return;
  }
  sendJson({ type: 'remove', all: true });
  petHidden = true;
  clearBtn.textContent = 'Show my pet';
  showNote('Your pet is hidden.');
});

// Hide every pet on this screen only. Nothing is sent to the room, so
// friends still see their pets. Press again (or H) to bring them back.
hideAllBtn.addEventListener('click', function () {
  stage.setHidden(!stage.isHidden());
});

// Set homes mode: turn it on to drag the six home circles, and off when you are done.
homesBtn.addEventListener('click', function () {
  if (window.overlayApp) { pickDesktopEdit('homes'); return; }
  const turnOn = !stage.isHomesMode();
  stage.setHomesMode(turnOn);
  homesBtn.textContent = turnOn ? 'Done setting homes' : 'Set homes';
  drawBtn.textContent = 'Draw obstacles';
});

// Drawing mode: turn it on to draw obstacles, and off when you are done.
drawBtn.addEventListener('click', function () {
  if (window.overlayApp) { pickDesktopEdit('draw'); return; }
  const turnOn = !stage.isDrawMode();
  stage.setDrawMode(turnOn);
  drawBtn.textContent = turnOn ? 'Done drawing' : 'Draw obstacles';
  homesBtn.textContent = 'Set homes';
});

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

useServerBtn.addEventListener('click', function () {
  const typed = serverInput.value.trim();
  let host = typed.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (!host) return;
  serverInput.value = host;
  if (host !== location.host) window.location.href = serverPageUrl(typed, location.protocol);
  else showNote('This page is already using that server.');
});

fetch('/info').then(function (res) { return res.json(); }).then(function (info: { addresses?: string[]; port?: number }) {
  if (info.addresses && info.addresses.length > 0) {
    lanHint = info.addresses[0] + ':' + info.port;
    describeRoom();
  }
}).catch(function () {});

watchSave(function (state) {
  if (!state.home || state.userId !== myId) return;
  const mine = findMine(stage.session.pets);
  if (!mine) return;
  mine.x = state.home.x;
  mine.y = state.home.y;
  mine.homeX = state.home.x;
  mine.homeY = state.home.y;
});

updateState({
  userId: myId,
  name: nameInput.value.trim(),
  roomId: joinedRoom || '',
  shape: chosen.shape
});

// In the desktop app the overlay is already its own window, so the
// "open the overlay" link becomes a button that hides or shows it. Drawing
// and homes happen on the full-screen overlay, not in this small window, so
// this window hides its own pet preview and asks the overlay to take the mouse.
const desktop = window.overlayApp;
let desktopMode: 'draw' | 'homes' | 'off' = 'off';

function pickDesktopEdit(mode: 'draw' | 'homes'): void {
  const control = window.overlayApp;
  if (!control) return;
  const next = desktopMode === mode ? 'off' : mode;
  if (next !== 'off' && !myToken) {
    showNote('Sign in to save your boxes and homes.');
    return;
  }
  control.setEditMode(next);
}

if (desktop) {
  document.documentElement.classList.add('desktop');
  const control = desktop;
  // The main process sends the mode to both windows, so both buttons stay in step.
  control.onEditMode(function (mode) {
    desktopMode = mode;
    drawBtn.textContent = mode === 'draw' ? 'Done drawing' : 'Draw obstacles';
    homesBtn.textContent = mode === 'homes' ? 'Done setting homes' : 'Set homes';
  });
  const link = mustEl('fullpage-link');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fullpage';
  btn.textContent = 'Hide desktop pets';
  btn.addEventListener('click', function () {
    control.toggleOverlay().then(function (visible) {
      btn.textContent = visible ? 'Hide desktop pets' : 'Show desktop pets';
    });
  });
  link.replaceWith(btn);
}

connect();
