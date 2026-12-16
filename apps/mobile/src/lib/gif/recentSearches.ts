/**
 * The GIF picker's recent searches: the rules for the list (add, dedupe, cap, remove, read back
 * from storage). No React Native imports, so they are tested on their own; `recentSearchStorage.ts`
 * keeps the list in AsyncStorage and `useRecentGifSearches` hands it to the picker.
 */

/** Most searches kept on the device. */
export const RECENT_SEARCHES_MAX_STORED = 10;
/** Most searches the picker lists. */
export const RECENT_SEARCHES_MAX_SHOWN = 8;
/** A search shorter than this is never kept (the picker doesn't run one either). */
export const RECENT_SEARCH_MIN_CHARS = 2;

/** The search as it is kept: trimmed, or null when it is too short to keep. */
export function normalizeRecentSearch(term: string): string | null {
  const trimmed = term.trim();
  return trimmed.length >= RECENT_SEARCH_MIN_CHARS ? trimmed : null;
}

function sameSearch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * The list with `term` first. A search already in the list (ignoring case) moves up and takes the
 * new spelling; one that is too short leaves the list as it is. Never more than the stored cap.
 */
export function addRecentSearch(list: readonly string[], term: string): string[] {
  const normalized = normalizeRecentSearch(term);
  if (!normalized) return [...list];
  return [normalized, ...list.filter((item) => !sameSearch(item, normalized))].slice(0, RECENT_SEARCHES_MAX_STORED);
}

/** The list without `term` (ignoring case). */
export function removeRecentSearch(list: readonly string[], term: string): string[] {
  return list.filter((item) => !sameSearch(item, term));
}

/** What the picker lists: the newest searches, up to the shown cap. */
export function shownRecentSearches(list: readonly string[]): string[] {
  return list.slice(0, RECENT_SEARCHES_MAX_SHOWN);
}

/**
 * The stored JSON as a list, or an empty one when it isn't one (nothing saved, older or damaged
 * data). Anything that isn't a usable string is dropped, and the rest is cleaned like new searches.
 */
export function parseRecentSearches(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Oldest first, so the newest spelling of a repeated search wins and keeps the top place.
    return [...parsed]
      .reverse()
      .reduce<string[]>((list, item) => (typeof item === 'string' ? addRecentSearch(list, item) : list), [])
      .slice(0, RECENT_SEARCHES_MAX_STORED);
  } catch {
    return [];
  }
}

/**
 * How tall the recent searches list is drawn in `available` points, never more. The whole list when
 * it fits. When it doesn't, the height ends half way down a row, so a part row peeks out and shows
 * that the list scrolls (a height that is a whole number of rows hides the rest with no hint).
 */
export function recentSearchesViewportHeight(
  count: number,
  available: number,
  headerHeight: number,
  rowHeight: number,
): number {
  const full = headerHeight + count * rowHeight;
  if (available <= 0 || full <= available) return full;
  const rowsThatFit = Math.max(1, Math.floor((available - headerHeight - rowHeight / 2) / rowHeight));
  // Never taller than the space it is given: in a very squeezed space the peek can be lost.
  return Math.min(available, headerHeight + rowsThatFit * rowHeight + rowHeight / 2);
}

/**
 * What was saved on the device, brought together with what changed while it was being read: the
 * searches made meanwhile (`current`, newest first) go on top, and the ones removed meanwhile
 * (`removed`) stay removed. A removed search that was made again is in `current`, so it stays.
 */
export function mergeLoadedRecentSearches(
  loaded: readonly string[],
  current: readonly string[],
  removed: readonly string[],
): string[] {
  const kept = removed.reduce<string[]>((list, term) => removeRecentSearch(list, term), [...loaded]);
  return [...current].reverse().reduce<string[]>(addRecentSearch, kept);
}
