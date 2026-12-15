/**
 * The last few debug reports and Firestore failures, in memory only (gone when the app is closed).
 * Pure: no React Native imports, so node tests can load it.
 */
import { RAW_ERROR_MATCH_MS, type ErrorReport, type FirestoreFailure, type RememberedRawError } from './errorReport';
import { readErrorMessage } from './friendlyError';

/** How many reports the Details view and the Error reports screen can go back through. */
export const MAX_ERROR_REPORTS = 25;
const MAX_FIRESTORE_FAILURES = 20;
const MAX_RAW_ERRORS = 30;

let reports: ErrorReport[] = [];
let firestoreFailures: FirestoreFailure[] = [];
let rawErrors: RememberedRawError[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => {
    listener();
  });
}

export function addErrorReport(report: ErrorReport): void {
  reports = [report, ...reports].slice(0, MAX_ERROR_REPORTS);
  notify();
}

/** Newest first. The same array until a report is added, so it can back `useSyncExternalStore`. */
export function getErrorReports(): readonly ErrorReport[] {
  return reports;
}

export function getErrorReport(id: string): ErrorReport | null {
  return (
    reports.find((report) => {
      return report.id === id;
    }) ?? null
  );
}

/**
 * Forgets everything kept for debugging: the reports, the recent Firestore failures and the remembered raw
 * errors. Called when the signed-in account changes, so the next person never sees the last one's reports.
 */
export function clearErrorReports(): void {
  reports = [];
  firestoreFailures = [];
  rawErrors = [];
  notify();
}

export function subscribeToErrorReports(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordFirestoreFailure(failure: FirestoreFailure): void {
  firestoreFailures = [...firestoreFailures, failure].slice(-MAX_FIRESTORE_FAILURES);
}

/** Oldest first. */
export function getFirestoreFailures(): readonly FirestoreFailure[] {
  return firestoreFailures;
}

/**
 * Keeps an error a thunk caught, under its message, for a minute, so the report for the string the thunk
 * rejected with can still show the error's name, code, stack and cause (`matchRawError`). Bounded.
 */
export function rememberRawError(error: unknown, now: number = Date.now()): void {
  if (!error || typeof error !== 'object') return;
  const message = readErrorMessage(error);
  if (!message) return;
  rawErrors = [...rawErrors.filter((entry) => {
    return now - entry.at <= RAW_ERROR_MATCH_MS;
  }), { message, error, at: now }].slice(-MAX_RAW_ERRORS);
}

/** Oldest first. */
export function getRememberedRawErrors(): readonly RememberedRawError[] {
  return rawErrors;
}
