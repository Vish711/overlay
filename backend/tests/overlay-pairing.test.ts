// Which room an overlay watches, on a hosted server.
//
// On Fly.io every person reaches the server through the same proxy, and many
// share one address on a campus network. So these tests run the server with
// pairByIp off (as on Fly) and every window comes from 127.0.0.1: a pairing
// that still leaned on the address would show up here as crossed rooms.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createOverlayServer } from '../src/main/server.js';
import { openMemoryStore } from './memory-store.js';
import type { RoomMessage } from '../../shared/types.js';

const app = createOverlayServer({ store: openMemoryStore(), pairByIp: false });
let port = 0;
const SCREEN = { width: 800, height: 600 };

interface Win {
  send: (msg: object) => void;
  inbox: RoomMessage[];
  close: () => void;
}

function connect(): Promise<Win> {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const win: Win = {
      inbox: [],
      send: function (msg: object) { ws.send(JSON.stringify(msg)); },
      close: function () { ws.close(); }
    };
    ws.on('message', function (data) { win.inbox.push(JSON.parse(data.toString()) as RoomMessage); });
    ws.on('open', function () { resolve(win); });
    ws.on('error', reject);
  });
}

function waitFor(win: Win, pred: (msg: RoomMessage) => boolean, ms?: number): Promise<RoomMessage> {
  return new Promise(function (resolve, reject) {
    const start = Date.now();
    const timer = setInterval(function () {
      const found = win.inbox.find(pred);
      if (found) {
        clearInterval(timer);
        resolve(found);
        return;
      }
      if (Date.now() - start > (ms || 1000)) {
        clearInterval(timer);
        reject(new Error('no match in ' + JSON.stringify(win.inbox)));
      }
    }, 15);
  });
}

