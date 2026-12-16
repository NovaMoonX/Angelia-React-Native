import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { store } from '@/store';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import {
  sessionsOwnedByOtherUsers,
  shareOpened,
  shareReceived,
  signedInUserChanged,
} from '@/store/slices/shareIntentSlice';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { MAX_FILE_SIZE_MB } from '@/models/constants';
import { pushRouteWhenNavigatorReady } from '@/lib/pushRouteWhenReady';
import { prepareSharedSession } from '@/lib/share/prepareSharedSession';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import { createCaptureSequence } from '@/lib/share/captureSequence';
import { rememberShareContainer, sweepShareContainer } from '@/lib/share/shareContainerSweep';
import { readQueuedUploadMediaUris } from '@/store/actions/postActions';
import { SHARE_NOTICE_MS, skippedVideosNotice, toLocalUri, unreadableItemsNotice } from '@/lib/share/sharedFiles';

/** Shown if getting the shared files ready (compressing photos, opening videos) takes longer than a moment. */
const PREPARING_TOAST_TITLE = 'Getting your photos and videos ready…';
const PREPARING_TOAST_DELAY_MS = 1000;
/** A safety net only: the toast is taken away as soon as the files are ready or fail. */
const PREPARING_TOAST_MAX_MS = 120_000;

/** Screens where the app is signing in, starting up or uploading: a shared post waits until they are done. */
const SETTLING_PATHS = new Set([
  '/',
  '/share-intent',
  '/auth',
  '/complete-profile',
  '/verify-email',
  '/post/uploading',
]);

/**
 * Receives photos and videos shared to Angelia from the system share sheet and opens a new post
 * with them (docs/2026/12/11/SHARE_INTENT.md). Mounted once, inside the providers and next to the
 * root stack, so it works from a cold start, from the background and while signed out.
 *
 * Two steps. Capture: the files are copied into the store as a shared post session and the
 * library's own copy is cleared, so a backgrounded app (Google sign-in does that) can't lose them.
 * Open: once someone is signed in and the app has settled, the shared composer is pushed on top of
 * whatever is open. A post already being written stays mounted underneath with its draft untouched.
 */
