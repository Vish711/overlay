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
function request(method: string, path: string, body?: string): Promise<{ status: number | undefined; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise(function (resolve, reject) {
    const req = http.request({ hostname: '127.0.0.1', port: port, path: path, method: method, timeout: 1000 }, function (res) {
      let text = '';
      res.on('data', function (chunk: Buffer) { text += chunk.toString(); });
      res.on('end', function () { resolve({ status: res.statusCode, body: text, headers: res.headers }); });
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

// The first person with a label gets a random room. The next person with that label joins it.
const openedRooms = new Map<string, string>();

// A signed-in person in a room, with a pet.
async function personWithPet(username: string, label: string): Promise<{ win: Win; token: string; userId: string }> {
  const account = await signUp(username);
  const known = openedRooms.get(label) || '';
  const win = await connect();
  win.send({ type: 'join', token: account.token, roomId: known });
  const joined = await waitFor(win, function (msg) { return msg.type === 'joined'; });
  if (!known && joined.roomId) openedRooms.set(label, joined.roomId);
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
    const spy = await overlay('', openedRooms.get('ann-room'));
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
    assert.equal(watched(await overlay(eve.token, openedRooms.get('bob-room'))), null);
  });

  test('a signed-in overlay can name a room its account is in', async function () {
    const cat = await personWithPet('cat_safe', 'cat-room');
    const catRoom = openedRooms.get('cat-room');
    assert.equal(watched(await overlay(cat.token, catRoom)), catRoom);
  });

  test('an overlay that starts watching a room is told who is in it, and not told about overlays', async function () {
    const kit = await personWithPet('kit_safe', 'kit-room');
    const lee = await personWithPet('lee_safe', 'kit-room');
    const kitOverlay = await overlay(kit.token);
    const presence = await waitFor(kitOverlay, function (msg) { return msg.type === 'presence'; });
    const ids = (presence.users || []).map(function (user) { return user.id; }).sort();
    assert.deepEqual(ids, [kit.userId, lee.userId].sort());
  });

  test('an overlay removes its own account\'s pet, but not a friend\'s', async function () {
    const dan = await personWithPet('dan_safe', 'dan-room');
    const fay = await personWithPet('fay_safe', 'dan-room');
    const danOverlay = await overlay(dan.token);
    assert.equal(watched(danOverlay), openedRooms.get('dan-room'));

    danOverlay.send({ type: 'remove', id: fay.userId });
    await pause(100);
    assert.equal(fay.win.inbox.some(function (msg) { return msg.type === 'remove'; }), false);

    danOverlay.send({ type: 'remove', id: dan.userId });
    await waitFor(fay.win, function (msg) { return msg.type === 'remove' && msg.id === dan.userId; });
  });

  test('a page cannot be framed, and only this site\'s scripts can run', async function () {
    const page = await request('GET', '/');
    assert.equal(page.status, 200);
    assert.equal(page.headers['x-frame-options'], 'DENY');
    assert.equal(page.headers['x-content-type-options'], 'nosniff');
    const policy = String(page.headers['content-security-policy'] || '');
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /script-src 'self'/);
    const info = await request('GET', '/info');
    assert.equal(info.headers['x-frame-options'], 'DENY');
    assert.equal((await request('GET', '/info')).status, 200);
  });

  // The chat box floats over other apps, so a line must not pass for something else.
  test('a chat line and a pet name lose characters that reverse or hide text', async function () {
    const gus = await personWithPet('gus_safe', 'gus-room');
    const hal = await personWithPet('hal_safe', 'gus-room');
    gus.win.send({ type: 'pet', shape: 'cat', name: 'Sys‮tem', text: 'pay​pal ⁦login⁩' });
    const line = await waitFor(hal.win, function (msg) { return msg.type === 'send' && msg.userId === gus.userId; });
    assert.equal(line.text, 'paypal login');
    assert.equal(line.pet && line.pet.name, 'System');
  });

  test('picking a new animal does not send the last line to the room again', async function () {
    const max = await personWithPet('max_safe', 'max-room');
    const ned = await personWithPet('ned_safe', 'max-room');
    max.win.send({ type: 'pet', shape: 'cat', text: 'hello all' });
    await waitFor(ned.win, function (msg) { return msg.type === 'pet' && msg.text === 'hello all'; });
    ned.win.inbox.length = 0;

    max.win.send({ type: 'pet', shape: 'dog' });
    const changed = await waitFor(ned.win, function (msg) { return msg.type === 'pet' && msg.shape === 'dog'; });
    assert.equal(changed.text, '');
    await pause(100);
    assert.equal(ned.win.inbox.some(function (msg) { return msg.text === 'hello all'; }), false);
  });

  test('coming back to a room does not show a line that was said before you left', async function () {
    const pia = await personWithPet('pia_safe', 'pia-room');
    const quin = await personWithPet('quin_safe', 'pia-room');
    pia.win.send({ type: 'pet', shape: 'cat', text: 'see you later' });
    await waitFor(quin.win, function (msg) { return msg.type === 'pet' && msg.text === 'see you later'; });

    // Quin logs out, which closes the room socket, then signs back in to the same room.
    quin.win.ws.close();
    await waitFor(pia.win, function (msg) { return msg.type === 'user_left'; });
    const back = await connect();
    back.send({ type: 'join', token: quin.token, roomId: openedRooms.get('pia-room') || '' });
    const snap = await waitFor(back, function (msg) { return msg.type === 'snapshot'; });
    const piaPet = (snap.pets || []).find(function (p) { return p.userId === pia.userId; });
    assert.ok(piaPet, 'Pia\'s pet is still in the room');
    assert.equal(piaPet.text, '');
    await pause(100);
    assert.equal(back.inbox.some(function (msg) { return msg.text === 'see you later'; }), false);
    back.ws.close();
  });

  test('the same line, a mashed line, and two links stay with the sender', async function () {
    const ada = await personWithPet('ada_spam', 'spam-room');
    const bea = await personWithPet('bea_spam', 'spam-room');
    ada.win.send({ type: 'pet', shape: 'cat', text: 'Hello' });
    ada.win.send({ type: 'pet', shape: 'cat', text: 'HELLO' });
    ada.win.send({ type: 'pet', shape: 'cat', text: 'hello' });
    await waitFor(ada.win, function (msg) { return msg.type === 'error' && msg.text === 'You already said that.'; });
    await pause(100);
    const hellos = bea.win.inbox.filter(function (msg) {
      return msg.type === 'send' && msg.userId === ada.userId && (msg.text || '').toLowerCase() === 'hello';
    });
    assert.equal(hellos.length, 2);
    assert.equal(bea.win.inbox.some(function (msg) { return msg.type === 'error'; }), false);

    ada.win.send({ type: 'pet', shape: 'cat', text: 'aaaaaaaa' });
    await waitFor(ada.win, function (msg) { return msg.type === 'error' && msg.text === 'That line is just the same character.'; });
    ada.win.send({ type: 'pet', shape: 'cat', text: 'see https://one.test/a and https://two.test/b' });
    await waitFor(ada.win, function (msg) { return msg.type === 'error' && msg.text === 'Send one link at a time.'; });
    await pause(100);
    assert.equal(bea.win.inbox.some(function (msg) { return msg.text === 'aaaaaaaa'; }), false);
    assert.equal(bea.win.inbox.some(function (msg) { return (msg.text || '').indexOf('two.test') !== -1; }), false);

    // Still in the room: a normal line, and one link, both arrive for the friend.
    ada.win.send({ type: 'pet', shape: 'cat', text: 'see https://one.test/a' });
    await waitFor(bea.win, function (msg) { return msg.type === 'send' && msg.text === 'see https://one.test/a'; });
    ada.win.send({ type: 'pet', shape: 'cat', text: 'a different line' });
    await waitFor(bea.win, function (msg) { return msg.type === 'send' && msg.text === 'a different line'; });
  });

  test('a window that floods the chat is slowed down, and only it is told', async function () {
    const ida = await personWithPet('ida_safe', 'ida-room');
    const jon = await personWithPet('jon_safe', 'ida-room');
    for (let i = 0; i < 8; i++) ida.win.send({ type: 'pet', shape: 'cat', text: 'spam ' + i });
    await waitFor(ida.win, function (msg) { return msg.type === 'error' && /slow down/i.test(msg.text || ''); });
    await pause(100);
    const heard = jon.win.inbox.filter(function (msg) { return msg.type === 'send' && msg.userId === ida.userId; });
    assert.equal(heard.length, 5);
    assert.equal(jon.win.inbox.some(function (msg) { return msg.type === 'error'; }), false);
  });
});
