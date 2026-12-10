// Room server.
//
// One HTTP server hands out the pages. The same port also accepts
// WebSocket connections. A connection is either a person (role "client")
// or the full-page pet window (role "overlay", at /overlay).
//
// People in the same room share one list of members and one list of pets.
// A pet message is stamped with the sender's id and sent to every member
// of that room, including the overlay. The overlay is a member, but it is
// left out of the "who is online" list.
//
// Which full-page window watches which room: a signed-in overlay follows
// the newest room window of the same account. An overlay that has not signed
// in falls back to pairing by IP address (two tabs on one computer share one
// address, and localhost counts as one address), but only when pairByIp is on.
// It is off on a hosted server (Fly.io), where many people share one address
// behind the proxy or a campus network.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { actionFromText } from '../../../shared/actions.js';
import { allowLine, cleanChatText, rememberLine, spamNote } from '../../../shared/chat.js';
import { addOneTry, MAX_ROOMS, roomIdError, roomKey, tooManyRooms, waitMessage } from '../../../shared/limits.js';
import { makeRoomId } from '../../../shared/room-id.js';
import { pageHeaders } from '../../../shared/page-headers.js';
import type { PetNote, RoomMessage } from '../../../shared/types.js';
import { openFirestoreStore } from '../backend/firestore-store.js';
import type { Store } from '../backend/store.js';
import { createAccount, checkLogin, createSession, accountForToken } from '../backend/accounts.js';
import { checkBox, listBoxes, addBox, updateBox, removeBox, clearBoxes } from '../backend/boxes.js';
import { checkHome, listHomes, setHome, HOME_SLOTS } from '../backend/homes.js';
import type { RoundPet } from '../backend/planner/rounds.js';
import { afterRound, stopPartway } from '../backend/round-state.js';
import type { Plan } from '../backend/planner/types.js';
import { checkScreen, homeSlots, homesShortMessage, planRound, routesOf, RETRY_MS, syncPets, TICK_MS, type Screen } from '../backend/world.js';

export const DEFAULT_PORT = 55556;

// The largest WebSocket message a window may send, in bytes. Real ones are under 1 KB.
const MAX_MESSAGE_BYTES = 16 * 1024;

// Five wrong passwords pause that username. The count lives in memory, so a restart clears it.
const LOGIN_FAILS = 5;
const LOGIN_PAUSE_MS = 60 * 1000;
const loginFails = new Map<string, { count: number; until: number }>();

// Five new accounts from one address pause the next sign-up, same as a bad login.
// The count lives in memory, so a restart clears it.
const signups = new Map<string, { count: number; until: number }>();

export { MAX_ROOMS };

// A message when this username is paused, or null when a try is allowed.
function loginPause(username: string): string | null {
  const row = loginFails.get(username.toLowerCase());
  if (!row || row.until <= Date.now()) return null;
  return 'Try again in a minute.';
}

// Counts a wrong password. The fifth one starts the pause, so the next try is refused.
function noteLoginFailure(username: string): void {
  const key = username.toLowerCase();
  if (!key) return;
  const row = loginFails.get(key);
  const stillCounting = row && (row.until === 0 || row.until > Date.now());
  const count = (stillCounting ? row.count : 0) + 1;
  if (count >= LOGIN_FAILS) {
    loginFails.set(key, { count: count, until: Date.now() + LOGIN_PAUSE_MS });
  } else {
    loginFails.set(key, { count: count, until: 0 });
  }
}

function clearLoginFailures(username: string): void {
  loginFails.delete(username.toLowerCase());
}

// A message when this address is paused, or null when a sign-up is allowed.
function signupPause(ip: string): string | null {
  const row = signups.get(ip);
  if (!row) return null;
  return waitMessage(row.until, Date.now());
}

// Counts a new account from this address. The fifth one starts the pause.
function noteSignup(ip: string): void {
  const row = signups.get(ip);
  const stillCounting = row && (row.until === 0 || row.until > Date.now());
  const count = stillCounting ? row.count : 0;
  signups.set(ip, addOneTry(count, Date.now(), LOGIN_PAUSE_MS));
}

// The port to listen on: PORT from the environment if set (a host may choose it), else 55556.
export function serverPort(): number {
  const fromEnv = Number(process.env.PORT);
  return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_PORT;
}

const here = path.dirname(fileURLToPath(import.meta.url));
// Compiled, this file sits at backend/dist/backend/src/main, so the repo root is five folders up.
const REPO = path.join(here, '..', '..', '..', '..', '..');
const PAGE_DIR = path.join(REPO, 'frontend', 'public');
// The browser scripts and the shared code are compiled by the frontend build.
const SCRIPT_DIR = path.join(REPO, 'frontend', 'dist', 'frontend', 'src');
const SHARED_DIR = path.join(REPO, 'frontend', 'dist', 'shared');

const SHAPES: { [shape: string]: string } = {
  cat: '#b3a79c',
  dog: '#9c7e6a',
  ghost: '#98a4ad',
  fire: '#d8c3a0',
  star: '#b2a2b8',
  heart: '#d4a59c'
};

interface PersonSocket extends WebSocket {
  role: string;
  roomId: string | null;
  userId: string | null;
  userName: string | null;
  // The account this window signed in with. Null for a window that has not signed in.
  accountId: string | null;
  // The sign-in token this window sent. A new sign-in forgets it.
  token?: string;
  ip: string;
  joinedAt: number;
  // The window's size in pixels, sent on sign-in. The round planner needs it.
  screen?: Screen;
  // The pets this window sees, as they stand before the next round.
  pets?: RoundPet[];
  // The timer that starts the next round.
  roundTimer?: ReturnType<typeof setTimeout>;
  roundGen?: number;   // bumped when rounds stop, so a round still in progress can tell it is stale
  // The routes last sent to this window, when, and the pets as that round started. If a box
  // changes partway through, the next round starts each pet from where it is on these routes.
  lastRound?: { plan: Plan; sentAt: number; before: RoundPet[] };
  // The last home warning sent to this window, so it isn't repeated every round.
  homeAlert?: string;
  // When this window's recent chat lines were sent, for the flood limit.
  lineTimes?: number[];
  // The last two lines this window sent, for the spam check. Cleared on a new room.
  recentLines?: string[];
}

