import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createOverlayServer } from '../src/main/server.js';
import { openMemoryStore } from './memory-store.js';
import type { RoomMessage } from '../../shared/types.js';

// Each test file gets its own empty in-memory database.
const app = createOverlayServer({ store: openMemoryStore() });
let port = 0;

interface Inbox {
  send: (data: string) => void;
  inbox: RoomMessage[];
  close: () => void;
}

function connect(): Promise<Inbox> {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const box: Inbox = {
      inbox: [],
      send: function (data: string) { ws.send(data); },
      close: function () { ws.close(); }
    };
    ws.on('message', function (data) {
      box.inbox.push(JSON.parse(data.toString()) as RoomMessage);
    });
    ws.on('open', function () { resolve(box); });
    ws.on('error', reject);
  });
}

function matches(pred: string | ((msg: RoomMessage) => boolean), msg: RoomMessage): boolean {
  if (typeof pred === 'function') return pred(msg);
  return msg.type === pred;
}

function waitFor(ws: Inbox, pred: string | ((msg: RoomMessage) => boolean), ms?: number): Promise<RoomMessage> {
  return new Promise(function (resolve, reject) {
    const start = Date.now();
    const timer = setInterval(function () {
      for (let i = 0; i < ws.inbox.length; i++) {
        if (matches(pred, ws.inbox[i])) {
          clearInterval(timer);
          resolve(ws.inbox[i]);
          return;
        }
      }
      if (Date.now() - start > (ms || 1000)) {
        clearInterval(timer);
        reject(new Error('no match in ' + JSON.stringify(ws.inbox)));
      }
    }, 15);
  });
}

function get(urlPath: string): Promise<{ status: number | undefined; body: string }> {
  return new Promise(function (resolve, reject) {
    http.get({ hostname: '127.0.0.1', port: port, path: urlPath }, function (res) {
      const chunks: Buffer[] = [];
      res.on('data', function (chunk: Buffer) { chunks.push(chunk); });
      res.on('end', function () {
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') });
      });
    }).on('error', reject);
  });
}

// Sends a JSON body to the server and returns the status and the parsed reply.
interface Reply { status: number | undefined; data: { token?: string; userId?: string; username?: string; error?: string } }

