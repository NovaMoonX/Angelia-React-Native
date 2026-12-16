/**
 * The debug report: everything about one failure, as text a debug user can copy and pass on. Built
 * from the raw error the person never sees, the friendly copy they did see, and where it happened.
 *
 * Pure: no React Native imports, so node tests can load it. `reportError.ts` gathers the device facts
 * and keeps the recent reports.
 */
import { friendlyError, readErrorCode, readErrorMessage, type FriendlyError } from './friendlyError';

/** A Firestore call that failed, recorded by the service layer (`firestoreTrace.ts`) as it threw. */
export interface FirestoreFailure {
  /** "get", "set", "update", "delete", "query" or "transaction". */
  operation: string;
  /** The document or collection path; a transaction lists each document it read or wrote. */
  path: string;
  code: string | null;
  message: string;
  /** Epoch ms. */
  at: number;
}

/** An error object a thunk caught, kept for a short while so its rejected string can find it again. */
export interface RememberedRawError {
  /** The message the thunk rejected with: the key. */
  message: string;
  error: object;
  /** Epoch ms. */
  at: number;
}

/** Ids involved (postId, messageId, noteId, channelId …): short facts, one per line in the report. */
export type ErrorReportContext = Record<string, string | number | boolean | null | undefined>;

/** Facts about the device and session, gathered when the report is made. */
export interface ReportEnvironment {
  /** The running version as the app shows it: "1.0.10+3". */
  appVersion: string;
  /** The long form copied from the version line: "1.0.10+3 · 1a2b3c4d · 2026-12-03 · abc1234". */
  versionDetail: string | null;
  platform: string;
  osVersion: string | null;
  userId: string | null;
  /** The screen it happened on, with its params: "/conversation?postId=abc". */
  route: string | null;
}

export interface RawErrorDetails {
  name: string | null;
  code: string | null;
  message: string;
  stack: string | null;
  /** React Native Firebase's own native code and message, when they differ from the JS ones. */
  nativeCode: string | null;
  nativeMessage: string | null;
  /** The raw failure behind a purpose-written error (`UserFacingError`'s `cause`): "code: message". */
  cause: string | null;
}

export interface ErrorReport {
  id: string;
  /** ISO time it happened. */
  at: string;
  /** What the person was doing, as the verb phrase the friendly title uses ("add your reaction"). */
  action: string | null;
  /** The copy the person saw. */
  shown: FriendlyError;
  error: RawErrorDetails;
  /** For Firestore failures: the operation and document path. */
  firestore: { operation: string; path: string } | null;
  context: Record<string, string>;
  env: ReportEnvironment;
  /** Extra trace that came with the failure (a React component stack after a crash). */
  componentStack: string | null;
}

export interface BuildErrorReportInput {
  id: string;
  now: number;
  action?: string | null;
  error: unknown;
  context?: ErrorReportContext;
  env: ReportEnvironment;
  /** Recent Firestore failures, newest last; the one behind this error is matched by message, then code. */
  firestoreFailures?: readonly FirestoreFailure[];
  /** Raw errors thunks caught, newest last; a string `error` is matched against them by message. */
  rawErrors?: readonly RememberedRawError[];
  componentStack?: string | null;
  /** Purpose-written copy shown for this failure instead of the mapping (an upload's own wording). */
  shown?: string | null;
}

/** How long a thunk's caught error stays findable by the message it rejected with. */
export const RAW_ERROR_MATCH_MS = 60_000;

/** How long after a Firestore call fails its record can still explain an error shown for it. */
export const FIRESTORE_FAILURE_MATCH_MS = 60_000;

function readStringField(error: unknown, field: string): string | null {
  if (!error || typeof error !== 'object' || !(field in error)) return null;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() ? value : null;
}

function describeCause(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('cause' in error)) return null;
  const cause = (error as { cause?: unknown }).cause;
  if (cause == null) return null;
  const message = readErrorMessage(cause) || String(cause);
  const code = readErrorCode(cause);
  return code && !message.includes(code) ? `${code}: ${message}` : message;
}

