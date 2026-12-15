import { isUploadingMessage } from '../message/pendingMessages';
import type { Message } from '../../models/types';

/**
 * Decisions for applying an over-the-air update when someone comes back to the app (see
 * hooks/useApplyUpdatesOnResume.ts). Everything here is pure so it can be tested without a device.
 */

/** Look for an update at most this often while the app keeps coming to the foreground. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** Only restart into a downloaded update after the app has been in the background this long. */
export const UPDATE_APPLY_AFTER_BACKGROUND_MS = 10 * 60 * 1000;
/** A saved screen older than this is ignored after the restart. */
export const RESUME_ROUTE_MAX_AGE_MS = 2 * 60 * 1000;

export function shouldCheck(lastCheckAt: number | null, now: number): boolean {
  if (lastCheckAt === null) {
    return true;
  }
  // A clock that moved backwards must not block checks until it catches up.
  if (now < lastCheckAt) {
    return true;
  }
  return now - lastCheckAt >= UPDATE_CHECK_INTERVAL_MS;
}

export function shouldApply(params: {
  pending: boolean;
  backgroundedAt: number | null;
  now: number;
  busy: boolean;
}): boolean {
  const { pending, backgroundedAt, now, busy } = params;
  if (!pending || busy || backgroundedAt === null) {
    return false;
  }
  return now - backgroundedAt >= UPDATE_APPLY_AFTER_BACKGROUND_MS;
}

// --- Routes -----------------------------------------------------------------------------------
// Matched against expo-router's `usePathname()`, which has no `(group)` segments: '/post/new', not
// '/(protected)/post/new'. A pattern ending in '/*' also matches everything below it.

/**
 * Screens where a restart would throw away something the person hasn't finished and that nothing
 * saves for them: captured or recorded media, profile edits and the feedback form, and every
 * sign-in / sign-up / join form. An update waits for the next return to the app instead.
 *
 * Deliberately NOT here:
 * - the post composer: it saves its draft (text, Circle, tier, media with saved captions) to
 *   AsyncStorage as it goes (`POST_CREATE_DRAFT_KEY`), so it restores itself. Editing an existing
 *   post (`editPostId`) has no draft and is blocked (see `isNoReloadRoute`).
 * - conversation and private note screens: their drafts persist (separate PR).
 */
const NO_RELOAD_ROUTES = [
  '/post/uploading',
  '/account', // edit profile and the feedback form
  '/camera',
  '/gallery',
  '/audio-record',
  '/auth',
  '/complete-profile',
  '/verify-email',
  '/join-channel',
  '/connect-request',
  '/circle-invite-link',
  '/invite/*',
  '/scan-qr',
];

/** Never put someone back on these after a restart (sign-in and onboarding, the landing screens, capture flows). */
const NO_RESTORE_ROUTES = [
  '/',
  '/feed', // where the app lands anyway
  '/about',
  '/auth',
  '/complete-profile',
  '/verify-email',
  '/join-channel',
  '/connect-request',
  '/circle-invite-link',
  '/invite/*',
  '/scan-qr',
  '/error-fallback',
  '/+not-found',
  '/post/uploading',
  '/camera',
  '/gallery',
  '/audio-record',
];

