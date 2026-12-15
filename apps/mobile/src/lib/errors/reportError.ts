/**
 * The one way the app raises an error a person sees: turns it into friendly copy (`friendlyError`) and
 * keeps the full debug report (`errorReport.ts`) for the Details view. Call sites stay one line, through
 * `useShowError()` for a toast, or this directly for inline text and failure screens.
 */
import { Platform } from 'react-native';
import { getAuth } from '@react-native-firebase/auth';
import { getRunningVersion } from '@/components/account/AppVersionFooter';
import { APP_VERSION } from '@/models/constants';
import { buildErrorReport, type ErrorReport, type ErrorReportContext, type ReportEnvironment } from './errorReport';
import { addErrorReport, getFirestoreFailures } from './errorReportStore';
import type { FriendlyError } from './friendlyError';

export interface ReportErrorInput {
  /** What the person was doing, as a verb phrase after "Couldn't": "add your reaction". */
  action: string;
  error: unknown;
  /** Ids involved (postId, messageId, noteId, channelId …). */
  context?: ErrorReportContext;
  /** A React component stack, after a crash. */
  componentStack?: string | null;
  /** Purpose-written copy shown instead of the mapping (an upload failure's own wording). */
  shown?: string | null;
}

export interface ReportedError extends FriendlyError {
  /** Opens this report in the Details view. */
  reportId: string;
}

let currentRoute: string | null = null;
let counter = 0;

/** Kept current by the root layout, so a report says which screen it came from. */
export function setCurrentRoute(route: string | null): void {
  currentRoute = route;
}

function readEnvironment(): ReportEnvironment {
  // A report is made while something is already failing: reading a fact must never be what fails next.
  let appVersion = APP_VERSION;
  let versionDetail: string | null = null;
  try {
    const running = getRunningVersion();
    appVersion = running.label.replace(/^Version\s+/, '');
    versionDetail = running.detail;
  } catch {
    // Keep the store version.
  }
  let userId: string | null = null;
  try {
    userId = getAuth().currentUser?.uid ?? null;
  } catch {
    userId = null;
  }
  return {
    appVersion,
    versionDetail,
    platform: Platform.OS,
    osVersion: Platform.Version == null ? null : String(Platform.Version),
    userId,
    route: currentRoute,
  };
}

/** Records the report and returns the copy to show; the raw error goes only into the report. */
export function reportError({ action, error, context, componentStack, shown }: ReportErrorInput): ReportedError {
  counter += 1;
  const now = Date.now();
  const id = `${now.toString(36)}-${counter}`;
  const report: ErrorReport = buildErrorReport({
    id,
    now,
    action,
    error,
    context,
    env: readEnvironment(),
    firestoreFailures: getFirestoreFailures(),
    componentStack,
    shown,
  });
  addErrorReport(report);
  if (__DEV__) {
    console.log(`[reportError] ${action}:`, error);
  }
  return { ...report.shown, reportId: id };
}
