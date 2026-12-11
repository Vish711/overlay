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
import { createChatPanel, type ChatPanel } from './chat-panel.js';
import { createVoice } from './speech.js';
import { extraKindFor } from '../../shared/reactions.js';
import type { SavedHome } from '../../shared/home-spots.js';
import { drawPet, frameCount, PETS } from '../../shared/sprites.js';
import type { Animal } from '../../shared/sprites.js';
import { loadState, updateState, watchSave } from '../../shared/save.js';
import { serverPageUrl, socketUrl } from '../../shared/server-url.js';
import { rememberLine, spamNote } from '../../shared/chat.js';
import { passwordError, roomIdError } from '../../shared/limits.js';
import { accountFailureText, socketNotice } from '../../shared/security-notes.js';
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
const statusDot = mustEl('status-dot');
const statusText = mustEl('status');
const clearBtn = mustEl('clear-pets');
// True while your pet is out of the room: after Hide my pet, or after a right-click on
// it (here or on the desktop overlay), until it comes back.
let petHidden = false;

function setPetHidden(hidden: boolean): void {
  petHidden = hidden;
  clearBtn.textContent = hidden ? 'Show my pet' : 'Hide my pet';
}
const hideAllBtn = mustEl('hide-all');
const drawBtn = mustEl('draw-obstacles');
const homesBtn = mustEl('set-homes');
const fillBtn = mustEl('fill-screen');
const petList = mustEl('pet-list');
// The page's three steps. Only one shows at a time.
const viewAuth = mustEl('view-auth');
const viewJoin = mustEl('view-join');
const viewRoom = mustEl('view-room');
const chatLog = mustEl('chat-log');
const voiceBtn = mustEl('voice-toggle');
const tabLogin = mustEl('tab-login');
const tabSignup = mustEl('tab-signup');
const stageCanvas = mustEl('stage') as HTMLCanvasElement;

// Voice mode reads the room out loud. It is remembered on this computer, and
// it is separate from the saved room state because it is about this browser,
// not about the account.
const VOICE_KEY = 'overlay-voice';

const voice = createVoice(function (on) {
  voiceBtn.textContent = on ? 'Voice on' : 'Voice off';
  voiceBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  try {
    localStorage.setItem(VOICE_KEY, on ? 'on' : 'off');
  } catch (err) {
    // A browser with storage turned off still speaks for this visit.
  }
});

// Adds a line to the room's chat history, and speaks it in voice mode. The
// element is a live region, so a screen reader reads it without voice mode.
function addLogLine(text: string, kind: 'said' | 'mine' | 'event'): void {
  const empty = chatLog.querySelector('.empty');
  if (empty) empty.remove();
  const line = document.createElement('p');
  line.className = 'log-line' + (kind === 'mine' ? ' mine' : kind === 'event' ? ' event' : '');
  line.textContent = text;
  chatLog.appendChild(line);
  // Keep the newest line in view, and keep the list from growing without end.
  while (chatLog.children.length > 200) chatLog.removeChild(chatLog.children[0]);
  chatLog.scrollTop = chatLog.scrollHeight;
  voice.say(text);
}

function clearLog(): void {
  chatLog.textContent = '';
  const empty = document.createElement('span');
  empty.className = 'empty';
  empty.textContent = 'Nothing said yet.';
  chatLog.appendChild(empty);
}

const remembered = loadState();
let socket: WebSocket | null = null;
let joinedRoom: string | null = remembered && remembered.roomId ? remembered.roomId : null;
let myId = remembered && remembered.userId ? remembered.userId : ('user-' + Math.random().toString(36).slice(2, 8));
// The sign-in token from the server. Joining a room needs it.
let myToken = remembered && remembered.token ? remembered.token : '';
// True after this window asked to sign out, until a new sign-in replaces it.
// A late "signed-out" from the old try must not clear the new account.
let expectSignedOut = false;
let lanHint = '';
let chosen = pets[0];
// Who the next line goes to, when this window has no chat box of its own (the desktop
// app, whose chat box is on the overlay). Empty means everyone.
let sendToId = '';
// People in the room, to check where a line from the desktop overlay may go.
let roomPeople: Array<{ id: string; name: string }> = [];

