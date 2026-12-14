import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAppSelector } from '@/store/hooks';
import {
  selectInboxBadgeReady,
  selectUnreadInboxBadgeCount,
} from '@/store/crossSelectors/userInboxSelectors';
import { dismissReadPushes, setAppIconBadgeCount } from '@/services/notifications';

/**
 * How long the badge count must hold still before it is written. At startup circles' posts
 * arrive one query at a time and each arrival can reveal more of the inbox's items (an item
 * stays hidden until its post is in memory), so a count can briefly be low even after the
 * posts have "loaded".
 */
const BADGE_SETTLE_MS = 2000;

/**
 * Keeps the iOS app icon badge and the notification tray in step with the inbox.
 *
 * - Badge: the number of unread inbox items the app shows (bell + Post activity), set
 *   whenever it changes and again on every return to the foreground. Pushes also carry the
 *   recipient's unread count (`aps.badge`, set by `sendAppNotification`), so the badge is
 *   right before the app is opened too.
 * - Tray: a push leaves the tray once its inbox items were read after it arrived, wherever
 *   that happened (here, another device, handling the request), checked on every inbox
 *   snapshot and on every return to the foreground.
 *
 * Neither touches the OS until the data is loaded and complete (`selectInboxBadgeReady`
 * for the badge; a successful inbox snapshot for the tray), so a launch, or a failed
 * listener, never zeroes the badge or clears a fresh push.
 */
export function useDataListenerNotificationTray() {
  const unreadCount = useAppSelector(selectUnreadInboxBadgeCount);
  const badgeReady = useAppSelector(selectInboxBadgeReady);
  const recentItems = useAppSelector((state) => {
    return state.userInbox.recentItems;
  });

  const unreadCountRef = useRef(unreadCount);
  unreadCountRef.current = unreadCount;
  const badgeReadyRef = useRef(badgeReady);
  badgeReadyRef.current = badgeReady;
  const recentItemsRef = useRef(recentItems);
  recentItemsRef.current = recentItems;

  const clearReadPushes = useCallback(() => {
    const items = recentItemsRef.current;
    if (items == null) {
      return;
    }
    void dismissReadPushes(items);
  }, []);

  useEffect(() => {
    if (!badgeReady) {
      return undefined;
    }
    const timer = setTimeout(() => {
      void setAppIconBadgeCount(unreadCount);
    }, BADGE_SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [badgeReady, unreadCount]);

  useEffect(() => {
    clearReadPushes();
  }, [clearReadPushes, recentItems]);

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState !== 'active') {
        return;
      }
      if (badgeReadyRef.current) {
        void setAppIconBadgeCount(unreadCountRef.current);
      }
      // Compares each push's date with the item's `readAt`, so a snapshot from before the
      // app went to the background can't clear a push that arrived after it.
      clearReadPushes();
    };

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      appStateSubscription.remove();
    };
  }, [clearReadPushes]);
}
