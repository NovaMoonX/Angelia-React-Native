import { klipySlugMatches } from '@/lib/gif/klipy';
import { KLIPY_ITEMS_BATCH_SIZE, type GifResult } from './klipy';
import { FIXTURE_GIF_ID_PREFIX } from '../reaction/mediaReaction';
import { KlipyLimitedError } from './klipyLimiter';

/**
 * What the app knows, this session only, about the GIFs on screen: slug -> what KLIPY's Items API
 * last returned for it. A reaction stores no media URL (KLIPY's rules: use the URLs its API
 * returns, don't store or copy them), so the thumbnails ask KLIPY for the current ones. This map
 * lives in memory only (gone when the app closes), is never written anywhere and is not a media
 * cache: expo-image's normal HTTP cache is the only copy of the files, at its defaults.
 */
export type ResolvedGif = GifResult | 'missing';

/** How long a failed request (offline, a KLIPY error) waits before the next screen tries again. */
export const RESOLVE_RETRY_AFTER_MS = 30_000;

const resolved = new Map<string, ResolvedGif>();
const inFlight = new Set<string>();
const failedAt = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => { listener(); });
}

export function subscribeResolvedGifs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Changes whenever the map does (for `useSyncExternalStore`). */
export function getResolvedGifsVersion(): number {
  return version;
}

/** The last answer for a slug: the GIF, `'missing'` (KLIPY no longer returns it), or `undefined` (not asked yet, or failed). */
export function getResolvedGif(slug: string): ResolvedGif | undefined {
  return resolved.get(slug);
}

/**
 * The slugs that have no thumbnail only because KLIPY's request limit is on: not answered yet, so
 * they load once the limit ends. A slug KLIPY answered as `'missing'` (expired or removed) isn't
 * one of them: it stays gone, limit or not. The built-in fixture GIFs need no request.
 */
export function getSlugsHeldByLimit(slugs: string[], limited: boolean): Set<string> {
  if (!limited) {
    return new Set();
  }
  return new Set(slugs.filter((slug) => !slug.startsWith(FIXTURE_GIF_ID_PREFIX) && !resolved.has(slug)));
}

/** How long slugs wanted by different rows are collected before one request goes out. */
export const RESOLVE_BATCH_DELAY_MS = 300;

type FetchBySlug = (slugs: string[]) => Promise<GifResult[]>;

function isWanted(slug: string, now: number): boolean {
  if (resolved.has(slug) || inFlight.has(slug)) {
    return false;
  }
  const failed = failedAt.get(slug);
  return failed === undefined || now - failed >= RESOLVE_RETRY_AFTER_MS;
}

/**
 * Asks `fetchBySlug` for the slugs not known yet and remembers the answer, in requests of at most
 * `batchSize` slugs (KLIPY's Items API limit). A slug the answer lacks is `'missing'`. If a call
 * throws, nothing is remembered for its slugs: they are tried again after `RESOLVE_RETRY_AFTER_MS`,
 * except when KLIPY is limited (`KlipyLimitedError`, nothing was sent): those aren't marked failed
 * and are asked for again once the limit ends (the caller re-queues them then), and no further
 * batch is attempted. A slug resolved this session is never asked for again.
 */
export async function resolveGifSlugs(
  slugs: string[],
  fetchBySlug: FetchBySlug,
  now: number = Date.now(),
  batchSize: number = KLIPY_ITEMS_BATCH_SIZE,
): Promise<void> {
  const wanted = Array.from(new Set(slugs)).filter((slug) => isWanted(slug, now));
  if (wanted.length === 0) {
    return;
  }
  wanted.forEach((slug) => { inFlight.add(slug); });
  try {
    for (let start = 0; start < wanted.length; start += batchSize) {
      const batch = wanted.slice(start, start + batchSize);
      try {
        const found = await fetchBySlug(batch);
        batch.forEach((slug) => {
          resolved.set(slug, found.find((gif) => klipySlugMatches(slug, gif.slug)) ?? 'missing');
          failedAt.delete(slug);
        });
      } catch (error) {
        if (error instanceof KlipyLimitedError) {
          break;
        }
        batch.forEach((slug) => { failedAt.set(slug, now); });
      }
    }
  } finally {
    wanted.forEach((slug) => { inFlight.delete(slug); });
    notify();
  }
}

const queued = new Set<string>();
let queueTimer: ReturnType<typeof setTimeout> | null = null;
let queueFetcher: FetchBySlug | null = null;

/**
 * Collects the slugs of every GIF row on screen and asks for them together: slugs queued within
 * `delayMs` of the first one go out in one request (up to 24 per request). Slugs already resolved,
 * in flight or recently failed aren't queued. Returns nothing; rows read answers with
 * `getResolvedGif` and re-render on `subscribeResolvedGifs`.
 */
export function queueGifSlugs(slugs: string[], fetchBySlug: FetchBySlug, delayMs: number = RESOLVE_BATCH_DELAY_MS): void {
  const now = Date.now();
  slugs.forEach((slug) => {
    if (slug && isWanted(slug, now)) {
      queued.add(slug);
    }
  });
  if (queued.size === 0 || queueTimer !== null) {
    return;
  }
  queueFetcher = fetchBySlug;
  queueTimer = setTimeout(() => { void flushQueuedGifSlugs(); }, delayMs);
}

/** Sends what `queueGifSlugs` has collected now (the timer calls this; tests too). */
export async function flushQueuedGifSlugs(): Promise<void> {
  if (queueTimer !== null) {
    clearTimeout(queueTimer);
    queueTimer = null;
  }
  const fetcher = queueFetcher;
  const slugs = Array.from(queued);
  queued.clear();
  if (fetcher && slugs.length > 0) {
    await resolveGifSlugs(slugs, fetcher);
  }
}

/** Forgets everything (sign-out, and tests). */
export function clearResolvedGifs(): void {
  if (queueTimer !== null) {
    clearTimeout(queueTimer);
    queueTimer = null;
  }
  queued.clear();
  resolved.clear();
  inFlight.clear();
  failedAt.clear();
  notify();
}
