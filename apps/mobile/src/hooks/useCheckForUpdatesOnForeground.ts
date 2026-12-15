import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Updates from 'expo-updates';
import { shouldCheck } from '@/lib/updates/updateCheck';

// Updates can't run in a development build or Expo Go, or when the build has them switched off.
const UPDATES_AVAILABLE =
  !__DEV__ &&
  Updates.isEnabled &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/**
 * Downloads an over-the-air update while the app is in use, so a full close and reopen gets it at once.
 * Mounted once near the root. Each time the app comes to the foreground (at most every 30 minutes) it
 * checks for an update (or a roll back) and downloads it in the background. expo-updates applies it on
 * the next cold start; nothing here restarts the app or changes what's on screen.
 *
 * A failed check or download is never shown: it is logged and tried again on a later return.
 */
export function useCheckForUpdatesOnForeground(): void {
  // expo-updates already checks at launch, so that counts as the first check.
  const lastCheckAtRef = useRef<number | null>(Date.now());
  const checkingRef = useRef(false);
  // Once one is downloaded, the next cold start applies it: no need to keep asking this session.
  const downloadedRef = useRef(false);

  useEffect(() => {
    if (!UPDATES_AVAILABLE) {
      return;
    }

    const checkAndFetch = async () => {
      checkingRef.current = true;
      try {
        const check = await Updates.checkForUpdateAsync();
        lastCheckAtRef.current = Date.now();
        // A roll back to the build's own code is how a bad update gets pulled, so it downloads like an update.
        if (check.isAvailable || check.isRollBackToEmbedded) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew || fetched.isRollBackToEmbedded) {
            downloadedRef.current = true;
          }
        }
      } catch (error) {
        // Try again on the next return rather than waiting out the interval.
        lastCheckAtRef.current = null;
        console.warn('[updates] check or download failed', error);
      } finally {
        checkingRef.current = false;
      }
    };

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active' || checkingRef.current || downloadedRef.current) {
        return;
      }
      if (shouldCheck(lastCheckAtRef.current, Date.now())) {
        void checkAndFetch();
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);
}