interface Member {
  ws: PersonSocket;
  id: string;
  name: string;
  role: string;
}

interface StoredPet extends PetNote {
  status: string;
}

interface Room {
  id: string;
  members: Map<string, Member>;
  pets: Map<string, StoredPet>;
}

interface World {
  rooms: Map<string, Room>;
  overlays: Set<PersonSocket>;
  // Saved accounts, sign-in tokens, boxes, and homes.
  store: Store;
  // Every open window of each account, so a box change reaches all of them.
  accountSockets: Map<string, Set<PersonSocket>>;
  // Whether an overlay that has not signed in may pair with a room window by IP address.
  pairByIp: boolean;
  // When true, five sign-ups from one address pause the next one.
  limitSignups: boolean;
}

export interface OverlayApp {
  server: http.Server;
  wss: WebSocketServer;
  world: World;
}

// Tests pass their own store (see tests/memory-store.ts), so they never reach Firestore.
// pairByIp defaults to on, except on Fly.io (FLY_APP_NAME is set there).
export function createOverlayServer(options?: { store?: Store; pairByIp?: boolean; limitSignups?: boolean }): OverlayApp {
  const world: World = {
    rooms: new Map(),
    overlays: new Set(),
    store: options && options.store ? options.store : openFirestoreStore(),
    accountSockets: new Map(),
    pairByIp: options && options.pairByIp !== undefined ? options.pairByIp : !onFly(),
    // On for the hosted app. A test turns it on for its own server.
    limitSignups: options && options.limitSignups !== undefined ? options.limitSignups : onFly()
  };

  const server = http.createServer(function (req, res) {
    // A malformed address (such as /js/%) throws. Uncaught, it would stop the server for everyone.
    try {
      handleRequest(req, res, server, world);
    } catch (err) {
      res.writeHead(400, pageHeaders('text/plain'));
      res.end('Bad request');
    }
  });
  const wss = new WebSocketServer({ server: server, maxPayload: MAX_MESSAGE_BYTES });

  wss.on('connection', function (ws, req) {
    const person = ws as PersonSocket;
    person.role = 'client';
    person.roomId = null;
    person.userId = null;
    person.userName = null;
    person.ip = normalizeIp(clientAddress(req));
    person.joinedAt = 0;
    person.accountId = null;

    // One window's messages run one at a time, in the order they arrived.
    // A sign-in must finish before the home or box messages that follow it.
    let queue: Promise<void> = Promise.resolve();
    person.on('message', function (data) {
      let msg: RoomMessage;
      try {
        msg = JSON.parse(data.toString()) as RoomMessage;
      } catch (err) {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      queue = queue.then(function () {
        return handleMessage(world, person, msg);
      }).catch(function (err) {
        console.error('Message failed:', err);
        // Tell this window, so a failed step (for example, the database is unreachable) is not silent.
        send(person, { type: 'error', text: 'The server could not finish that. Check the server terminal for the reason.' });
      });
    });

    // A malformed or oversized message. ws closes this window itself, but without a
    // listener here the error would stop the server for everyone.
    person.on('error', function (err) {
      console.error('Window closed for a bad message:', err.message);
    });

    person.on('close', function () {
      world.overlays.delete(person);
      untrackSocket(world, person);
      leave(world, person);
    });
  });

  return { server: server, wss: wss, world: world };
}

async function handleMessage(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  if (msg.type === 'join') {
    if (msg.role === 'overlay') await joinOverlay(world, ws, msg);
    else await joinClient(world, ws, msg);
    return;
  }
  if (msg.type === 'leave') {
    leave(world, ws);
    return;
  }
  // Sign-out. The browser sends the token it still has, and the server deletes it.
  if (msg.type === 'logout') {
    await handleLogout(world, ws, msg);
    return;
  }
  // The browser tells the server who is signed in, so boxes load without a room.
  if (msg.type === 'account') {
    await handleAccount(world, ws, msg);
    return;
  }
  // A copied token dies when they sign in again. A window still holding it is told,
  // and it leaves the room. The next message also checks, in case this one was already queued.
  if (msg.type === 'home-set' || msg.type === 'box-add' || msg.type === 'box-update' || msg.type === 'box-remove' || msg.type === 'box-clear' || msg.type === 'pet' || msg.type === 'send' || msg.type === 'remove') {
    if (!(await signInStillThere(world, ws))) return;
  }
  if (msg.type === 'home-set') {
    await handleHome(world, ws, msg);
    return;
  }
  if (msg.type === 'box-add' || msg.type === 'box-update' || msg.type === 'box-remove' || msg.type === 'box-clear') {
    await handleBox(world, ws, msg);
    return;
  }
  if (msg.type === 'pet') {
    handlePet(world, ws, msg);
    return;
  }
  // type "send" is only a line for the activity list. The pet uses type "pet".
  if (msg.type === 'send') {
    handleChat(world, ws, msg);
    return;
  }
  if (msg.type === 'remove') {
    handleRemove(world, ws, msg);
  }
}

async function joinOverlay(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  world.overlays.add(ws);
  ws.role = 'overlay';
  ws.userName = 'overlay';
  if (!ws.userId) ws.userId = 'overlay-' + shortId();

  // An overlay that sends a sign-in token also gets that account's boxes.
  const account = await accountForToken(world.store, String(msg.token || ''));
  if (account) {
    ws.token = String(msg.token || '');
    setAccount(world, ws, account.id);
    await sendBoxes(world, ws);
    await sendHomes(world, ws);
  }

  // An overlay may name a room only if the person it belongs to is in that room.
  // Otherwise anyone could watch any room without signing in.
  const requested = world.rooms.get(cleanRoomId(msg.roomId));
  const roomId = requested && ownerJoinedAt(world, ws, requested) >= 0
    ? requested.id
    : latestRoomForOverlay(world, ws);
  if (!roomId) {
    send(ws, { type: 'watching', roomId: null });
    return;
  }
  moveOverlay(world, ws, roomId);
  // A signed-in overlay plans its own round for its own screen, like a room window does.
  const screen = checkScreen(msg.screen);
  if (screen) ws.screen = screen;
  stopRounds(ws);
  if (ws.accountId) startRounds(world, ws);
  send(ws, { type: 'watching', roomId: roomId });
  sendSnapshot(world, ws);
  sendPresence(world, ws);
}

async function joinClient(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  // A person must sign in first. The token says which account this window belongs to.
  const account = await accountForToken(world.store, String(msg.token || ''));
  if (!account) {
    send(ws, { type: 'error', text: 'Sign in before you join a room.' });
    return;
  }
  // A blank box asks for a new room. A pasted id has to be one we handed out.
  // Say no before leaving the room they are already in.
  const typed = roomKey(msg.roomId);
  const idProblem = roomIdError(typed);
  if (idProblem) {
    send(ws, { type: 'error', text: idProblem });
    return;
  }
  const before = typed ? world.rooms.get(typed) : undefined;
  // Pasting an id does not create a room. A guess of a closed room stops here.
  if (typed && !before) {
    send(ws, { type: 'error', text: 'That room is not open.' });
    return;
  }
  const roomId = typed || freshRoomId(world);

  // One account, one window per room. A window that closed without saying
  // goodbye has already left the room, so the new window replaces it.
  const existing = before ? before.members.get(account.id) : undefined;
  if (existing && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
    send(ws, { type: 'error', text: 'You are already in this room in another window.' });
    return;
  }

  // A room holds one person per home slot. Overlay windows are the same person,
  // so they do not take a seat. Someone already in the room can still rejoin.
  if (!existing) {
    let people = 0;
    if (before) {
      for (const member of before.members.values()) {
        if (member.role === 'client') people++;
      }
    }
    if (people >= HOME_SLOTS) {
      send(ws, { type: 'error', text: 'This room is full (' + HOME_SLOTS + ' people).' });
      return;
    }
  }

  // A brand new room, and the server already has as many as it keeps.
  // Say no before leaving the room they are already in.
  const roomProblem = tooManyRooms(world.rooms.size, !before);
  if (roomProblem) {
    send(ws, { type: 'error', text: roomProblem });
    return;
  }

  if (ws.roomId && ws.roomId !== roomId) leave(world, ws);
  ws.role = 'client';
  ws.joinedAt = Date.now();
  ws.userName = account.username;
  ws.token = String(msg.token || '');
  setAccount(world, ws, account.id);

  const room = ensureRoom(world, roomId);
  if (existing && existing.ws !== ws) {
    existing.ws.roomId = null;
    existing.ws.close();
  }
  ws.userId = account.id;
  ws.roomId = roomId;
  // A new room starts the spam check over, so an old line can be said again.
  ws.recentLines = [];
  room.members.set(account.id, { ws: ws, id: account.id, name: account.username, role: 'client' });

  send(ws, { type: 'joined', roomId: roomId, userId: account.id, name: account.username });
  broadcast(world, roomId, { type: 'user_joined', user: { id: account.id, name: account.username } }, ws);
  broadcastPresence(world, roomId);
  attachOverlays(world, ws, roomId);
  sendSnapshot(world, ws);
  await sendBoxes(world, ws);
  await sendHomes(world, ws);
  // A new join starts the pets fresh for this room.
  stopRounds(ws);
  startRounds(world, ws);
}

function leave(world: World, ws: PersonSocket): void {
  stopRounds(ws);
  ws.recentLines = [];
  if (!ws.roomId || !world.rooms.has(ws.roomId)) {
    ws.roomId = null;
    return;
  }
  const roomId = ws.roomId;
  const role = ws.role;
  const user = { id: ws.userId || '', name: ws.userName || '' };
  // This person's full-screen window is in the room too. Take it out first,
  // so the pets leave their screen. Joining again puts that window back.
  if (role !== 'overlay') detachOverlays(world, ws);
  removeMember(world, ws);
  if (role === 'overlay') return;
  if (!world.rooms.has(roomId)) return;
  broadcast(world, roomId, { type: 'user_left', user: user });
  broadcastPresence(world, roomId);
}

function handlePet(world: World, ws: PersonSocket, msg: RoomMessage): void {
  if (ws.role === 'overlay') return;
  if (!ws.roomId || !ws.userId || !world.rooms.has(ws.roomId)) return;
  const shape = String(msg.shape || '').toLowerCase();
  if (!SHAPES[shape]) return;
  const text = clip(msg.text, 80);
  const room = world.rooms.get(ws.roomId);
  if (!room) return;
  // A repeated line, a mashed line, or two links is told only to the sender.
  // They stay in the room, and the line is not counted toward the flood limit.
  if (text && blockSpam(ws, text)) return;
  if (text && !allowChatLine(ws)) return;

  // A line can name one person. Anyone else in the room does not receive it.
  const toId = cleanId(msg.to);
  let toName = '';
  if (text && toId) {
    if (toId === ws.userId) {
      send(ws, { type: 'error', text: 'Pick someone else in the room.' });
      return;
    }
    const target = room.members.get(toId);
    if (!target || target.role !== 'client') {
      send(ws, { type: 'error', text: 'That person is not in the room.' });
      return;
    }
    toName = target.name;
  }

  // One pet per person. The id is the user id, so picking a different
  // animal replaces the old one instead of adding another.
  const stale: string[] = [];
  for (const [id, pet] of room.pets) {
    if (pet.userId === ws.userId && id !== ws.userId) stale.push(id);
  }
  for (let i = 0; i < stale.length; i++) room.pets.delete(stale[i]);

  // The saved pet keeps no line. It is what someone who joins later is sent, and a line
  // in it would pop up on their screen as if it had just been said.
  const pet: StoredPet = {
    id: ws.userId,
    name: clip(msg.name, 20) || titleShape(shape),
    shape: shape,
    color: cleanColor(msg.color, SHAPES[shape]),
    text: '',
    status: '',
    userId: ws.userId,
    userName: ws.userName || 'player',
    roomId: ws.roomId
  };
  room.pets.set(pet.id, pet);
  // No new line: a new animal, or the pet coming back after a join or refresh.
  if (!text) {
    broadcast(world, ws.roomId, Object.assign({ type: 'pet' }, pet));
    return;
  }

  if (!ws.recentLines) ws.recentLines = [];
  rememberLine(ws.recentLines, text);
  const action = actionFromText(text);
  // One roll for this line, for the hippo that person selected. Every screen uses it,
  // so friends see the same move. The picture shows on about half of those lines.
  const anim = Math.floor(Math.random() * 10);
  const effect = Math.random() < 0.5;
  const heard: RoomMessage = {
    type: 'pet',
    id: pet.id,
    name: pet.name,
    shape: pet.shape,
    color: pet.color,
    text: text,
    userId: pet.userId,
    userName: pet.userName,
    roomId: pet.roomId,
    to: toId,
    toName: toName,
    action: action,
    anim: anim,
    effect: effect
  };
  broadcastSome(world, ws.roomId, heard, ws.userId, toId);
  broadcastSome(world, ws.roomId, {
    type: 'send',
    text: text,
    roomId: ws.roomId,
    userId: ws.userId,
    userName: ws.userName || 'player',
    to: toId,
    toName: toName,
    action: action,
    pet: { name: pet.name, shape: pet.shape, color: pet.color }
  }, ws.userId, toId);
}

function handleChat(world: World, ws: PersonSocket, msg: RoomMessage): void {
  if (ws.role === 'overlay') return;
  if (!ws.roomId || !ws.userId || !world.rooms.has(ws.roomId)) return;
  const text = clip(msg.text, 200);
  if (!text) return;
  if (blockSpam(ws, text)) return;
  if (!allowChatLine(ws)) return;
  if (!ws.recentLines) ws.recentLines = [];
  rememberLine(ws.recentLines, text);
  broadcast(world, ws.roomId, {
    type: 'send',
    text: text,
    roomId: ws.roomId,
    userId: ws.userId,
    userName: ws.userName || 'player'
  });
}

function handleRemove(world: World, ws: PersonSocket, msg: RoomMessage): void {
  if (!ws.roomId || !world.rooms.has(ws.roomId)) return;
  const room = world.rooms.get(ws.roomId);
  if (!room) return;

  if (ws.role === 'client' && msg.all) {
    const ids: string[] = [];
    for (const [id, pet] of room.pets) {
      if (pet.userId === ws.userId) ids.push(id);
    }
    for (let i = 0; i < ids.length; i++) room.pets.delete(ids[i]);
    broadcast(world, ws.roomId, { type: 'remove', all: true, userId: ws.userId || '' });
    return;
  }

  if (msg.id && room.pets.has(msg.id)) {
    const pet = room.pets.get(msg.id);
    if (!pet) return;
    if (!ownsPet(world, ws, pet, room)) return;
    room.pets.delete(msg.id);
    broadcast(world, ws.roomId, { type: 'remove', id: msg.id });
  }
}

// Throws away the sign-in token this window sent. The page then forgets it too.
// We look the token up first, because a deleted token no longer names an account.
async function handleLogout(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  const token = String(msg.token || '');
  const account = await accountForToken(world.store, token);
  if (account) {
    await world.store.deleteSession(token);
    // Every window that joined with this sign-in, including a copy, is told.
    dropAccount(world, account.id);
  }
  // This window may not have joined a room, so it still needs the same answer.
  send(ws, { type: 'signed-out', token: token });
}

// Ties this window to a signed-in person, whether or not it is in a room.
// Boxes belong to the person, so this is all it takes to see and draw them.
// An empty token signs the window out of the account.
async function handleAccount(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  const token = String(msg.token || '');
  if (!token) {
    stopRounds(ws);
    ws.token = '';
    untrackSocket(world, ws);
    return;
  }
  const account = await accountForToken(world.store, token);
  if (!account) {
    send(ws, { type: 'error', text: 'Sign in again.' });
    return;
  }
  ws.token = token;
  setAccount(world, ws, account.id);
  await sendBoxes(world, ws);
  await sendHomes(world, ws);
  // The window's size, in pixels. Boxes and homes are planned against it.
  const screen = checkScreen(msg.screen);
  if (screen) ws.screen = screen;
  startRounds(world, ws);
}

// Saves one of this account's home spots. An overlay can't change homes.
async function handleHome(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  // A signed-in overlay (desktop edit mode) saves the same way as the room page.
  if (!ws.accountId) return;
  const accountId = ws.accountId;
  const home = checkHome(msg.home);
  if (!home) {
    send(ws, { type: 'error', text: 'That home is not valid.' });
    return;
  }
  await setHome(world.store, accountId, home);
  await sendHomesToAccount(world, accountId);
}

// Box changes from a browser window. Only signed-in windows can change boxes,
// and every window of that account hears about the change.
async function handleBox(world: World, ws: PersonSocket, msg: RoomMessage): Promise<void> {
  // A signed-in overlay (desktop edit mode) saves the same way as the room page.
  if (!ws.accountId) return;
  const accountId = ws.accountId;
  try {
    if (msg.type === 'box-add') {
      const box = checkBox(msg.box);
      if (!box) throw new Error('That box is not valid.');
      await addBox(world.store, accountId, box);
    } else if (msg.type === 'box-update') {
      const box = checkBox(msg.box);
      const changed = box !== null && await updateBox(world.store, accountId, {
        id: String(msg.id || ''), x: box.x, y: box.y, w: box.w, h: box.h
      });
      if (!changed) throw new Error('That box is not valid.');
    } else if (msg.type === 'box-remove') {
      await removeBox(world.store, accountId, String(msg.id || ''));
    } else if (msg.type === 'box-clear') {
      await clearBoxes(world.store, accountId);
    }
  } catch (err) {
    send(ws, { type: 'error', text: (err as Error).message });
    return;
  }
  await sendBoxesToAccount(world, accountId);
  replanAccount(world, accountId);
}

// Records which account a window belongs to.
function setAccount(world: World, ws: PersonSocket, accountId: string): void {
  untrackSocket(world, ws);
  ws.accountId = accountId;
  let sockets = world.accountSockets.get(accountId);
  if (!sockets) {
    sockets = new Set();
    world.accountSockets.set(accountId, sockets);
  }
  sockets.add(ws);
}

// The token this window signed in with is gone. Tell it, and take it out of the room.
// The page clears itself only when it still has this same token.
function dropSocket(world: World, ws: PersonSocket): void {
  const token = ws.token || '';
  if (ws.role === 'overlay') send(ws, { type: 'watching', roomId: null });
  send(ws, { type: 'signed-out', token: token });
  leave(world, ws);
  untrackSocket(world, ws);
  ws.token = '';
}

// Every open window for this account. A new sign-in and a sign-out both call this.
function dropAccount(world: World, accountId: string): void {
  const sockets = world.accountSockets.get(accountId);
  if (!sockets) return;
  const list = Array.from(sockets);
  for (let i = 0; i < list.length; i++) dropSocket(world, list[i]);
}

// A window may keep talking only while its token is still the current sign-in.
async function signInStillThere(world: World, ws: PersonSocket): Promise<boolean> {
  if (!ws.accountId) return true;
  const account = await accountForToken(world.store, ws.token || '');
  if (account && account.id === ws.accountId) return true;
  dropSocket(world, ws);
  return false;
}

function untrackSocket(world: World, ws: PersonSocket): void {
  if (!ws.accountId) return;
  const sockets = world.accountSockets.get(ws.accountId);
  if (sockets) {
    sockets.delete(ws);
    if (sockets.size === 0) world.accountSockets.delete(ws.accountId);
  }
  ws.accountId = null;
}

// Starts this window's round loop. Does nothing if it's already running.
function startRounds(world: World, ws: PersonSocket): void {
  if (ws.roundTimer) return;
  runRoundSafely(world, ws);
}

// Stops this window's round loop, and forgets its pets.
function stopRounds(ws: PersonSocket): void {
  ws.roundGen = (ws.roundGen || 0) + 1;
  if (ws.roundTimer) clearTimeout(ws.roundTimer);
  ws.roundTimer = undefined;
  ws.pets = undefined;
  ws.lastRound = undefined;
  ws.homeAlert = undefined;
}

// A box changed, so the routes this window is walking may cross it. Stop the round now and
// plan a new one that starts every pet from where it is on its route at this moment. A pet
// the box now covers starts from the closest free square, and the browser poofs it there.
// Does nothing for a window whose rounds are not running.
function replanNow(world: World, ws: PersonSocket): void {
  if (!ws.roomId || !ws.accountId || !ws.screen) return;
  if (!ws.roundTimer && !ws.lastRound) return;
  if (ws.pets && ws.lastRound) {
    const tick = Math.floor((Date.now() - ws.lastRound.sentAt) / TICK_MS);
    ws.pets = stopPartway(ws.lastRound.before, ws.pets, ws.lastRound.plan, tick);
  }
  // A round still being planned would start from the old spots, so make it stale.
  ws.roundGen = (ws.roundGen || 0) + 1;
  if (ws.roundTimer) clearTimeout(ws.roundTimer);
  ws.roundTimer = undefined;
  runRoundSafely(world, ws);
}

// Plans again for every window of this account that is walking rounds. Each window plans
// with its own account's boxes, so only this account's windows are affected.
function replanAccount(world: World, accountId: string): void {
  const sockets = world.accountSockets.get(accountId);
  if (!sockets) return;
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) replanNow(world, ws);
  }
}

