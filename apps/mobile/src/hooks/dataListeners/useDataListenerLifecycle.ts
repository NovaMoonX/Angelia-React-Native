import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, type AppStateStatus } from 'react-native';
import { useAppDispatch } from '@/store/hooks';
import { resumeQueuedPostUploads } from '@/store/actions/postActions';
import {
  ensurePostUploadTaskDefined,
  setPostUploadResumeHandler,
} from '@/services/uploads/postUploadTask';
import { APP_LAST_OPENED_AT_KEY } from '@/models/constants';
import { validateAndRefreshFcmToken } from '@/store/actions/notificationActions';

interface UseDataListenerLifecycleParams {
  currentUserId: string | null;
  hasFirebaseUser: boolean;
  isDemo: boolean;
}

export function useDataListenerLifecycle({
  currentUserId,
  hasFirebaseUser,
  isDemo,
}: UseDataListenerLifecycleParams) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    const writeLastOpened = async () => {
      const now = Date.now();
      await AsyncStorage.setItem(APP_LAST_OPENED_AT_KEY(currentUserId), String(now)).catch((error) => {
        console.warn('Failed to persist app last opened timestamp', error);
      });
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        return;
      }
      if (nextState !== 'background') {
        return;
      }
      void writeLastOpened();
    };

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      appStateSubscription.remove();
    };
  }, [currentUserId]);

  // Validate and regenerate FCM token on app foreground to catch tokens that have
  // become invalid due to server-side expiration or device changes. This ensures
  // uninterrupted notification delivery even if Firebase invalidates the token during
  // app runtime or a long background session.
  useEffect(() => {
    if (!currentUserId || !hasFirebaseUser) {
      return;
    }

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        return;
      }
      void dispatch(validateAndRefreshFcmToken());
    };

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      appStateSubscription.remove();
    };
  }, [dispatch, currentUserId, hasFirebaseUser]);
  
  useEffect(() => {
    if (isDemo || !hasFirebaseUser) {
      return;
    }

    void dispatch(resumeQueuedPostUploads());

    // A stored upload job is retried on app foreground too, not only on launch: someone who
    // posted offline and comes back to the app shouldn't have to restart it.
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        void dispatch(resumeQueuedPostUploads());
      }
    });

    return () => {
      subscription.remove();
    };
  }, [dispatch, hasFirebaseUser, isDemo]);

  useEffect(() => {
    ensurePostUploadTaskDefined();
    setPostUploadResumeHandler(async () => {
      if (isDemo || !hasFirebaseUser) {
        return;
      }
      await dispatch(resumeQueuedPostUploads()).unwrap();
    });

    return () => {
      setPostUploadResumeHandler(null);
    };
  }, [dispatch, hasFirebaseUser, isDemo]);
}
