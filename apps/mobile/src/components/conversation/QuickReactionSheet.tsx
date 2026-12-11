import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ReactionPill } from '@/components/ReactionPill';
import { getSuggestedMessageReactionEmojis } from '@/lib/message/messageReaction.utils';
import { getQuickReactionLabel } from '@/lib/message/quickReactions';
import { useAppSelector } from '@/store/hooks';
import { selectEmojiSkinTone } from '@/store/slices/usersSlice';
import type { Message } from '@/models/types';

/** Six 44pt buttons and the "more" button fit a 402pt phone without shrinking. */
const QUICK_REACTION_COUNT = 6;

interface QuickReactionSheetProps {
  visible: boolean;
  message: Message | null;
  currentUserId: string | null;
  onClose: () => void;
  onSelectReaction: (emoji: string) => void;
  /** "More": closes this sheet and opens the full emoji picker. */
  onOpenReactionPicker: () => void;
  /** "Add a GIF": closes this sheet and opens the full picker on its GIF tab. Left out where GIF reactions aren't available. */
  onOpenGifPicker?: () => void;
}

/**
 * Opened by the add-reaction button next to a message's reaction chips (like Slack): the quick
 * reactions in the person's skin tone, and a button for the full picker. Picking one reacts and closes.
 */
export function QuickReactionSheet({
  visible,
  message,
  currentUserId,
  onClose,
  onSelectReaction,
  onOpenReactionPicker,
  onOpenGifPicker,
}: QuickReactionSheetProps) {
  const skinTone = useAppSelector(selectEmojiSkinTone);

  if (!message) {
    return null;
  }

  const emojis = getSuggestedMessageReactionEmojis({
    reactions: message.reactions ?? {},
    currentUserId,
    max: QUICK_REACTION_COUNT,
    skinTone,
  });

  return (
    <Modal isOpen={visible} onClose={onClose} title="Add reaction">
      <View style={styles.content}>
        <ReactionPill
          emojis={emojis}
          onSelect={(emoji) => {
            onSelectReaction(emoji);
            onClose();
          }}
          onOpenPicker={() => {
            onOpenReactionPicker();
            onClose();
          }}
          getEmojiLabel={getQuickReactionLabel}
          openPickerLabel="More emoji"
          style={styles.pill}
        />
        {onOpenGifPicker ? (
          <Button
            variant="outline"
            onPress={() => {
              onOpenGifPicker();
              onClose();
            }}
            accessibilityLabel="Add a GIF reaction"
          >
            Add a GIF
          </Button>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
  },
  pill: {
    alignSelf: 'stretch',
  },
});
