/**
 * KLIPY's request limit, kept in memory. The first release runs on KLIPY's Testing key, which
 * allows 100 API requests an hour for everyone using the app together
 * (https://docs.klipy.com/getting-started), so the app has to behave when the limit is reached.
 *
 * KLIPY's docs name no status code or header for it, so HTTP 429 is assumed, with `Retry-After`
 * (or an `X-RateLimit-Reset` style header) read when present. Repeated 403 and 5xx answers are
 * treated as a soft limit with a growing wait. While limited, every KLIPY call is skipped: no
 * request is sent (see `assertKlipyNotLimited`). Nothing here is persisted; a restart forgets it.
 *
 * To tell the limit is being hit: the console shows `[klipy-limit]` warnings, and the GIF tab says
 * "GIFs are taking a break".
 */

/** How long to wait when KLIPY says "too many requests" without saying for how long. */
export const KLIPY_DEFAULT_LIMIT_MS = 15 * 60 * 1000;
/** A `Retry-After` is never trusted past this (an hour is the length of the quota window). */
export const KLIPY_MAX_LIMIT_MS = 60 * 60 * 1000;
/** A `Retry-After` of 0 or a tiny number still waits at least this long. */
export const KLIPY_MIN_LIMIT_MS = 5 * 1000;
/** Consecutive 403/5xx answers before the soft limit starts. */
export const KLIPY_SOFT_FAILURES_BEFORE_LIMIT = 2;
/** The soft limit's first wait; it doubles with every further failure, up to the default limit. */
export const KLIPY_SOFT_LIMIT_BASE_MS = 60 * 1000;

/** Thrown instead of sending a request while KLIPY is limited. Callers show "taking a break" or a placeholder, not an error. */
export class KlipyLimitedError extends Error {
  readonly limitedUntil: number;
  constructor(limitedUntil: number) {
    super('KLIPY is limited for now');
    this.name = 'KlipyLimitedError';
    this.limitedUntil = limitedUntil;
  }
}

/** The one piece of `Headers` the parser needs (so tests don't need a fetch implementation). */
export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * How long KLIPY asks us to wait, in milliseconds, from `Retry-After` (seconds, or an HTTP date)
 * or `X-RateLimit-Reset` (seconds from now, or a Unix time in seconds). Falls back to
 * `KLIPY_DEFAULT_LIMIT_MS`; the result is clamped to `KLIPY_MIN_LIMIT_MS`..`KLIPY_MAX_LIMIT_MS`.
 */
export function parseLimitWaitMs(headers: HeaderReader | null | undefined, now: number = Date.now()): number {
  const clamp = (ms: number) => Math.min(KLIPY_MAX_LIMIT_MS, Math.max(KLIPY_MIN_LIMIT_MS, ms));
  const retryAfter = headers?.get('retry-after')?.trim();
  if (retryAfter) {
    if (/^\d+(\.\d+)?$/.test(retryAfter)) {
      return clamp(Number(retryAfter) * 1000);
    }
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) {
      return clamp(date - now);
    }
  }
  const reset = headers?.get('x-ratelimit-reset')?.trim() ?? headers?.get('ratelimit-reset')?.trim();
  if (reset && /^\d+(\.\d+)?$/.test(reset)) {
    const value = Number(reset);
    // A Unix time in seconds is ~1.7 billion; anything smaller is a number of seconds to wait.
    return clamp(value > 1e9 ? value * 1000 - now : value * 1000);
  }
  return KLIPY_DEFAULT_LIMIT_MS;
}

let limitedUntil = 0;
let softFailures = 0;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => { listener(); });
}

export function subscribeKlipyLimit(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** When the limit ends (a time in ms), or `null` when KLIPY isn't limited. Stable between changes. */
export function getKlipyLimitedUntil(now: number = Date.now()): number | null {
  return limitedUntil > now ? limitedUntil : null;
}

/** The snapshot for `useSyncExternalStore`: changes only when a limit starts or is cleared. */
export function getKlipyLimitSnapshot(): number {
  return limitedUntil;
}

export function isKlipyLimited(now: number = Date.now()): boolean {
  return limitedUntil > now;
}

/** Throws `KlipyLimitedError` while limited, so no request is sent. Call before every KLIPY request. */
export function assertKlipyNotLimited(now: number = Date.now()): void {
  if (limitedUntil > now) {
    throw new KlipyLimitedError(limitedUntil);
  }
}

function startLimit(until: number, reason: string, now: number) {
  if (until <= limitedUntil) {
    return;
  }
  limitedUntil = until;
  console.warn(`[klipy-limit] ${reason}; skipping KLIPY calls for ${Math.round((until - now) / 1000)}s`);
  notify();
}

/** Records a "too many requests" answer: no KLIPY calls until the header's time (else 15 minutes). */
export function recordKlipyRateLimited(headers: HeaderReader | null | undefined, now: number = Date.now()): number {
  const until = now + parseLimitWaitMs(headers, now);
  startLimit(until, 'KLIPY answered 429', now);
  return Math.max(limitedUntil, until);
}

/**
 * Reads a KLIPY response's status for limit handling and returns the limit's end time when this
 * answer started or kept one, else `null`. 429 limits at once; 403 and 5xx count as failures and
 * limit with a doubling wait (1, 2, 4... up to 15 minutes) once they repeat; success resets that.
 */
export function noteKlipyStatus(status: number, headers: HeaderReader | null | undefined, now: number = Date.now()): number | null {
  if (status === 429) {
    return recordKlipyRateLimited(headers, now);
  }
  if (status === 403 || status >= 500) {
    softFailures += 1;
    if (softFailures >= KLIPY_SOFT_FAILURES_BEFORE_LIMIT) {
      const steps = softFailures - KLIPY_SOFT_FAILURES_BEFORE_LIMIT;
      const wait = Math.min(KLIPY_DEFAULT_LIMIT_MS, KLIPY_SOFT_LIMIT_BASE_MS * 2 ** Math.min(steps, 10));
      startLimit(now + wait, `KLIPY answered ${status} ${softFailures} times in a row`, now);
      return limitedUntil;
    }
    return null;
  }
  if (status >= 200 && status < 300) {
    softFailures = 0;
  }
  return null;
}

/** Forgets the limit (sign-out, tests). */
export function clearKlipyLimit(): void {
  limitedUntil = 0;
  softFailures = 0;
  notify();
}

/** What every screen says while KLIPY's limit is on (no trailing full stop: the picker and the reaction rows add their own). */
export const GIFS_LIMITED_TITLE = 'GIFs are taking a break';
