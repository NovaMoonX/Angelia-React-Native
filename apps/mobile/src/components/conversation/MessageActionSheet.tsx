import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Modal } from '@/components/ui/Modal';
import { ReactionPill } from '@/components/ReactionPill';
import { useTheme } from '@/hooks/useTheme';
import {
  getMessageReactionDisplayGroups,
  getSuggestedMessageReactionEmojis,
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
}: MessageActionSheetProps) {
  const { theme } = useTheme();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const skinTone = useAppSelector(selectEmojiSkinTone);

  if (!message) {
    return null;
  }

  const suggestedEmojis = getSuggestedMessageReactionEmojis({
    reactions: message.reactions ?? {},
    currentUserId,
    max: 8,
    skinTone,
  });
  // Chips on the message are kept short ("You, Jamie C. +4"); the full list of who reacted lives here.
  const reactionGroups = getMessageReactionDisplayGroups(message.reactions, usersMap, currentUserId);

  return (
    <Modal isOpen={visible} onClose={onClose} title="Message options">
      <View style={styles.content}>
        <ReactionPill
          emojis={suggestedEmojis}
          onSelect={(emoji) => {
            onSelectReaction(emoji);
            onClose();
          }}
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
            <ScrollView style={styles.reactionsList} nestedScrollEnabled>
              {reactionGroups.map((group) => (
                <View key={group.emoji} style={styles.reactionRow}>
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
    maxHeight: 180,
  },
  reactionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 4,
  },
  reactionRowEmoji: {
    fontSize: 18,
    width: 26,
  },
  reactionRowCount: {
    fontSize: 14,
    fontWeight: '600',
    minWidth: 18,
    paddingTop: 2,
  },
  reactionRowNames: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    paddingTop: 1,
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
