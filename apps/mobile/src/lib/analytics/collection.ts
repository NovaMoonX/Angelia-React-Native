/**
 * Whether usage and crash reports are collected. Pure (no React Native imports) so the unit tests can
 * load it; ./analytics.ts reads the real inputs and applies the result to Firebase.
 *
 * Collection is on only when all of these hold:
 * - the build is a release build (not `__DEV__`), unless `EXPO_PUBLIC_ANALYTICS_IN_DEV=true` is set to
 *   check events in DebugView (see docs/analytics.md);
 * - the app isn't running against the Firebase emulators (made-up data), unless the same override is set:
 *   `npm run start:analytics` runs on the seeded emulators and sends a dev build's events to DebugView;
 * - the person isn't in demo mode (made-up data, nothing it does is counted, not even crashes);
 * - the person hasn't turned off "Share usage and crash reports" (on by default).
 *
 * This is the one place that decides. Whatever changes an input re-applies the result to the SDKs
 * (analytics.ts `apply()`), so "off" means the SDKs are off, not only that `track()` is quiet.
 * The stored choice's key is `SHARE_REPORTS_KEY` in src/models/constants.ts.
 */

export interface CollectionInputs {
  isDev: boolean;
  usingEmulators: boolean;
  /** `EXPO_PUBLIC_ANALYTICS_IN_DEV === 'true'` */
  devOverride: boolean;
  /** In demo mode (from the store or the persisted flag). */
  demo: boolean;
  /** The person's choice; `null` (never chosen) counts as on. */
  userOptIn: boolean | null;
}

export function resolveCollectionEnabled({
  isDev,
  usingEmulators,
  devOverride,
  demo,
  userOptIn,
}: CollectionInputs): boolean {
  if (demo) return false;
  if ((isDev || usingEmulators) && !devOverride) return false;
  return userOptIn !== false;
}

/** Parses the stored value: only an explicit 'false' opts out. */
export function parseShareReports(stored: string | null | undefined): boolean {
  return stored !== 'false';
}

/**
 * Whether to delete the crash reports waiting on the device before applying `enabledNow`.
 * A report written while collection was off must never upload later: delete whenever collection is off
 * now, and when it is about to turn on after having been off (`wasEnabled` false or unknown).
 */
export function shouldDeleteUnsentReports(enabledNow: boolean, wasEnabled: boolean | null): boolean {
  return !enabledNow || wasEnabled !== true;
}

/**
 * The order `apply()` takes to switch collection to `enabledNow`. The user id goes first when turning
 * off: once an SDK is disabled it ignores `setUserId(null)` ("Analytics is disabled. User property not
 * removed"), so the id would stay on the device. Turning on, collection comes first so the id is kept.
 */
export function applyOrder(enabledNow: boolean): Array<'user' | 'collection'> {
  return enabledNow ? ['collection', 'user'] : ['user', 'collection'];
}

/**
 * Whether the current screen's `screen_view` goes out now. iOS refuses one while the app isn't active
 * ("Cannot log screen view event when the app is not active"), which is what a deep link, push tap or
 * share does when it opens a screen as the app returns from the background. So a screen reached then waits,
 * and is logged when the app becomes active. A screen already logged (`lastLogged`) is never logged twice.
 */
export function shouldLogScreenNow(appState: string, current: string | null, lastLogged: string | null): boolean {
  return appState === 'active' && current !== null && current !== lastLogged;
}
