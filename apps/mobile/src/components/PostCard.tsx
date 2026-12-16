import React, { useState, useMemo, useRef, useCallback } from 'react';
import { isGifUrl } from '@/lib/media/gif';
import { Animated, Pressable, StyleSheet, Text, View, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Carousel } from '@/components/ui/Carousel';
import { UserProfileModal } from '@/components/UserProfileModal';
import { MediaGalleryViewer } from '@/components/media/MediaGalleryViewer';
import { toGalleryItems } from '@/lib/media/galleryItems';
import { AudioAttachmentPlayer } from '@/components/AudioAttachmentPlayer';
import { MediaReactionRow } from '@/components/gif/MediaReactionRow';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { getMediaReactionGroups } from '@/lib/reaction/mediaReaction';
import { useAppSelector } from '@/store/hooks';
import {
  selectPostAuthor,
  selectPostChannel,
} from '@/store/slices/postsSlice';
import { useRelativeTime } from '@/hooks/useRelativeTime';
import { getColorPair } from '@/lib/channel/channel.utils';
import { getPostAuthorName, getPostExpiryInfo } from '@/lib/post/post.utils';
import { compareReactionGroupPriority } from '@/lib/reaction/reaction.utils';
import { POST_TIERS } from '@/models/constants';
import type { Post, MediaItem } from '@/models/types';
import { useTheme } from '@/hooks/useTheme';

interface PostCardProps {
  post: Post;
  onNavigate?: () => void;
  onLongPress?: () => void;
  reactionPill?: React.ReactNode;
  /**
   * A tap or long-press on one of the card's GIF reaction chips: the screen opens that GIF's sheet
   * (who reacted, and the button to add or remove yours). Without it the card shows no GIF chips.
   */
  onOpenMediaReaction?: (postId: string, key: string) => void;
}

/**
 * GIF chips a card shows beside its emoji bubbles before "+N": with five emoji bubbles and
 * two-digit counts they still fit one line of a 402pt-wide phone; the post shows them all.
 */
const FEED_MAX_GIF_CHIPS = 3;

