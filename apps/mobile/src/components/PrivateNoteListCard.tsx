import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { DraftTag, withDraftLabel } from '@/components/DraftTag';
import { useTheme } from '@/hooks/useTheme';
import { getRelativeTime } from '@/lib/timeUtils';
import type { PrivateNote, User } from '@/models/types';

interface PrivateNoteListCardProps {
  note: PrivateNote;
  author: User | null | undefined;
  authorLabel: string;
  hasUnreadReply?: boolean;
  /** This note's thread holds an unsent reply: a "Draft" tag shows beside the name. */
  hasDraft?: boolean;
  onPress: () => void;
}

/** Text scale above which the timestamp moves to its own line under the name. */
const STACK_HEADER_SCALE = 1.3;

export function PrivateNoteListCard({
  note,
  author,
  authorLabel,
  hasUnreadReply = false,
  hasDraft = false,
  onPress,
}: PrivateNoteListCardProps) {
  const { theme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // At accessibility text sizes the timestamp drops under the name row, so the name keeps the full width.
  const stackHeader = fontScale > STACK_HEADER_SCALE;
  const unreadHighlightColor = '#D4A017';
  const timeLabel = getRelativeTime(note.timestamp);
  // A label of our own replaces the one read from the row's text, so it repeats that text.
  const accessibilityLabel = withDraftLabel(
    [authorLabel, timeLabel, note.text, hasUnreadReply ? 'New reply' : null].filter(Boolean).join(', '),
    hasDraft,
  );

  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.noteCard,
        {
          backgroundColor: theme.card,
          borderColor: hasUnreadReply ? unreadHighlightColor : theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Avatar user={author} size="sm" showStatus={false} />
      <View style={styles.noteContent}>
        <View style={[styles.noteHeader, stackHeader && styles.noteHeaderStacked]}>
          <View style={styles.nameRow}>
            <Text style={[styles.authorName, { color: theme.foreground }]} numberOfLines={1}>{authorLabel}</Text>
            {hasDraft ? <DraftTag /> : null}
          </View>
          <Text style={[styles.timestamp, { color: theme.mutedForeground }]}>{timeLabel}</Text>
        </View>
        <Text style={[styles.noteText, { color: theme.foreground }]} numberOfLines={3}>
          {note.text}
        </Text>
        {hasUnreadReply ? (
          <Text style={[styles.unreadReplyLabel, { color: unreadHighlightColor }]}>New reply</Text>
        ) : null}
      </View>
      <Feather
        name="chevron-right"
        size={18}
        color={hasUnreadReply ? unreadHighlightColor : theme.mutedForeground}
        style={styles.chevron}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  noteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  noteContent: {
    flex: 1,
    gap: 4,
  },
  noteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // Large text: name row on top at full width, timestamp below it.
  noteHeaderStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  // A long name ellipsizes so the Draft tag beside it never runs into the timestamp.
  authorName: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
  },
  unreadReplyLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  chevron: {
    marginLeft: 2,
  },
});
