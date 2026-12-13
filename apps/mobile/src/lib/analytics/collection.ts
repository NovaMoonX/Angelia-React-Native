/**
 * Whether usage and crash reports are collected. Pure (no React Native imports) so the unit tests can
 * load it; ./analytics.ts reads the real inputs and applies the result to Firebase.
 *
 * Collection is on only when all of these hold:
 * - the build is a release build (not `__DEV__`), unless `EXPO_PUBLIC_ANALYTICS_IN_DEV=true` is set to
 *   check events in DebugView (see docs/analytics.md);
 * - the app isn't running against the Firebase emulators (emulator data must never reach production);
 * - the person hasn't turned off "Share usage and crash reports" in Settings (on by default).
 */

/** AsyncStorage key for the person's choice: 'false' is off; no value means on. Stored on the device only. */
export const SHARE_REPORTS_KEY = '@angelia/share_usage_reports';

export interface CollectionInputs {
  isDev: boolean;
  usingEmulators: boolean;
  /** `EXPO_PUBLIC_ANALYTICS_IN_DEV === 'true'` */
  devOverride: boolean;
  /** The person's choice; `null` (never chosen) counts as on. */
  userOptIn: boolean | null;
}

export function resolveCollectionEnabled({ isDev, usingEmulators, devOverride, userOptIn }: CollectionInputs): boolean {
  if (usingEmulators) return false;
  if (isDev && !devOverride) return false;
  return userOptIn !== false;
}

/** Parses the stored value: only an explicit 'false' opts out. */
export function parseShareReports(stored: string | null | undefined): boolean {
  return stored !== 'false';
}
