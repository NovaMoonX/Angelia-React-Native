import type { MediaReaction, MediaReactions, UserMediaReactions } from '../../models/types';
import { userFacing } from '../errors/friendlyError';

/** Different GIFs one person may react with on one post or message. Firestore rules enforce the same cap. */
export const MAX_MEDIA_REACTIONS_PER_USER = 10;

/** People who may hold GIF reactions on one post or message (the rules bound the map the same way). */
export const MAX_MEDIA_REACTORS = 100;

/**
 * What versions without GIF reactions show where they expect an emoji (the post-reaction push and
 * inbox item keep `emoji` filled with it).
 */
export const MEDIA_REACTION_FALLBACK_EMOJI = '🖼️';

/** Shown when a person already holds `MAX_MEDIA_REACTIONS_PER_USER` GIF reactions on a post or message. */
export const MEDIA_REACTION_LIMIT_MESSAGE = userFacing(
  `You can react with up to ${MAX_MEDIA_REACTIONS_PER_USER} different GIFs on one post or message.`,
);

/** The same limit in a GIF's sheet, where the way out is one tap away: it names it. */
export const MEDIA_REACTION_SHEET_LIMIT_MESSAGE = userFacing(
  `${MEDIA_REACTION_LIMIT_MESSAGE} Remove one of yours to add another.`,
);

/**
 * The GIF a person picked: everything a media reaction stores about it. No media URL: KLIPY's
 * files are loaded from the URLs its API returns, never stored (see `MediaReaction`).
 */
export interface MediaReactionChoice {
  source: 'klipy';
  providerId: string;
  slug: string;
  width: number;
  height: number;
}

/** The key a GIF is stored under: `klipy:<providerId>`. */
export function buildMediaReactionKey(source: MediaReactionChoice['source'], providerId: string): string {
  return `${source}:${providerId}`;
}

export type ToggleMediaReactionResult =
  | {
      ok: true;
      /** The person's whole submap after the toggle (what `mediaReactions.<uid>` is written with). */
      next: UserMediaReactions;
      added: boolean;
      /** The `klipy:<providerId>` key that was toggled. */
      key: string;
      /** The entry now stored under `key` for the person; `null` when it was taken back. */
      entry: MediaReaction | null;
    }
  | { ok: false; reason: 'limit' };

/**
 * Toggles one person's reaction with `gif`, working on that person's own submap only (other people's
 * reactions are never read or written): reacting again with the same GIF removes it, a new GIF is
 * added unless the person already holds `MAX_MEDIA_REACTIONS_PER_USER`. Never changes `own`.
 */
export function toggleOwnMediaReactions(
  own: UserMediaReactions | undefined,
  gif: MediaReactionChoice,
  now: number,
): ToggleMediaReactionResult {
  const current = own ?? {};
  const key = buildMediaReactionKey(gif.source, gif.providerId);

  if (current[key]) {
    const next = { ...current };
    delete next[key];
    return { ok: true, next, added: false, key, entry: null };
  }

  if (Object.keys(current).length >= MAX_MEDIA_REACTIONS_PER_USER) {
    return { ok: false, reason: 'limit' };
  }

  const entry: MediaReaction = {
    kind: 'gif',
    source: gif.source,
    providerId: gif.providerId,
    slug: gif.slug,
    width: gif.width,
    height: gif.height,
    reactedAt: now,
  };
  return { ok: true, next: { ...current, [key]: entry }, added: true, key, entry };
}

/**
 * `reactions` with one person's reaction for `key` set (an entry) or removed (`null`): the
 * optimistic update, and its rollback, touch only that one key. A person left with none disappears.
 * Never changes `reactions`.
 */
export function setUserMediaReaction(
  reactions: MediaReactions | undefined,
  userId: string,
  key: string,
  entry: MediaReaction | null,
): MediaReactions {
  const next: MediaReactions = { ...(reactions ?? {}) };
  const own: UserMediaReactions = { ...(next[userId] ?? {}) };
  if (entry) {
    own[key] = entry;
  } else {
    delete own[key];
  }
  if (Object.keys(own).length === 0) {
    delete next[userId];
  } else {
    next[userId] = own;
  }
  return next;
}