export function ShareIntentHandler() {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const { addToast, dismissToast } = useToast();
  const { firebaseUser, loading } = useAuth();
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const pendingId = useAppSelector((state) => state.shareIntent.pendingId);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  const resetShareIntentRef = useRef(resetShareIntent);
  resetShareIntentRef.current = resetShareIntent;
  const openingIdRef = useRef<string | null>(null);
  // Numbers each share as it arrives; a share still being prepared when a newer one arrives is dropped.
  const captureSequenceRef = useRef(createCaptureSequence());
  // Who is signed in right now (null while signed out or still restoring): stamped on each share.
  const signedInUidRef = useRef<string | null>(null);
  signedInUidRef.current = firebaseUser?.uid ?? null;

  // A share belongs to the account that was signed in when it arrived. When someone signs out or
  // another account signs in, the other account's shares are dropped so they can't open for the next
  // person. Shares captured while signed out are kept: they wait for whoever signs in.
  const signedInUid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (loading) return;
    const { sessions } = store.getState().shareIntent;
    void deleteSharedFiles(
      sessionsOwnedByOtherUsers(sessions, signedInUid).flatMap((session) => { return session.heldUris; }),
    );
    dispatch(signedInUserChanged(signedInUid));
  }, [loading, signedInUid, dispatch]);

  // Launch sweep (iOS): files the share extension left in the App Group container that nothing uses
  // any more (a force-quit or an error screen closed some other way) go after a day.
  useEffect(() => {
    void sweepShareContainer(async () => {
      const sessions = Object.values(store.getState().shareIntent.sessions);
      const held = sessions.flatMap((session) => {
        return [...session.heldUris, ...session.media.map((file) => { return file.uri; })];
      });
      return [...held, ...(await readQueuedUploadMediaUris())];
    });
  }, []);

  // Capture
  useEffect(() => {
    if (!hasShareIntent) return;
    const files = shareIntent.files;
    // Text and links are not offered by the share sheet; ignore anything else that slips through.
    resetShareIntentRef.current();
    if (!files || files.length === 0) return;

    // So the launch sweep can find the container later (the files are in it, the app has no other way to know where).
    void rememberShareContainer(files.flatMap((file) => { return file.path ? [toLocalUri(file.path)] : []; }));
    const capture = captureSequenceRef.current.next();
    // Preparing several photos can take a while: after a second, say so, and take it away when done.
    let preparingToastId: string | null = null;
    const preparingTimer = setTimeout(() => {
      preparingToastId = addToast({ type: 'info', title: PREPARING_TOAST_TITLE, autoDismissMs: PREPARING_TOAST_MAX_MS });
    }, PREPARING_TOAST_DELAY_MS);
    const stopPreparingToast = () => {
      clearTimeout(preparingTimer);
      if (preparingToastId) dismissToast(preparingToastId);
    };
    void prepareSharedSession(files)
      .then((session) => {
        stopPreparingToast();
        if (!captureSequenceRef.current.isLatest(capture)) {
          // A newer share arrived while this one was being prepared (it may even have finished
          // first), so this one must not replace it. Let go of the copies it holds.
          void deleteSharedFiles(session.heldUris);
          return;
        }
        const unreadableNotice = unreadableItemsNotice(session.unreadableCount);
        if (session.media.length > 0) {
          const { pendingId: heldId, sessions } = store.getState().shareIntent;
          const replacesHeldShare = heldId != null;
          if (heldId) {
            void deleteSharedFiles(sessions[heldId]?.heldUris ?? []);
          }
          dispatch(shareReceived({ ...session, ownerUid: signedInUidRef.current }));
          if (replacesHeldShare) {
            addToast({ type: 'info', title: 'Replaced the photos and videos you shared earlier with the newest ones' });
          }
          return;
        }
        const videoNotice = skippedVideosNotice(session.skippedVideos);
        if (session.tooLargeCount > 0) {
          addToast({ type: 'warning', title: `${session.tooLargeCount} photo(s) skipped — over ${MAX_FILE_SIZE_MB}MB` });
        }
        if (videoNotice) {
          addToast({ type: 'warning', autoDismissMs: SHARE_NOTICE_MS, ...videoNotice });
        }
        if (unreadableNotice) {
          addToast({ type: 'warning', ...unreadableNotice });
        }
        if (session.tooLargeCount === 0 && !videoNotice && !unreadableNotice) {
          addToast({ type: 'warning', title: 'Angelia can only take photos and videos from the share sheet' });
        }
      })
      .catch(() => {
        stopPreparingToast();
        if (!captureSequenceRef.current.isLatest(capture)) return;
        addToast({ type: 'error', title: "Couldn't open what you shared. Please try again." });
      });
  }, [hasShareIntent, shareIntent, dispatch, addToast, dismissToast]);

  // Open
  const isSignedIn =
    !loading &&
    firebaseUser != null &&
    currentUser != null &&
    currentUser.accountProgress.signUpComplete &&
    currentUser.accountProgress.onboardingComplete !== false &&
    (firebaseUser.emailVerified || currentUser.accountProgress.emailVerified);
  const isSettled = !SETTLING_PATHS.has(pathname);

  useEffect(() => {
    if (!pendingId || !isSignedIn || !isSettled) return;
    if (openingIdRef.current === pendingId) return;
    openingIdRef.current = pendingId;

    void pushRouteWhenNavigatorReady(
      () => {
        // push, not replace: a post already open stays underneath and comes back when this one is left.
        router.push({ pathname: '/(protected)/post/new', params: { shareId: pendingId } });
      },
      async () => store.getState().shareIntent.pendingId !== pendingId,
    ).then((pushed) => {
      if (pushed) {
        // Only now stop holding the share: if the push threw, the retry still finds it pending.
        dispatch(shareOpened(pendingId));
      } else if (openingIdRef.current === pendingId) {
        // Gave up or was replaced: let the next change of screen try again.
        openingIdRef.current = null;
      }
    });
  }, [pendingId, isSignedIn, isSettled, dispatch, router]);

  return null;
}
