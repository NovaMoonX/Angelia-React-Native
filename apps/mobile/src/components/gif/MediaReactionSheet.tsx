import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { GifImage } from '@/components/gif/GifImage';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { useResolvedGifs } from '@/hooks/useResolvedGifs';
import { useTheme } from '@/hooks/useTheme';
import {
  MEDIA_REACTION_SHEET_LIMIT_MESSAGE,
  getMediaReactionSheetAction,
  type MediaReactionGroup,
} from '@/lib/reaction/mediaReaction';
import type { UserMediaReactions } from '@/models/types';
import { getUserDisplayName } from '@/lib/user/user.utils';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';

/** The sheet's side padding (Modal body) plus the screen margin it sits in. */
const SHEET_SIDE_PADDING = 16;
/**
 * The preview's tallest share of the window: at accessibility text sizes on a small phone the
 * names list needs the rest, and the button is pinned in the sheet's footer, never scrolled away.
 */
const MAX_PREVIEW_WINDOW_SHARE = 0.4;
/** In the limit state the sentence takes the footer's room, so the preview shrinks to keep who reacted in view. */
const LIMIT_PREVIEW_WINDOW_SHARE = 0.25;

interface MediaReactionSheetProps {
  visible: boolean;
  /** The GIF reaction to show (from `getMediaReactionGroups`), or null when none is open. */
  group: MediaReactionGroup | null;
  currentUserId: string | null;
  /**
   * The signed-in person's own GIF reactions on this post or message (`mediaReactions[uid]`), so
   * the sheet knows whether they are at the 10-GIF limit.
   */
  ownReactions: UserMediaReactions | undefined;
  onClose: () => void;
  /**
   * Adds your reaction with this GIF, or takes it back (the toggle thunk). Only called from the
   * sheet's button, which says which one it does.
   */
  onToggle: () => void;
  /**
   * An add or remove of this GIF is still being written. The button then shows that it is working
   * and can't be pressed (a second press would be refused), instead of looking ready. Its text
   * stays one line, so the sheet doesn't change height.
   */
  pending?: boolean;
}

/**
 * Opened by a tap or long-press on a GIF reaction chip: the GIF at full size, who reacted with it,
 * and one control: "React with this GIF" (primary) when you haven't, "Remove my reaction" (outline,
 * quieter) when you have, or the 10-GIF limit message instead of adding.
 */
export function MediaReactionSheet({ visible, group, currentUserId, ownReactions, onClose, onToggle, pending = false }: MediaReactionSheetProps) {
  const { theme } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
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
  const action = getMediaReactionSheetAction(group, ownReactions, currentUserId);
  const names = group.userIds.map((userId) => {
    return getUserDisplayName(usersMap[userId], currentUserId, userId, 'first-last-initial');
  });
  // "You" first, like the emoji reactions list.
  const orderedNames = youReacted ? ['You', ...names.filter((name) => name !== 'You')] : names;

  const maxWidth = windowWidth - SHEET_SIDE_PADDING * 2;
  const ratio = reaction.width > 0 && reaction.height > 0 ? reaction.width / reaction.height : 1;
  const previewShare = action === 'limit' ? LIMIT_PREVIEW_WINDOW_SHARE : MAX_PREVIEW_WINDOW_SHARE;
  const previewHeight = Math.min(windowHeight * previewShare, maxWidth / ratio);
  const previewWidth = previewHeight * ratio;

  // The one control is pinned in the sheet's footer: at accessibility text sizes the body scrolls
  // and the button stays on screen.
  const footer = action === 'add' || action === 'remove' ? (
    <Button
      variant={action === 'remove' ? 'outline' : 'primary'}
      disabled={pending}
      accessibilityLabel={pending
        ? 'Updating your reaction'
        : action === 'remove' ? 'Remove my reaction with this GIF' : 'React with this GIF'}
      onPress={() => {
        onToggle();
        onClose();
      }}
    >
      {pending ? 'Updating…' : action === 'remove' ? 'Remove my reaction' : 'React with this GIF'}
    </Button>
  ) : action === 'limit' ? (
    <Text style={[styles.limitMessage, { color: theme.mutedForeground }]}>
      {MEDIA_REACTION_SHEET_LIMIT_MESSAGE}
    </Text>
  ) : undefined;

  return (
    <Modal isOpen={visible} onClose={onClose} title="GIF reaction" footer={footer} scrollHint>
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
  limitMessage: {
    fontSize: 14,
    lineHeight: 20,
  },
});
