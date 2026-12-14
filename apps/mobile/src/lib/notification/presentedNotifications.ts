import type { AppNotificationType, UserInboxItem, UserInboxSurface } from '@/models/types';

/**
 * Pure helpers for the pushes sitting in the system tray ("presented" notifications):
 * reading their data, matching them to inbox items, and deciding which to clear.
 * No React Native imports, so they run under `npx tsx --test`.
 */

export interface PresentedPush {
  identifier: string;
  data: Record<string, string> | undefined;
  /** When the push arrived, as expo-notifications reports it; `undefined` when unknown. */
  date?: number;
}

/** Structural subset of an expo-notifications `Notification`. */
export interface PresentedNotificationLike {
  date?: number;
  request: {
    identifier: string;
    content: { data?: unknown };
    trigger?: unknown;
  };
}

/** Prefix of the Android notification tag the server sets (`buildAndroidTag` in functions). */
export const ANDROID_TAG_PREFIX = 'angelia:';

/**
 * The data keys that identify the thing a push is about, per type. Inbox items carry the
 * same field names, so a push and its inbox item match on these.
 */
const PUSH_ITEM_KEYS: Record<AppNotificationType, readonly string[]> = {
  join_channel_request: ['joinRequestId'],
  join_channel_accepted: ['joinRequestId'],
  custom_circle_invite: ['requestId'],
  connection_request: ['connectionRequestId'],
  connection_accepted: ['connectionRequestId'],
  post_reaction: ['postId'],
  conversation_message: ['postId'],
  comment_reply: ['postId'],
  new_post: ['postId'],
  private_note: ['postId'],
  private_note_reply: ['postId', 'noteId'],
};

const isKnownPushType = (type: string | undefined): type is AppNotificationType => {
  return type != null && Object.prototype.hasOwnProperty.call(PUSH_ITEM_KEYS, type);
};

function toStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const out: Record<string, string> = {};
  for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entryValue === 'string') {
      out[key] = entryValue;
    } else if (typeof entryValue === 'number' || typeof entryValue === 'boolean') {
      out[key] = String(entryValue);
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Reads the server's Android tag back out of an expo-notifications identifier.
 * A push the system tray shows on Android while the app is in the background is posted by
 * the FCM SDK, not expo-notifications; expo then reports it as
 * `expo-notifications://foreign_notifications?tag=<tag>&id=<id>`, and its data payload
 * isn't in the notification. The tag carries the ids instead: `angelia:type=new_post&postId=…`.
 */
export function parseAndroidTagData(identifier: string): Record<string, string> | undefined {
  const match = /[?&]tag=([^&]*)/.exec(identifier);
  if (!match) {
    return undefined;
  }

  let tag: string;
  try {
    tag = decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
  if (!tag.startsWith(ANDROID_TAG_PREFIX)) {
    return undefined;
  }

  const out: Record<string, string> = {};
  tag.slice(ANDROID_TAG_PREFIX.length).split('&').forEach((pair) => {
    const separator = pair.indexOf('=');
    if (separator <= 0) {
      return;
    }
    try {
      out[decodeURIComponent(pair.slice(0, separator))] = decodeURIComponent(pair.slice(separator + 1));
    } catch {
      // Skip a malformed pair; the rest of the tag is still usable.
    }
  });

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The custom data keys of a presented notification. iOS puts an FCM push's keys in
 * `trigger.payload` (expo only fills `content.data` from an Expo-format `body`); Android
 * background pushes only have them in the tag (see `parseAndroidTagData`).
 */
export function extractPresentedPushData(
  notification: PresentedNotificationLike,
): Record<string, string> | undefined {
  const contentData = toStringRecord(notification.request.content.data);
  if (contentData?.type) {
    return contentData;
  }

  const payload = (notification.request.trigger as { payload?: unknown } | null | undefined)?.payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const payloadRecord = payload as Record<string, unknown>;
    const payloadData = toStringRecord(payloadRecord.data) ?? toStringRecord(payloadRecord);
    if (payloadData?.type) {
      return payloadData;
    }
  }

  return parseAndroidTagData(notification.request.identifier) ?? contentData;
}

/** True when every key/value in `filter` is present in `data`. */
export function matchesDataFilter(
  data: Record<string, string> | undefined,
  filter: Record<string, string>,
): boolean {
  if (!data) {
    return false;
  }
  return Object.entries(filter).every(([key, value]) => {
    return data[key] === value;
  });
}

/** True when the push is about this inbox item (same type and the same identifying ids). */
export function pushMatchesInboxItem(
  data: Record<string, string> | undefined,
  item: UserInboxItem,
): boolean {
  const type = data?.type;
  if (!isKnownPushType(type) || item.type !== type) {
    return false;
  }
  const itemRecord = item as unknown as Record<string, unknown>;
  return PUSH_ITEM_KEYS[type].every((key) => {
    const value = data?.[key];
    return value != null && value !== '' && itemRecord[key] === value;
  });
}

/**
 * expo-notifications doesn't document the unit of `Notification.date`: seconds or
 * milliseconds depending on platform and version. Anything below 1e11 can only be seconds
 * (1e11 ms is 1973; 1e11 s is year 5138).
 */
export function toEpochMillis(date: number | undefined): number | null {
  if (typeof date !== 'number' || !Number.isFinite(date) || date <= 0) {
    return null;
  }
  return date < 1e11 ? date * 1000 : date;
}

/**
 * The id of the inbox item a push is about, when the push says so. Preferred: the server's
 * `inboxItemId` data key, the id the item is actually stored under (iOS reads it from the
 * presented notification's data, Android from the tag; see `parseAndroidTagData`). Pushes
 * from before that key carry none: a `post_reaction`'s one item per post is
 * `${postId}_post_reaction`, and otherwise the Android tag's `n` is the notification id,
 * which is the item's id. `null` when the push carries none of these.
 */
export function getPushInboxItemId(data: Record<string, string> | undefined): string | null {
  if (data?.inboxItemId) {
    return data.inboxItemId;
  }
  if (data?.type === 'post_reaction') {
    return data.postId ? `${data.postId}_post_reaction` : null;
  }
  return data?.n ? data.n : null;
}

/**
 * Pushes whose inbox items were read AFTER the push arrived: the thing they're about has
 * been seen (in this app, on another device, or by handling the request), so they leave the
 * tray.
 *
 * Needs positive evidence on both counts:
 * - a push with no matching item in `recentItems` (not loaded yet, older than the inbox
 *   window, or deleted) is left alone;
 * - the item's `readAt` must be at or after the push's date. An inbox item is reused and
 *   reset to unread by each new event on the same thing (e.g. `${postId}_post_reaction`),
 *   so a snapshot from before the app went to the background can still show it read while a
 *   newer push for it is in the tray. A push with an unknown date is left alone too.
 *
 * A push is matched to its own item by id (`getPushInboxItemId`), so an earlier item on the
 * same post that was read before this push arrived can't hold the push in the tray. Only a
 * push with no item id falls back to every item of the same type and ids, which must all be
 * read after the push.
 * (`readAt` is the reading device's clock and the push date this device's; a few seconds of
 * skew can only delay a clear, since the next inbox snapshot or foreground re-checks.)
 */
export function getReadPushIdentifiers(
  presented: PresentedPush[],
  recentItems: UserInboxItem[],
): string[] {
  const isReadSince = (item: UserInboxItem, pushedAt: number): boolean => {
    return item.readAt !== null && item.readAt >= pushedAt;
  };

  return presented
    .filter((push) => {
      const pushedAt = toEpochMillis(push.date);
      if (pushedAt === null) {
        return false;
      }

      const itemId = getPushInboxItemId(push.data);
      if (itemId !== null) {
        const own = recentItems.find((item) => {
          return item.id === itemId && pushMatchesInboxItem(push.data, item);
        });
        return own !== undefined && isReadSince(own, pushedAt);
      }

      const matches = recentItems.filter((item) => {
        return pushMatchesInboxItem(push.data, item);
      });
      return matches.length > 0 && matches.every((item) => {
        return isReadSince(item, pushedAt);
      });
    })
    .map((push) => {
      return push.identifier;
    });
}

/**
 * Pushes whose item the given in-app screen (the bell, `notifications`, or Post activity,
 * `post_activity`) is showing, to clear from the tray when it's opened. `visibleItems` are
 * the unread items the app displays (`state.userInbox.items`), not the raw inbox: a push
 * with no item on that screen (post not loaded, circle left, item not there yet) stays.
 */
export function getPushIdentifiersForSurface(
  presented: PresentedPush[],
  surface: UserInboxSurface,
  visibleItems: UserInboxItem[],
): string[] {
  const surfaceItems = visibleItems.filter((item) => {
    return item.surface === surface;
  });
  return presented
    .filter((push) => {
      return surfaceItems.some((item) => {
        return pushMatchesInboxItem(push.data, item);
      });
    })
    .map((push) => {
      return push.identifier;
    });
}
