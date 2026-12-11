import type { GifResult } from './klipy';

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
 * Asks `fetchBySlug` for the slugs not known yet (one call for all of them) and remembers the
 * answer. A slug the answer lacks is `'missing'`; if the call throws, nothing is remembered and
 * the slugs are tried again after `RESOLVE_RETRY_AFTER_MS`.
 */
export async function resolveGifSlugs(
  slugs: string[],
  fetchBySlug: (slugs: string[]) => Promise<GifResult[]>,
  now: number = Date.now(),
): Promise<void> {
  const wanted = Array.from(new Set(slugs)).filter((slug) => {
    if (resolved.has(slug) || inFlight.has(slug)) {
      return false;
    }
    const failed = failedAt.get(slug);
    return failed === undefined || now - failed >= RESOLVE_RETRY_AFTER_MS;
  });
  if (wanted.length === 0) {
    return;
  }
  wanted.forEach((slug) => { inFlight.add(slug); });
  try {
    const found = await fetchBySlug(wanted);
    const bySlug = new Map(found.map((gif) => [gif.slug, gif]));
    wanted.forEach((slug) => {
      resolved.set(slug, bySlug.get(slug) ?? 'missing');
      failedAt.delete(slug);
    });
  } catch {
    wanted.forEach((slug) => { failedAt.set(slug, now); });
  } finally {
    wanted.forEach((slug) => { inFlight.delete(slug); });
    notify();
  }
}

/** Forgets everything (sign-out, and tests). */
export function clearResolvedGifs(): void {
  resolved.clear();
  inFlight.clear();
  failedAt.clear();
  notify();
}