// The chat box, in the bottom-left corner of the page. Lines show up as speech bubbles.
// The desktop app shows its chat box on the full-screen overlay instead, so this window
// has none there. The box stays in its corner, so your pet keeps walking while you type.
const chat: ChatPanel | null = window.overlayApp ? null : createChatPanel({
  storageKey: 'overlay-chat-room',
  onSend: function (text, to) { return sendText(text, to); }
});
if (chat) chat.onToChange(function () { markSendTo(); });

function getSendTo(): string {
  return chat ? chat.getTo() : sendToId;
}

function setSendTo(id: string): void {
  if (chat) chat.setTo(id);
  else sendToId = id;
}

if (remembered && remembered.name) nameInput.value = remembered.name;
if (remembered && remembered.roomId) roomInput.value = remembered.roomId;
if (remembered && remembered.shape) {
  for (let i = 0; i < pets.length; i++) {
    if (pets[i].shape === remembered.shape) chosen = pets[i];
  }
}
// The circle starts as the hippo they picked last time. Snoozy, if they never picked one.
if (chat) chat.setHippo(chosen.shape);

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
    const mine = item.dataset.shape === chosen.shape;
    item.classList.toggle('selected', mine);
    item.setAttribute('aria-pressed', mine ? 'true' : 'false');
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

function setConnected(on: boolean): void {
  statusDot.className = on ? 'dot connected' : 'dot disconnected';
  statusText.textContent = on ? 'Connected' : 'Disconnected';
}

function showNote(text: string): void {
  note.textContent = text || '';
  if (!text) return;
  if (chat) chat.showNote(text);
  // In the desktop app the chat box is on the overlay, so it shows the note there too.
  if (window.overlayApp) window.overlayApp.chatNote(text);
}

// The chat box can send only while this window is in a room.
function showChatReady(): void {
  if (chat) chat.setReady(inRoom(), myToken ? 'Join a room to chat.' : 'Sign in and join a room to chat.');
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
  // Sign-up checks the whole password. Log-in only checks the length, so an old
  // password still works. A problem is shown here and nothing is sent.
  // A signed-in person stays signed in.
  const lengthProblem = path === '/api/signup' ? passwordError(password, username) : passwordError(password);
  if (lengthProblem) {
    accountNote.textContent = lengthProblem;
    showNote(lengthProblem);
    return;
  }
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username, password: password })
    });
    let data: { token?: string; userId?: string; username?: string; error?: string } = {};
    try {
      data = await res.json();
    } catch (err) {
      data = {};
    }
    if (!res.ok || !data.token || !data.userId) {
      // The room window and the desktop overlay both say why it was refused.
      const text = accountFailureText(res.status, data.error);
      accountNote.textContent = text;
      showNote(text);
      return;
    }
    keepAccount(data.token, data.userId, data.username || username);
    accountPass.value = '';
    accountNote.textContent = '';
  } catch (err) {
    accountNote.textContent = 'Could not reach the server.';
    showNote('Could not reach the server.');
  }
}

// Remember the account in this browser, and show who is signed in.
function keepAccount(token: string, userId: string, username: string): void {
  expectSignedOut = false;
  myToken = token;
  myId = userId;
  updateState({ token: token, userId: userId, username: username });
  showAccount();
  sendAccountBind();
}

// Sign in, then pick a room, then the room. The step follows the sign-in token
// and the joined room, so a refresh lands back where you were.
// Which step was on screen last, so focus only moves when the step changes.
let shownStep = '';

function showView(): void {
  const signedIn = !!myToken;
  const roomOpen = signedIn && !!joinedRoom;
  viewAuth.hidden = signedIn;
  viewJoin.hidden = !signedIn || roomOpen;
  viewRoom.hidden = !roomOpen;

  // The step that just went away may have held the focus, which would leave a
  // screen reader on nothing. Put it on the new step's heading instead.
  const step = roomOpen ? 'room' : (signedIn ? 'join' : 'auth');
  if (shownStep && shownStep !== step) {
    const heading = document.getElementById(step + '-heading');
    if (heading) heading.focus();
  }
  shownStep = step;
}

