import type { MediaReaction, MediaReactions } from '../../models/types';

/** Distinct media reactions (GIFs) one post or message holds. Firestore rules enforce the same cap. */
export const MAX_MEDIA_REACTIONS = 20;

/**
 * What versions without GIF reactions show where they expect an emoji (the post-reaction push and
 * inbox item keep `emoji` filled with it).
 */
export const MEDIA_REACTION_FALLBACK_EMOJI = '🖼️';

/** Shown when a post or message already holds `MAX_MEDIA_REACTIONS` different GIFs. */
export const MEDIA_REACTION_LIMIT_MESSAGE = `This already has ${MAX_MEDIA_REACTIONS} different GIFs, the most it can hold.`;

/** The GIF a person picked: everything a media reaction stores about it. */
export interface MediaReactionChoice {
  source: 'klipy';
  providerId: string;
  previewUrl: string;
  fullUrl: string;
  width: number;
  height: number;
}

/** The key a GIF is stored under: `klipy:<providerId>`. */
export function buildMediaReactionKey(source: MediaReactionChoice['source'], providerId: string): string {
  return `${source}:${providerId}`;
}

export type ToggleMediaReactionResult =
  | { ok: true; next: MediaReactions; added: boolean }
  | { ok: false; reason: 'limit' };

/**
 * Toggles `userId`'s reaction with `gif`: reacting again with the same GIF removes it, a GIF nobody
 * has used yet becomes a new entry (unless the item already holds `MAX_MEDIA_REACTIONS` different
 * ones). A person may hold several media reactions. An entry nobody reacted with any more is dropped.
 * Never changes `current`.
 */
export function toggleMediaReactionMap(
  current: MediaReactions | undefined,
  userId: string,
  gif: MediaReactionChoice,
  now: number,
): ToggleMediaReactionResult {
  const reactions = current ?? {};
  const key = buildMediaReactionKey(gif.source, gif.providerId);
  const existing = reactions[key];

  if (existing && existing.userIds.includes(userId)) {
    const next: MediaReactions = { ...reactions };
    const userIds = existing.userIds.filter((id) => id !== userId);
    if (userIds.length === 0) {
      delete next[key];
    } else {
      const reactedAt = { ...existing.reactedAt };
      delete reactedAt[userId];
      next[key] = { ...existing, userIds, reactedAt };
    }
    return { ok: true, next, added: false };
  }

  if (existing) {
    return {
      ok: true,
      added: true,
      next: {
        ...reactions,
        [key]: {
          ...existing,
          userIds: [...existing.userIds, userId],
          reactedAt: { ...existing.reactedAt, [userId]: now },
        },
      },
    };
  }

  if (Object.keys(reactions).length >= MAX_MEDIA_REACTIONS) {
    return { ok: false, reason: 'limit' };
  }

  return {
    ok: true,
    added: true,
    next: {
      ...reactions,
      [key]: {
        kind: 'gif',
        source: gif.source,
        providerId: gif.providerId,
        previewUrl: gif.previewUrl,
        fullUrl: gif.fullUrl,
        width: gif.width,
        height: gif.height,
        userIds: [userId],
        reactedAt: { [userId]: now },
      },
    },
  };
}

/** Whether `userId` reacted with any GIF. */
export function hasUserMediaReaction(reactions: MediaReactions | undefined, userId: string | null | undefined): boolean {
  if (!reactions || !userId) {
    return false;
  }
  return Object.values(reactions).some((reaction) => reaction.userIds.includes(userId));
}

/**
 * A GIF is only shown when it comes from KLIPY's own servers (or is a built-in fixture): the rules
 * can't check what a client wrote, so a hand-made reaction can't make everyone's phone load an
 * address of its choosing.
 */
export function isTrustedMediaUrl(url: unknown, providerId: string): boolean {
  if (typeof url !== 'string') {
    return false;
  }
  if (providerId.startsWith('fixture-')) {
    return url.startsWith('data:image/gif;base64,');
  }
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?\//i.exec(url);
  if (!match) {
    return false;
  }
  const host = match[1].toLowerCase();
  return host === 'klipy.com' || host.endsWith('.klipy.com');
}

/** A usable media reaction: the shape this version writes, with trusted URLs and at least one person. */
export function isDisplayableMediaReaction(value: unknown): value is MediaReaction {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const reaction = value as Partial<MediaReaction>;
  return reaction.kind === 'gif'
    && reaction.source === 'klipy'
    && typeof reaction.providerId === 'string'
    && reaction.providerId.length > 0
    && isTrustedMediaUrl(reaction.previewUrl, reaction.providerId)
    && isTrustedMediaUrl(reaction.fullUrl, reaction.providerId)
    && typeof reaction.width === 'number'
    && typeof reaction.height === 'number'
    && Array.isArray(reaction.userIds)
    && reaction.userIds.length > 0
    && reaction.userIds.every((id) => typeof id === 'string')
    && Boolean(reaction.reactedAt)
    && typeof reaction.reactedAt === 'object';
}

export interface MediaReactionGroup {
  /** `klipy:<providerId>`: the identity of the GIF. */
  key: string;
  reaction: MediaReaction;
  count: number;
  currentUserReacted: boolean;
}

/**
 * The GIFs to show, most reactions first, then the one reacted to earliest, then by key so every
 * device shows the same order (Firestore maps have no order). Entries that aren't displayable are left out.
 */
export function getMediaReactionGroups(
  reactions: MediaReactions | undefined,
  currentUserId: string | null,
): MediaReactionGroup[] {
  if (!reactions) {
    return [];
  }
  const oldestReactionAt = (reaction: MediaReaction) => {
    const times = Object.values(reaction.reactedAt).filter((time): time is number => typeof time === 'number');
    return times.length > 0 ? Math.min(...times) : 0;
  };
  return Object.entries(reactions)
    .filter(([, reaction]) => isDisplayableMediaReaction(reaction))
    .map(([key, reaction]) => ({
      key,
      reaction,
      count: reaction.userIds.length,
      currentUserReacted: currentUserId != null && reaction.userIds.includes(currentUserId),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      const timeDelta = oldestReactionAt(a.reaction) - oldestReactionAt(b.reaction);
      if (timeDelta !== 0) {
        return timeDelta;
      }
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
}

/** The people who reacted with a GIF, in the order they did (earliest first). */
export function getMediaReactionUserIds(reaction: MediaReaction): string[] {
  return [...reaction.userIds].sort((a, b) => (reaction.reactedAt[a] ?? 0) - (reaction.reactedAt[b] ?? 0));
}
