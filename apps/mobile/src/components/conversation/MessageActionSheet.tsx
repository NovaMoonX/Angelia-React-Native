import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Modal } from '@/components/ui/Modal';
import { ReactionPill } from '@/components/ReactionPill';
import { useTheme } from '@/hooks/useTheme';
import {
  getMessageReactionDisplayGroups,
  getQuickReactionOptions,
} from '@/lib/message/messageReaction.utils';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById, selectEmojiSkinTone } from '@/store/slices/usersSlice';
import type { Message } from '@/models/types';

export type MessageActionId = 'reply' | 'react' | 'edit' | 'delete';

export interface MessageActionOption {
  id: MessageActionId;
  label: string;
  icon: keyof typeof Feather.glyphMap;
  destructive?: boolean;
}

interface MessageActionSheetProps {
  visible: boolean;
  message: Message | null;
  currentUserId: string | null;
  options: MessageActionOption[];
  onClose: () => void;
  onSelectAction: (actionId: MessageActionId) => void;
  onSelectReaction: (emoji: string) => void;
  onOpenReactionPicker: () => void;
  /** The pill's GIF button: the full picker on its GIF tab. Left out where GIF reactions aren't available (private notes). */
  onOpenGifPicker?: () => void;
}

export function MessageActionSheet({
  visible,
  message,
  currentUserId,
  options,
  onClose,
  onSelectAction,
  onSelectReaction,
  onOpenReactionPicker,
  onOpenGifPicker,
}: MessageActionSheetProps) {
  const { theme } = useTheme();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const skinTone = useAppSelector(selectEmojiSkinTone);

  const reactionsListRef = useRef<ScrollView>(null);
  // Flash the scroll indicator on open (iOS hides it at rest) so a long list reads as scrollable.
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => { reactionsListRef.current?.flashScrollIndicators(); }, 400);
    return () => { clearTimeout(timer); };
  }, [visible]);

  if (!message) {
    return null;
  }

  const quickReactions = getQuickReactionOptions({ reactions: message.reactions, currentUserId, skinTone });
  // Chips on the message are kept short ("You, Jamie C. +4"); the full list of who reacted lives here.
  const reactionGroups = getMessageReactionDisplayGroups(message.reactions, usersMap, currentUserId, skinTone);

  return (
    <Modal isOpen={visible} onClose={onClose} title="Message options">
      <View style={styles.content}>
        <ReactionPill
          emojis={quickReactions.map((option) => option.emoji)}
          selectedEmojis={quickReactions.filter((option) => option.selected).map((option) => option.emoji)}
          onSelect={(emoji) => {
            onSelectReaction(emoji);
            onClose();
          }}
          onOpenGifPicker={onOpenGifPicker ? () => {
            onOpenGifPicker();
            onClose();
          } : undefined}
          openGifPickerLabel="Add a GIF reaction"
          onOpenPicker={() => {
            onOpenReactionPicker();
            onClose();
          }}
          size="compact"
          style={styles.reactionPill}
        />

        {reactionGroups.length > 0 ? (
          <View style={styles.reactionsSection}>
            <Text style={[styles.reactionsTitle, { color: theme.mutedForeground }]}>Reactions</Text>
            <ScrollView
              ref={reactionsListRef}
              style={styles.reactionsList}
              nestedScrollEnabled
              persistentScrollbar
            >
              {reactionGroups.map((group) => (
                <View key={group.key} style={styles.reactionRow}>
                  <Text style={styles.reactionRowEmoji}>{group.emoji}</Text>
                  <Text style={[styles.reactionRowCount, { color: theme.foreground }]}>{group.count}</Text>
                  <Text style={[styles.reactionRowNames, { color: theme.mutedForeground }]}>
                    {group.names.join(', ')}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {options.map((option) => (
          <Pressable
            key={option.id}
            onPress={() => {
              onSelectAction(option.id);
              onClose();
            }}
            style={({ pressed }) => [
              styles.actionRow,
              {
                backgroundColor: pressed ? theme.muted : 'transparent',
                borderColor: theme.border,
              },
            ]}
          >
            <Feather
              name={option.icon}
              size={18}
              color={option.destructive ? theme.destructive : theme.foreground}
            />
            <Text
              style={[
                styles.actionLabel,
                { color: option.destructive ? theme.destructive : theme.foreground },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const REACTION_ROW_LINE_HEIGHT = 22;

const styles = StyleSheet.create({
  content: {
    gap: 12,
  },
  reactionPill: {
    alignSelf: 'stretch',
  },
  reactionsSection: {
    gap: 6,
  },
  reactionsTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  reactionsList: {
    // 6.5 rows (22 line height + 8 padding each): a half row peeks out when there are more.
    maxHeight: 195,
  },
  // Emoji, count and names share one line height so the count and the first line of names sit
  // on the same baseline, with the emoji centred on that line.
  reactionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 4,
  },
  reactionRowEmoji: {
    fontSize: 18,
    lineHeight: REACTION_ROW_LINE_HEIGHT,
    width: 26,
    textAlign: 'center',
  },
  // Counts right-aligned in a fixed column with tabular digits, so 2 lines up under the 2 of 12.
  reactionRowCount: {
    fontSize: 14,
    lineHeight: REACTION_ROW_LINE_HEIGHT,
    fontWeight: '600',
    width: 24,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  reactionRowNames: {
    flex: 1,
    fontSize: 14,
    lineHeight: REACTION_ROW_LINE_HEIGHT,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionLabel: {
    fontSize: 16,
    fontWeight: '500',
  },
});