// Plans one round for this window, sends it, and schedules the next round.
async function runRoundFor(world: World, ws: PersonSocket): Promise<void> {
  ws.roundTimer = undefined;
  const gen = ws.roundGen;
  if (!ws.roomId || !ws.accountId || !ws.screen) return;
  const room = world.rooms.get(ws.roomId);
  if (!room) return;

  // Every client in the room is a pet. This window's own pet comes first, so it always gets a home.
  // Overlays don't have pets.
  const memberIds: string[] = [];
  // An overlay's own pet is its account's pet, not its overlay id.
  const ownId = ws.role === 'overlay' ? ws.accountId : ws.userId;
  if (ownId && (ws.role !== 'overlay' || room.members.has(ownId))) memberIds.push(ownId);
  for (const member of room.members.values()) {
    if (member.role !== 'overlay' && member.id !== ownId) memberIds.push(member.id);
  }
  const slots = await homeSlots(world.store, ws.accountId);
  if (gen !== ws.roundGen) return;   // the rounds were stopped while we waited
  // Warn this window when the room has more pets than the account has homes. Sent once, not every round.
  const warning = homesShortMessage(memberIds.length, slots.length) || undefined;
  if (warning !== ws.homeAlert) {
    ws.homeAlert = warning;
    if (warning) send(ws, { type: 'error', text: warning });
  }
  const pets = syncPets(ws.pets || [], memberIds, slots);
  if (pets.length === 0) {
    ws.pets = pets;
    scheduleRound(world, ws, RETRY_MS);
    return;
  }

  const { result } = await planRound(world.store, ws.accountId, ws.screen, pets);
  if (gen !== ws.roundGen) return;
  if (!result.ok || result.plan === null) {
    // No plan this time: the pets stay where they are, and we try again soon.
    ws.pets = pets;
    scheduleRound(world, ws, RETRY_MS);
    return;
  }

  // The round ran, so every pet is now at its destination, or where its walk ended.
  ws.pets = afterRound(pets, result);
  ws.lastRound = { plan: result.plan, sentAt: Date.now(), before: pets };
  send(ws, {
    type: 'round',
    round: { tickMs: TICK_MS, endTick: result.endTick, routes: routesOf(result.plan) }
  });
  // The next round starts when the last pet arrives.
  scheduleRound(world, ws, result.endTick * TICK_MS);
}

