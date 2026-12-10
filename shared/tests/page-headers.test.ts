import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageHeaders } from '../page-headers.js';

// No server. These are the headers the browser is given with a page.

test('a page cannot be framed, and only this site\'s scripts can run', function () {
  const headers = pageHeaders('text/html; charset=utf-8');
  assert.equal(headers['Content-Type'], 'text/html; charset=utf-8');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(headers['Content-Security-Policy'], /script-src 'self'/);
  // The room page and the chat box write a style tag, so that stays allowed.
  assert.match(headers['Content-Security-Policy'], /style-src 'self' 'unsafe-inline'/);
});

test('a reply with no file still refuses a frame', function () {
  const headers = pageHeaders();
  assert.equal(headers['Content-Type'], undefined);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
});