export function readRawErrorDetails(error: unknown): RawErrorDetails {
  const message = readErrorMessage(error) || (error == null ? 'No error was given' : String(error));
  const nativeCode = readStringField(error, 'nativeErrorCode');
  const nativeMessage = readStringField(error, 'nativeErrorMessage');
  return {
    name: error instanceof Error ? error.name : null,
    code: readErrorCode(error),
    message,
    stack: readStringField(error, 'stack'),
    nativeCode: nativeCode && nativeCode !== readErrorCode(error) ? nativeCode : null,
    nativeMessage: nativeMessage && nativeMessage !== message ? nativeMessage : null,
    cause: describeCause(error),
  };
}

/** The Firestore call behind this error: the newest recent failure with the same message, else the same code. */
export function matchFirestoreFailure(
  raw: RawErrorDetails,
  failures: readonly FirestoreFailure[],
  now: number,
): FirestoreFailure | null {
  const recent = failures.filter((failure) => {
    return now - failure.at <= FIRESTORE_FAILURE_MATCH_MS && failure.at <= now + 1000;
  });
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    if (recent[i].message === raw.message) return recent[i];
  }
  if (!raw.code || !raw.code.startsWith('firestore/')) return null;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    if (recent[i].code === raw.code) return recent[i];
  }
  return null;
}

/**
 * A thunk rejects with only `err.message` (a string, so the store can hold it), which drops the error's name,
 * code, stack and `cause`. When `error` is such a string, the error the thunk caught under the same message,
 * in the last minute, stands in for it.
 */
export function matchRawError(
  error: unknown,
  remembered: readonly RememberedRawError[],
  now: number,
): unknown {
  if (typeof error !== 'string') return error;
  for (let i = remembered.length - 1; i >= 0; i -= 1) {
    const entry = remembered[i];
    if (entry.message === error && now - entry.at <= RAW_ERROR_MATCH_MS && entry.at <= now + 1000) return entry.error;
  }
  return error;
}

function cleanContext(context: ErrorReportContext | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!context) return result;
  for (const [key, value] of Object.entries(context)) {
    if (value === null || value === undefined || value === '') continue;
    result[key] = String(value);
  }
  return result;
}

export function buildErrorReport(input: BuildErrorReportInput): ErrorReport {
  const raw = readRawErrorDetails(matchRawError(input.error, input.rawErrors ?? [], input.now));
  const failure = matchFirestoreFailure(raw, input.firestoreFailures ?? [], input.now);
  return {
    id: input.id,
    at: new Date(input.now).toISOString(),
    action: input.action ?? null,
    shown: input.shown
      ? { title: input.shown, message: null, text: input.shown, kind: 'userFacing', code: raw.code }
      : friendlyError(input.error, input.action),
    error: raw,
    firestore: failure ? { operation: failure.operation, path: failure.path } : null,
    context: cleanContext(input.context),
    env: input.env,
    componentStack: input.componentStack?.trim() ? input.componentStack.trim() : null,
  };
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      return `  ${line}`;
    })
    .join('\n');
}

