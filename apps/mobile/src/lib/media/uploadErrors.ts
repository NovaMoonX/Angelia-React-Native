export type UploadFailureKind = 'offline' | 'rules' | 'other';

export interface UploadFailure {
  kind: UploadFailureKind;
  /** Warm, ready-to-show copy. */
  message: string;
  /** False when trying the same thing again can't work (a rules refusal). */
  canRetry: boolean;
}

const OFFLINE_PATTERNS = [
  'network-request-failed',
  'retry-limit-exceeded',
  'firestore/unavailable',
  'network request failed',
  'network error',
  'appears to be offline',
  'unable to resolve host',
  'timed out',
];

const RULES_PATTERNS = ['storage/unauthorized', 'storage/unauthenticated', 'permission-denied', 'status 403'];

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '';
}

/** Sorts a raw upload error (Firebase codes, fetch failures) into what the person needs to know. */
export function classifyUploadError(error: unknown): UploadFailureKind {
  const text = messageOf(error).toLowerCase();
  if (!text) return 'other';
  if (RULES_PATTERNS.some((p) => text.includes(p))) return 'rules';
  if (OFFLINE_PATTERNS.some((p) => text.includes(p))) return 'offline';
  return 'other';
}

/**
 * `queued`: the upload is kept and tried again on its own (the background upload queue), so
 * offline can promise "when you're back". Where nothing is kept (the screen that creates the
 * post), offline says to check the connection instead of promising something that won't happen.
 */
export function describeUploadFailure(
  error: unknown,
  options: { isEdit?: boolean; queued?: boolean } = {},
): UploadFailure {
  const kind = classifyUploadError(error);
  if (kind === 'offline') {
    if (!options.queued) {
      return { kind, message: "You're offline. Check your connection, then try again.", canRetry: true };
    }
    return {
      kind,
      message: options.isEdit
        ? "You're offline. Your changes will save when you're back."
        : "You're offline. Your post will upload when you're back.",
      canRetry: true,
    };
  }
  if (kind === 'rules') {
    return {
      kind,
      message: "This file is too large or isn't a supported type, so it wasn't posted.",
      canRetry: false,
    };
  }
  return {
    kind,
    message: options.isEdit ? "Couldn't save your changes." : "Couldn't upload your post.",
    canRetry: true,
  };
}
