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
];

/**
 * The one code that proves a Storage rules refusal (size or type). `storage/unauthenticated`,
 * Firestore `permission-denied` and a bare 403 can mean a signed-out session, an expired token
 * or a rule unrelated to the file, so they get the generic retryable message.
 */
const RULES_PATTERN = 'storage/unauthorized';

/** Shown where a post is waiting for a connection and there is room to explain (upload activity). */
export const WAITING_FOR_CONNECTION_MESSAGE = "Waiting for a connection. Your post will upload when you're back.";

/** The one-line version for the feed banner, which shares its row with an icon and a chevron. */
export const WAITING_FOR_CONNECTION_BANNER = 'Waiting for a connection';

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '';
}

/**
 * Sorts a raw upload error (Firebase codes, fetch failures) into what the person needs to know.
 * `offline` is only for clear network failures: timeouts and unknown errors are `other`, so a
 * stuck upload spends a retry instead of blocking the queue. `rules` is only for
 * `storage/unauthorized` and only when the post has media (`hasMedia`, default true): a refusal
 * of a text-only post isn't about a file.
 */
export function classifyUploadError(error: unknown, options: { hasMedia?: boolean } = {}): UploadFailureKind {
  const text = messageOf(error).toLowerCase();
  if (!text) return 'other';
  if (text.includes(RULES_PATTERN)) return options.hasMedia === false ? 'other' : 'rules';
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
  options: { isEdit?: boolean; queued?: boolean; hasMedia?: boolean } = {},
): UploadFailure {
  const kind = classifyUploadError(error, { hasMedia: options.hasMedia });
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
