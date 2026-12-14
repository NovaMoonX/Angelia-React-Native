import React, { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AddReactionIcon } from '@/components/AddReactionIcon';
import { ReactionDisplay } from '@/components/ReactionDisplay';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById, selectEmojiSkinTone } from '@/store/slices/usersSlice';
import { useTheme } from '@/hooks/useTheme';
import { getMessageReactionDisplayGroups } from '@/lib/message/messageReaction.utils';
import type { AnchorRect } from '@/lib/ui/anchoredPopover';

interface MessageReactionRowProps {
  reactions: Record<string, string[]>;
  currentUserId: string | null;
  onToggleReaction: (emoji: string) => void;
  /**
   * The add-reaction button: opens the quick reactions (they lead to the full picker), floating over
   * the button, so it passes the button's rectangle in the window (null when it couldn't be measured).
   */
  onAddReaction: (anchor: AnchorRect | null) => void;
  /** Long-pressing a chip opens the message drawer, like long-pressing the message itself. */
  onLongPress?: () => void;
  /** What a screen reader says for the add button; it names this message, since a burst has several. */
  addReactionLabel?: string;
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
  addReactionLabel = 'Add reaction',
}: MessageReactionRowProps) {
  const { theme } = useTheme();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const skinTone = useAppSelector(selectEmojiSkinTone);
  // Skin tones of one emoji share a pill (👍 + 👍🏾), like Slack.
  const groups = getMessageReactionDisplayGroups(reactions, usersMap, currentUserId, skinTone);
  const compact = groups.length >= COMPACT_CHIP_THRESHOLD;
  // Only one of the two add buttons below is on screen at a time.
  const addButtonRef = useRef<View>(null);

  const handleAddPress = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const button = addButtonRef.current;
    if (!button) {
      onAddReaction(null);
      return;
    }
    button.measureInWindow((x, y, width, height) => {
      onAddReaction(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  };

  if (groups.length === 0) {
    return (
      <Pressable
        ref={addButtonRef}
        onPress={handleAddPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel={addReactionLabel}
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
        ref={addButtonRef}
        onPress={handleAddPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel={addReactionLabel}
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