function normalizePath(pathname: string): string {
  const withoutQuery = pathname.split('?')[0].split('#')[0];
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

function matchesAny(pathname: string, patterns: string[]): boolean {
  const path = normalizePath(pathname);
  return patterns.some((pattern) => {
    if (pattern.endsWith('/*')) {
      const base = pattern.slice(0, -2);
      return path === base || path.startsWith(`${base}/`);
    }
    return path === pattern;
  });
}

/** `searchParams` are the focused screen's params (expo-router `useGlobalSearchParams()`). */
export function isNoReloadRoute(pathname: string, searchParams: Record<string, unknown> = {}): boolean {
  // The composer in edit mode: an existing post has no saved draft.
  if (normalizePath(pathname) === '/post/new' && searchParams.editPostId) {
    return true;
  }
  return matchesAny(pathname, NO_RELOAD_ROUTES);
}

export function isRestorableRoute(pathname: string): boolean {
  return !matchesAny(pathname, NO_RESTORE_ROUTES);
}

// --- Uploads in progress ----------------------------------------------------------------------

/**
 * A post upload still working (`queued`, `uploading`, `finalizing`) or a message / private note reply
 * whose photos haven't finished uploading. `waiting` (no connection) and `error` are not counted: the
 * stored job resumes on the next launch (`resumeQueuedPostUploads`), so a restart loses nothing.
 */
export function hasUploadInProgress(params: {
  postUploads: Array<{ status: string }>;
  messageLists: Array<Message[] | undefined>;
}): boolean {
  const { postUploads, messageLists } = params;
  const postBusy = postUploads.some((upload) => {
    return upload.status === 'queued' || upload.status === 'uploading' || upload.status === 'finalizing';
  });
  if (postBusy) {
    return true;
  }
  return messageLists.some((messages) => {
    return (messages ?? []).some((message) => {
      return isUploadingMessage(message);
    });
  });
}

// --- Return to the same screens (the whole back stack) ------------------------------------------

export type RouteParams = Record<string, string | string[]>;

/** One screen of the saved stack. */
export interface ResumeScreen {
  pathname: string;
  /** Search params only: the values of dynamic segments are already in `pathname`. */
  params: RouteParams;
  /** The post this screen shows, when it shows one, so restoring can check the post is still there. */
  postId: string | null;
}

export interface ResumeStack {
  /** Bottom to top, not including the feed the app always lands on. */
  screens: ResumeScreen[];
  savedAt: number;
}

/** The parts of a React Navigation state that are read here. */
export interface NavRoute {
  name: string;
  params?: Record<string, unknown>;
  state?: NavState;
}
export interface NavState {
  index?: number;
  routes: NavRoute[];
}

/** Screens that show one post, and the param that carries its id. */
const POST_ID_PARAM: Record<string, string> = {
  'post/[id]': 'id',
  conversation: 'postId',
  'private-notes-host/[postId]': 'postId',
  'private-notes-sender/[postId]': 'postId',
  'private-note-thread/[postId]/[noteId]': 'postId',
};

/**
 * The routes of the signed-in stack, bottom to top, up to the focused screen. Null when the focused
 * root screen isn't the signed-in stack (sign-in, a join form) or its state hasn't been created yet.
 */
export function getProtectedStack(rootState: NavState | undefined): NavRoute[] | null {
  if (!rootState || rootState.routes.length === 0) {
    return null;
  }
  const focusedIndex = rootState.index ?? rootState.routes.length - 1;
  const focused = rootState.routes[focusedIndex];
  if (!focused || focused.name !== '(protected)' || !focused.state || focused.state.routes.length === 0) {
    return null;
  }
  const stack = focused.state;
  const top = stack.index ?? stack.routes.length - 1;
  return stack.routes.slice(0, top + 1);
}

export interface FocusedScreen {
  /** The screen's name in the navigator, e.g. 'post/[id]' (or '+not-found'). */
  name: string;
  pathname: string;
  params: RouteParams;
}

/** The screen on top, followed down through nested navigators. Null if it can't be read yet. */
export function getFocusedScreen(rootState: NavState | undefined): FocusedScreen | null {
  let state: NavState | undefined = rootState;
  let route: NavRoute | undefined;
  while (state && state.routes.length > 0) {
    route = state.routes[state.index ?? state.routes.length - 1];
    state = route?.state;
  }
  if (!route || route.name === '(protected)') {
    return null;
  }
  const params = cleanParams(route.params ?? {}, new Set());
  if (route.name === 'index') {
    return { name: route.name, pathname: '/', params };
  }
  const screen = resolveScreen(route);
  if (!screen) {
    return null;
  }
  return { name: route.name, pathname: screen.pathname, params };
}

function cleanParams(source: Record<string, unknown>, skip: Set<string>): RouteParams {
  const cleaned: RouteParams = {};
  Object.entries(source).forEach(([key, value]) => {
    if (skip.has(key)) {
      return;
    }
    if (typeof value === 'string') {
      cleaned[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
      cleaned[key] = value as string[];
    }
  });
  return cleaned;
}

/** '/post/abc123' from the screen name 'post/[id]' and its params; null if a path value is missing. */
function resolveScreen(route: NavRoute): ResumeScreen | null {
  const params = route.params ?? {};
  const used = new Set<string>();
  let missing = false;
  const segments = route.name.split('/').map((segment) => {
    const match = /^\[(\.\.\.)?(.+)\]$/.exec(segment);
    if (!match) {
      return segment;
    }
    const value = params[match[2]];
    used.add(match[2]);
    if (typeof value === 'string' && value.length > 0) {
      return encodeURIComponent(value);
    }
    if (match[1] && Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string')) {
      return (value as string[]).map((item) => { return encodeURIComponent(item); }).join('/');
    }
    missing = true;
    return segment;
  });
  if (missing) {
    return null;
  }
  const pathname = `/${segments.join('/')}`;
  const postIdKey = POST_ID_PARAM[route.name];
  const postIdValue = postIdKey ? params[postIdKey] : null;
  return {
    pathname,
    // The composer saves its own draft; incoming params (e.g. captured media) would stop it loading that draft.
    params: pathname === '/post/new' ? {} : cleanParams(params, used),
    postId: typeof postIdValue === 'string' && postIdValue.length > 0 ? postIdValue : null,
  };
}

/**
 * The stack to save before a restart: every screen from the bottom of the signed-in stack up to the
 * focused one, minus the feed at the bottom. It stops at the first screen that can't be put back
 * (sign-in or capture screens, a missing path value), so what's saved is always a clean prefix of what
 * the person had open. Null when there is nothing beyond the feed to restore.
 */
export function buildResumeStack(stack: NavRoute[], now: number): ResumeStack | null {
  const screens: ResumeScreen[] = [];
  for (let index = 0; index < stack.length; index += 1) {
    const route = stack[index];
    if (index === 0 && route.name === 'feed') {
      continue;
    }
    const screen = resolveScreen(route);
    if (!screen || !isRestorableRoute(screen.pathname)) {
      break;
    }
    // An edit has no saved draft to come back to.
    if (isNoReloadRoute(screen.pathname, route.params ?? {})) {
      break;
    }
    screens.push(screen);
  }
  if (screens.length === 0) {
    return null;
  }
  return { screens, savedAt: now };
}

export function serializeResumeStack(stack: ResumeStack): string {
  return JSON.stringify(stack);
}

export function isResumeStackFresh(stack: ResumeStack, now: number): boolean {
  const age = now - stack.savedAt;
  return age >= 0 && age < RESUME_ROUTE_MAX_AGE_MS;
}

function isRouteParams(value: unknown): value is RouteParams {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((item) => {
    return typeof item === 'string' || (Array.isArray(item) && item.every((entry) => { return typeof entry === 'string'; }));
  });
}

/**
 * What was stored, if it is well formed and fresh. Screens are kept up to the first one that is
 * malformed or somewhere we never put people back. Otherwise null.
 */
export function parseResumeStack(raw: string | null, now: number): ResumeStack | null {
  if (!raw) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as { screens?: unknown; savedAt?: unknown };
  if (typeof candidate.savedAt !== 'number' || !Array.isArray(candidate.screens)) {
    return null;
  }
  const screens: ResumeScreen[] = [];
  for (const item of candidate.screens as unknown[]) {
    const screen = item as Partial<ResumeScreen> | null;
    if (
      !screen ||
      typeof screen.pathname !== 'string' ||
      !screen.pathname.startsWith('/') ||
      !isRestorableRoute(screen.pathname) ||
      !isRouteParams(screen.params) ||
      (screen.postId !== null && typeof screen.postId !== 'string')
    ) {
      break;
    }
    screens.push({ pathname: screen.pathname, params: screen.params, postId: screen.postId });
  }
  const stack: ResumeStack = { screens, savedAt: candidate.savedAt };
  if (screens.length === 0 || !isResumeStackFresh(stack, now)) {
    return null;
  }
  return stack;
}