function showAccount(): void {
  showView();
  const signedIn = !!myToken;
  accountSignedOut.hidden = signedIn;
  accountSignedIn.hidden = !signedIn;
  const state = loadState();
  accountWho.textContent = state && state.username ? state.username : '';
}

// Forget the account on this page. The pets go away, and the note says you signed out.
function finishSignOut(): void {
  myToken = '';
  myId = 'user-' + Math.random().toString(36).slice(2, 8);
  joinedRoom = null;
  stage.session.roomId = null;
  stage.session.pets = [];
  stage.setRound(null);
  stage.setObstacles([]);
  stage.setHomes([]);
  updateState({ token: '', username: '', userId: '', roomId: '' });
  describeRoom();
  renderFriends([]);
  showAccount();
  showChatReady();
  // Back to the Log in tab: that is what the next person wants first.
  pickAuthTab(true);
  showNote(socketNotice('signed-out', ''));
}

// The card has two tabs. Only the chosen tab's button shows.
function pickAuthTab(login: boolean): void {
  tabLogin.classList.toggle('selected', login);
  tabSignup.classList.toggle('selected', !login);
  tabLogin.setAttribute('aria-selected', login ? 'true' : 'false');
  tabSignup.setAttribute('aria-selected', login ? 'false' : 'true');
  logInBtn.hidden = !login;
  signUpBtn.hidden = login;
  accountPass.autocomplete = login ? 'current-password' : 'new-password';
  accountNote.textContent = '';
}

tabLogin.addEventListener('click', function () { pickAuthTab(true); });
tabSignup.addEventListener('click', function () { pickAuthTab(false); });
pickAuthTab(true);

// Enter sends the form, so neither step needs the mouse.
function onEnter(field: HTMLInputElement, run: () => void): void {
  field.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') run();
  });
}
onEnter(accountName, function () { accountPass.focus(); });
onEnter(accountPass, function () { (logInBtn.hidden ? signUpBtn : logInBtn).click(); });
onEnter(nameInput, function () { joinBtn.click(); });
onEnter(roomInput, function () { joinBtn.click(); });

voiceBtn.addEventListener('click', function () {
  if (!voice.supported()) {
    showNote('This browser cannot read the room out loud.');
    return;
  }
  const next = !voice.isOn();
  voice.setOn(next);
  showNote(next ? 'Voice mode is on.' : 'Voice mode is off.');
  // Said from the button press, which is also what lets a browser start speaking.
  if (next) voice.say('Voice mode is on.');
});

if (!voice.supported()) {
  (voiceBtn as HTMLButtonElement).disabled = true;
  voiceBtn.textContent = 'Voice not available';
} else {
  let savedVoice = '';
  try {
    savedVoice = localStorage.getItem(VOICE_KEY) || '';
  } catch (err) {
    savedVoice = '';
  }
  if (savedVoice === 'on') voice.setOn(true);
}

// In voice mode, tabbing into a box says what it is for and what is in it.
document.addEventListener('focusin', function (event) {
  if (!voice.isOn()) return;
  const field = event.target;
  if (!(field instanceof HTMLInputElement)) return;
  const label = field.id ? document.querySelector('label[for="' + field.id + '"]') : null;
  const says = (label && label.textContent) || field.placeholder || 'Text box';
  // A password is never read back out loud.
  const value = field.type === 'password'
    ? (field.value ? 'filled in' : 'empty')
    : (field.value || 'empty');
  voice.say(says + '. ' + value);
});

logInBtn.addEventListener('click', function () { sendAccount('/api/login'); });
signUpBtn.addEventListener('click', function () { sendAccount('/api/signup'); });
signOutBtn.addEventListener('click', function () {
  // Leave the room first. Then throw this sign-in token away on the server,
  // while this page still has it. An empty token only unties this window.
  // If the server cannot be reached, stay signed in so the token is not lost.
  if (myToken && !sendJson({ type: 'logout', token: myToken })) return;
  expectSignedOut = true;
  if (inRoom()) leaveBtn.click();
  sendJson({ type: 'account', token: '' });
  finishSignOut();
});
showAccount();

