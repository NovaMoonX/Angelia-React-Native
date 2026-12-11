import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { MessageImages } from '@/components/conversation/MessageImages';
import { MessageReactionRow } from '@/components/conversation/MessageReactionRow';
import { ReplyQuoteBlock } from '@/components/conversation/ReplyQuoteBlock';
import { useAppSelector } from '@/store/hooks';
import { getRelativeTime } from '@/lib/timeUtils';
import { useTheme } from '@/hooks/useTheme';
import { isPersistedMessage } from '@/lib/message/messageReaction.utils';
import type { ReplyQuote } from '@/lib/conversation/linearConversation';
import type { Message, MessageImage } from '@/models/types';

interface ConversationMessageProps {
  message: Message;
  isThreaded: boolean;
  hasReplies?: boolean;
  /**
   * Continues the previous message as one burst from the same person: no avatar or name line,
   * tighter spacing, the body still aligned with the messages around it.
   */
  isContinuation?: boolean;
  /** The next message continues this one's burst: skip the lone add-reaction button (the burst's last message has it). */
  isFollowedByContinuation?: boolean;
  continuationDepths?: number[];
  depth?: number;
  /** The message this one answers, shown as a small quote above its text. */
  quote?: ReplyQuote | null;
  /** Tapping the quote: scroll to the original (only called when it still exists). */
  onPressQuote?: () => void;
  /** Briefly tints the row, after a quote or a push led here. */
  isHighlighted?: boolean;
  currentUserId?: string | null;
  showReactions?: boolean;
  onSinglePress?: () => void;
  onOpenActions?: () => void;
  onAvatarPress?: () => void;
  onToggleReaction?: (emoji: string) => void;
  onOpenReactionPicker?: () => void;
  /** Unsend one photo (author only; the viewer shows the button when set). */
  onRemoveImage?: (image: MessageImage) => void;
  /** Delete the whole message (already confirmed by the viewer). */
  onDeleteMessage?: () => void;
}

