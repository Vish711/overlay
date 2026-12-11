// Cybersecurity checks: a password that is too easy or includes the username,
// a pause after five wrong passwords, a long password, a short room id, too many rooms,
// a pause after five sign-ups, a full room, and a sign-out that deletes the token.
// Each refusal answers with a sentence and leaves the server up.
// The server here uses the in-memory store, so these tests never touch Firestore.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createOverlayServer, MAX_ROOMS } from '../src/main/server.js';
import { openMemoryStore } from './memory-store.js';
import { createAccount, createSession, accountForToken } from '../src/backend/accounts.js';
import type { RoomMessage } from '../../shared/types.js';

const app = createOverlayServer({ store: openMemoryStore() });
let port = 0;

interface Inbox {
  send: (data: string) => void;
  inbox: RoomMessage[];
  close: () => void;
}

function connect(at?: number): Promise<Inbox> {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket('ws://127.0.0.1:' + (at === undefined ? port : at));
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

interface Reply { status: number | undefined; data: { token?: string; userId?: string; error?: string } }

function post(urlPath: string, body: unknown, at?: number): Promise<Reply> {
  return new Promise(function (resolve, reject) {
    const payload = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port: at === undefined ? port : at,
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

function get(urlPath: string, at?: number): Promise<{ status: number }> {
  return new Promise(function (resolve, reject) {
    const req = http.get({ hostname: '127.0.0.1', port: at === undefined ? port : at, path: urlPath }, function (res) {
      res.resume();
      res.on('end', function () { resolve({ status: res.statusCode || 0 }); });
    });
    req.on('error', reject);
  });
}

// A refused check must not take the server down. The page still has to load.
async function stillUp(): Promise<void> {
  assert.equal((await get('/info')).status, 200);
}

async function signUp(username: string): Promise<{ token: string; userId: string }> {
  const reply = await post('/api/signup', { username: username, password: 'secret pass' });
  assert.equal(reply.status, 200);
  return { token: reply.data.token || '', userId: reply.data.userId || '' };
}

function joinMsg(token: string, roomId: string): string {
  return JSON.stringify({ type: 'join', token: token, roomId: roomId });
}

describe('cybersecurity', { concurrency: 1 }, function () {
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

  // The password contains the username, so sign-up is refused.
  // Capitals do not make them different. This calls the in-memory store directly.
  // No token comes back, and the same name can still be created with a real phrase.
  test('a password cannot include the username', async function () {
    const db = openMemoryStore();
    await assert.rejects(createAccount(db, 'password1', 'password1'), /cannot include your username/);
    await assert.rejects(createAccount(db, 'Password1', 'password1'), /cannot include your username/);
    const reply = await post('/api/signup', { username: 'password1', password: 'password1' });
    assert.equal(reply.status, 400);
    assert.equal(reply.data.error, 'The password cannot include your username.');
    assert.equal(reply.data.token, undefined);
    const login = await post('/api/login', { username: 'password1', password: 'password1' });
    assert.equal(login.status, 401);
    const made = await post('/api/signup', { username: 'password1', password: 'secret pass' });
    assert.equal(made.status, 200);
    await stillUp();
  });

  // A listed word, aaaa, and 1234 are refused. A phrase with a symbol and an emoji is not.
  // The refusal is a sentence. The account is not created, and a later sign-up still works.
  test('an easy password is refused, and a phrase is allowed', async function () {
    const easy = 'That password is too easy to guess.';
    const word = await post('/api/signup', { username: 'easy_user', password: 'sunshine' });
    assert.equal(word.status, 400);
    assert.equal(word.data.error, easy);
    assert.equal(word.data.token, undefined);
    const same = await post('/api/signup', { username: 'easy_user', password: 'aaaaaaaa' });
    assert.equal(same.status, 400);
    assert.equal(same.data.error, easy);
    const seq = await post('/api/signup', { username: 'easy_user', password: '12345678' });
    assert.equal(seq.status, 400);
    assert.equal(seq.data.error, easy);
    const brand = await post('/api/signup', { username: 'easy_user', password: 'motto motto pet' });
    assert.equal(brand.status, 400);
    assert.equal(brand.data.error, 'The password cannot include MottoMotto.');
    const ok = await post('/api/signup', { username: 'easy_user', password: 'my hippo 🐴' });
    assert.equal(ok.status, 200);
    const again = await post('/api/login', { username: 'easy_user', password: 'my hippo 🐴' });
    assert.equal(again.status, 200);
    await stillUp();
  });

  // 72 characters is allowed. One more is refused, and it is not hashed as a wrong login.
  test('a password longer than 72 characters is refused', async function () {
    const tooLong = 'a'.repeat(73);
    const reply = await post('/api/signup', { username: 'long_user', password: tooLong });
    assert.equal(reply.status, 400);
    assert.equal(reply.data.error, 'Passwords can be at most 72 characters.');
    const login = await post('/api/login', { username: 'long_user', password: tooLong });
    assert.equal(login.status, 400);
    assert.equal(login.data.error, 'Passwords can be at most 72 characters.');
    const ok = await post('/api/signup', { username: 'long_user', password: 'secret pass '.repeat(6) });
    assert.equal(ok.status, 200);
    await stillUp();
  });

  // Five wrong passwords are refused as wrong. The sixth is told to wait a minute.
  test('five wrong passwords pause the next try', async function () {
    await signUp('lock_user');
    for (let i = 0; i < 5; i++) {
      const wrong = await post('/api/login', { username: 'lock_user', password: 'not the password' });
      assert.equal(wrong.status, 401);
    }
    const paused = await post('/api/login', { username: 'lock_user', password: 'secret pass' });
    assert.equal(paused.status, 429);
    assert.equal(paused.data.error, 'Try again in a minute.');
    await stillUp();
  });

  // Sign-out has to delete the saved token. A copy of it must not still sign in.
  // This one calls the in-memory store directly, so no database is involved.
  test('signing out deletes the token', async function () {
    const db = openMemoryStore();
    const account = await createAccount(db, 'leaver', 'correct horse');
    const token = await createSession(db, account.id);
    assert.equal((await accountForToken(db, token))?.id, account.id);
    await db.deleteSession(token);
    assert.equal(await accountForToken(db, token), null);
  });

  // Six homes, six people. The seventh account is told the room is full,
  // and the six who got in are still listed.
  test('a seventh person cannot join a full room', async function () {
    const windows: Inbox[] = [];
    let room = '';
    for (let i = 0; i < 6; i++) {
      const person = await signUp('full_' + i);
      const win = await connect();
      win.send(joinMsg(person.token, room));
      const joined = await waitFor(win, 'joined');
      if (!room) room = joined.roomId || '';
      windows.push(win);
    }
    const extra = await signUp('full_extra');
    const extraWin = await connect();
    extraWin.send(joinMsg(extra.token, room));
    const refused = await waitFor(extraWin, 'error');
    assert.equal(refused.text, 'This room is full (6 people).');
    await stillUp();
    const present = await waitFor(windows[0], function (msg) {
      return msg.type === 'presence' && !!msg.users && msg.users.length === 6;
    });
    assert.equal((present.users || []).length, 6);
    for (let i = 0; i < windows.length; i++) windows[i].close();
    extraWin.close();
  });

  // Logging in again replaces the token. A window still holding the old one is signed out,
  // and a line from it does not reach the room. The new token still joins.
  test('a new sign-in stops a copied token', async function () {
    const ada = await signUp('ada_token');
    const bea = await signUp('bea_token');
    const adaWin = await connect();
    adaWin.send(joinMsg(ada.token, ''));
    const opened = await waitFor(adaWin, 'joined');
    const beaWin = await connect();
    beaWin.send(joinMsg(bea.token, opened.roomId || ''));
    await waitFor(beaWin, 'joined');

    const again = await post('/api/login', { username: 'ada_token', password: 'secret pass' });
    assert.equal(again.status, 200);
    const kicked = await waitFor(adaWin, 'signed-out');
    assert.equal(kicked.token, ada.token);

    adaWin.send(JSON.stringify({ type: 'pet', shape: 'cat', text: 'still me' }));
    await new Promise(function (resolve) { setTimeout(resolve, 80); });
    assert.equal(beaWin.inbox.some(function (msg) { return msg.text === 'still me'; }), false);

    adaWin.send(joinMsg(ada.token, opened.roomId || ''));
    const refused = await waitFor(adaWin, 'error');
    assert.equal(refused.text, 'Sign in before you join a room.');

    const before = adaWin.inbox.length;
    adaWin.send(joinMsg(again.data.token || '', opened.roomId || ''));
    const back = await waitFor(adaWin, function (msg) {
      return msg.type === 'joined' && adaWin.inbox.indexOf(msg) >= before;
    });
    assert.equal(back.roomId, opened.roomId);
    await stillUp();
    adaWin.close();
    beaWin.close();
  });

  // After sign-out the same token is refused, the same as if they never signed in.
  test('signing out makes the old token useless', async function () {
    const who = await signUp('logout_user');
    const win = await connect();
    win.send(JSON.stringify({ type: 'logout', token: who.token }));
    await waitFor(win, 'signed-out');
    win.send(joinMsg(who.token, 'after-logout'));
    const refused = await waitFor(win, 'error');
    assert.equal(refused.text, 'Sign in before you join a room.');
    await stillUp();
    win.close();
  });

  // A word does not open a room. A blank id gets one the server names.
  // A guess that looks real, but is not open, does not kick them out.
  test('a word is refused, and a blank room id still joins', async function () {
    const who = await signUp('room_id_user');
    const win = await connect();
    win.send(joinMsg(who.token, ''));
    const opened = await waitFor(win, 'joined');
    assert.match(opened.roomId || '', /^room-[0-9a-f]{24}$/);
    win.send(joinMsg(who.token, 'test'));
    const refused = await waitFor(win, 'error');
    assert.equal(refused.text, 'Leave the box blank for a new room, or paste the room id you were given.');
    // Still in the room they already joined. A line from here still goes out.
    win.send(JSON.stringify({ type: 'pet', text: 'still in', name: 'Cat', shape: 'cat', color: '#ff6b6b' }));
    const line = await waitFor(win, function (msg) { return msg.type === 'pet' && msg.text === 'still in'; });
    assert.equal(line.text, 'still in');
    win.send(joinMsg(who.token, 'room-' + 'a'.repeat(24)));
    const closed = await waitFor(win, function (msg) {
      return msg.type === 'error' && msg.text === 'That room is not open.';
    });
    assert.equal(closed.text, 'That room is not open.');
    win.send(JSON.stringify({ type: 'pet', text: 'still here', name: 'Cat', shape: 'cat', color: '#ff6b6b' }));
    const again = await waitFor(win, function (msg) { return msg.type === 'pet' && msg.text === 'still here'; });
    assert.equal(again.text, 'still here');
    await stillUp();
    win.close();
  });

  // This server counts sign-ups, the way the hosted app does.
  // A bad sign-up does not count. The sixth new account is told to wait.
  test('five sign-ups from one address pause the next one', async function () {
    const extra = createOverlayServer({ store: openMemoryStore(), limitSignups: true });
    const extraPort = await new Promise<number>(function (resolve) {
      extra.server.listen(0, '127.0.0.1', function () {
        const address = extra.server.address();
        if (!address || typeof address === 'string') throw new Error('no port');
        resolve(address.port);
      });
    });
    try {
      const bad = await post('/api/signup', { username: 'su_bad', password: 'short' }, extraPort);
      assert.equal(bad.status, 400);
      for (let i = 0; i < 5; i++) {
        const ok = await post('/api/signup', { username: 'su_' + i, password: 'secret pass' }, extraPort);
        assert.equal(ok.status, 200);
      }
      const paused = await post('/api/signup', { username: 'su_next', password: 'secret pass' }, extraPort);
      assert.equal(paused.status, 429);
      assert.equal(paused.data.error, 'Try again in a minute.');
      // The paused sign-up did not make an account.
      const login = await post('/api/login', { username: 'su_next', password: 'secret pass' }, extraPort);
      assert.equal(login.status, 401);
      assert.equal((await get('/info', extraPort)).status, 200);
    } finally {
      await new Promise(function (resolve) {
        extra.server.close(function () { resolve(undefined); });
      });
    }
  });

  // Fill every room the server keeps. One more new room is refused.
  // A room that is already open can still be joined.
  test('a new room past the cap is refused, and an open room still joins', async function () {
    const extra = createOverlayServer({ store: openMemoryStore() });
    const extraPort = await new Promise<number>(function (resolve) {
      extra.server.listen(0, '127.0.0.1', function () {
        const address = extra.server.address();
        if (!address || typeof address === 'string') throw new Error('no port');
        resolve(address.port);
      });
    });
    const wins: Inbox[] = [];
    try {
      let firstRoom = '';
      for (let i = 0; i < MAX_ROOMS; i++) {
        const person = await post('/api/signup', { username: 'rcap_' + i, password: 'secret pass' }, extraPort);
        assert.equal(person.status, 200);
        const win = await connect(extraPort);
        win.send(joinMsg(person.data.token || '', ''));
        const joined = await waitFor(win, 'joined');
        if (!firstRoom) firstRoom = joined.roomId || '';
        wins.push(win);
      }
      const extraPerson = await post('/api/signup', { username: 'rcap_extra', password: 'secret pass' }, extraPort);
      assert.equal(extraPerson.status, 200);
      const extraWin = await connect(extraPort);
      wins.push(extraWin);
      extraWin.send(joinMsg(extraPerson.data.token || '', ''));
      const refused = await waitFor(extraWin, 'error');
      assert.equal(refused.text, 'Too many rooms are open right now.');
      // A second new room is refused the same way.
      const beforeSecond = extraWin.inbox.length;
      extraWin.send(joinMsg(extraPerson.data.token || '', ''));
      const againRefused = await waitFor(extraWin, function (msg) {
        return extraWin.inbox.indexOf(msg) >= beforeSecond && msg.type === 'error';
      });
      assert.equal(againRefused.text, 'Too many rooms are open right now.');
      const again = await post('/api/signup', { username: 'rcap_again', password: 'secret pass' }, extraPort);
      assert.equal(again.status, 200);
      const againWin = await connect(extraPort);
      wins.push(againWin);
      againWin.send(joinMsg(again.data.token || '', firstRoom));
      await waitFor(againWin, 'joined');
      assert.equal((await get('/info', extraPort)).status, 200);
    } finally {
      for (let i = 0; i < wins.length; i++) wins[i].close();
      await new Promise(function (resolve) {
        extra.server.close(function () { resolve(undefined); });
      });
    }
  });
});
