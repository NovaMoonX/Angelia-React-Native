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
import { skippedVideosNotice } from '@/lib/share/sharedFiles';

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
  const { addToast } = useToast();
  const { firebaseUser, loading } = useAuth();
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const pendingId = useAppSelector((state) => state.shareIntent.pendingId);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  const resetShareIntentRef = useRef(resetShareIntent);
  resetShareIntentRef.current = resetShareIntent;
  const openingIdRef = useRef<string | null>(null);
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

  // Capture
  useEffect(() => {
    if (!hasShareIntent) return;
    const files = shareIntent.files;
    // Text and links are not offered by the share sheet; ignore anything else that slips through.
    resetShareIntentRef.current();
    if (!files || files.length === 0) return;

    void prepareSharedSession(files)
      .then((session) => {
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
          addToast({ type: 'warning', ...videoNotice });
        }
        if (session.tooLargeCount === 0 && !videoNotice) {
          addToast({ type: 'warning', title: 'Angelia can only take photos and videos from the share sheet' });
        }
      })
      .catch(() => {
        addToast({ type: 'error', title: "Couldn't open what you shared. Please try again." });
      });
  }, [hasShareIntent, shareIntent, dispatch, addToast]);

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