function post(urlPath: string, body: unknown): Promise<Reply> {
  return new Promise(function (resolve, reject) {
    const payload = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port: port,
      path: urlPath,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, function (res) {
      const chunks: Buffer[] = [];
      res.on('data', function (chunk: Buffer) { chunks.push(chunk); });
      res.on('end', function () {
        resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

// Makes an account and returns its sign-in token and user id.
async function signUp(username: string): Promise<{ token: string; userId: string }> {
  const reply = await post('/api/signup', { username: username, password: 'secret pass' });
  assert.equal(reply.status, 200);
  return { token: reply.data.token || '', userId: reply.data.userId || '' };
}

// The message a browser window sends to join a room.
function joinMsg(token: string, roomId: string, extra?: Record<string, unknown>): string {
  return JSON.stringify(Object.assign({ type: 'join', token: token, roomId: roomId }, extra || {}));
}

// Blank room id asks the server for a new one. A second person joins that id.
async function enter(token: string, roomId: string): Promise<{ win: Inbox; roomId: string }> {
  const win = await connect();
  win.send(joinMsg(token, roomId));
  const joined = await waitFor(win, 'joined');
  return { win: win, roomId: joined.roomId || '' };
}

describe('browser server', { concurrency: 1 }, function () {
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

  test('the pages are served in the browser', async function () {
    const home = await get('/');
    const overlay = await get('/overlay');
    const blocked = await get('/js/..%2Fmain%2Fserver.js');
    assert.equal(home.status, 200);
    assert.ok(home.body.indexOf('id="stage"') !== -1);
    assert.equal(overlay.status, 200);
    assert.ok(overlay.body.indexOf('id="overlay"') !== -1);
    assert.equal(blocked.status, 403);
  });

  test('sign-up gives a token, and login works only with the right password', async function () {
    const made = await post('/api/signup', { username: 'login_test', password: 'secret pass' });
    assert.equal(made.status, 200);
    assert.ok(made.data.token && made.data.userId);

    // Usernames ignore capital letters, so this is the same account.
    const good = await post('/api/login', { username: 'LOGIN_TEST', password: 'secret pass' });
    assert.equal(good.status, 200);
    assert.equal(good.data.userId, made.data.userId);

    const wrong = await post('/api/login', { username: 'login_test', password: 'wrong guess' });
    assert.equal(wrong.status, 401);

    const taken = await post('/api/signup', { username: 'login_test', password: 'secret pass' });
    assert.equal(taken.status, 400);
    assert.match(taken.data.error || '', /taken/);
  });

  test('a sign-up with a bad name or a short password is refused', async function () {
    const badName = await post('/api/signup', { username: 'no spaces', password: 'secret pass' });
    assert.equal(badName.status, 400);
    const short = await post('/api/signup', { username: 'okname_1', password: 'short' });
    assert.equal(short.status, 400);
    const noBody = await post('/api/signup', {});
    assert.equal(noBody.status, 400);
  });

  test('joining a room needs a sign-in token', async function () {
    const who = await connect();
    who.send(JSON.stringify({ type: 'join', roomId: 'gate', name: 'Nobody' }));
    const refused = await waitFor(who, 'error');
    assert.match(refused.text || '', /Sign in/);
    who.close();
  });

  test('a pet sent by one person arrives for the other and for the pet window', async function () {
    const overlay = await connect();
    overlay.send(JSON.stringify({ type: 'join', role: 'overlay' }));
    const idle = await waitFor(overlay, 'watching');
    assert.equal(idle.roomId, null);

    const ada = await signUp('ada_pets');
    const adaEntered = await enter(ada.token, '');
    const adaWin = adaEntered.win;
    const room = adaEntered.roomId;
    assert.match(room, /^room-[0-9a-f]{24}$/);
    const joined = adaWin.inbox.find(function (msg) { return msg.type === 'joined'; });
    assert.equal(joined && joined.userId, ada.userId);
    // The name comes from the account, not from what the browser sent.
    assert.equal(joined && joined.name, 'ada_pets');

    const watching = await waitFor(overlay, function (msg) {
      return msg.type === 'watching' && msg.roomId === room;
    });
    assert.equal(watching.roomId, room);

    const bea = await signUp('bea_pets');
    const beaEntered = await enter(bea.token, room);
    const beaWin = beaEntered.win;
    const presence = await waitFor(beaWin, function (msg) {
      return msg.type === 'presence' && !!msg.users && msg.users.length === 2;
    });
    const users = presence.users || [];
    for (let i = 0; i < users.length; i++) {
      assert.notEqual(users[i].name, 'overlay');
    }

    adaWin.send(JSON.stringify({
      type: 'pet',
      text: 'hello from ada',
      name: 'Cat',
      shape: 'cat',
      color: '#ff6b6b'
    }));

    const onBea = await waitFor(beaWin, 'pet');
    const onAda = await waitFor(adaWin, 'pet');
    const onOverlay = await waitFor(overlay, 'pet');
    assert.equal(onBea.text, 'hello from ada');
    assert.equal(onBea.shape, 'cat');
    assert.equal(onBea.userName, 'ada_pets');
    assert.equal(onBea.id, ada.userId);
    assert.equal(onAda.id, onBea.id);
    assert.equal(onOverlay.id, onBea.id);

    const chat = await waitFor(beaWin, 'send');
    assert.equal(chat.text, 'hello from ada');
    assert.equal(chat.pet && chat.pet.name, 'Cat');

    adaWin.send(JSON.stringify({ type: 'remove', all: true }));
    const removed = await waitFor(beaWin, 'remove');
    assert.equal(removed.all, true);
    assert.equal(removed.userId, ada.userId);
  });

  test('a line to one person stays between those two', async function () {
    const ann = await signUp('ann_whisper');
    const annEntered = await enter(ann.token, '');
    const annWin = annEntered.win;
    const room = annEntered.roomId;

    const bob = await signUp('bob_whisper');
    const bobEntered = await enter(bob.token, room);
    const bobWin = bobEntered.win;
    await waitFor(bobWin, function (msg) {
      return msg.type === 'presence' && !!msg.users && msg.users.length === 2;
    });

    const cam = await signUp('cam_whisper');
    const camEntered = await enter(cam.token, room);
    const camWin = camEntered.win;
    await waitFor(camWin, function (msg) {
      return msg.type === 'presence' && !!msg.users && msg.users.length === 3;
    });

    annWin.send(JSON.stringify({
      type: 'pet',
      text: 'sit please',
      name: 'Cat',
      shape: 'cat',
      color: '#ff6b6b',
      to: bob.userId
    }));

    const onBob = await waitFor(bobWin, function (msg) {
      return msg.type === 'pet' && msg.text === 'sit please';
    });
    assert.equal(onBob.to, bob.userId);
    assert.equal(onBob.toName, 'bob_whisper');
    assert.equal(onBob.action, 'sit');
    assert.equal(typeof onBob.anim, 'number');
    assert.ok(onBob.anim !== undefined && onBob.anim >= 0 && onBob.anim < 10);
    assert.equal(typeof onBob.effect, 'boolean');

    const onAnn = await waitFor(annWin, function (msg) {
      return msg.type === 'send' && msg.text === 'sit please';
    });
    assert.equal(onAnn.action, 'sit');

    await new Promise(function (resolve) { setTimeout(resolve, 250); });
    for (let i = 0; i < camWin.inbox.length; i++) {
      assert.notEqual(camWin.inbox[i].text, 'sit please');
    }
  });

  test('the same account cannot be open twice in one room', async function () {
    const dup = await signUp('dup_user');
    const firstEntered = await enter(dup.token, '');
    const first = firstEntered.win;
    const room = firstEntered.roomId;

    const second = await connect();
    second.send(joinMsg(dup.token, room));
    const refused = await waitFor(second, 'error');
    assert.match(refused.text || '', /another window/);

    // Once the first window is gone, that room is closed. A new blank join still works.
    first.close();
    await new Promise(function (resolve) { setTimeout(resolve, 150); });
    second.send(joinMsg(dup.token, ''));
    const joined = await waitFor(second, 'joined');
    assert.match(joined.roomId || '', /^room-[0-9a-f]{24}$/);
    second.close();
  });

  test('boxes are saved for each account and sent to all of its windows', async function () {
    const ed = await signUp('ed_boxes');
    const edEntered = await enter(ed.token, '');
    const edWin = edEntered.win;
    const room = edEntered.roomId;
    const start = await waitFor(edWin, 'boxes');
    assert.deepEqual(start.boxes, []);

    edWin.send(JSON.stringify({ type: 'box-add', box: { x: 10, y: 20, w: 100, h: 50 } }));
    const added = await waitFor(edWin, function (msg) {
      return msg.type === 'boxes' && !!msg.boxes && msg.boxes.length === 1;
    });
    const boxId = (added.boxes || [])[0].id;
    assert.equal((added.boxes || [])[0].w, 100);

    // Ed's overlay, signed in with the same token, gets the same box.
    const edOverlay = await connect();
    edOverlay.send(JSON.stringify({ type: 'join', role: 'overlay', token: ed.token }));
    const overlayBoxes = await waitFor(edOverlay, function (msg) {
      return msg.type === 'boxes' && !!msg.boxes && msg.boxes.length === 1;
    });
    assert.equal((overlayBoxes.boxes || [])[0].id, boxId);

    // Another account sees none of Ed's boxes, and cannot remove them.
    const ann = await signUp('ann_boxes');
    const annEntered = await enter(ann.token, room);
    const annWin = annEntered.win;
    const annStart = await waitFor(annWin, 'boxes');
    assert.deepEqual(annStart.boxes, []);
    annWin.send(JSON.stringify({ type: 'box-remove', id: boxId }));
    await new Promise(function (resolve) { setTimeout(resolve, 100); });
    const edStillEntered = await enter(ed.token, '');
    const edStill = edStillEntered.win;
    const stillThere = await waitFor(edStill, 'boxes');
    assert.equal((stillThere.boxes || []).length, 1);

    // Ed removes his box. Both of his windows hear that the list is empty.
    edWin.send(JSON.stringify({ type: 'box-remove', id: boxId }));
    await waitFor(edOverlay, function (msg) {
      return msg.type === 'boxes' && !!msg.boxes && msg.boxes.length === 0;
    });
    await waitFor(edWin, function (msg) {
      return msg.type === 'boxes' && !!msg.boxes && msg.boxes.length === 0;
    });
  });

  test('a signed-in window gets its boxes without joining a room', async function () {
    const kim = await signUp('kim_boxes');
    const win = await connect();
    win.send(JSON.stringify({ type: 'account', token: kim.token }));
    const start = await waitFor(win, 'boxes');
    assert.deepEqual(start.boxes, []);

    win.send(JSON.stringify({ type: 'box-add', box: { x: 5, y: 5, w: 60, h: 40 } }));
    const added = await waitFor(win, function (msg) {
      return msg.type === 'boxes' && !!msg.boxes && msg.boxes.length === 1;
    });
    assert.equal((added.boxes || [])[0].w, 60);

    // Another window of the same person, still outside a room, sees the box.
    const again = await connect();
    again.send(JSON.stringify({ type: 'account', token: kim.token }));
    const seen = await waitFor(again, 'boxes');
    assert.equal((seen.boxes || []).length, 1);

    // Signing out unties the window, so a later box is not saved to Kim.
    win.send(JSON.stringify({ type: 'account', token: '' }));
    win.send(JSON.stringify({ type: 'box-add', box: { x: 9, y: 9, w: 30, h: 30 } }));
    await new Promise(function (resolve) { setTimeout(resolve, 100); });
    const check = await connect();
    check.send(JSON.stringify({ type: 'account', token: kim.token }));
    const after = await waitFor(check, 'boxes');
    assert.equal((after.boxes || []).length, 1);

    win.close();
    again.close();
    check.close();
  });

  test('a home saved by one window reaches all of that account\'s windows', async function () {
    const hal = await signUp('hal_homes');
    const entered = await enter(hal.token, '');
    const win = entered.win;
    const start = await waitFor(win, 'homes');
    assert.deepEqual(start.homes, []);

    win.send(JSON.stringify({ type: 'home-set', home: { slot: 2, x: 0.4, y: 0.6 } }));
    const saved = await waitFor(win, function (msg) {
      return msg.type === 'homes' && !!msg.homes && msg.homes.length === 1;
    });
    assert.deepEqual((saved.homes || [])[0], { slot: 2, x: 0.4, y: 0.6 });

    // A slot out of range is refused.
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 9, x: 0.4, y: 0.6 } }));
    const refused = await waitFor(win, 'error');
    assert.match(refused.text || '', /not valid/);
    win.close();
  });

  test('a window in a room with homes gets a round of routes', async function () {
    const rex = await signUp('rex_round');
    const win = await connect();
    win.send(JSON.stringify({ type: 'account', token: rex.token, screen: { width: 200, height: 100 } }));
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 0, x: 0.1, y: 0.5 } }));
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 1, x: 0.85, y: 0.5 } }));
    win.send(joinMsg(rex.token, ''));

    const sent = await waitFor(win, function (msg) { return msg.type === 'round'; });
    const round = sent.round!;
    assert.equal(round.endTick, 7);
    const route = round.routes.find(function (r) { return r.petId === rex.userId; })!;
    assert.deepEqual(route.cells[0], { col: 1, row: 2 });
    assert.deepEqual(route.cells[route.cells.length - 1], { col: 8, row: 2 });
    win.close();
  });

  test('a box drawn on a walking pet starts a new round at once, from outside the box', async function () {
    const zed = await signUp('zed_box_round');
    const win = await connect();
    win.send(JSON.stringify({ type: 'account', token: zed.token, screen: { width: 200, height: 100 } }));
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 0, x: 0.1, y: 0.5 } }));
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 1, x: 0.85, y: 0.5 } }));
    win.send(joinMsg(zed.token, ''));
    const first = (await waitFor(win, 'round')).round!;
    // Without a box change, the next round would come when this one ends.
    const endsAt = Date.now() + first.endTick * first.tickMs;
    assert.deepEqual(first.routes[0].cells[0], { col: 1, row: 2 });

    // A second window of Zed's, signed in but not in a room, walks no rounds.
    const spare = await connect();
    spare.send(JSON.stringify({ type: 'account', token: zed.token }));
    await waitFor(spare, 'boxes');

    // A box over the left three columns (pixels 0 to 59), right where the pet is starting out.
    const rounds = win.inbox.filter(function (m) { return m.type === 'round'; }).length;
    win.send(JSON.stringify({ type: 'box-add', box: { x: 0, y: 0, w: 60, h: 100 } }));
    const second = (await waitFor(win, function (msg) {
      return msg.type === 'round' && win.inbox.filter(function (m) { return m.type === 'round'; }).indexOf(msg) >= rounds;
    }, 1500)).round!;
    assert.ok(Date.now() < endsAt, 'the new round came before the old one would have ended');

    const route = second.routes.find(function (r) { return r.petId === zed.userId; })!;
    // The pet was in column 1 or 2. The closest free square is in column 3, same row.
    assert.deepEqual(route.cells[0], { col: 3, row: 2 });
    for (const cell of route.cells) assert.ok(cell.col >= 3, 'stepped into the box at ' + JSON.stringify(cell));

    await new Promise(function (resolve) { setTimeout(resolve, 100); });
    assert.equal(spare.inbox.some(function (m) { return m.type === 'round'; }), false);
    win.close();
    spare.close();
  });

  test('a window is warned when its room has more pets than homes', async function () {
    const tom = await signUp('tom_short');
    const tomEntered = await enter(tom.token, '');
    const tomWin = tomEntered.win;

    const kim = await signUp('kim_short');
    const win = await connect();
    win.send(JSON.stringify({ type: 'account', token: kim.token, screen: { width: 200, height: 100 } }));
    win.send(JSON.stringify({ type: 'home-set', home: { slot: 0, x: 0.1, y: 0.5 } }));
    win.send(joinMsg(kim.token, tomEntered.roomId));

    const warning = await waitFor(win, function (msg) {
      return msg.type === 'error' && /You have 1 home/.test(msg.text || '');
    });
    assert.match(warning.text!, /Set 1 more home/);
    win.close();
    tomWin.close();
  });

  test('a box with bad numbers is refused', async function () {
    const bad = await signUp('bad_boxes');
    const entered = await enter(bad.token, '');
    const win = entered.win;
    win.send(JSON.stringify({ type: 'box-add', box: { x: 1, y: 1, w: -5, h: 20 } }));
    const refused = await waitFor(win, 'error');
    assert.match(refused.text || '', /not valid/);
  });

  test('junk input does not kill the room', async function () {
    const junk = await signUp('junk_user');
    const entered = await enter(junk.token, '');
    const win = entered.win;
    win.send('this is not json');
    win.send(JSON.stringify({ type: 'send', text: 'still here' }));
    const chat = await waitFor(win, function (msg) {
      return msg.type === 'send' && msg.text === 'still here';
    });
    assert.equal(chat.text, 'still here');
  });
});
