/**
 * Firebase Analytics and Crashlytics, behind one small API. Features call `track()` (events from the
 * catalogue in ./events.ts); the rest of this file is wiring: the person's choice, the signed-in user,
 * screen views and crash reports. The standard is in docs/analytics.md.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import {
  getAnalytics,
  logEvent,
  logScreenView,
  setAnalyticsCollectionEnabled,
  setUserId as setAnalyticsUserId,
} from '@react-native-firebase/analytics';
import {
  getCrashlytics,
  recordError as recordCrashlyticsError,
  setAttributes as setCrashlyticsAttributes,
  setCrashlyticsCollectionEnabled,
  setUserId as setCrashlyticsUserId,
} from '@react-native-firebase/crashlytics';
import { USE_FIREBASE_EMULATORS } from '@/services/firebase/emulators';
import { APP_VERSION } from '@/models/constants';
import { SHARE_REPORTS_KEY, parseShareReports, resolveCollectionEnabled } from './collection';
import { createTrack, type LoggedParams } from './track';

/** Events fired before the stored choice is read wait here (a few ms at launch), then send or drop. */
const MAX_QUEUED = 20;

let ready = false;
let enabled = false;
let shareReports = true;
let currentUid: string | null = null;
/** Demo mode is a sandbox with made-up data: nothing it does is counted. */
let demoActive = false;
const queued: Array<{ name: string; params: LoggedParams }> = [];

function computeEnabled(): boolean {
  return resolveCollectionEnabled({
    isDev: __DEV__,
    usingEmulators: USE_FIREBASE_EMULATORS,
    devOverride: process.env.EXPO_PUBLIC_ANALYTICS_IN_DEV === 'true',
    userOptIn: shareReports,
  });
}

function send(name: string, params: LoggedParams): void {
  void logEvent(getAnalytics(), name, params).catch(() => {});
}

/** Sends a catalogue event. Does nothing while collection is off; never throws. */
export const track = createTrack({
  isEnabled: () => !demoActive && (!ready || enabled),
  logEvent: (name, params) => {
    if (!ready) {
      if (queued.length < MAX_QUEUED) queued.push({ name, params });
      return;
    }
    send(name, params);
  },
  onDropped: (reason) => {
    if (__DEV__) console.warn(`[analytics] dropped: ${reason}`);
  },
});

/** Pushes the current decision to both SDKs and (re)applies the signed-in user. */
async function apply(): Promise<void> {
  enabled = computeEnabled();
  try {
    await Promise.all([
      setAnalyticsCollectionEnabled(getAnalytics(), enabled),
      setCrashlyticsCollectionEnabled(getCrashlytics(), enabled),
    ]);
    if (enabled) {
      await setCrashlyticsAttributes(getCrashlytics(), {
        app_version: APP_VERSION,
        update_id: Updates.updateId ?? 'embedded',
        channel: Updates.channel ?? 'none',
        runtime_version: Updates.runtimeVersion ?? 'unknown',
        platform: Platform.OS,
      });
    }
    await applyUser();
  } catch {
    // Analytics must never break the app.
  }
}

async function applyUser(): Promise<void> {
  // setUserId(null) clears it; when collection is off, nothing keeps the id.
  const uid = enabled ? currentUid : null;
  await Promise.all([
    setAnalyticsUserId(getAnalytics(), uid),
    // Crashlytics has no "clear": an empty id is how its docs reset it.
    setCrashlyticsUserId(getCrashlytics(), uid ?? ''),
  ]);
}

/** Reads the person's choice and turns collection on or off. Call once at launch. */
export async function initAnalytics(): Promise<void> {
  try {
    shareReports = parseShareReports(await AsyncStorage.getItem(SHARE_REPORTS_KEY));
  } catch {
    shareReports = true;
  }
  await apply();
  ready = true;
  const waiting = queued.splice(0);
  if (enabled) {
    waiting.forEach(({ name, params }) => send(name, params));
  }
}

/** The "Share usage and crash reports" switch in Settings. */
export async function getShareReportsPreference(): Promise<boolean> {
  try {
    return parseShareReports(await AsyncStorage.getItem(SHARE_REPORTS_KEY));
  } catch {
    return true;
  }
}

export async function setShareReportsPreference(value: boolean): Promise<void> {
  shareReports = value;
  try {
    await AsyncStorage.setItem(SHARE_REPORTS_KEY, value ? 'true' : 'false');
  } catch {
    // The choice still applies for this session.
  }
  await apply();
}

/** Links events and crashes to the signed-in person's Firebase uid (never to a name or email). Null on sign-out. */
export function setAnalyticsUser(uid: string | null): void {
  currentUid = uid;
  if (!ready) return; // initAnalytics applies it
  void applyUser().catch(() => {});
}

/** Called when demo mode starts and stops (store/actions/demoActions.ts). */
export function setAnalyticsDemoMode(active: boolean): void {
  demoActive = active;
}

/** Reports a screen by its route pattern (e.g. "/post/[id]"), never the real path. */
export function trackScreen(routePattern: string): void {
  if (demoActive || (ready && !enabled)) return;
  void logScreenView(getAnalytics(), { screen_name: routePattern, screen_class: routePattern }).catch(() => {});
}

/**
 * Sends a caught JS error to Crashlytics. `source` says where it was caught (a short fixed label, not a
 * message). Does nothing while collection is off.
 */
export function reportError(error: unknown, source: 'error_boundary' | 'error_fallback'): void {
  try {
    if (ready && !enabled) return; // a crash in demo mode is still a bug worth seeing
    const err = error instanceof Error ? error : new Error(String(error));
    void setCrashlyticsAttributes(getCrashlytics(), { caught_by: source }).catch(() => {});
    recordCrashlyticsError(getCrashlytics(), err, source);
  } catch {
    // Analytics must never break the app.
  }
}
