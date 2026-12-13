import type * as Notifications from 'expo-notifications';
import {
  consumeNotificationResponse,
  releaseNotificationResponse,
} from '@/lib/notificationResponseDedup';
import { pushRouteWhenNavigatorReady } from '@/lib/pushRouteWhenReady';
import { navigateFromNotification } from '@/lib/notification/navigateFromNotification';
import { extractNotificationData } from '@/lib/notification/notificationRouting';
import { NOTIFICATION_ID, WIND_DOWN_NOTIFICATION_ID } from '@/services/notifications';
import { track } from '@/lib/analytics/analytics';
import { pushTypeFor } from '@/lib/analytics/helpers';

/**
 * Handles a tapped notification exactly once: claims it (so the warm-tap listener and
 * the cold-start fallback cannot both navigate), waits for the navigator, then
 * routes. If the navigator never became ready the claim is released so the other
 * handler can still try.
 */
export async function handleNotificationResponse(
  response: Notifications.NotificationResponse,
): Promise<void> {
  const claimed = await consumeNotificationResponse(response);
  if (!claimed) {
    return;
  }

  const notification = response.notification;
  const identifier = notification.request.identifier;
  const data = extractNotificationData(notification);

  const didNavigate = await pushRouteWhenNavigatorReady(() => {
    navigateFromNotification(identifier, data);
  });

  if (!didNavigate) {
    await releaseNotificationResponse(response);
    return;
  }

  track('push_opened', {
    notification_type: pushTypeFor(identifier, data, NOTIFICATION_ID, WIND_DOWN_NOTIFICATION_ID),
  });
}
