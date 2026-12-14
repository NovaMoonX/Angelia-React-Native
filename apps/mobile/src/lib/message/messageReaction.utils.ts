import { MESSAGE_QUICK_REACTIONS } from '@/models/constants';
import { applySkinTone, emojiMatchKey } from '@/lib/emoji/skinTone';
import type { EmojiSkinTone, Message, User } from '@/models/types';
import {
  compareReactionGroupPriority,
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

export interface QuickReactionOption {
  /** What tapping the button toggles: your own variant if you reacted, else the emoji in your tone. */
  emoji: string;
  /** You've already reacted with it: shown selected, and tapping it removes your reaction. */
  selected: boolean;
}

/**
 * The quick-reaction row: always `MESSAGE_QUICK_REACTIONS`, in that order, so each emoji sits in the
 * same spot on every message. An emoji you've reacted with stays in its slot, marked selected.
 */
export function getQuickReactionOptions({
  reactions,
  currentUserId,
  skinTone = null,
}: {
  reactions: Record<string, string[]> | undefined;
  currentUserId: string | null;
  /** The user's emoji skin tone, applied to the emoji that take one. */
  skinTone?: EmojiSkinTone | null;
}): QuickReactionOption[] {
  const myVariants = new Map<string, string>();
  if (currentUserId) {
    Object.entries(reactions ?? {}).forEach(([variant, userIds]) => {
      if (userIds.includes(currentUserId)) {
        myVariants.set(emojiMatchKey(variant), variant);
      }
    });
  }

  return MESSAGE_QUICK_REACTIONS.map((emoji) => {
    const mine = myVariants.get(emojiMatchKey(emoji));
    return { emoji: mine ?? applySkinTone(emoji, skinTone), selected: mine !== undefined };
  });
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