function scheduleRound(world: World, ws: PersonSocket, ms: number): void {
  ws.roundTimer = setTimeout(function () { runRoundSafely(world, ws); }, ms);
}

// Runs one round. If planning fails, tries again soon, so the loop keeps going.
function runRoundSafely(world: World, ws: PersonSocket): void {
  const gen = ws.roundGen;
  runRoundFor(world, ws).catch(function () {
    if (gen === ws.roundGen) scheduleRound(world, ws, RETRY_MS);
  });
}

// Sends this window the account's saved homes.
async function sendHomes(world: World, ws: PersonSocket): Promise<void> {
  if (!ws.accountId) return;
  send(ws, { type: 'homes', homes: await listHomes(world.store, ws.accountId) });
}

// Sends the account's homes to every window that account has open.
async function sendHomesToAccount(world: World, accountId: string): Promise<void> {
  const sockets = world.accountSockets.get(accountId);
  if (!sockets) return;
  const data = JSON.stringify({ type: 'homes', homes: await listHomes(world.store, accountId) });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}

async function sendBoxes(world: World, ws: PersonSocket): Promise<void> {
  if (!ws.accountId) return;
  send(ws, { type: 'boxes', boxes: await listBoxes(world.store, ws.accountId) });
}

async function sendBoxesToAccount(world: World, accountId: string): Promise<void> {
  const sockets = world.accountSockets.get(accountId);
  if (!sockets) return;
  const data = JSON.stringify({ type: 'boxes', boxes: await listBoxes(world.store, accountId) });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}

