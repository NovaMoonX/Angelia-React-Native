import React, { memo, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GifImage } from '@/components/gif/GifImage';
import { useAreFixtureGifsAllowed, useGifSlugsHeldByLimit, useResolvedGifs } from '@/hooks/useResolvedGifs';
import { useTheme } from '@/hooks/useTheme';
import { GIFS_LIMITED_TITLE } from '@/lib/gif/klipyLimiter';
import { getMediaReactionGroups, keepMediaReactionOrder } from '@/lib/reaction/mediaReaction';
import type { MediaReaction, MediaReactions } from '@/models/types';

interface MediaReactionRowProps {
  reactions: MediaReactions | undefined;
  currentUserId: string | null;
  /** Tap: adds your reaction with this GIF, or takes it back. */
  onToggle: (reaction: MediaReaction) => void;
  /** Long-press: the full-size preview with who reacted (the GIF's `klipy:<id>` key). */
  onOpenPreview: (key: string) => void;
  /** Spacing overrides, so the row matches the gap of the emoji chips beside it. */
  style?: ViewStyle;
}

/**
 * The GIF in a chip: 24pt, inside 3pt of vertical padding and a 1pt border, so the chip is 32pt
 * tall like the emoji chips beside it (and 10pt from the chip's edge to the thumbnail, as the
 * emoji sits).
 */
const THUMB_SIZE = 24;
/** Tops the 32pt chip up to a 44pt target, the same as the add-reaction button. */
const CHIP_HIT_SLOP = 6;

/**
 * Only this many thumbnails in a row animate; the rest show a still frame until pressed. Keeps a
 * post with many GIF reactions from decoding dozens of animations at once.
 */
export const MAX_AUTOPLAY_THUMBNAILS = 6;

interface ThumbProps {
  uri: string | null;
  autoplay: boolean;
  backgroundColor: string;
  iconColor: string;
  /** No file yet only because KLIPY's request limit is on: a clock instead of the image icon. */
  waiting: boolean;
}

/**
 * The GIF's thumbnail. When its file isn't there (KLIPY no longer returns it, the link no longer
 * loads, or it is still loading) a neutral placeholder stays in its place, so the reaction still
 * counts and can still be tapped. While KLIPY's limit holds it back, the placeholder carries a clock.
 */
function MediaReactionThumb({ uri, autoplay, backgroundColor, iconColor, waiting }: ThumbProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = uri != null && failedUri !== uri;
  return (
    <View style={[styles.thumb, { backgroundColor }]}>
      {showImage ? (
        <GifImage uri={uri} autoplay={autoplay} onError={() => { setFailedUri(uri); }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={styles.placeholder}>
          <Feather name={waiting ? 'clock' : 'image'} size={14} color={iconColor} />
        </View>
      )}
    </View>
  );
}

/**
 * The GIF reactions of a post or message, under its emoji chips: a row of thumbnail chips the
 * height of the emoji chips, each with how many people reacted and an outline in the accent colour when you're one of them.
 * Renders nothing when there are none.
 */
function MediaReactionRowComponent({ reactions, currentUserId, onToggle, onOpenPreview, style }: MediaReactionRowProps) {
  const { theme } = useTheme();
  const allowFixtures = useAreFixtureGifsAllowed();
  // Thumbnails keep the order they first appeared in while the row is on screen: a tap changes
  // counts, and re-sorting under the finger would put the next tap on a different GIF. The
  // count-based order applies again the next time the row mounts.
  const shownOrderRef = useRef<string[]>([]);
  const groups = useMemo(() => {
    const sorted = getMediaReactionGroups(reactions, currentUserId, allowFixtures);
    const kept = keepMediaReactionOrder(sorted, shownOrderRef.current);
    shownOrderRef.current = kept.order;
    return kept.groups;
  }, [reactions, currentUserId, allowFixtures]);
  const slugs = useMemo(() => groups.map((group) => group.reaction.slug), [groups]);
  const gifs = useResolvedGifs(slugs);
  const heldByLimit = useGifSlugsHeldByLimit(slugs);
  // Thumbnails past the autoplay limit start playing once pressed.
  const [pressedKeys, setPressedKeys] = useState<ReadonlySet<string>>(() => new Set());

  if (groups.length === 0) {
    return null;
  }

  return (
    <View>
      <View style={[styles.row, style]}>
        {groups.map((group, index) => (
          <Pressable
            key={group.key}
            onPressIn={() => {
              if (index >= MAX_AUTOPLAY_THUMBNAILS && !pressedKeys.has(group.key)) {
                setPressedKeys((prev) => new Set(prev).add(group.key));
              }
            }}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onToggle(group.reaction);
            }}
            onLongPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              onOpenPreview(group.key);
            }}
            hitSlop={{ top: CHIP_HIT_SLOP, bottom: CHIP_HIT_SLOP }}
            accessibilityRole="button"
            accessibilityLabel={`GIF reaction, ${group.count} ${group.count === 1 ? 'person' : 'people'}${group.currentUserReacted ? ', including you' : ''}${heldByLimit.has(group.reaction.slug) ? ', picture not available right now' : ''}`}
            accessibilityHint={group.currentUserReacted ? 'Tap to remove yours. Hold to see who reacted.' : 'Tap to add yours. Hold to see who reacted.'}
            style={[
              styles.chip,
              {
                borderColor: group.currentUserReacted ? theme.primary : theme.border,
                backgroundColor: group.currentUserReacted ? `${theme.primary}20` : theme.card,
              },
            ]}
          >
            <MediaReactionThumb
              uri={gifs.get(group.reaction.slug)?.previewUrl ?? null}
              autoplay={index < MAX_AUTOPLAY_THUMBNAILS || pressedKeys.has(group.key)}
              backgroundColor={theme.muted}
              iconColor={theme.mutedForeground}
              waiting={heldByLimit.has(group.reaction.slug)}
            />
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
      {heldByLimit.size > 0 ? (
        <Text style={[styles.limitedNote, { color: theme.mutedForeground }]}>{GIFS_LIMITED_TITLE}.</Text>
      ) : null}
    </View>
  );
}

export const MediaReactionRow = memo(MediaReactionRowComponent);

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
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 16,
    borderWidth: 1,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 6,
    overflow: 'hidden',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  limitedNote: {
    fontSize: 12,
    lineHeight: 16,
    paddingTop: 4,
  },
  count: {
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
});
