import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverPageUrl, socketUrl } from '../server-url.js';

test('a page over https opens its socket with wss', function () {
  assert.equal(socketUrl({ protocol: 'https:', host: 'overlay.fly.dev' }), 'wss://overlay.fly.dev');
});

test('a page over http opens its socket with ws, keeping the port', function () {
  assert.equal(socketUrl({ protocol: 'http:', host: 'localhost:55556' }), 'ws://localhost:55556');
  assert.equal(socketUrl({ protocol: 'http:', host: '192.168.1.23:55556' }), 'ws://192.168.1.23:55556');
});

test('a typed server keeps the protocol it was typed with', function () {
  assert.equal(serverPageUrl('https://overlay.fly.dev/', 'http:'), 'https://overlay.fly.dev/');
  assert.equal(serverPageUrl('http://192.168.1.23:55556', 'https:'), 'http://192.168.1.23:55556/');
});

test('a typed server with no protocol uses the current page\'s', function () {
  assert.equal(serverPageUrl('overlay.fly.dev', 'https:'), 'https://overlay.fly.dev/');
  assert.equal(serverPageUrl('  192.168.1.23:55556  ', 'http:'), 'http://192.168.1.23:55556/');
});
