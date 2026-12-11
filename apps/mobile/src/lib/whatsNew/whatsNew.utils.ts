import type { WhatsNewEntry, WhatsNewRelease } from '../../models/types';
import { compareVersions } from '../version/version.utils';

/** Only releases dated within this many days of today are combined into the modal. */
export const WHATS_NEW_MAX_AGE_DAYS = 90;
/** At most this many unseen releases are combined (the newest ones). */
export const WHATS_NEW_MAX_RELEASES = 3;
/** The combined list is cut to this many entries, newest first. */
export const WHATS_NEW_MAX_ENTRIES = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Before "What's new" followed the account, the modal was remembered per device in AsyncStorage;
 * the last one that shipped was 1.0.9's. Someone who dismissed it counts as having seen 1.0.9.
 */
export const LEGACY_BETA_MODAL_SEEN_AS_VERSION = '1.0.9';

/**
 * The version "What's new" should treat as seen: the account's own value when it has one, else
 * 1.0.9 for a device that dismissed the old per-device modal, else `null` (never seen anything).
 */
export function resolveLastSeenWhatsNewVersion(
  accountValue: string | null | undefined,
  legacyBetaModalSeen: boolean,
): string | null {
  if (accountValue) return accountValue;
  return legacyBetaModalSeen ? LEGACY_BETA_MODAL_SEEN_AS_VERSION : null;
}

export interface UnseenWhatsNew {
  /** Entries to show, newest release first, deduped by title, at most `WHATS_NEW_MAX_ENTRIES`. Empty = no modal. */
  entries: WhatsNewEntry[];
  /** Version to save as seen when the modal is dismissed: the installed app version. */
  markSeenVersion: string;
}

/**
 * Works out what the "What's new" modal should show.
 *
 * A release counts when it has `showModal`, is newer than `lastSeenVersion` (`null` = never seen
 * anything), is not newer than the installed `appVersion`, and is dated within 90 days of `now`.
 * Of those, the newest 3 are flattened newest-first, deduped by title and cut to 5 entries.
 *
 * Pure (no React Native imports) so it can be tested with node.
 */
export function getUnseenWhatsNew(params: {
  releases: WhatsNewRelease[];
  lastSeenVersion: string | null;
  appVersion: string;
  now: number;
}): UnseenWhatsNew {
  const { releases, lastSeenVersion, appVersion, now } = params;
  // Release dates are whole days (UTC), so measure age from the start of today's UTC day.
  const today = Math.floor(now / DAY_MS) * DAY_MS;

  const unseen = releases
    .filter((release) => {
      if (!release.showModal) return false;
      if (lastSeenVersion && compareVersions(release.version, lastSeenVersion) <= 0) return false;
      if (compareVersions(release.version, appVersion) > 0) return false;
      const releasedAt = Date.parse(release.date);
      if (Number.isNaN(releasedAt)) return false;
      return today - releasedAt <= WHATS_NEW_MAX_AGE_DAYS * DAY_MS;
    })
    .sort((a, b) => { return compareVersions(b.version, a.version); })
    .slice(0, WHATS_NEW_MAX_RELEASES);

  const seenTitles = new Set<string>();
  const entries: WhatsNewEntry[] = [];
  for (const release of unseen) {
    for (const entry of release.entries) {
      const key = entry.title.trim().toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      entries.push(entry);
    }
  }

  return { entries: entries.slice(0, WHATS_NEW_MAX_ENTRIES), markSeenVersion: appVersion };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-02" becomes "Dec 2, 2026". Returns the input unchanged if it isn't a `YYYY-MM-DD` date. */
export function formatWhatsNewDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const month = MONTH_NAMES[Number(match[2]) - 1];
  if (!month) return date;
  return `${month} ${Number(match[3])}, ${match[1]}`;
}
