import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { router, useNavigationContainerRef } from 'expo-router';
import * as Updates from 'expo-updates';
import { useStore } from 'react-redux';
import { OTA_RESUME_ROUTE_KEY } from '@/models/constants';
import { pushRouteWhenNavigatorReady } from '@/lib/pushRouteWhenReady';
import {
  RESUME_ROUTE_MAX_AGE_MS,
  buildResumeStack,
  getFocusedScreen,
  getProtectedStack,
  hasUploadInProgress,
  isNoReloadRoute,
  parseResumeStack,
  serializeResumeStack,
  shouldApply,
  shouldCheck,
  type NavState,
  type ResumeStack,
} from '@/lib/updates/applyOnResume';
import type { RootState } from '@/store';

const POLL_MS = 100;
/** How long to wait for the posts to load before deciding whether a saved post screen still exists. */
const POSTS_LOADED_TIMEOUT_MS = 10_000;
/** How long to wait for a pushed screen to show up. */
const PUSH_SETTLE_TIMEOUT_MS = 1_500;

// Updates can't run in a development build or Expo Go, or when the build has them switched off.
const UPDATES_AVAILABLE =
  !__DEV__ &&
  Updates.isEnabled &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitUntil(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) {
      return true;
    }
    await delay(POLL_MS);
  }
  return condition();
}

/**
 * Brings an over-the-air update in sooner, without surprising anyone. Mounted once near the root.
 *
 * - Each time the app comes to the foreground (at most every 30 minutes) it checks for an update and
 *   downloads it in the background. One already downloaded at launch counts too.
 * - When someone returns after 10 minutes or more away and an update is waiting, it restarts the app
 *   right then, so it looks like opening the app. Never while the app is in use, never in the
 *   background, and not while an upload is running or on a screen with unsaved input
 *   (see lib/updates/applyOnResume.ts).
 * - Before the restart it saves the screens they had open; after it, it puts them back in order.
 *
 * A failed check, download or restart is never shown: it is logged and the app carries on.
 */
