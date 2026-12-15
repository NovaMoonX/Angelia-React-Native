import React, { memo, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GifImage } from '@/components/gif/GifImage';
import { useAreFixtureGifsAllowed, useGifSlugsHeldByLimit, useResolvedGifs } from '@/hooks/useResolvedGifs';
import { useTheme } from '@/hooks/useTheme';
import { GIFS_LIMITED_TITLE } from '@/lib/gif/klipyLimiter';
import { getMediaReactionGroups, keepMediaReactionOrder, takeFeedMediaReactionGroups } from '@/lib/reaction/mediaReaction';
import type { MediaReactions } from '@/models/types';

interface MediaReactionRowProps {
  reactions: MediaReactions | undefined;
  currentUserId: string | null;
  /**
   * Tap or long-press: opens the GIF's sheet (full size, who reacted, and the button to add or
   * remove yours), by the GIF's `klipy:<id>` key. A tap never adds or removes a reaction by itself.
   */
  onOpen: (key: string) => void;
  /** Spacing overrides, so the row matches the gap of the emoji chips beside it. */
  style?: ViewStyle;
  /**
   * `regular` (post detail, messages): 32pt chips, the height of the emoji chips. `compact` (a post
   * card in the feed): 28pt chips, the height of the card's emoji bubbles.
   */
  size?: 'regular' | 'compact';
  /** At most this many chips, then "+N" for the rest (the feed; the post shows them all). */
  maxChips?: number;
  /**
   * Drawn first in the same wrapping row (the feed card's emoji bubbles), so the GIF chips sit
   * beside it on one line and wrap whole under it. Shown on its own when there are no GIF reactions.
   */
  leading?: React.ReactNode;
}

/**
 * The GIF in a chip: 24pt, inside 3pt of vertical padding and a 1pt border, so the chip is 32pt
 * tall like the emoji chips beside it (and 10pt from the chip's edge to the thumbnail, as the
 * emoji sits).
 */
const THUMB_SIZE = 24;
/** Tops the 32pt chip up to a 44pt target (48dp on Android), the same as the add-reaction button. */
const CHIP_HIT_SLOP = Platform.OS === 'android' ? 8 : 6;
/**
 * The feed card's chip: a 20pt GIF inside 3pt of vertical padding and a 1pt border, 28pt tall like
 * the card's emoji bubbles, with 8pt from the chip's edge to the thumbnail.
 */
const COMPACT_THUMB_SIZE = 20;
/** Tops the 28pt chip up to a 44pt target (48dp on Android). */
const COMPACT_CHIP_HIT_SLOP = Platform.OS === 'android' ? 10 : 8;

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
  compact: boolean;
}

/**
 * The GIF's thumbnail. When its file isn't there (KLIPY no longer returns it, the link no longer
 * loads, or it is still loading) a neutral placeholder stays in its place, so the reaction still
 * counts and can still be opened. While KLIPY's limit holds it back, the placeholder carries a clock.
 */