function pause(ms: number): Promise<void> {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// Waits until the last room this overlay was told to watch is the one we expect.
async function untilWatched(win: Win, roomId: string | null): Promise<void> {
  const start = Date.now();
  while (lastWatched(win) !== roomId) {
    if (Date.now() - start > 1000) {
      throw new Error('overlay is watching ' + String(lastWatched(win)));
    }
    await pause(15);
  }
}

function watching(roomId: string | null): (msg: RoomMessage) => boolean {
  return function (msg) { return msg.type === 'watching' && msg.roomId === roomId; };
}

// The last room this overlay was told to watch, or undefined if never told.
function lastWatched(win: Win): string | null | undefined {
  let last: string | null | undefined;
  for (const msg of win.inbox) if (msg.type === 'watching') last = msg.roomId as string | null;
  return last;
}

function signUp(username: string): Promise<{ token: string; userId: string }> {
  return new Promise(function (resolve, reject) {
    const payload = JSON.stringify({ username: username, password: 'secret pass' });
    const req = http.request({
      hostname: '127.0.0.1', port: port, path: '/api/signup', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, function (res) {
      const chunks: Buffer[] = [];
      res.on('data', function (chunk: Buffer) { chunks.push(chunk); });
      res.on('end', function () {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        assert.equal(res.statusCode, 200);
        resolve({ token: data.token, userId: data.userId });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

// The first window with a label gets a random room. Later windows with that label join it.
const openedRooms = new Map<string, string>();

async function roomWindow(token: string, label: string): Promise<Win> {
  const known = openedRooms.get(label) || '';
  const win = await connect();
  win.send({ type: 'join', token: token, roomId: known });
  const joined = await waitFor(win, function (msg) { return msg.type === 'joined'; });
  if (!known && joined.roomId) openedRooms.set(label, joined.roomId);
  return win;
}

function roomOf(label: string): string {
  return openedRooms.get(label) || '';
}

async function overlayWindow(token: string): Promise<Win> {
  const win = await connect();
  win.send({ type: 'join', role: 'overlay', token: token, screen: SCREEN });
  return win;
}

describe('overlay pairing on a hosted server', { concurrency: 1 }, function () {
  before(function () {
    return new Promise(function (resolve) {
      app.server.listen(0, '127.0.0.1', function () {
        const address = app.server.address();
        if (!address || typeof address === 'string') throw new Error('no port');
        port = address.port;
        resolve(undefined);
      });
    });
  });

  after(function () {
    return new Promise(function (resolve) {
      for (const client of app.wss.clients) client.close();
      app.server.close(function () { resolve(undefined); });
    });
  });

  test('an overlay follows the room window of its own account', async function () {
    const ada = await signUp('ada_pair');
    const overlay = await overlayWindow(ada.token);
    await waitFor(overlay, watching(null));

    const win = await roomWindow(ada.token, 'ada-room');
    await waitFor(overlay, watching(roomOf('ada-room')));
    win.close();
    overlay.close();
  });

  test('an overlay opened after the room window goes straight to that room', async function () {
    const kit = await signUp('kit_pair');
    const win = await roomWindow(kit.token, 'kit-room');
    const overlay = await overlayWindow(kit.token);
    await waitFor(overlay, watching(roomOf('kit-room')));
    win.close();
    overlay.close();
  });

  test('two accounts on one address do not move each other\'s overlays', async function () {
    const amy = await signUp('amy_pair');
    const ben = await signUp('ben_pair');
    const amyOverlay = await overlayWindow(amy.token);
    const benOverlay = await overlayWindow(ben.token);

    const amyWin = await roomWindow(amy.token, 'amy-room');
    await waitFor(amyOverlay, watching(roomOf('amy-room')));

    const benWin = await roomWindow(ben.token, 'ben-room');
    await waitFor(benOverlay, watching(roomOf('ben-room')));

    await pause(150);
    assert.equal(lastWatched(amyOverlay), roomOf('amy-room'));
    assert.equal(lastWatched(benOverlay), roomOf('ben-room'));

    for (const win of [amyWin, benWin, amyOverlay, benOverlay]) win.close();
  });

  test('a line to one person reaches that person\'s overlay and no one else\'s', async function () {
    const cal = await signUp('cal_pair');
    const dee = await signUp('dee_pair');
    const eve = await signUp('eve_pair');
    const calWin = await roomWindow(cal.token, 'shared-room');
    const deeWin = await roomWindow(dee.token, 'shared-room');
    const eveWin = await roomWindow(eve.token, 'shared-room');
    const deeOverlay = await overlayWindow(dee.token);
    const eveOverlay = await overlayWindow(eve.token);
    await waitFor(deeOverlay, watching(roomOf('shared-room')));
    await waitFor(eveOverlay, watching(roomOf('shared-room')));

    calWin.send({ type: 'pet', text: 'sit please', name: 'Cat', shape: 'cat', color: '#ff6b6b', to: dee.userId });
    const isLine = function (msg: RoomMessage): boolean { return msg.type === 'pet' && msg.text === 'sit please'; };

    await waitFor(deeWin, isLine);
    await waitFor(deeOverlay, isLine);
    await pause(200);
    assert.equal(eveWin.inbox.some(isLine), false);
    assert.equal(eveOverlay.inbox.some(isLine), false);

    for (const win of [calWin, deeWin, eveWin, deeOverlay, eveOverlay]) win.close();
  });

  // Leave takes this person's overlay out, so pets leave their screen.
  // The other person's overlay stays. Joining again puts the first one back.
  test('leaving the room clears that overlay, and joining again brings it back', async function () {
    const gia = await signUp('gia_pair');
    const hop = await signUp('hop_pair');
    const giaWin = await roomWindow(gia.token, 'stay-room');
    const hopWin = await roomWindow(hop.token, 'stay-room');
    const giaOverlay = await overlayWindow(gia.token);
    const hopOverlay = await overlayWindow(hop.token);
    await untilWatched(giaOverlay, roomOf('stay-room'));
    await untilWatched(hopOverlay, roomOf('stay-room'));

    giaWin.send({ type: 'leave' });
    await untilWatched(giaOverlay, null);
    await pause(150);
    assert.equal(lastWatched(hopOverlay), roomOf('stay-room'));

    hopWin.send({ type: 'pet', text: 'still here', name: 'Cat', shape: 'cat', color: '#ff6b6b' });
    await waitFor(hopWin, function (msg) { return msg.type === 'pet' && msg.text === 'still here'; });
    await waitFor(hopOverlay, function (msg) { return msg.type === 'pet' && msg.text === 'still here'; });
    assert.equal(giaOverlay.inbox.some(function (msg) { return msg.type === 'pet' && msg.text === 'still here'; }), false);

    giaWin.send({ type: 'join', token: gia.token, roomId: roomOf('stay-room') });
    await waitFor(giaWin, function (msg) { return msg.type === 'joined'; });
    await untilWatched(giaOverlay, roomOf('stay-room'));

    giaWin.send({ type: 'pet', text: 'back again', name: 'Cat', shape: 'cat', color: '#ff6b6b' });
    await waitFor(giaOverlay, function (msg) { return msg.type === 'pet' && msg.text === 'back again'; });

    for (const win of [giaWin, hopWin, giaOverlay, hopOverlay]) win.close();
  });

  test('an overlay that has not signed in watches nothing, even on a shared address', async function () {
    const overlay = await connect();
    overlay.send({ type: 'join', role: 'overlay' });
    await waitFor(overlay, watching(null));

    const fay = await signUp('fay_pair');
    const win = await roomWindow(fay.token, 'fay-room');
    await pause(200);
    assert.equal(lastWatched(overlay), null);

    win.close();
    overlay.close();
  });
});