function showPet(text: string, to?: string): boolean {
  if (!requireRoom()) return false;
  const payload: RoomMessage = {
    type: 'pet',
    text: text || '',
    name: chosen.name,
    shape: chosen.shape,
    color: chosen.color
  };
  if (text && to) payload.to = to;
  return sendJson(payload);
}

function choosePet(pet: Animal): void {
  chosen = pet;
  // This page's circle follows the pick. The desktop circle hears the save, below.
  if (chat) chat.setHippo(pet.shape);
  if (petHidden) setPetHidden(false);
  markSelected();
  updateState({
    userId: myId,
    name: nameInput.value.trim(),
    roomId: joinedRoom || '',
    shape: pet.shape
  });
  if (inRoom()) showPet('');
}

// The last two lines this page sent. The server checks too, so skipping the page
// does not get the line into the room.
const said: string[] = [];

// Sends one line from the chat box, here or on the desktop overlay. A line can go
// only to someone who is in the room now; anything else goes to everyone.
function sendText(text: string, to: string): boolean {
  if (!text) {
    showNote('Type a line for your pet to say.');
    return false;
  }
  // The same line, a mashed line, or two links. Shown here, and nothing is sent.
  // This window stays in the room.
  const spam = spamNote(text, said);
  if (spam) {
    showNote(spam);
    return false;
  }
  const target = to && to !== myId && roomPeople.some(function (user) { return user.id === to; }) ? to : '';
  if (showPet(text, target)) {
    rememberLine(said, text);
    showNote(chosen.name + ' is saying it. ' + sendToNote(target));
    return true;
  }
  return false;
}

function nameOf(id: string): string {
  for (let i = 0; i < roomPeople.length; i++) {
    if (roomPeople[i].id === id) return roomPeople[i].name || id;
  }
  return 'them';
}

function sendToNote(to: string): string {
  if (!to) return 'Sending to everyone.';
  return 'Sending to ' + nameOf(to) + '.';
}

function markSendTo(): void {
  const to = getSendTo();
  const chips = friendsDiv.querySelectorAll('button');
  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i];
    const picked = !!to && chip.dataset.id === to;
    chip.classList.toggle('selected', picked);
    chip.setAttribute('aria-pressed', picked ? 'true' : 'false');
  }
}

function renderFriends(users: Array<{ id: string; name: string }> | undefined): void {
  const list = users || [];
  roomPeople = list.slice();
  if (chat) chat.setPeople(list, myId);
  else if (sendToId && !list.some(function (user) { return user.id === sendToId; })) sendToId = '';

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
        setSendTo(getSendTo() === user.id ? '' : user.id);
        markSendTo();
        showNote(sendToNote(getSendTo()));
      });
    }
    friendsDiv.appendChild(chip);
  }
  markSendTo();
}