// Sign-up and log-in. Both answer with a token that the browser keeps.
async function handleAuth(req: http.IncomingMessage, res: http.ServerResponse, world: World, url: string): Promise<void> {
  let body: { username?: unknown; password?: unknown } = {};
  try {
    // "null" is valid JSON, and reading a username from it would throw.
    body = (JSON.parse(await readBody(req)) || {}) as { username?: unknown; password?: unknown };
  } catch (err) {
    sendJson(res, 400, { error: 'Send a username and password.' });
    return;
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  try {
    if (url === '/api/signup') {
      // On the hosted app, five new accounts from one address pause the next one.
      const ip = normalizeIp(clientAddress(req));
      if (world.limitSignups) {
        const paused = signupPause(ip);
        if (paused) {
          sendJson(res, 429, { error: paused });
          return;
        }
      }
      const account = await createAccount(world.store, username, password);
      if (world.limitSignups) noteSignup(ip);
      const token = await createSession(world.store, account.id);
      dropAccount(world, account.id);
      sendJson(res, 200, { token: token, userId: account.id, username: account.username });
      return;
    }
    // Five wrong passwords pause this username. The next try is refused for a minute.
    const paused = loginPause(username);
    if (paused) {
      sendJson(res, 429, { error: paused });
      return;
    }
    const account = await checkLogin(world.store, username, password);
    if (!account) {
      noteLoginFailure(username);
      sendJson(res, 401, { error: 'Wrong username or password.' });
      return;
    }
    clearLoginFailures(username);
    // The new token replaces the old one. A window still holding the old one is signed out.
    const token = await createSession(world.store, account.id);
    dropAccount(world, account.id);
    sendJson(res, 200, { token: token, userId: account.id, username: account.username });
  } catch (err) {
    sendJson(res, 400, { error: (err as Error).message });
  }
}

// Reads the request body. Refuses anything over 4 KB, which is far more than a sign-in needs.
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', function (chunk: Buffer) {
      size += chunk.length;
      if (size > 4096) {
        reject(new Error('Request too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, pageHeaders('application/json'));
  res.end(JSON.stringify(data));
}

// Moves every overlay that belongs to this person into the room they just joined.
function attachOverlays(world: World, person: PersonSocket, roomId: string): void {
  for (const ows of world.overlays) {
    if (!overlayBelongsTo(world, ows, person)) continue;
    moveOverlay(world, ows, roomId);
    // Leaving stopped this window's pets. Start them again now that it is back.
    if (ows.accountId) startRounds(world, ows);
    send(ows, { type: 'watching', roomId: roomId });
    sendSnapshot(world, ows);
    sendPresence(world, ows);
  }
}

// Takes this person's full-screen window out of the room.
// That window clears its pets when it is told it is not watching a room.
function detachOverlays(world: World, person: PersonSocket): void {
  for (const ows of world.overlays) {
    if (!overlayBelongsTo(world, ows, person)) continue;
    stopRounds(ows);
    removeMember(world, ows);
    send(ows, { type: 'watching', roomId: null });
  }
}

function moveOverlay(world: World, ws: PersonSocket, roomId: string): void {
  if (ws.roomId === roomId && world.rooms.has(roomId)) {
    const room = world.rooms.get(roomId);
    if (room && ws.userId && room.members.has(ws.userId)) return;
  }
  removeMember(world, ws);
  ws.role = 'overlay';
  if (!ws.userId) ws.userId = 'overlay-' + shortId();
  const room = ensureRoom(world, roomId);
  ws.roomId = roomId;
  room.members.set(ws.userId, { ws: ws, id: ws.userId, name: 'overlay', role: 'overlay' });
}

function removeMember(world: World, ws: PersonSocket): void {
  if (!ws.roomId || !world.rooms.has(ws.roomId)) {
    ws.roomId = null;
    return;
  }
  const room = world.rooms.get(ws.roomId);
  if (!room) {
    ws.roomId = null;
    return;
  }
  if (ws.userId) room.members.delete(ws.userId);
  ws.roomId = null;
  if (clientCount(room) > 0) return;

  for (const member of room.members.values()) {
    member.ws.roomId = null;
    send(member.ws, { type: 'watching', roomId: null });
  }
  world.rooms.delete(room.id);
}

// Whether this overlay is the full-page window of this person. A signed-in
// overlay matches its own account only. One that has not signed in matches
// by IP address, and only when the server allows it.
function overlayBelongsTo(world: World, overlay: PersonSocket, person: PersonSocket): boolean {
  if (overlay.accountId) return overlay.accountId === person.accountId;
  return world.pairByIp && overlay.ip === person.ip;
}

// Whether this window may remove this pet. A room window owns its person's pet,
// and an overlay owns the pet of the person it belongs to.
function ownsPet(world: World, ws: PersonSocket, pet: StoredPet, room: Room): boolean {
  if (ws.role !== 'overlay') return pet.userId === ws.userId;
  const owner = room.members.get(pet.userId);
  return !!owner && owner.role !== 'overlay' && overlayBelongsTo(world, ws, owner.ws);
}

// When the person this overlay belongs to joined the room, or -1 if they are not in it.
function ownerJoinedAt(world: World, overlay: PersonSocket, room: Room): number {
  let joinedAt = -1;
  for (const member of room.members.values()) {
    if (member.role === 'overlay' || !overlayBelongsTo(world, overlay, member.ws)) continue;
    joinedAt = Math.max(joinedAt, member.ws.joinedAt);
  }
  return joinedAt;
}

// The newest room window this overlay belongs to tells us which room it should watch.
function latestRoomForOverlay(world: World, overlay: PersonSocket): string {
  let bestId = '';
  let bestTime = -1;
  for (const room of world.rooms.values()) {
    const joinedAt = ownerJoinedAt(world, overlay, room);
    if (joinedAt > bestTime) {
      bestTime = joinedAt;
      bestId = room.id;
    }
  }
  return bestId;
}

function ensureRoom(world: World, roomId: string): Room {
  let room = world.rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      members: new Map(),
      pets: new Map()
    };
    world.rooms.set(roomId, room);
  }
  return room;
}

function clientCount(room: Room): number {
  let count = 0;
  for (const member of room.members.values()) {
    if (member.role !== 'overlay') count++;
  }
  return count;
}

// Empty toId means the whole room. A toId means the sender, that person,
// and the full-page window of either of them.
function hears(world: World, member: Member, senderId: string, toId: string, room: Room): boolean {
  if (!toId) return true;
  if (member.id === senderId || member.id === toId) return true;
  if (member.role !== 'overlay') return false;
  const sender = room.members.get(senderId);
  const target = room.members.get(toId);
  if (sender && overlayBelongsTo(world, member.ws, sender.ws)) return true;
  if (target && overlayBelongsTo(world, member.ws, target.ws)) return true;
  return false;
}

function broadcastSome(world: World, roomId: string, event: RoomMessage, senderId: string, toId: string): void {
  const room = world.rooms.get(roomId);
  if (!room) return;
  const data = JSON.stringify(event);
  for (const member of room.members.values()) {
    if (!hears(world, member, senderId, toId, room)) continue;
    if (member.ws.readyState === WebSocket.OPEN) member.ws.send(data);
  }
}

function broadcast(world: World, roomId: string, event: RoomMessage, exceptWs?: PersonSocket): void {
  const room = world.rooms.get(roomId);
  if (!room) return;
  const data = JSON.stringify(event);
  for (const member of room.members.values()) {
    if (member.ws === exceptWs) continue;
    if (member.ws.readyState === WebSocket.OPEN) member.ws.send(data);
  }
}

function presenceOf(room: Room): RoomMessage {
  const users: Array<{ id: string; name: string }> = [];
  for (const member of room.members.values()) {
    if (member.role === 'overlay') continue;
    users.push({ id: member.id, name: member.name });
  }
  return { type: 'presence', roomId: room.id, users: users };
}

function broadcastPresence(world: World, roomId: string): void {
  const room = world.rooms.get(roomId);
  if (!room) return;
  broadcast(world, roomId, presenceOf(room));
}

// Who is in the room now, for one window that has just started watching it (an
// overlay's chat box needs the list to offer private messages).
function sendPresence(world: World, ws: PersonSocket): void {
  if (!ws.roomId) return;
  const room = world.rooms.get(ws.roomId);
  if (room) send(ws, presenceOf(room));
}

function sendSnapshot(world: World, ws: PersonSocket): void {
  if (!ws.roomId || !world.rooms.has(ws.roomId)) return;
  const room = world.rooms.get(ws.roomId);
  if (!room) return;
  const pets: PetNote[] = [];
  for (const pet of room.pets.values()) pets.push(pet);
  send(ws, { type: 'snapshot', roomId: ws.roomId, pets: pets });
}

function send(ws: PersonSocket, event: RoomMessage): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}

