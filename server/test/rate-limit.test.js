import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAttempts, clientIp, resetLimiter, tooManyAttempts } from '../src/rate-limit.js';

test('ten tries are allowed, the eleventh is refused', () => {
  resetLimiter();
  const key = '127.0.0.1|owner@example.com';
  for (let i = 0; i < 10; i += 1) assert.equal(tooManyAttempts(key), false, 'try ' + i);
  assert.equal(tooManyAttempts(key), true);
});

test('the window slides, and another key is unaffected', () => {
  resetLimiter();
  const now = 1_000_000;
  for (let i = 0; i < 10; i += 1) tooManyAttempts('a|owner@example.com', { now });
  assert.equal(tooManyAttempts('a|owner@example.com', { now: now + 1000 }), true);
  assert.equal(tooManyAttempts('a|owner@example.com', { now: now + 16 * 60 * 1000 }), false);
  assert.equal(tooManyAttempts('b|owner@example.com', { now }), false);
});

test('a correct password clears the count', () => {
  resetLimiter();
  const key = 'c|owner@example.com';
  for (let i = 0; i < 10; i += 1) tooManyAttempts(key);
  assert.equal(tooManyAttempts(key), true);
  clearAttempts(key);
  assert.equal(tooManyAttempts(key), false);
});

test('the client address is the last forwarded hop', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' }, ip: '10.0.0.1' }), '203.0.113.9');
  assert.equal(clientIp({ headers: {}, ip: '10.0.0.1' }), '10.0.0.1');
});