function describeRoom(): void {
  showView();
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
    showChatReady();
    sendAccountBind();
    if (joinedRoom) sendJoin(joinedRoom);
  });
  socket.addEventListener('close', function () {
    setConnected(false);
    showChatReady();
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

// How one line reads in the history: who said it, and whether it was private.
function logLineFor(msg: RoomMessage): string {
  const who = msg.userId === myId ? 'You' : (msg.userName || 'Someone');
  let privately = '';
  if (msg.to) privately = msg.to === myId ? ' (to you)' : ' (to ' + (msg.toName || 'someone') + ')';
  return who + privately + ': ' + (msg.text || '');
}

function onMessage(msg: RoomMessage): void {
  if (msg.type === 'joined') {
    const wasRoom = joinedRoom;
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
    said.length = 0;
    showNote('');
    showChatReady();
    // A reconnect to the same room keeps the history. A different room starts over.
    if (joinedRoom !== wasRoom) {
      clearLog();
      addLogLine('You joined room ' + joinedRoom + '.', 'event');
    }
    showPet('');
  }

  // Every line said in the room, including your own. The server sends this
  // alongside the pet, and only to the people a private line was meant for.
  if (msg.type === 'send' && msg.text) {
    addLogLine(logLineFor(msg), msg.userId === myId ? 'mine' : 'said');
  }
  if (msg.type === 'pet' || msg.type === 'snapshot' || msg.type === 'remove') {
    stage.apply(msg);
  }
  // The server says when your pet leaves or comes back, whichever window did it, so the
  // button always matches what is on the screen.
  if (msg.type === 'remove' && (msg.id === myId || (msg.all && msg.userId === myId))) {
    setPetHidden(true);
  }
  if (msg.type === 'pet' && msg.userId === myId && petHidden) {
    setPetHidden(false);
  }
  // Your line went out: Snoozy's z's or Huggy's hearts float up beside the chat box.
  if (msg.type === 'pet' && msg.userId === myId && msg.text && chat) {
    chat.celebrate(extraKindFor(msg.shape || ''));
  }
  if (msg.type === 'presence') {
    renderFriends(msg.users);
  }
  if (msg.type === 'user_joined' && msg.user && msg.user.id !== myId) {
    showNote(msg.user.name + ' joined.');
    addLogLine(msg.user.name + ' joined the room.', 'event');
  }
  if (msg.type === 'user_left' && msg.user) {
    showNote(msg.user.name + ' left.');
    addLogLine(msg.user.name + ' left the room.', 'event');
  }
  if (msg.type === 'error') showNote(socketNotice('error', msg.text));
  // The server deleted this token. Clear the page when it still holds that token.
  // A newer sign-in on this page has a different token, so it stays signed in.
  if (msg.type === 'signed-out') {
    if (msg.token && myToken && msg.token !== myToken) {
      expectSignedOut = false;
      return;
    }
    if (expectSignedOut || !myToken || (msg.token && msg.token === myToken)) finishSignOut();
    expectSignedOut = false;
  }
  // The server's list of this account's boxes, sent on join and after every change.
  if (msg.type === 'boxes') stage.setObstacles(msg.boxes || []);
  // The server's saved homes for this account, sent on sign-in and after every change.
  if (msg.type === 'homes') stage.setHomes(msg.homes || []);
  // The server's pet routes for this round, sent to each window in the room.
  if (msg.type === 'round' && msg.round) stage.setRound(msg.round);
}

joinBtn.addEventListener('click', function () {
  const typed = roomInput.value.trim();
  // A word, or an id we were not given, is shown here. This window stays in its room.
  const idProblem = roomIdError(typed);
  if (idProblem) {
    showNote(idProblem);
    return;
  }
  sendJoin(typed);
});

leaveBtn.addEventListener('click', function () {
  if (!inRoom()) return;
  sendJson({ type: 'leave' });
  said.length = 0;
  joinedRoom = null;
  stage.session.roomId = null;
  stage.session.pets = [];
  stage.setRound(null);
  updateState({ roomId: '' });
  describeRoom();
  renderFriends([]);
  showChatReady();
  clearLog();
  showNote('You left the room. Your pet is hidden.');
});

clearBtn.addEventListener('click', function () {
  if (!requireRoom()) return;
  if (petHidden) {
    // Bring the pet back with the animal you already picked.
    setPetHidden(false);
    showPet('');
    showNote('Your pet is back.');
    return;
  }
  sendJson({ type: 'remove', all: true });
  setPetHidden(true);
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
  btn.textContent = 'Hide desktop pets and chat';
  btn.addEventListener('click', function () {
    control.toggleOverlay().then(function (visible) {
      btn.textContent = visible ? 'Hide desktop pets and chat' : 'Show desktop pets and chat';
    });
  });
  link.replaceWith(btn);
  // Lines typed in the overlay's chat box. The overlay can't send to the room itself,
  // so it hands them to this window, which is signed in, and sends them from here.
  control.onChatSend(function (text, to) {
    sendText(String(text), String(to));
  });
}

connect();
