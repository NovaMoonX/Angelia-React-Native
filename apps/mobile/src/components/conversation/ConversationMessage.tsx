import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/ui/Avatar';
import { MessageImages } from '@/components/conversation/MessageImages';
import { useAppSelector } from '@/store/hooks';
import { getRelativeTime } from '@/lib/timeUtils';
import { useTheme } from '@/hooks/useTheme';
import type { Message } from '@/models/types';

interface ConversationMessageProps {
  message: Message;
  isThreaded: boolean;
  hasReplies?: boolean;
  continuationDepths?: number[];
  depth?: number;
  parentText?: string | null;
  onSinglePress?: () => void;
  onLongPress?: () => void;
  onDoublePress?: () => void;
  onSwipeRight?: () => void;
}

export function ConversationMessage({
  message,
  isThreaded,
  hasReplies = false,
  continuationDepths = [],
  depth = 0,
  parentText,
  onSinglePress,
  onLongPress,
  onDoublePress,
}: ConversationMessageProps) {
  const author = useAppSelector((state) =>
    state.users.users.find((u) => u.id === message.authorId),
  );
  const { theme } = useTheme();
  const lastPressAtRef = useRef(0);
  const singlePressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (singlePressTimeoutRef.current) {
        clearTimeout(singlePressTimeoutRef.current);
        singlePressTimeoutRef.current = null;
      }
    };
  }, []);

  if (message.isSystem) {
    return (
      <View style={styles.systemRow}>
        <Avatar user={author} size="sm" />
        <Text style={[styles.systemText, { color: theme.mutedForeground }]}>
          {author?.firstName ?? 'Someone'} {message.text}
        </Text>
      </View>
    );
  }

  // Reactions (1.0.10+): emoji -> user ids; shown read-only, most-used first. Skin tones of one emoji
  // share a pill, as on 1.0.10 (👍 and 👍🏽 are one reaction); the pill shows the most-used tone.
  const reactionPills = (() => {
    const groups = new Map<string, { emoji: string; top: number; users: Set<string> }>();
    Object.entries(message.reactions ?? {}).forEach(([emoji, userIds]) => {
      if (!Array.isArray(userIds) || userIds.length === 0) return;
      const key = emoji.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '').replace(/\uFE0F/g, '');
      const group = groups.get(key) ?? { emoji, top: 0, users: new Set<string>() };
      userIds.forEach((id) => { group.users.add(String(id)); });
      if (userIds.length > group.top) {
        group.top = userIds.length;
        group.emoji = emoji;
      }
      groups.set(key, group);
    });
    return Array.from(groups.values())
      .map((group) => ({ emoji: group.emoji, count: group.users.size }))
      .sort((a, b) => b.count - a.count);
  })();
  const images = message.images ?? [];

  const clampedDepth = Math.min(Math.max(depth, 0), 2);
  const parentDepth = Math.max(clampedDepth - 1, 0);
  const rowPaddingLeft = BASE_LEFT_PADDING + clampedDepth * INDENT;
  const avatarCenterX = BASE_LEFT_PADDING + clampedDepth * INDENT + AVATAR_SIZE / 2;
  const parentAvatarCenterX = BASE_LEFT_PADDING + parentDepth * INDENT + AVATAR_SIZE / 2;

  return (
    <Pressable
      onLongPress={onLongPress}
      onPress={() => {
        if (!onSinglePress && !onDoublePress) return;
        const now = Date.now();
        if (now - lastPressAtRef.current < 280) {
          if (singlePressTimeoutRef.current) {
            clearTimeout(singlePressTimeoutRef.current);
            singlePressTimeoutRef.current = null;
          }
          onDoublePress?.();
          lastPressAtRef.current = 0;
          return;
        }
        lastPressAtRef.current = now;
        if (singlePressTimeoutRef.current) {
          clearTimeout(singlePressTimeoutRef.current);
        }
        singlePressTimeoutRef.current = setTimeout(() => {
          singlePressTimeoutRef.current = null;
          onSinglePress?.();
        }, 320);
      }}
      style={[styles.container, { paddingLeft: rowPaddingLeft }]}
    >
      {/* Vertical stem from this message down toward its replies */}
      {hasReplies && (
        <View
          style={[
            styles.connectorStem,
            {
              borderColor: theme.border,
              left: avatarCenterX,
            },
          ]}
        />
      )}

      {/* Connector line for threaded replies */}
      {isThreaded && (
        <>
          <View
            style={[
              styles.connectorElbow,
              {
                borderColor: theme.border,
                left: parentAvatarCenterX,
              },
            ]}
          />
        </>
      )}

      {continuationDepths.map((continuationDepth) => {
        const continuationX = BASE_LEFT_PADDING + continuationDepth * INDENT + AVATAR_SIZE / 2;
        return (
          <View
            key={`continuation-${message.id}-${continuationDepth}`}
            style={[
              styles.parentThreadSpineContinuation,
              {
                borderColor: theme.border,
                left: continuationX,
              },
            ]}
          />
        );
      })}

      {/* 36×36 Avatar anchor */}
      <Avatar
        user={author}
        size="sm"
        style={styles.avatar}
      />

      <View style={styles.body}>
        {/* Header: Name | Timestamp */}
        <View style={styles.headerLine}>
          <Text style={[styles.displayName, { color: theme.foreground }]}>
            {author?.firstName ?? 'Unknown'}
          </Text>
          <Text style={[styles.timestamp, { color: theme.mutedForeground }]}>
            {getRelativeTime(message.timestamp)}
          </Text>
        </View>

        {/* Parent message quote (for replies) */}
        {isThreaded && !!parentText && (
          <Text style={[styles.parentQuote, { color: theme.mutedForeground, borderLeftColor: theme.border }]} numberOfLines={2}>
            {parentText.length > 80 ? parentText.slice(0, 80) + '…' : parentText}
          </Text>
        )}

        {/* Message text (empty on a photo-only message) */}
        {(!!message.text || images.length === 0) && (
          <Text style={[styles.messageText, { color: theme.foreground }]}>
            {message.text}
          </Text>
        )}

        {images.length > 0 && <MessageImages images={images} />}

        {reactionPills.length > 0 && (
          <View style={styles.reactionRow}>
            {reactionPills.map((pill) => (
              <View
                key={pill.emoji}
                style={[styles.reactionPill, { borderColor: theme.border, backgroundColor: theme.card }]}
                accessible
                accessibilityLabel={`${pill.emoji} ${pill.count}`}
              >
                <Text style={styles.reactionEmoji}>{pill.emoji}</Text>
                <Text style={[styles.reactionCount, { color: theme.mutedForeground }]}>{pill.count}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );
}

const INDENT = 24;
const BASE_LEFT_PADDING = 16;
const AVATAR_SIZE = 36;
const CONNECTOR_OVERLAP = 1;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    paddingRight: 16,
    paddingLeft: BASE_LEFT_PADDING,
  },
  connectorElbow: {
    position: 'absolute',
    top: 0,
    width: INDENT,
    height: AVATAR_SIZE / 2,
    borderLeftWidth: 1.5,
    borderBottomWidth: 1.5,
    borderBottomLeftRadius: 8,
  },
  parentThreadSpineContinuation: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderLeftWidth: 1.5,
  },
  connectorStem: {
    position: 'absolute',
    top: AVATAR_SIZE / 2 - CONNECTOR_OVERLAP,
    bottom: 0,
    borderLeftWidth: 1.5,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
  },
  body: {
    flex: 1,
    marginLeft: 10,
  },
  headerLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: 2,
  },
  displayName: {
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
  },
  messageText: {
    fontSize: 16,
    lineHeight: 22,
  },
  reactionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  reactionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  reactionCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  parentQuote: {
    fontSize: 13,
    lineHeight: 18,
    borderLeftWidth: 2,
    paddingLeft: 8,
    marginBottom: 4,
    opacity: 0.7,
  },
  systemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 16,
  },
  systemText: {
    fontSize: 13,
    opacity: 0.8,
  },
});
