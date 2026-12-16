/**
 * The one place a failure becomes words a person reads. Every error shown in the app (toasts, inline
 * text, failure screens) goes through `friendlyError`; the raw error (a Firebase code such as
 * `[firestore/permission-denied] …`, a stack) appears only in the debug report (`errorReport.ts`).
 *
 * Pure: no React Native imports, so node tests can load it.
 */

/** What kind of failure it was, decided from the one code (or exact message) that proves it. */
export type FailureKind =
  | 'offline'
  | 'timeout'
  | 'permission'
  | 'signedOut'
  | 'notFound'
  | 'alreadyExists'
  | 'busy'
  | 'tooManyTries'
  | 'conflict'
  | 'cancelled'
  | 'inProgress'
  | 'invalid'
  | 'auth'
  | 'userFacing'
  | 'unknown';

export interface FriendlyError {
  /** Short headline: "Couldn't add your reaction", or the purpose-written sentence itself. */
  title: string;
  /** What happened and what to do next; null when the title already says it all. */
  message: string | null;
  /** Title and message as one line, for inline text: "Couldn't add your reaction. Check your connection and try again." */
  text: string;
  kind: FailureKind;
  /** The Firebase-style code it was read from ("firestore/permission-denied"), for the debug report only. */
  code: string | null;
}

// ---- Purpose-written messages ----------------------------------------------------------------

const USER_FACING_TEXTS = new Set<string>();

/**
 * Marks a sentence written for people (a limit, a rule they can act on) so `friendlyError` shows it
 * as is instead of replacing it. Use it where the sentence is defined; it returns the text unchanged:
 * `export const LIMIT_MESSAGE = userFacing('You can react with up to 10 different GIFs …');`
 */
export function userFacing(text: string): string {
  USER_FACING_TEXTS.add(text);
  return text;
}

/** An Error whose message is written for people; thrown where the cause is something they can fix. */
export class UserFacingError extends Error {
  /** The raw failure behind the words, for the debug report only. */
  readonly cause: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'UserFacingError';
    this.cause = cause ?? null;
    USER_FACING_TEXTS.add(message);
  }
}

// ---- Reading the code ---------------------------------------------------------------------------

const BRACKETED_CODE = /\[([a-z]+\/[a-z0-9-]+)\]/i;
const BRACKETED_CODE_PREFIX = /^\s*\[[a-z]+\/[a-z0-9-]+\]\s*/i;

/**
 * The Firebase-style code behind an error, from `error.code` ("firestore/permission-denied", or a bare
 * "permission-denied" from the web SDK) or from the "[firestore/permission-denied] …" prefix React Native
 * Firebase puts on its messages (thunks pass only the message along, so the prefix is often all that's left).
 */
export function readErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  const text = readErrorMessage(error);
  const match = text ? BRACKETED_CODE.exec(text) : null;
  return match ? match[1].toLowerCase() : null;
}

/** The raw message of anything thrown or rejected, for matching and for the debug report. */
export function readErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message ?? '';
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

/** The part after the service: "firestore/permission-denied" → "permission-denied". */
function bareCode(code: string): string {
  const slash = code.indexOf('/');
  return slash >= 0 ? code.slice(slash + 1) : code;
}

/** One kind per code. Firestore, Functions and the web SDK share gRPC status names, so the bare name is enough. */
const KIND_BY_BARE_CODE: Record<string, FailureKind> = {
  unavailable: 'offline',
  'deadline-exceeded': 'timeout',
  'permission-denied': 'permission',
  unauthenticated: 'signedOut',
  'not-found': 'notFound',
  'already-exists': 'alreadyExists',
  'resource-exhausted': 'busy',
  aborted: 'conflict',
  // `failed-precondition` is also what a missing Firestore index reports, so it gets the neutral 'unknown' line.
  cancelled: 'cancelled',
  'invalid-argument': 'invalid',
  'out-of-range': 'invalid',
};

/** Storage and Auth name their codes differently, so they're matched whole. */
const KIND_BY_FULL_CODE: Record<string, FailureKind> = {
  'storage/unauthorized': 'permission',
  'storage/unauthenticated': 'signedOut',
  'storage/object-not-found': 'notFound',
  'storage/bucket-not-found': 'unknown',
  'storage/quota-exceeded': 'busy',
  'storage/retry-limit-exceeded': 'offline',
  'storage/canceled': 'cancelled',
  'storage/cancelled': 'cancelled',
  'auth/network-request-failed': 'offline',
  'auth/too-many-requests': 'tooManyTries',
  'auth/user-token-expired': 'signedOut',
  'auth/no-current-user': 'signedOut',
  'auth/requires-recent-login': 'signedOut',
};