/** The copyable text: plain lines, short facts first, long traces last. */
export function formatErrorReport(report: ErrorReport): string {
  const lines: string[] = ['Angelia error report'];
  lines.push(`What: ${report.action ?? 'not given'}`);
  lines.push(`When: ${report.at}`);
  lines.push(`Shown: ${report.shown.text}`);

  lines.push('', 'Error');
  lines.push(`  Code: ${report.error.code ?? 'none'}`);
  lines.push(`  Message: ${report.error.message}`);
  if (report.error.name && report.error.name !== 'Error') lines.push(`  Type: ${report.error.name}`);
  if (report.error.nativeCode) lines.push(`  Native code: ${report.error.nativeCode}`);
  if (report.error.nativeMessage) lines.push(`  Native message: ${report.error.nativeMessage}`);
  if (report.error.cause) lines.push(`  Cause: ${report.error.cause}`);
  if (report.firestore) lines.push(`  Firestore: ${report.firestore.operation} ${report.firestore.path}`);

  const contextEntries = Object.entries(report.context);
  if (contextEntries.length > 0) {
    lines.push('', 'Ids');
    for (const [key, value] of contextEntries) lines.push(`  ${key}: ${value}`);
  }

  lines.push('', 'App');
  lines.push(`  Version: ${report.env.appVersion}`);
  if (report.env.versionDetail && report.env.versionDetail !== report.env.appVersion) {
    lines.push(`  Build: ${report.env.versionDetail}`);
  }
  lines.push(`  Platform: ${report.env.platform}${report.env.osVersion ? ` ${report.env.osVersion}` : ''}`);
  lines.push(`  User: ${report.env.userId ?? 'signed out'}`);
  lines.push(`  Screen: ${report.env.route ?? 'unknown'}`);

  if (report.error.stack) lines.push('', 'Stack', indent(report.error.stack.trim()));
  if (report.componentStack) lines.push('', 'Component stack', indent(report.componentStack));
  return lines.join('\n');
}

/**
 * The only route params a report prints with their value: short identifiers and flags that say which record
 * or tab a screen was showing. Every other param (post text, media JSON, a sign-in `redirect`, an invite
 * `code`, a Circle name) can carry what a person wrote or a secret, so it prints as `key=…` with no value.
 */
const REPORTED_PARAM_KEYS = new Set([
  'id',
  'postId',
  'noteId',
  'messageId',
  'channelId',
  'editPostId',
  'existingChannel',
  'existingTier',
  'tier',
  'from',
  'fromApp',
  'fromOnboarding',
  'tab',
  'mode',
  'scope',
  'pickMode',
  'autoLookup',
  'notificationPrompt',
]);

/** Longest param value a report prints (ids are about 20 characters). */
const MAX_ROUTE_VALUE_LENGTH = 60;

/**
 * Keys expo-router and React Navigation add to a route's params when a screen is opened by a deep link or a
 * push (`pop=true&initial=true&path=…`, a nested `screen`/`params`): navigation plumbing, not the screen's own.
 */
const NAVIGATION_PARAM_KEYS = new Set(['pop', 'initial', 'path', 'screen', 'params']);

/** An invite code is a secret that lets someone join: `/invite/<channelId>/<code>` keeps the Circle, not the code. */
function redactPathname(pathname: string): string {
  return pathname.replace(/^(\/invite\/[^/]+)\/[^/]+/, '$1/…');
}

/**
 * The screen as a report shows it: the pathname (invite codes replaced by `…`) plus the route's own params.
 * Only identifier params (`REPORTED_PARAM_KEYS`) keep their value, capped at 60 characters; any other key
 * prints as `key=…`. Navigation keys are dropped, a value repeated by a nested navigator is listed once, and a
 * param that only repeats a path segment (`/post/abc?id=abc`) is dropped.
 */
export function formatRoute(pathname: string, params: Record<string, string | string[] | undefined>): string {
  const segments = new Set(pathname.split('/').filter(Boolean));
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || NAVIGATION_PARAM_KEYS.has(key) || key.startsWith('__')) continue;
    if (!REPORTED_PARAM_KEYS.has(key)) {
      pairs.push(`${key}=…`);
      continue;
    }
    const values = Array.isArray(value) ? [...new Set(value)] : [value];
    if (values.every((entry) => {
      return segments.has(entry);
    })) continue;
    const text = values.join(',');
    pairs.push(`${key}=${text.length > MAX_ROUTE_VALUE_LENGTH ? `${text.slice(0, MAX_ROUTE_VALUE_LENGTH)}…` : text}`);
  }
  const path = redactPathname(pathname);
  return pairs.length > 0 ? `${path}?${pairs.join('&')}` : path;
}