/** Whether `userId` reacted with any GIF. */
export function hasUserMediaReaction(reactions: MediaReactions | undefined, userId: string | null | undefined): boolean {
  if (!reactions || !userId) {
    return false;
  }
  const own = reactions[userId];
  return Boolean(own) && typeof own === 'object' && Object.keys(own).length > 0;
}

/**
 * A GIF file is only loaded when KLIPY's API gave an https URL on KLIPY's own servers. Applied to
 * what the API returns (a stored reaction holds no URL), so a surprise in a response can't make a
 * phone fetch an address of its choosing.
 */
export function isTrustedMediaUrl(url: unknown): boolean {
  if (typeof url !== 'string') {
    return false;
  }
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?\//i.exec(url);
  if (!match) {
    return false;
  }
  const host = match[1].toLowerCase();
  return host === 'klipy.com' || host.endsWith('.klipy.com');
}

/** Built-in swatch GIFs (demo, emulators, dev builds) have slugs that start with this. */
export const FIXTURE_GIF_ID_PREFIX = 'fixture-';

/** What a slug may look like: it goes into a comma-separated Items API request, so no commas or other punctuation. */
const SAFE_SLUG = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * A usable media reaction: the shape this version writes. When `key` is given it must be the
 * entry's own `klipy:<providerId>`, so an entry can't sit under another GIF's key. The slug must
 * be plain (it is sent to KLIPY), and a built-in swatch only counts with `allowFixtures`
 * (fixture ids are shown only in the demo, on the emulators and in dev builds).
 */
export function isDisplayableMediaReaction(value: unknown, key?: string, allowFixtures = false): value is MediaReaction {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const reaction = value as Partial<MediaReaction>;
  return reaction.kind === 'gif'
    && reaction.source === 'klipy'
    && typeof reaction.providerId === 'string'
    && reaction.providerId.length > 0
    && (key === undefined || key === buildMediaReactionKey(reaction.source, reaction.providerId))
    && typeof reaction.slug === 'string'
    && SAFE_SLUG.test(reaction.slug)
    && (allowFixtures || !reaction.slug.startsWith(FIXTURE_GIF_ID_PREFIX))
    && typeof reaction.width === 'number'
    && typeof reaction.height === 'number'
    && typeof reaction.reactedAt === 'number';
}

export interface MediaReactionGroup {
  /** `klipy:<providerId>`: the identity of the GIF. */
  key: string;
  /** The GIF's details, from the person who reacted with it first. */
  reaction: MediaReaction;
  /** The people who reacted with it, earliest first. */
  userIds: string[];
  count: number;
  currentUserReacted: boolean;
}

/**
 * The GIFs to show, grouped from the per-person map: most people first, then the one reacted to
 * earliest, then by key so every device shows the same order (Firestore maps have no order).
 * Entries that aren't displayable are left out.
 */
