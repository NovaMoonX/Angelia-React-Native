import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { useTheme } from '@/hooks/useTheme';
import {
  getQuoteThumbnailBadge,
  getReplyQuoteAccessibilityLabel,
  getReplyQuoteLabel,
  type ReplyQuote,
} from '@/lib/conversation/linearConversation';

interface ReplyQuoteBlockProps {
  quote: ReplyQuote;
  currentUserId: string | null;
  /** Scrolls to the original message, or says it was deleted. */
  onPress?: () => void;
}

/**
 * The small quote a reply shows above its text: who said it and one line of it, or what it held
 * ("Photo", "3 photos", "GIF", "2 photos and a GIF"). The first photo or GIF is a small thumbnail on
 * the right edge, with one badge: "+N" for more items, "GIF" for a lone GIF. A GIF is a still frame
 * here, so a quote never animates.
 */
export function ReplyQuoteBlock({ quote, currentUserId, onPress }: ReplyQuoteBlockProps) {
  const { theme } = useTheme();
  const quotedAuthor = useAppSelector((state) =>
    quote.kind === 'message' ? selectAllUsersMapById(state)[quote.authorId] : undefined,
  );

  const isDeleted = quote.kind === 'deleted';
  const authorName =
    quote.kind === 'message'
      ? quote.authorId === currentUserId
        ? 'You'
        : quotedAuthor?.firstName ?? 'Unknown'
      : null;
  const label = getReplyQuoteLabel(quote);
  const thumbnailUrl = quote.kind === 'message' ? quote.thumbnailUrl : null;
  const badge = quote.kind === 'message' && thumbnailUrl ? getQuoteThumbnailBadge(quote) : null;
  // Quoted text is one line; the system lines ("Original message was deleted", "Photo") are short,
  // so they wrap at large text sizes instead of truncating.
  const isQuotedText = quote.kind === 'message' && Boolean(quote.text);

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={getReplyQuoteAccessibilityLabel(quote, authorName)}
      style={({ pressed }) => [
        styles.container,
        { borderLeftColor: theme.border, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <View style={styles.text}>
        {authorName ? (
          <Text style={[styles.author, { color: theme.mutedForeground }]} numberOfLines={1}>
            {authorName}
          </Text>
        ) : null}
        <Text
          style={[styles.preview, { color: theme.mutedForeground }, isDeleted ? styles.deleted : null]}
          numberOfLines={isQuotedText ? 1 : undefined}
        >
          {label}
        </Text>
      </View>
      {thumbnailUrl ? (
        <View style={[styles.thumbnail, { backgroundColor: theme.muted }]}>
          <Image
            source={{ uri: thumbnailUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            // A GIF shows its first frame: a quote in every reply must not animate.
            autoplay={false}
            recyclingKey={thumbnailUrl}
            accessible={false}
          />
          {badge ? (
            <View style={styles.badge} pointerEvents="none">
              <Text style={styles.badgeText} allowFontScaling={false}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

const THUMBNAIL_SIZE = 32;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    // Full width so the thumbnail sits on the block's right edge in every quote, not after the text.
    alignSelf: 'stretch',
    borderLeftWidth: 2,
    paddingLeft: 8,
    paddingVertical: 2,
    marginBottom: 4,
  },
  text: {
    flex: 1,
  },
  author: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  preview: {
    fontSize: 12,
    lineHeight: 16,
  },
  deleted: {
    fontStyle: 'italic',
  },
  thumbnail: {
    width: THUMBNAIL_SIZE,
    height: THUMBNAIL_SIZE,
    borderRadius: 4,
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    paddingHorizontal: 3,
    borderRadius: 3,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
