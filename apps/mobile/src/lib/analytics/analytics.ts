/**
 * Firebase Analytics and Crashlytics, behind one small API. Features call `track()` (events from the
 * catalogue in ./events.ts); the rest of this file is wiring: whether collection is on, the signed-in
 * user, screen views and crash reports. The standard is in docs/analytics.md.
 *
 * One source of truth decides whether anything is collected: `computeEnabled()` (rules in ./collection.ts).
 * Every input that can change it (the person's switch, demo mode) re-runs `apply()`, which turns the
 * SDKs themselves on or off. `track()` being quiet is not enough: Crashlytics and the native SDKs
 * collect on their own.
 */
import { AppState, Platform } from 'react-native';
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
  deleteUnsentReports,
  getCrashlytics,
  isCrashlyticsCollectionEnabled,
  recordError as recordCrashlyticsError,
  setAttributes as setCrashlyticsAttributes,
  setCrashlyticsCollectionEnabled,
  setUserId as setCrashlyticsUserId,
} from '@react-native-firebase/crashlytics';
import { USE_FIREBASE_EMULATORS } from '@/services/firebase/emulators';
import { APP_VERSION, DEMO_MODE_KEY, SHARE_REPORTS_KEY } from '@/models/constants';
import {
  applyOrder,
  parseShareReports,
  resolveCollectionEnabled,
  shouldDeleteUnsentReports,
  shouldLogScreenNow,
} from './collection';
import { scrubbedError, type ErrorLabel } from './scrub';
import { createTrack, type LoggedParams } from './track';

/** Events and screens fired before the stored choice is read wait here (a few ms at launch), then send or drop. */
const MAX_QUEUED = 20;

let ready = false;
let enabled = false;
let shareReports = true;
let currentUid: string | null = null;
/** Demo mode is a sandbox with made-up data: nothing it does is collected, not even crashes. */
let demoFromStore = false;
let demoFromStorage = false;
/** Whether Crashlytics collection was on before the last apply (null: not read yet). */
let crashCollectionWasOn: boolean | null = null;
let errorHandlersInstalled = false;
const queued: Array<{ name: string; params: LoggedParams }> = [];
const queuedScreens: string[] = [];
/** The screen the person is on, and the last one logged: a screen reached while the app isn't active waits (iOS refuses it). */
let currentScreen: string | null = null;
let lastLoggedScreen: string | null = null;
let appStateWatched = false;

const demoActive = () => demoFromStore || demoFromStorage;

function warn(what: string, error?: unknown): void {
  if (__DEV__) console.warn(`[analytics] ${what}`, error ?? '');
}

/** Runs one step; a failure is logged in development and never stops the next step. */
async function step(what: string, run: () => unknown): Promise<void> {
  try {
    await run();
  } catch (error) {
    warn(`${what} failed`, error);
  }
}

function computeEnabled(): boolean {
  return resolveCollectionEnabled({
    isDev: __DEV__,
    usingEmulators: USE_FIREBASE_EMULATORS,
    devOverride: process.env.EXPO_PUBLIC_ANALYTICS_IN_DEV === 'true',
    demo: demoActive(),
    userOptIn: shareReports,
  });
}

function send(name: string, params: LoggedParams): void {
  void logEvent(getAnalytics(), name, params).catch(() => {});
}

/** Sends a catalogue event. Does nothing while collection is off; never throws. */
export const track = createTrack({
  isEnabled: () => !demoActive() && (!ready || enabled),
  logEvent: (name, params) => {
    if (!ready) {
      if (queued.length < MAX_QUEUED) queued.push({ name, params });
      return;
    }
    send(name, params);
  },
  onDropped: (reason) => warn(`dropped: ${reason}`),
});

// ── Crash reports ──────────────────────────────────────────────────────────

/**
 * Firebase's Crashlytics module records the error message of every fatal JS error and unhandled promise
 * rejection, and messages can carry ids, paths or rendered text. So both are wrapped: the message
 * becomes a fixed label and the stack frames stay (./scrub.ts). In development the real error passes
 * through, for the red box.
 */
