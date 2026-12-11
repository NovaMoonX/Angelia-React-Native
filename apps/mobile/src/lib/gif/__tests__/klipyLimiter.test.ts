// Run with: npx tsx --test src/lib/gif/__tests__/klipyLimiter.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import {
  KLIPY_DEFAULT_LIMIT_MS,
  KLIPY_MAX_LIMIT_MS,
  KLIPY_MIN_LIMIT_MS,
  KLIPY_SOFT_LIMIT_BASE_MS,
  KlipyLimitedError,
  assertKlipyNotLimited,
  clearKlipyLimit,
  getKlipyLimitedUntil,
  isKlipyLimited,
  noteKlipyStatus,
  parseLimitWaitMs,
  recordKlipyRateLimited,
  subscribeKlipyLimit,
} from '../klipyLimiter';

function headers(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

const NOW = 1_800_000_000_000;

describe('parseLimitWaitMs', () => {
  it('reads Retry-After in seconds', () => {
    assert.equal(parseLimitWaitMs(headers({ 'retry-after': '120' }), NOW), 120_000);
  });

  it('reads Retry-After as an HTTP date', () => {
    const date = new Date(NOW + 90_000).toUTCString();
    assert.equal(parseLimitWaitMs(headers({ 'retry-after': date }), NOW), 90_000);
  });

  it('reads X-RateLimit-Reset as seconds to wait or as a Unix time', () => {
    assert.equal(parseLimitWaitMs(headers({ 'x-ratelimit-reset': '300' }), NOW), 300_000);
    assert.equal(parseLimitWaitMs(headers({ 'x-ratelimit-reset': String(NOW / 1000 + 600) }), NOW), 600_000);
  });

  it('falls back to 15 minutes without a usable header', () => {
    assert.equal(parseLimitWaitMs(headers({}), NOW), KLIPY_DEFAULT_LIMIT_MS);
    assert.equal(parseLimitWaitMs(null, NOW), KLIPY_DEFAULT_LIMIT_MS);
    assert.equal(parseLimitWaitMs(headers({ 'retry-after': 'soon' }), NOW), KLIPY_DEFAULT_LIMIT_MS);
  });

  it('clamps absurdly small and large values', () => {
    assert.equal(parseLimitWaitMs(headers({ 'retry-after': '0' }), NOW), KLIPY_MIN_LIMIT_MS);
    assert.equal(parseLimitWaitMs(headers({ 'retry-after': '999999' }), NOW), KLIPY_MAX_LIMIT_MS);
  });
});

describe('the KLIPY limit', () => {
  beforeEach(() => {
    clearKlipyLimit();
    mock.method(console, 'warn', () => undefined);
  });
  afterEach(() => { mock.restoreAll(); });

  it('short-circuits every call after a 429, until the time passes', () => {
    assert.equal(isKlipyLimited(NOW), false);
    assertKlipyNotLimited(NOW);
    const until = recordKlipyRateLimited(headers({ 'retry-after': '60' }), NOW);
    assert.equal(until, NOW + 60_000);
    assert.equal(isKlipyLimited(NOW + 59_999), true);
    assert.throws(() => { assertKlipyNotLimited(NOW + 1000); }, (error: unknown) => error instanceof KlipyLimitedError && error.limitedUntil === until);
    assert.equal(getKlipyLimitedUntil(NOW + 1000), until);
  });

  it('resets after the time passes', () => {
    recordKlipyRateLimited(headers({ 'retry-after': '60' }), NOW);
    assert.equal(isKlipyLimited(NOW + 60_000), false);
    assert.equal(getKlipyLimitedUntil(NOW + 60_000), null);
    assertKlipyNotLimited(NOW + 60_000);
  });

  it('uses 15 minutes when KLIPY gives no header, and warns with a tag', () => {
    const until = noteKlipyStatus(429, headers({}), NOW);
    assert.equal(until, NOW + KLIPY_DEFAULT_LIMIT_MS);
    const warn = console.warn as unknown as { mock: { callCount(): number; calls: { arguments: unknown[] }[] } };
    assert.equal(warn.mock.callCount(), 1);
    assert.match(String(warn.mock.calls[0].arguments[0]), /^\[klipy-limit\]/);
  });

  it('never shortens a limit already running', () => {
    recordKlipyRateLimited(headers({ 'retry-after': '600' }), NOW);
    recordKlipyRateLimited(headers({ 'retry-after': '30' }), NOW + 1000);
    assert.equal(getKlipyLimitedUntil(NOW + 1000), NOW + 600_000);
  });

  it('tells subscribers when a limit starts', () => {
    let calls = 0;
    const unsubscribe = subscribeKlipyLimit(() => { calls += 1; });
    recordKlipyRateLimited(null, NOW);
    unsubscribe();
    recordKlipyRateLimited(headers({ 'retry-after': '3000' }), NOW);
    assert.equal(calls, 1);
  });

  it('limits after repeated 403 or 5xx with a doubling wait, and a success starts over', () => {
    assert.equal(noteKlipyStatus(503, null, NOW), null);
    assert.equal(noteKlipyStatus(403, null, NOW), NOW + KLIPY_SOFT_LIMIT_BASE_MS);
    // A third failure waits twice as long.
    assert.equal(noteKlipyStatus(500, null, NOW + 70_000), NOW + 70_000 + KLIPY_SOFT_LIMIT_BASE_MS * 2);
    clearKlipyLimit();
    noteKlipyStatus(500, null, NOW);
    noteKlipyStatus(200, null, NOW);
    assert.equal(noteKlipyStatus(500, null, NOW), null);
  });

  it('ignores other client errors', () => {
    assert.equal(noteKlipyStatus(404, null, NOW), null);
    assert.equal(isKlipyLimited(NOW), false);
  });
});