// True when running on Fly.io, which sets FLY_APP_NAME in every machine.
function onFly(): boolean {
  return !!process.env.FLY_APP_NAME;
}

// Behind Fly's proxy the socket's address is the proxy's, and the real one is in
// the Fly-Client-IP header. The header is trusted only on Fly, where the proxy sets it.
function clientAddress(req: http.IncomingMessage): string | undefined {
  const header = req.headers['fly-client-ip'];
  if (onFly() && typeof header === 'string' && header) return header;
  return req.socket.remoteAddress;
}

export function normalizeIp(address: string | undefined): string {
  if (!address) return 'local';
  const cleaned = String(address).replace(/^::ffff:/, '');
  if (cleaned === '127.0.0.1' || cleaned === '::1') return 'local';
  return cleaned;
}

function cleanRoomId(value: string | null | undefined): string {
  const text = roomKey(value);
  if (!text || roomIdError(text)) return '';
  return text;
}

function cleanId(value: string | undefined): string {
  const text = String(value || '').trim();
  if (!/^[a-zA-Z0-9-]{1,40}$/.test(text)) return '';
  return text;
}

function cleanName(value: string | undefined): string {
  const text = clip(String(value || '').trim(), 20);
  return text || 'player';
}

function cleanColor(value: string | undefined, fallback: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) return value;
  return fallback;
}