/** Sign-in and account codes, each with its own sentence (they appear on the sign-in screen, not after an action). */
const AUTH_MESSAGES: Record<string, string> = {
  'auth/invalid-email': "Hmm, that email doesn't look quite right. Mind double-checking?",
  // Intentionally identical: never reveal whether the email or the password was wrong.
  'auth/user-not-found': 'Incorrect email or password. Please try again.',
  'auth/wrong-password': 'Incorrect email or password. Please try again.',
  'auth/invalid-credential': 'Incorrect email or password. Please try again.',
  'auth/invalid-login-credentials': 'Incorrect email or password. Please try again.',
  'auth/user-disabled': "This account has been turned off. Email angelia-support@moondreams.dev and we'll help.",
  'auth/email-already-in-use': 'That email is already registered. Try signing in instead!',
  'auth/weak-password': 'That password is a little weak. Try a longer one with a number and a symbol.',
  'auth/operation-not-allowed': "That way of signing in isn't available yet. Try your email and password instead.",
  'auth/account-exists-with-different-credential':
    'An account with this email already exists. Try another way of signing in.',
  'auth/credential-already-in-use': 'That sign-in is already linked to another account.',
  'auth/expired-action-code': 'That link has expired. Ask for a new one and try again.',
  'auth/invalid-action-code': 'That link has expired or was already used. Ask for a new one and try again.',
  'auth/missing-email': 'Pop your email in first.',
  'auth/missing-password': 'Pop your password in first.',
};

/**
 * Exact messages the app's own code rejects with that aren't written for people ("Message not found").
 * Matched whole, never by a word inside them.
 */
const KIND_BY_INTERNAL_MESSAGE: Record<string, FailureKind> = {
  'User not authenticated': 'signedOut',
  'User not found': 'notFound',
  'Message not found': 'notFound',
  'Post not found': 'notFound',
  'Photo not found': 'notFound',
  'Private note not found': 'notFound',
  'Request not found': 'notFound',
  'Task not found': 'notFound',
  'Circle not found': 'notFound',
  'Channel not found': 'notFound',
  'Reaction already in progress': 'inProgress',
};

/** Network failures that arrive with no code: fetch's TypeError and the native networking layer. */
const OFFLINE_MESSAGES = ['network request failed', 'the internet connection appears to be offline', 'unable to resolve host'];

/**
 * Android reports "offline" from Firestore as code `firestore/unknown` (native code `unknown`) with the bare
 * message `UNAVAILABLE`, not as `firestore/unavailable`. Matched whole, after the "[firestore/unknown] " prefix.
 */
function isNativeUnavailable(message: string): boolean {
  return message.replace(BRACKETED_CODE_PREFIX, '').trim().toUpperCase() === 'UNAVAILABLE';
}

const REASONS: Record<Exclude<FailureKind, 'auth' | 'userFacing'>, string> = {
  offline: 'Check your connection and try again.',
  timeout: 'It took too long to hear back. Check your connection and try again.',
  permission: "It looks like you don't have access to that right now. If it keeps happening, let us know with Share Beta Feedback in Account.",
  signedOut: 'Your sign-in needs a refresh. Sign out and back in, then try again.',
  notFound: 'It may have been deleted.',
  alreadyExists: "It's already there.",
  busy: 'Angelia is a little busy right now. Give it a minute and try again.',
  tooManyTries: 'Too many tries in a row. Give it a minute and try again.',
  conflict: 'Something else changed at the same moment. Try again.',
  cancelled: 'It stopped before it finished. Try again.',
  inProgress: 'The last one is still saving. Give it a second.',
  invalid: "Something about it didn't look right. Try again, and let us know if it keeps happening.",
  unknown: 'Try again in a moment.',
};

function classify(error: unknown, code: string | null): FailureKind {
  const message = readErrorMessage(error).trim();
  if (message && USER_FACING_TEXTS.has(message)) return 'userFacing';
  if (code) {
    const lower = code.toLowerCase();
    if (AUTH_MESSAGES[lower]) return 'auth';
    if (KIND_BY_FULL_CODE[lower]) return KIND_BY_FULL_CODE[lower];
    const kind = KIND_BY_BARE_CODE[bareCode(lower)];
    if (kind) return kind;
  }
  if (message && KIND_BY_INTERNAL_MESSAGE[message]) return KIND_BY_INTERNAL_MESSAGE[message];
  if (isNativeUnavailable(message)) return 'offline';
  const lowerMessage = message.toLowerCase();
  if (OFFLINE_MESSAGES.some((pattern) => {
    return lowerMessage.includes(pattern);
  })) return 'offline';
  return 'unknown';
}

/**
 * Turns anything thrown or rejected into warm, plain copy. `action` is what the person was doing, as a
 * verb phrase that follows "Couldn't": "add your reaction", "send your message", "join this Circle".
 * Purpose-written messages (`userFacing`, `UserFacingError`) pass through unchanged; a raw code or
 * "[firestore/…]" never reaches the result.
 */
export function friendlyError(error: unknown, action?: string | null): FriendlyError {
  const code = readErrorCode(error);
  const kind = classify(error, code);
  const title = action ? `Couldn't ${action}` : 'Something went wrong';

  if (kind === 'userFacing') {
    const text = readErrorMessage(error).trim();
    return { title: text, message: null, text, kind, code };
  }
  const message = kind === 'auth' && code ? AUTH_MESSAGES[code.toLowerCase()] : REASONS[kind as keyof typeof REASONS];
  return { title, message, text: `${title}. ${message}`, kind, code };
}