function MediaReactionThumb({ uri, autoplay, backgroundColor, iconColor, waiting, compact }: ThumbProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = uri != null && failedUri !== uri;
  return (
    <View style={[compact ? styles.thumbCompact : styles.thumb, { backgroundColor }]}>
      {showImage ? (
        <GifImage uri={uri} autoplay={autoplay} onError={() => { setFailedUri(uri); }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={styles.placeholder}>
          <Feather name={waiting ? 'clock' : 'image'} size={compact ? 12 : 14} color={iconColor} />
        </View>
      )}
    </View>
  );
}

/**
 * The GIF reactions of a post or message, under its emoji chips (or, in the feed, beside the card's
 * emoji bubbles): a row of thumbnail chips the height of the emoji ones, each with how many people
 * reacted and an outline in the accent colour when you're one of them. A tap (or long-press) opens
 * the GIF's sheet, where you add or remove yours. Renders nothing when there are none (only
 * `leading`, when given).
 */
function MediaReactionRowComponent({
  reactions,
  currentUserId,
  onOpen,
  style,
  size = 'regular',
  maxChips,
  leading,
}: MediaReactionRowProps) {
  const { theme } = useTheme();
  const allowFixtures = useAreFixtureGifsAllowed();
  const compact = size === 'compact';
  // Thumbnails keep the order they first appeared in while the row is on screen: counts change as
  // people add or remove theirs, and re-sorting under the finger would put the next tap on a
  // different GIF. The count-based order applies again the next time the row mounts.
  const shownOrderRef = useRef<string[]>([]);
  const allGroups = useMemo(() => {
    const sorted = getMediaReactionGroups(reactions, currentUserId, allowFixtures);
    const kept = keepMediaReactionOrder(sorted, shownOrderRef.current);
    shownOrderRef.current = kept.order;
    return kept.groups;
  }, [reactions, currentUserId, allowFixtures]);
  const { shown: groups, hiddenCount } = useMemo(
    () => takeFeedMediaReactionGroups(
      allGroups,
      maxChips ?? allGroups.length,
      currentUserId ? reactions?.[currentUserId] : undefined,
    ),
    [allGroups, currentUserId, maxChips, reactions],
  );
  const slugs = useMemo(() => groups.map((group) => group.reaction.slug), [groups]);
  const gifs = useResolvedGifs(slugs);
  const heldByLimit = useGifSlugsHeldByLimit(slugs);
  // Thumbnails past the autoplay limit start playing once pressed.
  const [pressedKeys, setPressedKeys] = useState<ReadonlySet<string>>(() => new Set());

  if (groups.length === 0) {
    return leading ? <View style={[styles.row, style]}>{leading}</View> : null;
  }

  const hitSlop = compact ? COMPACT_CHIP_HIT_SLOP : CHIP_HIT_SLOP;

  return (
    <View>
      {/* Wrapped rows are twice the slop apart, so one chip's tap zone never reaches the next row's. */}
      <View style={[styles.row, { rowGap: hitSlop * 2 }, style]}>
        {leading}
        {groups.map((group, index) => (
          <Pressable
            key={group.key}
            onPressIn={() => {
              if (index >= MAX_AUTOPLAY_THUMBNAILS && !pressedKeys.has(group.key)) {
                setPressedKeys((prev) => new Set(prev).add(group.key));
              }
            }}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              onOpen(group.key);
            }}
            onLongPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onOpen(group.key);
            }}
            hitSlop={{ top: hitSlop, bottom: hitSlop }}
            accessibilityRole="button"
            accessibilityLabel={`Open GIF reaction, ${group.count} ${group.count === 1 ? 'person' : 'people'}${group.currentUserReacted ? ', including you' : ''}${heldByLimit.has(group.reaction.slug) ? ', picture not available right now' : ''}`}
            accessibilityHint={group.currentUserReacted
              ? 'Shows the GIF and who reacted, with a button to remove yours.'
              : 'Shows the GIF and who reacted, with a button to react with it too.'}
            style={[
              compact ? styles.chipCompact : styles.chip,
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
              compact={compact}
            />
            <Text
              style={[
                styles.count,
                {
                  // Neutral text on the tint (the accent is the border and fill): `primary` on its own 20% tint is 2.79:1.
                  color: theme.foreground,
                  fontWeight: group.currentUserReacted ? '700' : '500',
                },
              ]}
            >
              {group.count}
            </Text>
          </Pressable>
        ))}
        {hiddenCount > 0 ? (
          <View
            accessible
            accessibilityLabel={`${hiddenCount} more GIF ${hiddenCount === 1 ? 'reaction' : 'reactions'}`}
            style={[compact ? styles.moreCompact : styles.more, { borderColor: theme.border }]}
          >
            <Text style={[styles.count, styles.moreText, { color: theme.mutedForeground }]}>{`+${hiddenCount}`}</Text>
          </View>
        ) : null}
      </View>
      {heldByLimit.size > 0 && !compact ? (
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
  chipCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  // The same padding and border as a chip, so "+N" is as tall as the count chips at every text size.
  more: {
    minHeight: 32,
    justifyContent: 'center',
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 16,
    borderWidth: 1,
  },
  moreCompact: {
    minHeight: 28,
    justifyContent: 'center',
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  moreText: {
    fontWeight: '600',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 6,
    overflow: 'hidden',
  },
  thumbCompact: {
    width: COMPACT_THUMB_SIZE,
    height: COMPACT_THUMB_SIZE,
    borderRadius: 5,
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
