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
  /** The add-reaction button: opens the quick reactions (they lead to the full picker). */
  onAddReaction: () => void;
  /** Long-pressing a chip opens the message drawer, like long-pressing the message itself. */
  onLongPress?: () => void;
  /** With no reactions yet, show the lone add button (false inside a burst, except its last message). */
  showAddWhenEmpty?: boolean;
}

/** A chip is 32pt tall (22pt emoji line + 8pt padding + 2pt border); the add button matches it. */
const ADD_BUTTON_SIZE = 32;
/** Tops the 32pt button up to a 44pt target without reaching into the 6pt gap's neighbours. */
const ADD_BUTTON_HIT_SLOP = 6;

/** With this many different emoji, chips show emoji + count only so the row stays compact. */
const COMPACT_CHIP_THRESHOLD = 6;

export function MessageReactionRow({
  reactions,
  currentUserId,
  onToggleReaction,
  onAddReaction,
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
          onAddReaction();
        }}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="Add reaction"
        style={[styles.addOnlyButton, { borderColor: theme.border }]}
        hitSlop={ADD_BUTTON_HIT_SLOP}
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
          onAddReaction();
        }}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="Add reaction"
        hitSlop={ADD_BUTTON_HIT_SLOP}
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
    width: ADD_BUTTON_SIZE,
    height: ADD_BUTTON_SIZE,
    borderRadius: ADD_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addOnlyButton: {
    alignSelf: 'flex-start',
    width: ADD_BUTTON_SIZE,
    height: ADD_BUTTON_SIZE,
    borderRadius: ADD_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
});