export function ConversationMessage({
  message,
  isThreaded,
  hasReplies = false,
  isContinuation = false,
  isFollowedByContinuation = false,
  continuationDepths = [],
  depth = 0,
  quote = null,
  onPressQuote,
  isHighlighted = false,
  currentUserId = null,
  showReactions = true,
  onSinglePress,
  onOpenActions,
  onAvatarPress,
  onToggleReaction,
  onOpenReactionPicker,
  onRemoveImage,
  onDeleteMessage,
}: ConversationMessageProps) {
  const author = useAppSelector((state) =>
    state.users.users.find((u) => u.id === message.authorId),
  );
  const { theme } = useTheme();
  const singlePressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const highlight = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isHighlighted) {
      return undefined;
    }
    highlight.setValue(1);
    const fade = Animated.timing(highlight, {
      toValue: 0,
      duration: HIGHLIGHT_FADE_MS,
      delay: HIGHLIGHT_HOLD_MS,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [highlight, isHighlighted]);

  useEffect(() => {
    return () => {
      if (singlePressTimeoutRef.current) {
        clearTimeout(singlePressTimeoutRef.current);
        singlePressTimeoutRef.current = null;
      }
    };
  }, []);

  const canOpenAuthorProfile =
    Boolean(author && currentUserId && author.id !== currentUserId && onAvatarPress);

  const avatarNode = (
    <Avatar user={author} size="sm" style={styles.avatar} />
  );

  if (message.isSystem) {
    return (
      <View style={styles.systemRow}>
        {canOpenAuthorProfile ? (
          <Pressable onPress={onAvatarPress} onLongPress={onOpenActions}>{avatarNode}</Pressable>
        ) : (
          avatarNode
        )}
        <Text style={[styles.systemText, { color: theme.mutedForeground }]}>
          {author?.firstName ?? 'Someone'} {message.text}
        </Text>
      </View>
    );
  }

  const clampedDepth = Math.min(Math.max(depth, 0), 2);
  const parentDepth = Math.max(clampedDepth - 1, 0);
  const rowPaddingLeft = BASE_LEFT_PADDING + clampedDepth * INDENT;
  const avatarCenterX = BASE_LEFT_PADDING + clampedDepth * INDENT + AVATAR_SIZE / 2;
  const parentAvatarCenterX = BASE_LEFT_PADDING + parentDepth * INDENT + AVATAR_SIZE / 2;
  const hasText = message.text.trim().length > 0;
  const hasImages = (message.images?.length ?? 0) > 0;
  const canInteract = Boolean(onOpenActions) && isPersistedMessage(message);
  const canShowReactions =
    showReactions &&
    isPersistedMessage(message) &&
    Boolean(onToggleReaction && onOpenReactionPicker);

  return (
    <Pressable
      onLongPress={onOpenActions}
      accessibilityActions={canInteract ? [{ name: 'longpress', label: 'Message options' }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'longpress') {
          onOpenActions?.();
        }
      }}
      onPress={() => {
        if (!onSinglePress) {
          return;
        }
        if (singlePressTimeoutRef.current) {
          clearTimeout(singlePressTimeoutRef.current);
        }
        singlePressTimeoutRef.current = setTimeout(() => {
          singlePressTimeoutRef.current = null;
          onSinglePress();
        }, 0);
      }}
      style={[styles.container, { paddingLeft: rowPaddingLeft }, isContinuation ? styles.continuationContainer : null]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.highlight,
          {
            backgroundColor: theme.primary,
            opacity: highlight.interpolate({ inputRange: [0, 1], outputRange: [0, HIGHLIGHT_OPACITY] }),
          },
        ]}
      />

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

      {isThreaded && (
        <View
          style={[
            styles.connectorElbow,
            {
              borderColor: theme.border,
              left: parentAvatarCenterX,
            },
          ]}
        />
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

      {isContinuation ? (
        <View style={styles.avatarSpacer} />
      ) : canOpenAuthorProfile ? (
        <Pressable onPress={onAvatarPress} onLongPress={onOpenActions}>{avatarNode}</Pressable>
      ) : (
        avatarNode
      )}

      <View style={styles.body}>
        {/* A burst's later messages skip the name line and its ⋯ (stacked ⋯ buttons read as
            clutter); long-press opens their menu, and screen readers get the action below. */}
        {isContinuation ? null : (
        <View style={styles.headerLine}>
          <Text style={[styles.displayName, { color: theme.foreground }]}>
            {author?.firstName ?? 'Unknown'}
          </Text>
          <Text style={[styles.timestamp, { color: theme.mutedForeground }]}>
            {getRelativeTime(message.timestamp)}
          </Text>
          {canInteract ? (
            <Pressable
              onPress={onOpenActions}
              hitSlop={10}
              style={styles.actionsButton}
            >
              <Feather name="more-horizontal" size={16} color={theme.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        )}

        {quote ? (
          <ReplyQuoteBlock
            quote={quote}
            currentUserId={currentUserId}
            onPress={quote.kind === 'message' ? onPressQuote : undefined}
          />
        ) : null}

        {hasText || !hasImages ? (
          <Text style={[styles.messageText, { color: theme.foreground }]}>
            {message.text}
          </Text>
        ) : null}

        {hasImages ? (
          <MessageImages
            images={message.images!}
            onOpenActions={onOpenActions}
            style={hasText ? styles.images : styles.imagesAlone}
            canRemoveImages={Boolean(onRemoveImage) && message.authorId === currentUserId}
            onRemoveImage={onRemoveImage}
            onDeleteMessage={onDeleteMessage}
            isOnlyContent={!hasText && (message.images?.length ?? 0) === 1}
          />
        ) : null}

        {canShowReactions ? (
          <MessageReactionRow
            reactions={message.reactions ?? {}}
            currentUserId={currentUserId}
            onToggleReaction={onToggleReaction!}
            onOpenReactionPicker={onOpenReactionPicker!}
            onLongPress={onOpenActions}
            showAddWhenEmpty={!isFollowedByContinuation}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

const INDENT = 24;
const BASE_LEFT_PADDING = 16;
const AVATAR_SIZE = 36;
const CONNECTOR_OVERLAP = 1;
const HIGHLIGHT_OPACITY = 0.18;
const HIGHLIGHT_HOLD_MS = 600;
const HIGHLIGHT_FADE_MS = 1200;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 8,
    paddingRight: 16,
    paddingLeft: BASE_LEFT_PADDING,
  },
  highlight: {
    ...StyleSheet.absoluteFillObject,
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
  avatarSpacer: {
    width: AVATAR_SIZE,
  },
  // The previous row's bottom padding already separates the two; a burst sits close together.
  continuationContainer: {
    paddingTop: 0,
  },
  body: {
    flex: 1,
    marginLeft: 10,
  },
  headerLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  displayName: {
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
    flex: 1,
  },
  actionsButton: {
    padding: 2,
  },
  messageText: {
    fontSize: 16,
    lineHeight: 22,
  },
  images: {
    marginTop: 6,
  },
  imagesAlone: {
    marginTop: 2,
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
