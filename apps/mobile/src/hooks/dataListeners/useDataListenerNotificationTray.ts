import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAppSelector } from '@/store/hooks';
import { dismissReadPushes, setAppIconBadgeCount } from '@/services/notifications';

/**
 * Keeps the iOS app icon badge and the notification tray in step with the inbox.
 *
 * - Badge: the number of unread inbox items the app shows (bell + Post activity), set
 *   whenever it changes and again on every return to the foreground. Pushes also carry the
 *   recipient's unread count (`aps.badge`, set by `sendAppNotification`), so the badge is
 *   right before the app is opened too.
 * - Tray: a push leaves the tray once its inbox items are read, wherever that happened
 *   (here, another device, handling the request), checked on every inbox snapshot and on
 *   every return to the foreground.
 *
 * Waits for the signed-in user's first inbox snapshot (`recentItems` is `null` until then)
 * so a launch never clears the badge before the inbox has loaded.
 */
export function useDataListenerNotificationTray() {
  const unreadCount = useAppSelector((state) => {
    return state.userInbox.items.length;
  });
  const recentItems = useAppSelector((state) => {
    return state.userInbox.recentItems;
  });

  const unreadCountRef = useRef(unreadCount);
  unreadCountRef.current = unreadCount;
  const recentItemsRef = useRef(recentItems);
  recentItemsRef.current = recentItems;

  const inboxReady = recentItems !== null;

  const clearReadPushes = useCallback(() => {
    const items = recentItemsRef.current;
    if (items == null) {
      return;
    }
    void dismissReadPushes(items);
  }, []);

  useEffect(() => {
    if (!inboxReady) {
      return;
    }
    void setAppIconBadgeCount(unreadCount);
  }, [inboxReady, unreadCount]);

  useEffect(() => {
    clearReadPushes();
  }, [clearReadPushes, recentItems]);

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState !== 'active' || recentItemsRef.current == null) {
        return;
      }
      void setAppIconBadgeCount(unreadCountRef.current);
      clearReadPushes();
    };

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      appStateSubscription.remove();
    };
  }, [clearReadPushes]);
}
