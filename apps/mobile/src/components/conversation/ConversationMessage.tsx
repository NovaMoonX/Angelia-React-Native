import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { MessageImages } from '@/components/conversation/MessageImages';
import { MessageReactionRow } from '@/components/conversation/MessageReactionRow';
import { ReplyQuoteBlock } from '@/components/conversation/ReplyQuoteBlock';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { getRelativeTime } from '@/lib/timeUtils';
import { useTheme } from '@/hooks/useTheme';
import { isPersistedMessage } from '@/lib/message/messageReaction.utils';
import { getAddReactionLabel, getMessageSnippet } from '@/lib/message/quickReactions';
import type { AnchorRect } from '@/lib/ui/anchoredPopover';
import type { ReplyQuote } from '@/lib/conversation/linearConversation';
import type { MediaReaction, Message, MessageImage } from '@/models/types';

interface ConversationMessageProps {
  message: Message;
  /**
   * Continues the previous message as one burst from the same person: no avatar or name line,
   * tighter spacing, the body still aligned with the messages around it.
   */
  isContinuation?: boolean;
  /** The message this one answers, shown as a small quote above its text. */
  quote?: ReplyQuote | null;
  /** Tapping the quote: scroll to the original, or say it was deleted. */
  onPressQuote?: () => void;
  /**
   * Briefly tints the row, after a quote or a push led here. Non-zero starts the tint; a new
   * (higher) value restarts it; 0 clears it.
   */
  highlightToken?: number;
  currentUserId?: string | null;
  showReactions?: boolean;
  onSinglePress?: () => void;
  onOpenActions?: () => void;
  onAvatarPress?: () => void;
  onToggleReaction?: (emoji: string) => void;
  /** The add-reaction button beside the reaction chips; gets the button's rectangle in the window. */
  onAddReaction?: (anchor: AnchorRect | null) => void;
  /** Tap on a GIF reaction: adds yours or takes it back (the GIF's stored reaction). Only conversation messages have GIF reactions. */
  onToggleMediaReaction?: (reaction: MediaReaction) => void;
  /** Long-press on a GIF reaction: the full-size preview with who reacted. */
  onOpenMediaReaction?: (key: string) => void;
  /** Unsend one photo (author only; the viewer shows the button when set). */
  onRemoveImage?: (image: MessageImage) => void;
  /** Delete the whole message (already confirmed by the viewer). */
  onDeleteMessage?: () => void;
}

export function ConversationMessage({
  message,
  isContinuation = false,
  quote = null,
  onPressQuote,
  highlightToken = 0,
  currentUserId = null,
  showReactions = true,
  onSinglePress,
  onOpenActions,
  onAvatarPress,
  onToggleReaction,
  onAddReaction,
  onToggleMediaReaction,
  onOpenMediaReaction,
  onRemoveImage,
  onDeleteMessage,
}: ConversationMessageProps) {
  const author = useAppSelector((state) => selectAllUsersMapById(state)[message.authorId]);
  const { theme } = useTheme();
  const singlePressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const highlight = useRef(new Animated.Value(0)).current;

  // FlashList recycles this component for other messages: the tint must not outlive its message,
  // so it resets whenever the row stops being highlighted and when the effect is torn down.
  useEffect(() => {
    if (highlightToken === 0) {
      highlight.setValue(0);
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
    return () => {
      fade.stop();
      highlight.setValue(0);
    };
  }, [highlight, highlightToken, message.id]);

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

  const hasText = message.text.trim().length > 0;
  const hasImages = (message.images?.length ?? 0) > 0;
  const canInteract = Boolean(onOpenActions) && isPersistedMessage(message);
  const canShowReactions =
    showReactions &&
    isPersistedMessage(message) &&
    Boolean(onToggleReaction && onAddReaction);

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
      style={[styles.container, isContinuation ? styles.continuationContainer : null]}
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

      {isContinuation ? (
        <View style={styles.avatarSpacer} />
      ) : canOpenAuthorProfile ? (
        <Pressable onPress={onAvatarPress} onLongPress={onOpenActions}>{avatarNode}</Pressable>
      ) : (
        avatarNode
      )}

      <View style={styles.body}>
        {/* A burst's later messages skip the name line, but each keeps its own ⋯ beside its first
            line, in the same column as the first message's, and its own add-reaction button:
            grouping never leaves an action behind a long-press. */}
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
              accessibilityRole="button"
              accessibilityLabel={`Message options: ${getMessageSnippet(message)}`}
              style={styles.actionsButton}
            >
              <Feather name="more-horizontal" size={16} color={theme.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        )}
        <View style={styles.contentRow}>
          <View style={styles.content}>
            {quote ? (
              <ReplyQuoteBlock
                quote={quote}
                currentUserId={currentUserId}
                onPress={onPressQuote}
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
                mediaReactions={message.mediaReactions}
                currentUserId={currentUserId}
                onToggleReaction={onToggleReaction!}
                onAddReaction={onAddReaction!}
                onToggleMediaReaction={onToggleMediaReaction}
                onOpenMediaReaction={onOpenMediaReaction}
                onLongPress={onOpenActions}
                addReactionLabel={getAddReactionLabel(message)}
              />
            ) : null}
          </View>
          {isContinuation && canInteract ? (
            <Pressable
              onPress={onOpenActions}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Message options: ${getMessageSnippet(message)}`}
              style={[styles.actionsButton, styles.continuationActionsButton]}
            >
              <Feather name="more-horizontal" size={16} color={theme.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const BASE_LEFT_PADDING = 16;
const AVATAR_SIZE = 36;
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
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  content: {
    flex: 1,
  },
  // Same right-edge column as the header's ⋯, centred on the first text line (lineHeight 22,
  // button 20), with 4 points between it and the text.
  continuationActionsButton: {
    marginTop: 1,
    marginLeft: 4,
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