// Every line and name a person sends goes through here. It drops characters that could
// disguise a message (reversed text, hidden spaces), because the chat box sits on top of
// other apps on the desktop.
function clip(value: string | undefined, max: number): string {
  return cleanChatText(value, max);
}

// The same line three times, a line of one character, or two links.
// Only the sender is told. They stay in the room, and the line is not sent.
function blockSpam(ws: PersonSocket, text: string): boolean {
  if (!ws.recentLines) ws.recentLines = [];
  const note = spamNote(text, ws.recentLines);
  if (!note) return false;
  send(ws, { type: 'error', text: note });
  return true;
}

// The chat box is on top of everyone's screen, so one window may not fill it. Lines over
// the limit are dropped, and only the sender is told.
function allowChatLine(ws: PersonSocket): boolean {
  if (!ws.lineTimes) ws.lineTimes = [];
  if (allowLine(ws.lineTimes, Date.now())) return true;
  send(ws, { type: 'error', text: 'Slow down. Wait a few seconds before you send more.' });
  return false;
}

function titleShape(shape: string): string {
  return shape.charAt(0).toUpperCase() + shape.slice(1);
}

function shortId(): string {
  return Math.random().toString(36).slice(2, 8);
}

// A brand new room name. If the one we just made is already open, make another.
function freshRoomId(world: World): string {
  let id = makeRoomId();
  while (world.rooms.has(id)) id = makeRoomId();
  return id;
}