function installErrorScrubbing(): void {
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    if (__DEV__) {
      previous(error, isFatal);
      return;
    }
    const label: ErrorLabel = error instanceof Error ? (isFatal ? 'js_fatal' : 'js_error') : 'thrown_non_error';
    previous(scrubbedError(error, label), isFatal);
  });

  if (__DEV__) return;
  try {
    // Replaces the handler Firebase's module installed (the rejection tracker keeps one handler).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const tracking = require('promise/setimmediate/rejection-tracking') as {
      enable: (options: { allRejections: boolean; onUnhandled: (id: number, error: unknown) => void }) => void;
    };
    tracking.enable({
      allRejections: true,
      onUnhandled: (_id, error) => reportError(error, 'unhandled_rejection'),
    });
  } catch (error) {
    warn('could not wrap the unhandled-rejection handler', error);
  }
}

/** The Crashlytics module, with its error handlers wrapped the first time it is created. */
function crashlytics() {
  const instance = getCrashlytics();
  if (!errorHandlersInstalled) {
    errorHandlersInstalled = true;
    installErrorScrubbing();
  }
  return instance;
}

/**
 * Sends a caught JS error to Crashlytics: the message is the fixed `label`, the stack frames are the
 * original's. Does nothing while collection is off.
 */
export function reportError(error: unknown, label: ErrorLabel): void {
  try {
    if (demoActive() || (ready && !enabled)) return;
    recordCrashlyticsError(crashlytics(), scrubbedError(error, label));
  } catch {
    // Analytics must never break the app.
  }
}

// ── Applying the decision to the SDKs ──────────────────────────────────────

let applying: Promise<void> = Promise.resolve();

/** Pushes the current decision to both SDKs and (re)applies the signed-in user. Calls run one at a time. */
function apply(): Promise<void> {
  applying = applying.then(doApply, doApply);
  return applying;
}

async function doApply(): Promise<void> {
  const target = computeEnabled();
  const wasEnabled = enabled;
  enabled = target;

  // Turning off clears the user id first: a disabled SDK ignores the clear (see applyOrder).
  for (const part of applyOrder(target)) {
    if (part === 'user') await applyUser();
    else await applyCollection(target);
  }

  // The screen entered while collection was off was never logged: log it now, so the next view has a real previous screen.
  // logScreenIfDue does nothing before init (initAnalytics sends what waited) and never repeats a screen already logged.
  if (target && !wasEnabled) logScreenIfDue();
}

async function applyCollection(target: boolean): Promise<void> {
  const holder: { module?: ReturnType<typeof getCrashlytics> } = {};
  await step('Crashlytics module', () => {
    holder.module = crashlytics();
    // Whether it was on before this call: at launch, the state left by the last session.
    if (crashCollectionWasOn === null) crashCollectionWasOn = isCrashlyticsCollectionEnabled(holder.module);
  });

  const c = holder.module;
  if (c) {
    if (!target) await step('Crashlytics off', () => setCrashlyticsCollectionEnabled(c, false));
    // A report written while collection was off must never upload later.
    if (shouldDeleteUnsentReports(target, crashCollectionWasOn)) {
      await step('delete unsent reports', () => deleteUnsentReports(c));
    }
    if (target) {
      await step('Crashlytics on', () => setCrashlyticsCollectionEnabled(c, true));
      await step('Crashlytics keys', () =>
        setCrashlyticsAttributes(c, {
          app_version: APP_VERSION,
          update_id: Updates.updateId ?? 'embedded',
          channel: Updates.channel ?? 'none',
          runtime_version: Updates.runtimeVersion ?? 'unknown',
          platform: Platform.OS,
        }),
      );
    }
    crashCollectionWasOn = target;
  }

  await step('Analytics collection', () => setAnalyticsCollectionEnabled(getAnalytics(), target));
}

async function applyUser(): Promise<void> {
  // setUserId(null) clears it. Callers clear while collection is still on (doApply), or the SDK ignores it.
  const uid = enabled ? currentUid : null;
  await step('Analytics user id', () => setAnalyticsUserId(getAnalytics(), uid));
  // Crashlytics has no "clear": an empty id is how its docs reset it.
  await step('Crashlytics user id', () => setCrashlyticsUserId(crashlytics(), uid ?? ''));
}

