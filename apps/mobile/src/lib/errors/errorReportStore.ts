/**
 * The last few debug reports and Firestore failures, in memory only (gone when the app is closed).
 * Pure: no React Native imports, so node tests can load it.
 */
import type { ErrorReport, FirestoreFailure } from './errorReport';

/** How many reports the Details view and the Error reports screen can go back through. */
export const MAX_ERROR_REPORTS = 25;
const MAX_FIRESTORE_FAILURES = 20;

let reports: ErrorReport[] = [];
let firestoreFailures: FirestoreFailure[] = [];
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

export function clearErrorReports(): void {
  reports = [];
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
