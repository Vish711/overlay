// What a stranger can do to a hosted server, where anyone can connect.
//
// Runs the server with pairByIp off, as on Fly. A bad request must not stop
// the server, and someone who has not signed in must not reach other people's
// rooms.

import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { WebSocket } from 'ws';
import { createOverlayServer } from '../src/main/server.js';
import { openMemoryStore } from './memory-store.js';
import type { RoomMessage } from '../../shared/types.js';

const app = createOverlayServer({ store: openMemoryStore(), pairByIp: false });
let port = 0;

// Errors the server did not catch. Outside a test, each one would stop it. The test
// runner only prints a note about these, so check for them after every test.
const uncaught: unknown[] = [];
process.on('uncaughtExceptionMonitor', function (err) { uncaught.push(err); });
process.on('unhandledRejection', function (err) { uncaught.push(err); });

interface Win {
  ws: WebSocket;
  inbox: RoomMessage[];
  send: (msg: object) => void;
}

function connect(): Promise<Win> {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const win: Win = {
      ws: ws,
      inbox: [],
      send: function (msg: object) { ws.send(JSON.stringify(msg)); }
    };
    ws.on('message', function (data) { win.inbox.push(JSON.parse(data.toString()) as RoomMessage); });
    ws.on('open', function () { resolve(win); });
    ws.on('error', reject);
  });
}

function pause(ms: number): Promise<void> {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitFor(win: Win, pred: (msg: RoomMessage) => boolean): Promise<RoomMessage> {
  const start = Date.now();
  while (Date.now() - start < 1000) {
    const found = win.inbox.find(pred);
    if (found) return found;
    await pause(15);
  }
  throw new Error('no match in ' + JSON.stringify(win.inbox));
}

// Sends one request. The path and body go out exactly as given, even when malformed.
function request(method: string, path: string, body?: string): Promise<{ status: number | undefined; body: string }> {
  return new Promise(function (resolve, reject) {
    const req = http.request({ hostname: '127.0.0.1', port: port, path: path, method: method, timeout: 1000 }, function (res) {
      let text = '';
      res.on('data', function (chunk: Buffer) { text += chunk.toString(); });
      res.on('end', function () { resolve({ status: res.statusCode, body: text }); });
    });
    req.on('timeout', function () { req.destroy(new Error('no answer')); });
    req.on('error', reject);
    req.end(body);
  });
}

async function signUp(username: string): Promise<{ token: string; userId: string }> {
  const reply = await request('POST', '/api/signup', JSON.stringify({ username: username, password: 'secret pass' }));
  assert.equal(reply.status, 200);
  return JSON.parse(reply.body) as { token: string; userId: string };
}

// A signed-in person in a room, with a pet.
async function personWithPet(username: string, roomId: string): Promise<{ win: Win; token: string; userId: string }> {
  const account = await signUp(username);
  const win = await connect();
  win.send({ type: 'join', token: account.token, roomId: roomId });
  await waitFor(win, function (msg) { return msg.type === 'joined'; });
  win.send({ type: 'pet', shape: 'cat' });
  await waitFor(win, function (msg) { return msg.type === 'pet'; });
  return { win: win, token: account.token, userId: account.userId };
}

async function overlay(token: string, roomId?: string): Promise<Win> {
  const win = await connect();
  win.send({ type: 'join', role: 'overlay', token: token, roomId: roomId });
  await waitFor(win, function (msg) { return msg.type === 'watching'; });
  return win;
}

function watched(win: Win): string | null | undefined {
  const msg = win.inbox.find(function (m) { return m.type === 'watching'; });
  return msg ? msg.roomId : undefined;
}

describe('a hosted server and strangers', { concurrency: 1 }, function () {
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

  afterEach(function () {
    assert.deepEqual(uncaught.splice(0), []);
  });

  after(function () {
    return new Promise(function (resolve) {
      for (const client of app.wss.clients) client.terminate();
      app.server.close(function () { resolve(undefined); });
    });
  });

  for (const path of ['/js/%', '/shared/%E0%A4%A', '/js/%00.js', '/shared/%00.js']) {
    test('a malformed address is refused: ' + path, async function () {
      assert.equal((await request('GET', path)).status, 400);
      assert.equal((await request('GET', '/info')).status, 200);
    });
  }

  for (const body of ['null', '5', '"text"', '[]', '{', '']) {
    test('a sign-in with a body that is not an account is refused: ' + JSON.stringify(body), async function () {
      const status = (await request('POST', '/api/login', body)).status || 0;
      assert.ok(status === 400 || status === 401, 'status was ' + status);
      assert.equal((await request('GET', '/info')).status, 200);
    });
  }

  test('a malformed WebSocket frame closes that window only', async function () {
    const other = await connect();
    const raw = net.connect(port, '127.0.0.1');
    const closed = new Promise(function (resolve) { raw.on('close', resolve); });
    raw.on('error', function () {});
    raw.write('GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
      + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
    await new Promise(function (resolve) { raw.once('data', resolve); });
    raw.resume();
    raw.end(Buffer.from([0x81, 0x01, 0x61]));   // a browser must mask its frames, and this one is not
    await closed;
    await pause(50);
    assert.equal(other.ws.readyState, WebSocket.OPEN);
    assert.equal((await request('GET', '/info')).status, 200);
  });

  test('a huge WebSocket message closes that window only', async function () {
    const other = await connect();
    const win = await connect();
    const code = new Promise<number>(function (resolve) { win.ws.on('close', resolve); });
    win.ws.send('x'.repeat(1024 * 1024));
    assert.equal(await Promise.race([code, pause(1000).then(function () { return 0; })]), 1009);
    assert.equal(other.ws.readyState, WebSocket.OPEN);
  });

  test('an overlay that has not signed in cannot watch a room by naming it', async function () {
    const ann = await personWithPet('ann_safe', 'ann-room');
    const spy = await overlay('', 'ann-room');
    assert.equal(watched(spy), null);

    ann.win.send({ type: 'pet', shape: 'cat', text: 'our plans' });
    await waitFor(ann.win, function (msg) { return msg.text === 'our plans'; });
    await pause(100);
    assert.equal(spy.inbox.some(function (msg) { return msg.type === 'snapshot' || msg.type === 'pet' || msg.type === 'send'; }), false);

    spy.send({ type: 'remove', id: ann.userId });
    await pause(100);
    assert.equal(ann.win.inbox.some(function (msg) { return msg.type === 'remove'; }), false);
  });

  test('a signed-in overlay cannot watch a room its account has not joined', async function () {
    await personWithPet('bob_safe', 'bob-room');
    const eve = await signUp('eve_safe');
    assert.equal(watched(await overlay(eve.token, 'bob-room')), null);
  });

  test('a signed-in overlay can name a room its account is in', async function () {
    const cat = await personWithPet('cat_safe', 'cat-room');
    assert.equal(watched(await overlay(cat.token, 'cat-room')), 'cat-room');
  });

  test('an overlay removes its own account\'s pet, but not a friend\'s', async function () {
    const dan = await personWithPet('dan_safe', 'dan-room');
    const fay = await personWithPet('fay_safe', 'dan-room');
    const danOverlay = await overlay(dan.token);
    assert.equal(watched(danOverlay), 'dan-room');

    danOverlay.send({ type: 'remove', id: fay.userId });
    await pause(100);
    assert.equal(fay.win.inbox.some(function (msg) { return msg.type === 'remove'; }), false);

    danOverlay.send({ type: 'remove', id: dan.userId });
    await waitFor(fay.win, function (msg) { return msg.type === 'remove' && msg.id === dan.userId; });
  });
});