export function lanAddresses(): string[] {
  const nets = os.networkInterfaces();
  const found: string[] = [];
  const names = Object.keys(nets);
  for (let i = 0; i < names.length; i++) {
    const list = nets[names[i]] || [];
    for (let j = 0; j < list.length; j++) {
      const net = list[j];
      const family = String(net.family);
      const isV4 = family === 'IPv4' || family === '4';
      if (isV4 && !net.internal) found.push(net.address);
    }
  }
  return found;
}

function handleRequest(req: http.IncomingMessage, res: http.ServerResponse, server: http.Server, world: World): void {
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'POST' && (url === '/api/signup' || url === '/api/login')) {
    handleAuth(req, res, world, url);
    return;
  }

  if (url === '/info') {
    const address = server.address();
    const port = address && typeof address !== 'string' ? address.port : DEFAULT_PORT;
    const body = JSON.stringify({
      port: port,
      // LAN addresses mean nothing on a hosted server, so the page shows no hint there.
      addresses: onFly() ? [] : lanAddresses()
    });
    res.writeHead(200, pageHeaders('application/json'));
    res.end(body);
    return;
  }

  if (url === '/' || url === '/index.html') {
    sendFile(res, path.join(PAGE_DIR, 'index.html'));
    return;
  }

  if (url === '/overlay') {
    sendFile(res, path.join(PAGE_DIR, 'overlay.html'));
    return;
  }

  if (url.indexOf('/js/') === 0) {
    sendFromDir(res, SCRIPT_DIR, decodeURIComponent(url.slice(4)));
    return;
  }

  if (url.indexOf('/shared/') === 0) {
    sendFromDir(res, SHARED_DIR, decodeURIComponent(url.slice('/shared/'.length)));
    return;
  }

  if (url === '/favicon.ico') {
    res.writeHead(204, pageHeaders());
    res.end();
    return;
  }

  res.writeHead(404, pageHeaders('text/plain'));
  res.end('Not found');
}

// Only files inside the folder, and only pages and scripts. A path like
// "../main/server.js" is refused.
function sendFromDir(res: http.ServerResponse, rootDir: string, relativeUrl: string): void {
  const root = path.resolve(rootDir);
  const filePath = path.resolve(rootDir, relativeUrl);
  if (filePath !== root && filePath.indexOf(root + path.sep) !== 0) {
    res.writeHead(403, pageHeaders('text/plain'));
    res.end('Forbidden');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.js' && ext !== '.css' && ext !== '.html') {
    res.writeHead(404, pageHeaders('text/plain'));
    res.end('Not found');
    return;
  }
  sendFile(res, filePath);
}

function sendFile(res: http.ServerResponse, filePath: string): void {
  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404, pageHeaders('text/plain'));
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const types: { [ext: string]: string } = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8'
    };
    res.writeHead(200, pageHeaders(types[ext] || 'application/octet-stream'));
    res.end(data);
  });
}

// onError lets a caller (the desktop app) report a failed start its own
// way. Without it, a busy port prints a message and exits, as before.
export function start(
  port: number,
  onReady?: (app: OverlayApp) => void,
  onError?: (err: NodeJS.ErrnoException) => void
): OverlayApp {
  const appServer = createOverlayServer();
  // ws passes the HTTP server's errors on to the WebSocket server, and
  // throws if nothing listens there. The handler below deals with them.
  appServer.wss.on('error', function () {});
  appServer.server.on('error', function (err: NodeJS.ErrnoException) {
    if (onError) {
      onError(err);
      return;
    }
    if (err.code === 'EADDRINUSE') {
      console.error('Port ' + port + ' is already in use. Close the other server, then start again.');
      process.exit(1);
    }
    throw err;
  });
  appServer.server.listen(port, '0.0.0.0', function () {
    if (onReady) onReady(appServer);
  });
  return appServer;
}

const startedAs = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (startedAs === fileURLToPath(import.meta.url)) {
  const port = serverPort();
  start(port, function () {
    const addresses = lanAddresses();
    console.log('Overlay server running on http://localhost:' + port);
    if (addresses.length > 0) {
      console.log('Other computers can use http://' + addresses[0] + ':' + port);
    }
  });
}