export function PostCard({ post, onNavigate, onLongPress, reactionPill: reactionPeel, onOpenMediaReaction }: PostCardProps) {
  const author = useAppSelector((state) =>
    selectPostAuthor(state, post.authorId)
  );
  const channel = useAppSelector((state) =>
    selectPostChannel(state, post.channelId)
  );
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const { theme } = useTheme();

  const channelBadgeLabel = channel?.isDaily ? 'Daily' : channel?.name;

  const colors = channel
    ? getColorPair(channel)
    : { backgroundColor: '#6366F1', textColor: '#FFF' };
  const authorName = getPostAuthorName(author, currentUser);
  const relativeTime = useRelativeTime(post.timestamp);
  const hasMultipleMedia = post.media && post.media.length > 1;
  const isOtherUser = author && currentUser && author.id !== currentUser.id;
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [activeCarouselIndex, setActiveCarouselIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const galleryItems = useMemo(() => toGalleryItems(post.media ?? []), [post.media]);
  const cardScale = useRef(new Animated.Value(1)).current;

  const triggerLongPressHaptic = useCallback(() => {
    if (Platform.OS === 'android') {
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press).catch(() => {});
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, []);

  const handleCardLongPress = useCallback(() => {
    triggerLongPressHaptic();
    Animated.sequence([
      Animated.timing(cardScale, {
        toValue: 0.97,
        duration: 90,
        useNativeDriver: true,
      }),
      Animated.spring(cardScale, {
        toValue: 1,
        tension: 150,
        friction: 7,
        useNativeDriver: true,
      }),
    ]).start();
    onLongPress?.();
  }, [cardScale, onLongPress, triggerLongPressHaptic]);
  const cardLongPressHandler = onLongPress ? handleCardLongPress : undefined;
  const cardScaleStyle = useMemo(() => {
    return { transform: [{ scale: cardScale }] };
  }, [cardScale]);

  const hasTierBadge = post.tier === 'worth-knowing' || post.tier === 'big-news';

  const tierBadgeConfig = post.tier ? POST_TIERS.find((t) => t.value === post.tier) ?? null : null;

  const expiryInfo = channel != null
    ? getPostExpiryInfo(post.timestamp, channel.isDaily === true)
    : null;

  const topReactions = useMemo(() => {
    const groups: Record<string, { count: number; oldestTimestamp: number }> = {};
    post.reactions.forEach((r) => {
      const timestamp = typeof r.timestamp === 'number' ? r.timestamp : 0;
      if (!groups[r.emoji]) {
        groups[r.emoji] = { count: 0, oldestTimestamp: timestamp };
      }
      groups[r.emoji].count += 1;
      if (timestamp < groups[r.emoji].oldestTimestamp) {
        groups[r.emoji].oldestTimestamp = timestamp;
      }
    });
    return Object.entries(groups)
      .map(([emoji, data]) => {
        return { emoji, count: data.count, oldestTimestamp: data.oldestTimestamp };
      })
      .sort((a, b) => {
        return compareReactionGroupPriority(a, b);
      })
      .slice(0, 5)
      .map((group) => {
        return group.emoji;
      });
  }, [post.reactions]);

  const allowFixtureGifs = useAreFixtureGifsAllowed();
  const currentUserId = currentUser?.id ?? null;
  // The post holds GIF reactions a person could see, whether or not this screen can open them.
  const postHasGifReactions = useMemo(() => {
    return getMediaReactionGroups(post.mediaReactions, currentUserId, allowFixtureGifs).length > 0;
  }, [allowFixtureGifs, currentUserId, post.mediaReactions]);
  // The footer shows the chips only where a tap can open them.
  const hasGifReactions = postHasGifReactions && onOpenMediaReaction != null;
  const postId = post.id;
  const handleOpenMediaReaction = useCallback((key: string) => {
    onOpenMediaReaction?.(postId, key);
  }, [onOpenMediaReaction, postId]);

  // Show footer when there are reactions (emoji or GIF), or when this is another user's post with none (to prompt engagement).
  // No footer when viewing own posts with no reactions (avoids dead space at the bottom of the card).
  const hasFooter = topReactions.length > 0 || hasGifReactions || (!!isOtherUser && !postHasGifReactions);

  const emojiBubbles = topReactions.length > 0 ? topReactions.map((emoji, i) => (
    <View
      key={emoji}
      style={[
        styles.reactionBubble,
        {
          marginLeft: i === 0 ? 0 : -8,
          zIndex: topReactions.length - i,
          backgroundColor: theme.card,
          borderColor: theme.background,
        },
      ]}
    >
      <Text allowFontScaling={false} style={styles.reactionBubbleEmoji}>{emoji}</Text>
    </View>
  )) : null;
  // With GIF chips beside them, the footer can't be one accessibility element (VoiceOver would merge
  // the chips into it and a double-tap would open the post), so the bubbles become their own
  // "opens the post" button there. Sighted taps are unchanged: a tap on either opens the post.
  const emojiStack = emojiBubbles == null ? null : hasGifReactions ? (
    <Pressable
      onPress={onNavigate}
      onLongPress={cardLongPressHandler}
      delayLongPress={220}
      accessibilityRole="button"
      accessibilityLabel={`Reactions ${topReactions.join(', ')}`}
      accessibilityHint="Opens the post."
      style={styles.reactionStack}
    >
      {emojiBubbles}
    </Pressable>
  ) : (
    <View style={styles.reactionStack}>{emojiBubbles}</View>
  );

  return (
    <View style={[styles.cardWrapper, hasTierBadge && styles.cardWrapperBadged]}>
      {hasTierBadge && tierBadgeConfig && (
        <View style={[styles.cornerBadge, { backgroundColor: tierBadgeConfig.badgeBg }]}>
          <Text style={styles.cornerBadgeEmoji}>{tierBadgeConfig.emoji}</Text>
          <Text style={[styles.cornerBadgeText, { color: tierBadgeConfig.badgeText }]}>
            {tierBadgeConfig.label}
          </Text>
        </View>
      )}
      <Animated.View style={cardScaleStyle}>
      <Card style={styles.card}>
        {/* Tappable header + text area */}
        <Pressable onPress={onNavigate} onLongPress={cardLongPressHandler} delayLongPress={220}>
          <View style={styles.header}>
            <Pressable
              onPress={isOtherUser ? () => setProfileModalOpen(true) : undefined}
            >
              <Avatar
                user={author}
                size="sm"
              />
            </Pressable>
            <View style={styles.headerText}>
              <Text style={[styles.authorName, { color: theme.foreground }]}>
                {authorName}
              </Text>
              <View style={styles.headerMeta}>
                <Text style={[styles.time, { color: theme.mutedForeground }]}>
                  {relativeTime}
                </Text>
                {expiryInfo != null && (
                  <Text style={styles.expiryBadge}>
                    {expiryInfo.daysLeft === 0 ? '⏳ Going away today' : `⏳ ${expiryInfo.daysLeft}d left`}
                  </Text>
                )}
              </View>
            </View>
            {channel && (
              <Badge
                style={{
                  backgroundColor: colors.backgroundColor,
                  borderColor: colors.backgroundColor,
                }}
                textStyle={{ color: colors.textColor, fontSize: 11 }}
              >
                {channelBadgeLabel}
              </Badge>
            )}
          </View>

        {post.text ? (
          <Text
            style={[styles.postText, { color: theme.foreground }]}
            numberOfLines={4}
          >
            {post.text}
          </Text>
        ) : null}
      </Pressable>

      {/* Media section — carousel is NOT wrapped in Pressable so swipe/buttons work */}
      {post.media && post.media.length > 0 ? (
        hasMultipleMedia ? (
          <Carousel onIndexChange={setActiveCarouselIndex}>
            {post.media.map((item, index) => (
              <CardMediaItem
                key={`media-${index}`}
                item={item}
                style={styles.carouselImage}
                isActive={index === activeCarouselIndex}
                onOpen={() => setViewerIndex(index)}
                onLongPress={cardLongPressHandler}
              />
            ))}
          </Carousel>
        ) : (
          <CardMediaItem
            item={post.media[0]}
            style={styles.singleImage}
            isActive
            onOpen={() => setViewerIndex(0)}
            onLongPress={cardLongPressHandler}
          />
        )
      ) : null}

      {/* Tappable footer */}
      {hasFooter && (
        <Pressable
          onPress={onNavigate}
          onLongPress={cardLongPressHandler}
          delayLongPress={220}
          // Its children are the elements when GIF chips are there (see `emojiStack`); the header
          // above is the screen reader's way into the post.
          accessible={!hasGifReactions}
        >
          <View style={styles.footer}>
            {hasGifReactions ? (
              // GIF chips beside the emoji bubbles, 28pt tall like them, on one wrapping row. A chip
              // opens the GIF's sheet; the rest of the footer still opens the post.
              <View style={styles.footerReactions}>
                <MediaReactionRow
                  // A recycled feed cell gets a fresh row, so one post's chip order never carries to another.
                  key={post.id}
                  reactions={post.mediaReactions}
                  currentUserId={currentUserId}
                  onOpen={handleOpenMediaReaction}
                  size="compact"
                  maxChips={FEED_MAX_GIF_CHIPS}
                  leading={emojiStack}
                  style={styles.footerReactionRow}
                />
              </View>
            ) : emojiStack ? (
              emojiStack
            ) : isOtherUser && !postHasGifReactions ? (
              <Text style={[styles.firstReactText, { color: theme.mutedForeground }]}>
                Be the first to react! 🎉
              </Text>

            ) : null}
          </View>
        </Pressable>
      )}

      {/* User profile modal for other users */}
      <UserProfileModal
        visible={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        user={author}
      />

      {/* Full-screen media viewer */}
      {viewerIndex !== null && (
        <MediaGalleryViewer
          items={galleryItems}
          initialIndex={viewerIndex}
          visible
          onClose={() => setViewerIndex(null)}
        />
      )}
    </Card>
    </Animated.View>
    {reactionPeel}
    </View>
  );
}

// ── CardMediaItem ────────────────────────────────────────────────────────────

function CardMediaItem({
  item,
  style,
  isActive = true,
  onOpen,
  onLongPress,
}: {
  item: MediaItem;
  style: object;
  isActive?: boolean;
  onOpen: () => void;
  onLongPress?: () => void;
}) {
  if (item.type === 'audio') {
    return (
      <Pressable style={[style, styles.audioContainer]} onPress={onOpen} onLongPress={onLongPress} delayLongPress={220}>
        <View style={styles.audioPlayerWrap}>
          <AudioAttachmentPlayer uri={item.url} title={item.title} isActive={isActive} variant='full' />
        </View>
        {!!item.caption && (
          <View style={styles.captionBadge}>
            <Feather name='file-text' size={10} color='#FFF' />
          </View>
        )}
      </Pressable>
    );
  }

  if (item.type === 'video') {
    return (
      <Pressable style={[style, styles.videoContainer]} onPress={onOpen} onLongPress={onLongPress} delayLongPress={220}>
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            recyclingKey={item.thumbnailUrl}
          />
        ) : null}
        <View style={[styles.videoPlaceholder, item.thumbnailUrl && styles.videoPlaceholderOverlay]}>
          <Feather name="play-circle" size={40} color="#FFF" />
          {!item.thumbnailUrl && <Text style={styles.watchText}>Watch Video</Text>}
        </View>
        {!!item.caption && (
          <View style={styles.captionBadge}>
            <Feather name='file-text' size={10} color='#FFF' />
          </View>
        )}
      </Pressable>
    );
  }

  return (
    <Pressable onPress={onOpen} onLongPress={onLongPress} delayLongPress={220} style={{ position: 'relative' }}>
      <Image
        source={{ uri: item.url }}
        style={style}
        contentFit="cover"
        recyclingKey={isGifUrl(item.url) ? undefined : item.url}
      />
      {!!item.caption && (
        <View style={styles.captionBadge}>
          <Feather name='file-text' size={10} color='#FFF' />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardWrapper: {
    marginBottom: 12,
  },
  cardWrapperBadged: {
    marginTop: 14,
  },
  card: {
    // no marginBottom — wrapper handles spacing
  },
  cornerBadge: {
    position: 'absolute',
    top: -12,
    left: 10,
    zIndex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 4,
  },
  cornerBadgeEmoji: {
    fontSize: 12,
  },
  cornerBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerText: {
    flex: 1,
    marginLeft: 10,
  },
  headerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  authorName: {
    fontSize: 14,
    fontWeight: '600',
  },
  time: {
    fontSize: 12,
  },
  expiryBadge: {
    fontSize: 11,
    color: '#92400E',
    fontWeight: '500',
  },
  postText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  singleImage: {
    width: '100%',
    height: 200,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 12,
  },
  carouselImage: {
    width: '100%',
    height: 200,
    overflow: 'hidden',
  },
  audioContainer: {
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  audioPlayerWrap: {
    width: '94%',
  },
  videoContainer: {
    backgroundColor: '#1a1a1a',
  },
  videoPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  videoPlaceholderOverlay: {
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  watchText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerReactions: {
    flex: 1,
  },
  footerReactionRow: {
    paddingTop: 0,
  },
  reactionStack: {
    flexDirection: 'row',
    alignItems: 'center',
    // The bubbles' own side bearing (a 14pt emoji in a 28pt circle) would start the row's ink about
    // 6pt in; this puts it on the post text's left edge, as a GIF chip's border does.
    marginLeft: -4,
  },
  reactionBubble: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionBubbleEmoji: {
    fontSize: 14,
    lineHeight: 16,
  },
  firstReactText: {
    fontSize: 11,
    opacity: 0.55,
  },
  captionBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 10,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
