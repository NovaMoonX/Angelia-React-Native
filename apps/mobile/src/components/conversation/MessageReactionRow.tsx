import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AddReactionIcon } from '@/components/AddReactionIcon';
import { ReactionDisplay } from '@/components/ReactionDisplay';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById, selectEmojiSkinTone } from '@/store/slices/usersSlice';
import { useTheme } from '@/hooks/useTheme';
import { getMessageReactionDisplayGroups } from '@/lib/message/messageReaction.utils';

interface MessageReactionRowProps {
  reactions: Record<string, string[]>;
  currentUserId: string | null;
  onToggleReaction: (emoji: string) => void;
  onOpenReactionPicker: () => void;
  /** Long-pressing a chip opens the message drawer, like long-pressing the message itself. */
  onLongPress?: () => void;
  /** With no reactions yet, show the lone add button (false inside a burst, except its last message). */
  showAddWhenEmpty?: boolean;
}

/** With this many different emoji, chips show emoji + count only so the row stays compact. */
const COMPACT_CHIP_THRESHOLD = 6;

export function MessageReactionRow({
  reactions,
  currentUserId,
  onToggleReaction,
  onOpenReactionPicker,
  onLongPress,
  showAddWhenEmpty = true,
}: MessageReactionRowProps) {
  const { theme } = useTheme();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const skinTone = useAppSelector(selectEmojiSkinTone);
  // Skin tones of one emoji share a pill (👍 + 👍🏾), like Slack.
  const groups = getMessageReactionDisplayGroups(reactions, usersMap, currentUserId, skinTone);
  const compact = groups.length >= COMPACT_CHIP_THRESHOLD;

  if (groups.length === 0) {
    if (!showAddWhenEmpty) {
      return null;
    }
    return (
      <Pressable
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onOpenReactionPicker();
        }}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="Add reaction"
        style={[styles.addOnlyButton, { borderColor: theme.border }]}
        hitSlop={8}
      >
        <AddReactionIcon size={16} color={theme.mutedForeground} />
      </Pressable>
    );
  }

  return (
    <View style={styles.row}>
      {groups.map((group) => (
        <ReactionDisplay
          key={group.key}
          emoji={group.emoji}
          count={group.count}
          names={group.names}
          currentUserReacted={group.currentUserReacted}
          compact={compact}
          onClick={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onToggleReaction(group.toggleEmoji);
          }}
          onLongPress={onLongPress}
        />
      ))}
      <Pressable
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onOpenReactionPicker();
        }}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="Add reaction"
        hitSlop={8}
        style={[styles.addButton, { borderColor: theme.border }]}
      >
        <AddReactionIcon size={16} color={theme.mutedForeground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  addButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addOnlyButton: {
    alignSelf: 'flex-start',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
});