export function useApplyUpdatesOnResume(): void {
  const store = useStore<RootState>();
  const navigationRef = useNavigationContainerRef();
  const { isUpdatePending } = Updates.useUpdates();

  const pendingRef = useRef(false);
  const backgroundedAtRef = useRef<number | null>(null);
  const lastCheckAtRef = useRef<number | null>(null);
  const checkingRef = useRef(false);
  const didRestoreRef = useRef(false);

  // An update the launch check already downloaded.
  useEffect(() => {
    if (isUpdatePending) {
      pendingRef.current = true;
    }
  }, [isUpdatePending]);

  useEffect(() => {
    if (!UPDATES_AVAILABLE) {
      return;
    }

    const getRootState = (): NavState | undefined => {
      if (!navigationRef.isReady()) {
        return undefined;
      }
      return navigationRef.getRootState() as unknown as NavState;
    };

    // Unknown (the navigator isn't readable) counts as busy: better to wait than to guess.
    const isBusy = (): boolean => {
      const focused = getFocusedScreen(getRootState());
      if (!focused || isNoReloadRoute(focused.pathname, focused.params)) {
        return true;
      }
      const state = store.getState();
      return hasUploadInProgress({
        postUploads: Object.values(state.uploads.byPostId),
        messageLists: [
          ...Object.values(state.conversation.messagesByPost),
          ...Object.values(state.privateNotes.threadMessagesByKey),
        ],
      });
    };

    const checkAndFetch = async () => {
      checkingRef.current = true;
      try {
        const check = await Updates.checkForUpdateAsync();
        lastCheckAtRef.current = Date.now();
        // A roll back to the build's own code is how a bad update gets pulled, so it lands as fast as an update.
        if (check.isAvailable || check.isRollBackToEmbedded) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew || fetched.isRollBackToEmbedded) {
            pendingRef.current = true;
          }
        }
      } catch (error) {
        console.warn('[updates] check or download failed', error);
      } finally {
        checkingRef.current = false;
      }
    };

    const applyUpdate = async () => {
      const stack = getProtectedStack(getRootState());
      const saved = stack ? buildResumeStack(stack, Date.now()) : null;
      try {
        if (saved) {
          await AsyncStorage.setItem(OTA_RESUME_ROUTE_KEY, serializeResumeStack(saved));
        }
        if (AppState.currentState !== 'active') {
          // Left again while saving: never restart in the background.
          await AsyncStorage.removeItem(OTA_RESUME_ROUTE_KEY);
          return;
        }
        await Updates.reloadAsync();
      } catch (error) {
        console.warn('[updates] restart failed', error);
        await AsyncStorage.removeItem(OTA_RESUME_ROUTE_KEY).catch(() => {
          return null;
        });
      }
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const now = Date.now();
      if (nextState === 'background') {
        backgroundedAtRef.current = now;
        return;
      }
      if (nextState !== 'active') {
        return;
      }

      // Each return is judged on its own: a skipped restart waits for the next one.
      const backgroundedAt = backgroundedAtRef.current;
      backgroundedAtRef.current = null;

      if (pendingRef.current) {
        if (shouldApply({ pending: true, backgroundedAt, now, busy: isBusy() })) {
          void applyUpdate();
        }
        return;
      }
      if (!checkingRef.current && shouldCheck(lastCheckAtRef.current, now)) {
        void checkAndFetch();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, [navigationRef, store]);

  // After a restart: put people back on the screens they had open.
  useEffect(() => {
    if (!UPDATES_AVAILABLE || didRestoreRef.current) {
      return;
    }
    didRestoreRef.current = true;

    const getRootState = (): NavState | undefined => {
      if (!navigationRef.isReady()) {
        return undefined;
      }
      return navigationRef.getRootState() as unknown as NavState;
    };
    const stackDepth = (): number => {
      return getProtectedStack(getRootState())?.length ?? 0;
    };

    const restore = async (saved: ResumeStack) => {
      // Wait until the app has landed on the feed (signed in, navigator ready). Landing anywhere else
      // (a notification tap, sign-in) means this isn't a plain restart, so leave it alone.
      let landed = false;
      const gaveUp = Date.now() + RESUME_ROUTE_MAX_AGE_MS;
      while (Date.now() < gaveUp) {
        const focused = getFocusedScreen(getRootState());
        if (focused?.pathname === '/feed' && stackDepth() === 1) {
          landed = true;
          break;
        }
        if (focused && focused.pathname !== '/' && focused.pathname !== '/feed') {
          return;
        }
        await delay(POLL_MS);
      }
      if (!landed) {
        return;
      }

      let depth = stackDepth();
      for (const screen of saved.screens) {
        // Stop if the person has already moved on.
        if (stackDepth() !== depth) {
          return;
        }

        // A post that is gone (deleted, expired, or no longer in a Circle of theirs) ends the restore here.
        if (screen.postId) {
          const postId = screen.postId;
          // Wait for the post itself, not just `posts.loaded`: own and connection posts arrive in separate
          // snapshots, so `loaded` turns true while a connection's post can still be missing.
          const exists = await waitUntil(() => {
            return store.getState().posts.items.some((post) => {
              return post.id === postId;
            });
          }, POSTS_LOADED_TIMEOUT_MS);
          if (!exists) {
            return;
          }
        }

        const pushed = await pushRouteWhenNavigatorReady(() => {
          router.push({ pathname: screen.pathname, params: screen.params } as never);
        });
        if (!pushed) {
          return;
        }

        const settled = await waitUntil(() => {
          return stackDepth() > depth;
        }, PUSH_SETTLE_TIMEOUT_MS);
        if (!settled) {
          return;
        }
        if (getFocusedScreen(getRootState())?.name === '+not-found') {
          // The screen no longer exists in this version: undo it and stay on the last one that does.
          if (router.canGoBack()) {
            router.back();
          }
          return;
        }
        depth = stackDepth();
      }
    };

    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(OTA_RESUME_ROUTE_KEY);
        if (raw === null) {
          return;
        }
        // One chance only: cleared before it is used, so a crash can't replay it.
        await AsyncStorage.removeItem(OTA_RESUME_ROUTE_KEY);
        const saved = parseResumeStack(raw, Date.now());
        if (saved) {
          await restore(saved);
        }
      } catch (error) {
        console.warn('[updates] restoring the screen failed', error);
      }
    })();
  }, [navigationRef, store]);
}