/** Reads the person's choice and the demo flag, and turns collection on or off. Call once at launch. */
export async function initAnalytics(): Promise<void> {
  try {
    const [[, stored], [, demo]] = await AsyncStorage.multiGet([SHARE_REPORTS_KEY, DEMO_MODE_KEY]);
    shareReports = parseShareReports(stored);
    if (demo === 'true') demoFromStorage = true;
  } catch (error) {
    warn('could not read the stored choice', error);
    shareReports = true;
  }
  await apply();
  ready = true;
  // The uid may have arrived while apply() ran.
  await applyUser();
  const waiting = queued.splice(0);
  const waitingScreens = queuedScreens.splice(0);
  if (enabled && !demoActive()) {
    waiting.forEach(({ name, params }) => send(name, params));
    if (AppState.currentState === 'active') {
      waitingScreens.forEach(sendScreen);
      if (waitingScreens.length > 0) lastLoggedScreen = waitingScreens[waitingScreens.length - 1];
    }
  }
  watchAppState();
  logScreenIfDue(); // a screen that waited because the app wasn't active, or past the queue's limit
}

// ── The person's choice and demo mode ──────────────────────────────────────

export async function getShareReportsPreference(): Promise<boolean> {
  try {
    return parseShareReports(await AsyncStorage.getItem(SHARE_REPORTS_KEY));
  } catch {
    return true;
  }
}

/** Stores the choice and applies it. Returns false (and changes nothing) when it couldn't be stored. */
export async function setShareReportsPreference(value: boolean): Promise<boolean> {
  try {
    await AsyncStorage.setItem(SHARE_REPORTS_KEY, value ? 'true' : 'false');
  } catch (error) {
    warn('could not store the choice', error);
    return false;
  }
  shareReports = value;
  await apply();
  return true;
}

/**
 * Where demo mode is read from: the Redux store (`demo.isActive`, flipped by every screen that enters
 * demo, however it dispatches) and the persisted flag (set before the store is ready on a cold start).
 * A change turns the SDKs on or off.
 */
export function setAnalyticsDemoSource(source: 'store' | 'storage', active: boolean): void {
  const before = demoActive();
  if (source === 'store') demoFromStore = active;
  else demoFromStorage = active;
  if (ready && demoActive() !== before) void apply();
}

/** Follows `demo.isActive` in the store. Returns the unsubscribe. */
export function watchDemoMode(store: {
  getState: () => { demo: { isActive: boolean } };
  subscribe: (listener: () => void) => () => void;
}): () => void {
  const sync = () => setAnalyticsDemoSource('store', store.getState().demo.isActive);
  sync();
  return store.subscribe(sync);
}

// ── User, screens ──────────────────────────────────────────────────────────

/** Links events and crashes to the signed-in person's Firebase uid (never to a name or email). Null on sign-out. */
export function setAnalyticsUser(uid: string | null): void {
  currentUid = uid;
  if (!ready) return; // initAnalytics applies it
  void applyUser();
}

function sendScreen(routePattern: string): void {
  void logScreenView(getAnalytics(), { screen_name: routePattern, screen_class: routePattern }).catch(() => {});
}

/** Logs the current screen if it is due (see `shouldLogScreenNow`). */
function logScreenIfDue(): void {
  if (!ready || !enabled || demoActive()) return;
  if (!shouldLogScreenNow(AppState.currentState, currentScreen, lastLoggedScreen)) return;
  sendScreen(currentScreen as string);
  lastLoggedScreen = currentScreen;
}

/** Once the app is active again, logs the screen it came back on if that wasn't logged. */
function watchAppState(): void {
  if (appStateWatched) return;
  appStateWatched = true;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') logScreenIfDue();
  });
}

/**
 * Reports a screen by its route pattern (e.g. "/post/[id]"), never the real path. Waits for init like events,
 * and for the app to be active: iOS refuses a screen view otherwise, so it is logged when the app becomes active.
 */
export function trackScreen(routePattern: string): void {
  currentScreen = routePattern;
  if (demoActive()) return;
  if (!ready) {
    if (queuedScreens.length < MAX_QUEUED) queuedScreens.push(routePattern);
    return;
  }
  logScreenIfDue();
}
