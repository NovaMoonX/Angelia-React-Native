import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { useTheme } from '@/hooks/useTheme';
import { getReplyQuoteLabel, type ReplyQuote } from '@/lib/conversation/linearConversation';

interface ReplyQuoteBlockProps {
  quote: ReplyQuote;
  currentUserId: string | null;
  /** Scrolls to the original message (not set when it was deleted). */
  onPress?: () => void;
}

/** The small quote a reply shows above its text: who said it and one line of it. */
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

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={
        isDeleted ? label : `Reply to ${authorName}: ${label}. Show the original message`
      }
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
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
      {thumbnailUrl ? (
        <Image source={{ uri: thumbnailUrl }} style={[styles.thumbnail, { backgroundColor: theme.muted }]} contentFit="cover" />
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
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderLeftWidth: 2,
    paddingLeft: 8,
    paddingVertical: 2,
    marginBottom: 4,
  },
  text: {
    flexShrink: 1,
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
  },
});
