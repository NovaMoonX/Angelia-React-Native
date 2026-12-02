import { MESSAGE_QUICK_REACTIONS } from '@/models/constants';
import { applySkinTone, emojiMatchKey } from '@/lib/emoji/skinTone';
import type { EmojiSkinTone, Message, User } from '@/models/types';
import {
  compareReactionGroupPriority,
  dedupeSuggestions,
  groupReactionsBySkinTone,
  type SkinToneReactionGroup,
} from '@/lib/reaction/reaction.utils';
import { getUserDisplayName } from '@/lib/user/user.utils';

/**
 * Toggles `userId`'s reaction with `emoji`, treating skin tones of one emoji as one reaction:
 * - already reacted with exactly `emoji` → removed (along with any other tone of it);
 * - reacted with another tone of it → switched to `emoji`;
 * - otherwise → added.
 */
export function toggleMessageReactionMap(
  reactions: Record<string, string[]>,
  userId: string,
  emoji: string,
): Record<string, string[]> {
  const key = emojiMatchKey(emoji);
  const hadExact = (reactions[emoji] ?? []).includes(userId);
  const next: Record<string, string[]> = {};

  Object.entries(reactions).forEach(([variant, users]) => {
    const kept = emojiMatchKey(variant) === key ? users.filter((id) => id !== userId) : [...users];
    if (kept.length > 0) {
      next[variant] = kept;
    }
  });

  if (!hadExact) {
    next[emoji] = [...(next[emoji] ?? []), userId];
  }
  return next;
}

export interface MessageReactionDisplayGroup {
  /** The emoji without skin tone: one pill per key. */
  key: string;
  emoji: string;
  /** What tapping the pill toggles: your own variant if you reacted, else the emoji in your tone. */
  toggleEmoji: string;
  count: number;
  names: string[];
  currentUserReacted: boolean;
}

export function getMessageReactionDisplayGroups(
  reactions: Record<string, string[]> | undefined,
  usersById: Record<string, User>,
  currentUserId: string | null,
  skinTone: EmojiSkinTone | null = null,
): MessageReactionDisplayGroup[] {
  return getMessageReactionGroups(reactions, currentUserId, skinTone).map((group) => {
    const currentUserReacted = group.currentUserVariants.length > 0;
    const names = group.userIds
      .filter((userId) => userId !== currentUserId)
      .map((userId) => getUserDisplayName(usersById[userId], currentUserId, userId, 'first-last-initial'));
    if (currentUserReacted) {
      names.unshift('You');
    }

    return {
      key: group.key,
      emoji: group.emoji,
      toggleEmoji: currentUserReacted ? group.currentUserVariants[0] : applySkinTone(group.emoji, skinTone),
      count: group.count,
      names,
      currentUserReacted,
    };
  });
}

/** Reaction groups (skin tones combined), strongest first. */
export function getMessageReactionGroups(
  reactions: Record<string, string[]> | undefined,
  currentUserId: string | null = null,
  viewerSkinTone: EmojiSkinTone | null = null,
): SkinToneReactionGroup[] {
  if (!reactions) {
    return [];
  }

  const entries = Object.entries(reactions).flatMap(([emoji, userIds]) => {
    return userIds.map((userId) => ({ emoji, userId }));
  });
  return groupReactionsBySkinTone(entries, currentUserId, viewerSkinTone).sort((a, b) => {
    return compareReactionGroupPriority(
      { emoji: a.emoji, count: a.count, oldestTimestamp: 0 },
      { emoji: b.emoji, count: b.count, oldestTimestamp: 0 },
    );
  });
}

export function getSuggestedMessageReactionEmojis({
  reactions,
  currentUserId,
  max = 8,
  skinTone = null,
}: {
  reactions: Record<string, string[]>;
  currentUserId: string | null;
  max?: number;
  /** The user's emoji skin tone; suggestions use it, including emoji others reacted with. */
  skinTone?: EmojiSkinTone | null;
}): string[] {
  const groups = getMessageReactionGroups(reactions, currentUserId, skinTone);
  // Emoji you already reacted with (in any tone) aren't suggested again.
  const myKeys = new Set(
    groups.filter((group) => group.currentUserVariants.length > 0).map((group) => group.key),
  );
  const prioritized = groups.map((group) => applySkinTone(group.emoji, skinTone));
  const defaults = MESSAGE_QUICK_REACTIONS.map((emoji) => { return applySkinTone(emoji, skinTone); });
  return dedupeSuggestions([...prioritized, ...defaults], myKeys, max);
}

export function currentUserReactedToMessageEmoji(
  reactions: Record<string, string[]> | undefined,
  emoji: string,
  currentUserId: string | null,
): boolean {
  if (!currentUserId || !reactions) {
    return false;
  }
  const key = emojiMatchKey(emoji);
  return Object.entries(reactions).some(([variant, userIds]) => {
    return emojiMatchKey(variant) === key && userIds.includes(currentUserId);
  });
}

export function isPersistedMessage(message: Message): boolean {
  return !message.id.startsWith('seed-');
}
