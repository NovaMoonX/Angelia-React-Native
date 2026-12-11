import type { AppNotificationType, UserInboxItem, UserInboxSurface } from '@/models/types';

/**
 * Pure helpers for the pushes sitting in the system tray ("presented" notifications):
 * reading their data, matching them to inbox items, and deciding which to clear.
 * No React Native imports, so they run under `npx tsx --test`.
 */

export interface PresentedPush {
  identifier: string;
  data: Record<string, string> | undefined;
}

/** Structural subset of an expo-notifications `Notification`. */
export interface PresentedNotificationLike {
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

/** Inbox surface per type; `null` when it depends on the post (private note replies). */
const PUSH_SURFACE: Record<AppNotificationType, UserInboxSurface | null> = {
  join_channel_request: 'notifications',
  join_channel_accepted: 'notifications',
  custom_circle_invite: 'notifications',
  connection_request: 'notifications',
  connection_accepted: 'notifications',
  post_reaction: 'post_activity',
  conversation_message: 'post_activity',
  comment_reply: 'notifications',
  new_post: 'notifications',
  private_note: 'post_activity',
  private_note_reply: null,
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
 * Pushes whose inbox items have all been read (in this app, on another device, or by
 * handling the request): the thing they're about has been seen, so they leave the tray.
 * Needs positive evidence: a push with no matching item in `recentItems` (not loaded yet,
 * older than the inbox window, or deleted) is left alone.
 */
export function getReadPushIdentifiers(
  presented: PresentedPush[],
  recentItems: UserInboxItem[],
): string[] {
  return presented
    .filter((push) => {
      const matches = recentItems.filter((item) => {
        return pushMatchesInboxItem(push.data, item);
      });
      return matches.length > 0 && matches.every((item) => {
        return item.readAt !== null;
      });
    })
    .map((push) => {
      return push.identifier;
    });
}

/**
 * Which in-app screen lists this push's item: the bell (`notifications`) or Post activity
 * (`post_activity`). A private note reply is on Post activity when it's on your own post,
 * which only its inbox item knows; without one it's `null`. `null` for unknown types too.
 */
export function getPushInboxSurface(
  data: Record<string, string> | undefined,
  recentItems: UserInboxItem[],
): UserInboxSurface | null {
  const type = data?.type;
  if (!isKnownPushType(type)) {
    return null;
  }
  const surface = PUSH_SURFACE[type];
  if (surface) {
    return surface;
  }
  const item = recentItems.find((entry) => {
    return pushMatchesInboxItem(data, entry);
  });
  return item?.surface ?? null;
}

/** Pushes listed on the given in-app screen, to clear from the tray when it's opened. */
export function getPushIdentifiersForSurface(
  presented: PresentedPush[],
  surface: UserInboxSurface,
  recentItems: UserInboxItem[],
): string[] {
  return presented
    .filter((push) => {
      return getPushInboxSurface(push.data, recentItems) === surface;
    })
    .map((push) => {
      return push.identifier;
    });
}