export function getMediaReactionGroups(
  reactions: MediaReactions | undefined,
  currentUserId: string | null,
  allowFixtures = false,
): MediaReactionGroup[] {
  if (!reactions || typeof reactions !== 'object') {
    return [];
  }
  const byKey = new Map<string, { userId: string; reaction: MediaReaction }[]>();
  for (const [userId, own] of Object.entries(reactions)) {
    if (!own || typeof own !== 'object') {
      continue;
    }
    for (const [key, reaction] of Object.entries(own)) {
      if (!isDisplayableMediaReaction(reaction, key, allowFixtures)) {
        continue;
      }
      const list = byKey.get(key) ?? [];
      list.push({ userId, reaction });
      byKey.set(key, list);
    }
  }

  const groups: MediaReactionGroup[] = [];
  byKey.forEach((people, key) => {
    people.sort((a, b) => (a.reaction.reactedAt - b.reaction.reactedAt) || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
    const userIds = people.map((person) => person.userId);
    groups.push({
      key,
      reaction: people[0].reaction,
      userIds,
      count: userIds.length,
      currentUserReacted: currentUserId != null && userIds.includes(currentUserId),
    });
  });

  return groups.sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    const timeDelta = a.reaction.reactedAt - b.reaction.reactedAt;
    if (timeDelta !== 0) {
      return timeDelta;
    }
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

/**
 * Keeps GIF thumbnails where they are while someone is tapping them: groups follow `order` (the keys
 * in the order they were first shown), and GIFs not seen before go at the end in their sorted order.
 * `order` keeps keys whose group is gone for now, so a GIF taken back and re-added returns to its
 * slot. Returns the groups to draw and the order to pass in next time. A fresh mount starts from
 * `[]`, which is when the count-based order applies again.
 */
export function keepMediaReactionOrder(
  groups: MediaReactionGroup[],
  order: readonly string[],
): { groups: MediaReactionGroup[]; order: string[] } {
  const byKey = new Map(groups.map((group) => [group.key, group] as const));
  const nextOrder = [...order, ...groups.map((group) => group.key).filter((key) => !order.includes(key))];
  const ordered: MediaReactionGroup[] = [];
  for (const key of nextOrder) {
    const group = byKey.get(key);
    if (group) {
      ordered.push(group);
    }
  }
  return { groups: ordered, order: nextOrder };
}

/**
 * What a GIF reaction's sheet offers the person looking at it (tapping or holding a GIF chip opens
 * the sheet; nothing is added or removed by the tap itself):
 * - `remove`: they reacted with this GIF ("Remove my reaction").
 * - `add`: they didn't, and have room for another ("React with this GIF").
 * - `limit`: they didn't, and already hold `MAX_MEDIA_REACTIONS_PER_USER` GIFs here (the limit message instead of a button).
 * - `none`: nobody is signed in, so there is nothing to offer.
 * `ownReactions` is that person's own submap (`mediaReactions[uid]`).
 */
export type MediaReactionSheetAction = 'add' | 'remove' | 'limit' | 'none';

export function getMediaReactionSheetAction(
  group: Pick<MediaReactionGroup, 'key' | 'currentUserReacted'>,
  ownReactions: UserMediaReactions | undefined,
  currentUserId: string | null,
): MediaReactionSheetAction {
  if (!currentUserId) {
    return 'none';
  }
  const own = ownReactions && typeof ownReactions === 'object' ? ownReactions : {};
  if (group.currentUserReacted || own[group.key]) {
    return 'remove';
  }
  return Object.keys(own).length >= MAX_MEDIA_REACTIONS_PER_USER ? 'limit' : 'add';
}

/**
 * The GIF chips a post card in the feed shows: the first `max` groups (already in display order),
 * and how many more the post holds (a "+N" after them; the post opens on a tap of the footer).
 * The viewer's own GIFs never hide behind the "+N": a group they reacted with that falls past the
 * cap takes the place of the last visible group they didn't react with, and the order stays what
 * it was. When they hold more GIFs than there are slots, the ones they reacted with most recently
 * (by `ownReactions[key].reactedAt`, their own submap) fill the slots.
 */
export function takeFeedMediaReactionGroups<T extends Pick<MediaReactionGroup, 'key' | 'currentUserReacted'>>(
  groups: readonly T[],
  max: number,
  ownReactions?: UserMediaReactions,
): { shown: T[]; hiddenCount: number } {
  const limit = Math.max(0, Math.floor(max));
  if (groups.length <= limit) {
    return { shown: [...groups], hiddenCount: 0 };
  }

  const own = groups.filter((group) => group.currentUserReacted);
  let kept: Set<T>;
  if (own.length >= limit) {
    const reactedAt = (group: T) => ownReactions?.[group.key]?.reactedAt ?? 0;
    // `sort` is stable, so groups with no recorded time keep their display order.
    kept = new Set([...own].sort((a, b) => reactedAt(b) - reactedAt(a)).slice(0, limit));
  } else {
    const visible = groups.slice(0, limit);
    const hiddenOwn = own.filter((group) => !visible.includes(group));
    // Own groups past the cap swap in for the last visible groups that aren't theirs (there are always enough).
    const dropped = hiddenOwn.length > 0
      ? visible.filter((group) => !group.currentUserReacted).slice(-hiddenOwn.length)
      : [];
    kept = new Set([...visible.filter((group) => !dropped.includes(group)), ...hiddenOwn]);
  }

  const shown = groups.filter((group) => kept.has(group));
  return { shown, hiddenCount: groups.length - shown.length };
}

/** The group for `key`, or `null` (it was taken back, or isn't displayable). */
export function findMediaReactionGroup(
  reactions: MediaReactions | undefined,
  currentUserId: string | null,
  key: string,
  allowFixtures = false,
): MediaReactionGroup | null {
  return getMediaReactionGroups(reactions, currentUserId, allowFixtures).find((group) => group.key === key) ?? null;
}
