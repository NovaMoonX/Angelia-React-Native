import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { GifImage } from '@/components/gif/GifImage';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { useTheme } from '@/hooks/useTheme';
import { getMediaReactionUserIds } from '@/lib/reaction/mediaReaction';
import { getUserDisplayName } from '@/lib/user/user.utils';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import type { MediaReaction } from '@/models/types';

/** The sheet's side padding (Modal body) plus the screen margin it sits in. */
const SHEET_SIDE_PADDING = 16;
const MAX_PREVIEW_HEIGHT = 280;

interface MediaReactionSheetProps {
  visible: boolean;
  reaction: MediaReaction | null;
  currentUserId: string | null;
  onClose: () => void;
  /** Adds your reaction with this GIF, or takes it back. */
  onToggle: () => void;
}

/** Long-press on a GIF reaction: the GIF at full size, who reacted with it, and a button to add or remove yours. */
export function MediaReactionSheet({ visible, reaction, currentUserId, onClose, onToggle }: MediaReactionSheetProps) {
  const { theme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const reduceMotion = useReduceMotion();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPlaying(false);
    }
  }, [visible]);

  if (!reaction) {
    return null;
  }

  const youReacted = currentUserId != null && reaction.userIds.includes(currentUserId);
  const names = getMediaReactionUserIds(reaction).map((userId) => {
    return getUserDisplayName(usersMap[userId], currentUserId, userId, 'first-last-initial');
  });
  // "You" first, like the emoji reactions list.
  const orderedNames = youReacted ? ['You', ...names.filter((name) => name !== 'You')] : names;

  const maxWidth = windowWidth - SHEET_SIDE_PADDING * 2;
  const ratio = reaction.width > 0 && reaction.height > 0 ? reaction.width / reaction.height : 1;
  const previewHeight = Math.min(MAX_PREVIEW_HEIGHT, maxWidth / ratio);
  const previewWidth = previewHeight * ratio;

  return (
    <Modal isOpen={visible} onClose={onClose} title="GIF reaction">
      <View style={styles.content}>
        <View style={[styles.preview, { width: previewWidth, height: previewHeight, backgroundColor: theme.muted }]}>
          <GifImage uri={reaction.fullUrl} contentFit="contain" forcePlay={playing} style={StyleSheet.absoluteFill} />
        </View>

        {reduceMotion && !playing ? (
          <Button variant="tertiary" size="sm" onPress={() => { setPlaying(true); }}>
            Play GIF
          </Button>
        ) : null}

        <View style={styles.reactors}>
          <Text style={[styles.reactorsTitle, { color: theme.mutedForeground }]}>
            {`Reacted with this GIF (${reaction.userIds.length})`}
          </Text>
          <Text style={[styles.reactorNames, { color: theme.foreground }]}>{orderedNames.join(', ')}</Text>
        </View>

        <Button
          variant={youReacted ? 'outline' : 'primary'}
          onPress={() => {
            onToggle();
            onClose();
          }}
        >
          {youReacted ? 'Remove my reaction' : 'React with this GIF'}
        </Button>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    alignItems: 'stretch',
  },
  preview: {
    alignSelf: 'center',
    borderRadius: 12,
    overflow: 'hidden',
  },
  reactors: {
    gap: 6,
  },
  reactorsTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  reactorNames: {
    fontSize: 14,
    lineHeight: 22,
  },
});
