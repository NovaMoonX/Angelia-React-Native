import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { GifImage } from '@/components/gif/GifImage';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { useResolvedGifs } from '@/hooks/useResolvedGifs';
import { useTheme } from '@/hooks/useTheme';
import type { MediaReactionGroup } from '@/lib/reaction/mediaReaction';
import { getUserDisplayName } from '@/lib/user/user.utils';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';

/** The sheet's side padding (Modal body) plus the screen margin it sits in. */
const SHEET_SIDE_PADDING = 16;
const MAX_PREVIEW_HEIGHT = 280;

interface MediaReactionSheetProps {
  visible: boolean;
  /** The GIF reaction to show (from `getMediaReactionGroups`), or null when none is open. */
  group: MediaReactionGroup | null;
  currentUserId: string | null;
  onClose: () => void;
  /** Adds your reaction with this GIF, or takes it back. */
  onToggle: () => void;
}

/** Long-press on a GIF reaction: the GIF at full size, who reacted with it, and a button to add or remove yours. */
export function MediaReactionSheet({ visible, group, currentUserId, onClose, onToggle }: MediaReactionSheetProps) {
  const { theme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const usersMap = useAppSelector(selectAllUsersMapById);
  const reduceMotion = useReduceMotion();
  const [playing, setPlaying] = useState(false);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // The current file for this GIF comes from KLIPY (a reaction stores no URL).
  const slugs = useMemo(() => (group ? [group.reaction.slug] : []), [group]);
  const gifs = useResolvedGifs(slugs);

  useEffect(() => {
    if (!visible) {
      setPlaying(false);
    }
  }, [visible]);

  if (!group) {
    return null;
  }

  const { reaction } = group;
  const fullUrl = gifs.get(reaction.slug)?.fullUrl ?? null;
  const youReacted = group.currentUserReacted;
  const names = group.userIds.map((userId) => {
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
          {fullUrl && failedUri !== fullUrl ? (
            <GifImage
              uri={fullUrl}
              contentFit="contain"
              forcePlay={playing}
              onError={() => { setFailedUri(fullUrl); }}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={styles.placeholder}>
              <Feather name="image" size={32} color={theme.mutedForeground} />
            </View>
          )}
        </View>

        {reduceMotion && !playing ? (
          <Button variant="tertiary" size="sm" onPress={() => { setPlaying(true); }}>
            Play GIF
          </Button>
        ) : null}

        <View style={styles.reactors}>
          <Text style={[styles.reactorsTitle, { color: theme.mutedForeground }]}>
            {`Reacted with this GIF (${group.count})`}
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
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
