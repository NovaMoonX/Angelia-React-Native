import React from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { GifImage } from '@/components/gif/GifImage';
import { useTheme } from '@/hooks/useTheme';
import { getMediaReactionGroups } from '@/lib/reaction/mediaReaction';
import type { MediaReactions } from '@/models/types';

interface MediaReactionRowProps {
  reactions: MediaReactions | undefined;
  currentUserId: string | null;
  /** Tap: adds your reaction with this GIF, or takes it back. */
  onToggle: (key: string) => void;
  /** Long-press: the full-size preview with who reacted. */
  onOpenPreview: (key: string) => void;
  /** Spacing overrides, so the row matches the gap of the emoji chips beside it. */
  style?: ViewStyle;
}

/** The GIF in a chip: 36pt, inside 3pt of padding and a 1.5pt border, so the chip is about 44pt tall. */
const THUMB_SIZE = 36;

/**
 * The GIF reactions of a post or message, under its emoji chips: a row of larger thumbnails, each
 * with how many people reacted and an outline in the accent colour when you're one of them.
 * Renders nothing when there are none.
 */
export function MediaReactionRow({ reactions, currentUserId, onToggle, onOpenPreview, style }: MediaReactionRowProps) {
  const { theme } = useTheme();
  const groups = getMediaReactionGroups(reactions, currentUserId);
  if (groups.length === 0) {
    return null;
  }

  return (
    <View style={[styles.row, style]}>
      {groups.map((group) => (
        <Pressable
          key={group.key}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onToggle(group.key);
          }}
          onLongPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onOpenPreview(group.key);
          }}
          // The chip is 45pt tall; 2pt each side brings the target to Android's 48dp without touching the 6pt gaps.
          hitSlop={{ top: 2, bottom: 2 }}
          accessibilityRole="button"
          accessibilityLabel={`GIF reaction, ${group.count} ${group.count === 1 ? 'person' : 'people'}${group.currentUserReacted ? ', including you' : ''}`}
          accessibilityHint={group.currentUserReacted ? 'Tap to remove yours. Hold to see who reacted.' : 'Tap to add yours. Hold to see who reacted.'}
          style={[
            styles.chip,
            {
              borderColor: group.currentUserReacted ? theme.primary : theme.border,
              backgroundColor: group.currentUserReacted ? `${theme.primary}20` : theme.card,
            },
          ]}
        >
          <View style={[styles.thumb, { backgroundColor: theme.muted }]}>
            <GifImage uri={group.reaction.previewUrl} style={StyleSheet.absoluteFill} />
          </View>
          <Text
            style={[
              styles.count,
              {
                color: group.currentUserReacted ? theme.primary : theme.foreground,
                fontWeight: group.currentUserReacted ? '700' : '500',
              },
            ]}
          >
            {group.count}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 3,
    paddingRight: 10,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 10,
    overflow: 'hidden',
  },
  count: {
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    minWidth: 8,
    textAlign: 'center',
  },
});
