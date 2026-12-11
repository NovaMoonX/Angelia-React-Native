import { COMMON_EMOJIS } from '@/models/constants';
import { applySkinTone, emojiMatchKey, getSkinTone } from '@/lib/emoji/skinTone';
import type { EmojiSkinTone } from '@/models/types';
import type { Reaction } from '@/models/types';

const EMOJI_STRENGTH_ORDER = ['🔥', '❤️', '😂', '🎉', '😮', '😄', '😊', '👀', '😢'];

const EMOJI_STRENGTH_RANK: Record<string, number> = EMOJI_STRENGTH_ORDER.reduce(
  (acc, emoji, index) => {
    acc[emoji] = EMOJI_STRENGTH_ORDER.length - index;
    return acc;
  },
  {} as Record<string, number>,
);

export interface ReactionGroupPriorityEntry {
  emoji: string;
  count: number;
  oldestTimestamp: number;
}

export function getEmojiStrengthRank(emoji: string): number {
  return EMOJI_STRENGTH_RANK[emoji] ?? 0;
}

export function compareReactionGroupPriority(
  a: ReactionGroupPriorityEntry,
  b: ReactionGroupPriorityEntry,
): number {
  if (b.count !== a.count) {
    return b.count - a.count;
  }
  if (a.oldestTimestamp !== b.oldestTimestamp) {
    return a.oldestTimestamp - b.oldestTimestamp;
  }
  const strengthDelta = getEmojiStrengthRank(b.emoji) - getEmojiStrengthRank(a.emoji);
  if (strengthDelta !== 0) {
    return strengthDelta;
  }
  return a.emoji.localeCompare(b.emoji);
}

export interface ReactionEntry {
  emoji: string;
  userId: string;
  timestamp?: number | null;
}

/** Reactions to one emoji in any skin tone (👍, 👍🏾 and 👍🏿 share a group), like Slack. */
export interface SkinToneReactionGroup {
  /** The emoji without skin tone or presentation selector: the group's identity. */
  key: string;
  /**
   * What the pill shows: the viewer's own variant if they reacted, else the most-used variant
   * (ties: the viewer's tone, then no tone, then a fixed order, so every device shows the same).
   */
  emoji: string;
  /** People who reacted, each once, in first-reaction order. */
  userIds: string[];
  count: number;
  oldestTimestamp: number;
  /** The variants the viewer reacted with (usually one), so a tap can remove them. */
  currentUserVariants: string[];
}

export function groupReactionsBySkinTone(
  entries: ReactionEntry[],
  currentUserId: string | null,
  viewerSkinTone: EmojiSkinTone | null = null,
): SkinToneReactionGroup[] {
  const groups = new Map<string, {
    userIds: string[];
    variantCounts: Map<string, number>;
    oldestTimestamp: number;
    currentUserVariants: string[];
  }>();

  entries.forEach((entry) => {
    const key = emojiMatchKey(entry.emoji);
    const timestamp = typeof entry.timestamp === 'number' ? entry.timestamp : 0;
    let group = groups.get(key);
    if (!group) {
      group = { userIds: [], variantCounts: new Map(), oldestTimestamp: timestamp, currentUserVariants: [] };
      groups.set(key, group);
    }
    if (!group.userIds.includes(entry.userId)) {
      group.userIds.push(entry.userId);
    }
    group.variantCounts.set(entry.emoji, (group.variantCounts.get(entry.emoji) ?? 0) + 1);
    if (timestamp < group.oldestTimestamp) {
      group.oldestTimestamp = timestamp;
    }
    if (currentUserId && entry.userId === currentUserId && !group.currentUserVariants.includes(entry.emoji)) {
      group.currentUserVariants.push(entry.emoji);
    }
  });

  return Array.from(groups.entries()).map(([key, group]) => {
    let emoji = group.currentUserVariants[0] ?? '';
    if (!emoji) {
      // Firestore maps have no key order, so ties need a rule that's the same on every device.
      const tieRank = (variant: string) => {
        if (viewerSkinTone && getSkinTone(variant) === viewerSkinTone) return 0;
        if (getSkinTone(variant) === null) return 1;
        return 2;
      };
      emoji = Array.from(group.variantCounts.entries())
        .sort(([variantA, countA], [variantB, countB]) => {
          if (countB !== countA) return countB - countA;
          const rankDelta = tieRank(variantA) - tieRank(variantB);
          if (rankDelta !== 0) return rankDelta;
          return variantA < variantB ? -1 : variantA > variantB ? 1 : 0;
        })[0][0];
    }
    return {
      key,
      emoji,
      userIds: group.userIds,
      count: group.userIds.length,
      oldestTimestamp: group.oldestTimestamp,
      currentUserVariants: group.currentUserVariants,
    };
  });
}

interface GetSuggestedReactionEmojisOptions {
  reactions: Reaction[];
  currentUserId: string | null;
  max?: number;
  /** The user's emoji skin tone; applied to the default suggestions (not to others' reactions). */
  skinTone?: EmojiSkinTone | null;
}

export function getSuggestedReactionEmojis({
  reactions,
  currentUserId,
  max = 10,
  skinTone = null,
}: GetSuggestedReactionEmojisOptions): string[] {
  // Emoji you already reacted with (in any tone) aren't suggested again.
  const myKeys = new Set(
    groupReactionsBySkinTone(reactions, currentUserId)
      .filter((group) => group.currentUserVariants.length > 0)
      .map((group) => group.key),
  );

  const prioritizedFromOtherUsers = groupReactionsBySkinTone(
    reactions.filter((reaction) => reaction.userId !== currentUserId),
    currentUserId,
  )
    .sort((a, b) => {
      return compareReactionGroupPriority(a, b);
    })
    // Joining someone's 👍🏿 from a suggestion uses your own tone.
    .map((group) => applySkinTone(group.emoji, skinTone));

  const defaults = COMMON_EMOJIS.map((emoji) => { return applySkinTone(emoji, skinTone); });
  return dedupeSuggestions([...prioritizedFromOtherUsers, ...defaults], myKeys, max);
}

/** Drops empties, emoji in `excludedKeys`, and repeats of the same emoji in another tone. */
export function dedupeSuggestions(emojis: string[], excludedKeys: Set<string>, max: number): string[] {
  const seenKeys = new Set<string>();
  const deduped: string[] = [];
  emojis.forEach((emoji) => {
    if (!emoji) return;
    const key = emojiMatchKey(emoji);
    if (excludedKeys.has(key) || seenKeys.has(key)) return;
    seenKeys.add(key);
    deduped.push(emoji);
  });
  return deduped.slice(0, Math.max(1, max));
}
