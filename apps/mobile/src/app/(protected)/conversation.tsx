import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useNavigation, type EventArg } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConversationMessage } from '@/components/conversation/ConversationMessage';
import { PendingImageStrip } from '@/components/conversation/PendingImageStrip';
import { ConversationEmptyState } from '@/components/conversation/ConversationEmptyState';
import { MessageActionSheet } from '@/components/conversation/MessageActionSheet';
import { QuickReactionSheet } from '@/components/conversation/QuickReactionSheet';
import { MediaReactionSheet } from '@/components/gif/MediaReactionSheet';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { findMediaReactionGroup } from '@/lib/reaction/mediaReaction';
import { hasUserReactedToPost } from '@/lib/post/post.utils';
import { EmojiPicker } from '@/components/EmojiPicker';

import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { selectPostById, selectPostAuthor, selectPostChannel } from '@/store/slices/postsSlice';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { UserProfileModal } from '@/components/UserProfileModal';
import { selectMessages, setMessages } from '@/store/slices/conversationSlice';
import { joinConversation } from '@/store/actions/postActions';
import { markUserInboxReadForPost, subscribeToMessages } from '@/services/firebase/firestore';
import { dismissNotificationsByData } from '@/services/notifications';
import { normalizeMessageList } from '@/lib/conversation/threadLineage';
import { isMessageContinuation } from '@/lib/conversation/messageGrouping';
import { buildMessagePreview } from '@/lib/message/messagePreview.utils';

import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useActionModal } from '@/hooks/useActionModal';
import { usePostComments } from '@/hooks/usePostComments';
import { useMessageActions } from '@/hooks/useMessageActions';
import { useMessageImagePicker } from '@/hooks/useMessageImagePicker';
import { getTierTheme } from '@/lib/conversation/tierTheme';
import { getColorPair } from '@/lib/channel/channel.utils';
import { getPostAuthorName, getPostExpiryInfo } from '@/lib/post/post.utils';
import {
  POST_TIERS,
  CONVERSATION_REPLY_HINT_SEEN_KEY,
} from '@/models/constants';
import { isFromNotifications } from '@/lib/navigation/entryNavigation.utils';
import { COMPOSER, KEYBOARD_BEHAVIOR } from '@/constants/layout';
import type { Message } from '@/models/types';
import { editMessage, sendMessage } from '@/store/actions/conversationActions';

type ThreadedConversationRow = {
  message: Message;
  depth: number;
  ancestorIds: string[];
  rowIndex: number;
  continuationDepths: number[];
};

export default function ConversationScreen() {
  const { postId, from } = useLocalSearchParams<{ postId: string; from?: string }>();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const navigation = useNavigation();
  const { theme } = useTheme();
  const { addToast } = useToast();
  const { confirm } = useActionModal();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlashListRef<ThreadedConversationRow>>(null);
  const inputRef = useRef<TextInput>(null);
  const isDemo = useAppSelector((state) => state.demo.isActive);

  const post = useAppSelector((state) => selectPostById(state, postId ?? ''));
  const author = useAppSelector((state) => selectPostAuthor(state, post?.authorId ?? ''));
  const channel = useAppSelector((state) => selectPostChannel(state, post?.channelId ?? ''));
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const usersMap = useAppSelector(selectAllUsersMapById);
  const messages = useAppSelector((state) => selectMessages(state, postId ?? ''));

  const [messageText, setMessageText] = useState('');
  const imagePicker = useMessageImagePicker();
  const { images: pendingImages, clear: clearPendingImages, restore: restorePendingImages } = imagePicker;
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [showMessageActionsHint, setShowMessageActionsHint] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [replyDepthWarning, setReplyDepthWarning] = useState<string | null>(null);
  const profileUser = profileUserId ? usersMap[profileUserId] ?? null : null;
  const isRoutingToPostRef = useRef(false);
  const normalizedMessages = useMemo(() => normalizeMessageList(messages), [messages]);

  const goToPostDetails = useCallback(() => {
    if (!postId) {
      router.replace('/(protected)/feed');
      return;
    }
    isRoutingToPostRef.current = true;
    if (isFromNotifications(from)) {
      router.dismissTo('/(protected)/notifications');
      return;
    }
    router.dismissTo({ pathname: '/(protected)/post/[id]', params: { id: postId } });
  }, [from, postId, router]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event: EventArg<'beforeRemove', true, { action: { type: string } }>) => {
      if (isRoutingToPostRef.current) {
        return;
      }
      event.preventDefault();
      goToPostDetails();
    });

    return unsubscribe;
  }, [goToPostDetails, navigation]);

  // Tier theming
  const tierTheme = getTierTheme(post?.tier);
  const tierConfig = post?.tier ? POST_TIERS.find((t) => t.value === post.tier) ?? null : null;

  // Access control
  const isHost = post?.authorId === currentUser?.id;
  const hasReacted = post && currentUser ? hasUserReactedToPost(post, currentUser.id) : false;
  const canAccessConversation = hasReacted || isHost;
  const isInConversation = post?.conversationEnrollees.includes(currentUser?.id ?? '') ?? false;

  const inboxItems = useAppSelector((state) => state.userInbox.items);
  const inboxItemsRef = useRef(inboxItems);
  useEffect(() => {
    inboxItemsRef.current = inboxItems;
  }, [inboxItems]);

  useEffect(() => {
    if (!postId || isDemo) return;
    const unsub = subscribeToMessages(postId, (msgs) => {
      dispatch(setMessages({ postId, messages: msgs }));
    });
    return unsub;
  }, [postId, dispatch, isDemo]);

  useFocusEffect(
    useCallback(() => {
      if (!postId || isDemo || !currentUser) {
        return undefined;
      }

      void markUserInboxReadForPost(
        currentUser.id,
        inboxItemsRef.current,
        postId,
        ['conversation_message', 'comment_reply'],
      ).catch(() => {});
      void dismissNotificationsByData({ type: 'conversation_message', postId }).catch(() => {});
      void dismissNotificationsByData({ type: 'comment_reply', postId }).catch(() => {});

      return undefined;
    }, [currentUser?.id, postId, isDemo]),
  );

  usePostComments({ postId });

  useEffect(() => {
    void AsyncStorage.getItem(CONVERSATION_REPLY_HINT_SEEN_KEY).then((val) => {
      if (!val) setShowMessageActionsHint(true);
    });
  }, []);

  const messageDepthById = useMemo(() => {
    const byId = new Map<string, Message>();
    normalizedMessages.forEach((message) => {
      byId.set(message.id, message);
    });

    const depthCache = new Map<string, number>();

    const resolveDepth = (message: Message): number => {
      if (depthCache.has(message.id)) {
        return depthCache.get(message.id) ?? 0;
      }
      if (message.parentId == null) {
        depthCache.set(message.id, 0);
        return 0;
      }

      const parent = byId.get(message.parentId);
      if (!parent) {
        depthCache.set(message.id, 0);
        return 0;
      }

      const depth = resolveDepth(parent) + 1;
      depthCache.set(message.id, depth);
      return depth;
    };

    const result: Record<string, number> = {};
    normalizedMessages.forEach((message) => {
      result[message.id] = resolveDepth(message);
    });
    return result;
  }, [normalizedMessages]);

  const messageIdsWithReplies = useMemo(() => {
    const ids = new Set<string>();
    normalizedMessages.forEach((message) => {
      if (message.parentId != null) {
        ids.add(message.parentId);
      }
    });
    return ids;
  }, [normalizedMessages]);

  // Build threaded display to 2 levels: root -> reply -> reply-to-reply.
  const threadedMessages = useMemo(() => {
    const childrenByParent = new Map<string | null, Message[]>();

    normalizedMessages.forEach((message) => {
      const key = message.parentId ?? null;
      const siblings = childrenByParent.get(key) ?? [];
      siblings.push(message);
      childrenByParent.set(key, siblings);
    });

    childrenByParent.forEach((siblings) => {
      siblings.sort((a, b) => {
        if (a.timestamp === b.timestamp) {
          return a.id.localeCompare(b.id);
        }
        return a.timestamp - b.timestamp;
      });
    });

    const rows: Array<Pick<ThreadedConversationRow, 'message' | 'depth' | 'ancestorIds' | 'rowIndex'>> = [];
    // Row index of each message's last direct reply. An ancestor's line only needs to keep
    // running through a row if one of its own replies is still below it; running it down to a
    // deeper descendant leaves a line that ends without reaching any avatar.
    const lastChildIndexByMessageId = new Map<string, number>();

    const walk = (parentId: string | null, depth: number, ancestorIds: string[]) => {
      const children = childrenByParent.get(parentId) ?? [];

      children.forEach((child) => {
        const rowIndex = rows.length;
        rows.push({
          message: child,
          depth,
          ancestorIds: [...ancestorIds],
          rowIndex,
        });
        if (parentId != null) {
          lastChildIndexByMessageId.set(parentId, rowIndex);
        }

        walk(child.id, depth + 1, [...ancestorIds, child.id]);
      });
    };

    walk(null, 0, []);

    return rows.map((row) => {
      const continuationDepths = row.ancestorIds.flatMap((ancestorId, ancestorDepth) => {
        const lastChildIndex = lastChildIndexByMessageId.get(ancestorId);
        return lastChildIndex != null && row.rowIndex < lastChildIndex ? [ancestorDepth] : [];
      });

      return {
        ...row,
        continuationDepths,
      };
    });
  }, [normalizedMessages]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (threadedMessages.length > 0) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [threadedMessages.length]);

  // A GIF you add to the last message grows its row below the fold (behind the composer): bring it into view.
  const lastMessageOwnGifCount = useMemo(() => {
    const lastMessage = threadedMessages[threadedMessages.length - 1]?.message;
    const own = currentUser?.id ? lastMessage?.mediaReactions?.[currentUser.id] : undefined;
    return own ? Object.keys(own).length : 0;
  }, [threadedMessages, currentUser?.id]);
  const previousOwnGifCountRef = useRef<{ messageId: string | null; count: number }>({ messageId: null, count: 0 });
  useEffect(() => {
    const lastMessageId = threadedMessages[threadedMessages.length - 1]?.message.id ?? null;
    const previous = previousOwnGifCountRef.current;
    previousOwnGifCountRef.current = { messageId: lastMessageId, count: lastMessageOwnGifCount };
    if (lastMessageId != null && previous.messageId === lastMessageId && lastMessageOwnGifCount > previous.count) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [lastMessageOwnGifCount, threadedMessages]);

  const handleSend = useCallback(async () => {
    const editingTarget = editingMessage;
    const imagesToSend = editingTarget ? [] : pendingImages;
    if ((!messageText.trim() && imagesToSend.length === 0) || !postId) return;
    const text = messageText.trim();
    setMessageText('');
    clearPendingImages();
    setReplyingTo(null);
    setEditingMessage(null);
    setReplyDepthWarning(null);

    try {
      if (editingTarget) {
        await dispatch(
          editMessage({
            postId,
            messageId: editingTarget.id,
            text,
          }),
        ).unwrap();
        addToast({ type: 'success', title: 'Message updated' });
        return;
      }

      await dispatch(
        sendMessage({
          postId,
          text,
          parentId: replyingTo?.id ?? null,
          images: imagesToSend,
        }),
      ).unwrap();
    } catch (err) {
      setMessageText(text);
      restorePendingImages(imagesToSend);
      setEditingMessage(editingTarget);
      if (!editingTarget) {
        setReplyingTo(replyingTo);
      }
      const errorMessage = err instanceof Error ? err.message : String(err);
      addToast({
        type: 'error',
        title: editingTarget
          ? `Failed to update: ${errorMessage}`
          : `Failed to send: ${errorMessage}`,
      });
    }
  }, [messageText, postId, editingMessage, dispatch, addToast, replyingTo, pendingImages, clearPendingImages, restorePendingImages]);

  const handleJoinConversation = useCallback(async () => {
    if (!postId || !currentUser) return;

    try {
      await dispatch(
        joinConversation({ postId, userId: currentUser.id }),
      ).unwrap();
    } catch {
      addToast({ type: 'error', title: 'Failed to join conversation' });
    }
  }, [postId, currentUser, dispatch, addToast]);

  const dismissMessageActionsHint = useCallback(() => {
    setShowMessageActionsHint(false);
    void AsyncStorage.setItem(CONVERSATION_REPLY_HINT_SEEN_KEY, 'true');
  }, []);

  const handleReply = useCallback((message: Message) => {
    const messageDepth = messageDepthById[message.id] ?? 0;
    if (messageDepth >= 2) {
      setReplyingTo(null)
      setReplyDepthWarning("You can't reply to message this deep in the thread.");
      return;
    }

    void Haptics.selectionAsync().catch(() => {});
    setReplyDepthWarning(null);
    setReplyingTo(message);
    setEditingMessage(null);
  }, [messageDepthById]);

  const handleCancelEditing = useCallback(() => {
    setEditingMessage(null);
    setMessageText('');
  }, []);

  const handleStartEdit = useCallback(async (message: Message) => {
    if (!currentUser) {
      return;
    }
    if (message.isSystem || message.authorId !== currentUser.id) {
      return;
    }

    const pendingDraft = messageText.trim() || pendingImages.length > 0;
    if (pendingDraft && (!editingMessage || editingMessage.id !== message.id)) {
      const ok = await confirm({
        title: 'Edit this message instead?',
        message: 'This will clear your current draft so you can edit the older message.',
        destructive: true,
      });
      if (!ok) return;
    }

    setReplyingTo(null);
    setReplyDepthWarning(null);
    setEditingMessage(message);
    setMessageText(message.text);
    clearPendingImages();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    void Haptics.selectionAsync().catch(() => {});
  }, [confirm, currentUser, editingMessage, messageText, pendingImages, clearPendingImages]);

  const messageActions = useMessageActions({
    context: { kind: 'conversation', postId: postId ?? '', canReply: true },
    currentUserId: currentUser?.id,
    onReply: (message) => {
      dismissMessageActionsHint();
      handleReply(message);
    },
    onEdit: (message) => {
      dismissMessageActionsHint();
      void handleStartEdit(message);
    },
    canReplyToMessage: (message) => (messageDepthById[message.id] ?? 0) < 2,
  });

  const fixtureGifsAllowed = useAreFixtureGifsAllowed();
  // The GIF reaction whose preview is open, read from the live message so it stays current.
  const previewedMediaReaction = useMemo(() => {
    if (!messageActions.mediaPreview) {
      return null;
    }
    const message = threadedMessages.find((row) => row.message.id === messageActions.mediaPreview?.messageId)?.message;
    const group = message
      ? findMediaReactionGroup(message.mediaReactions, currentUser?.id ?? null, messageActions.mediaPreview.key, fixtureGifsAllowed)
      : null;
    return message && group ? { message, group } : null;
  }, [messageActions.mediaPreview, threadedMessages, currentUser?.id, fixtureGifsAllowed]);

  const renderMessage = useCallback(
    ({ item, index }: { item: ThreadedConversationRow; index: number }) => {
      const depth = messageDepthById[item.message.id] ?? 0;
      const previous = index > 0 ? threadedMessages[index - 1]?.message : null;
      const hasReplies = messageIdsWithReplies.has(item.message.id);
      // A burst groups only top-level messages with no thread lines around them: a reply or a
      // message with replies keeps its avatar, which its lines connect to.
      const continues = (prev: Message | null | undefined, current: Message | null | undefined) => {
        return (
          prev != null &&
          current != null &&
          (messageDepthById[current.id] ?? 0) === 0 &&
          !messageIdsWithReplies.has(current.id) &&
          !messageIdsWithReplies.has(prev.id) &&
          isMessageContinuation(prev, current)
        );
      };
      const isContinuation = continues(previous, item.message);
      const next = threadedMessages[index + 1]?.message;
      const isFollowedByContinuation = continues(item.message, next);
      return (
        <ConversationMessage
          message={item.message}
          isThreaded={depth > 0}
          hasReplies={hasReplies}
          isContinuation={isContinuation}
          isFollowedByContinuation={isFollowedByContinuation}
          continuationDepths={item.continuationDepths}
          depth={depth}
          currentUserId={currentUser?.id ?? null}
          onSinglePress={() => {
            Keyboard.dismiss();
          }}
          onOpenActions={() => messageActions.openActions(item.message)}
          onAvatarPress={() => setProfileUserId(item.message.authorId)}
          onToggleReaction={(emoji) => {
            void messageActions.toggleReaction(item.message, emoji);
          }}
          onAddReaction={() => messageActions.openQuickReactions(item.message)}
          onToggleMediaReaction={(reaction) => {
            void messageActions.toggleMediaReaction(item.message, reaction);
          }}
          onOpenMediaReaction={(key) => messageActions.openMediaReactionPreview(item.message, key)}
          onRemoveImage={(image) => {
            void messageActions.removeImage(item.message, image, { confirmed: true });
          }}
          onDeleteMessage={() => {
            void messageActions.handleDelete(item.message, undefined, { confirmed: true });
          }}
        />
      );
    },
    [currentUser?.id, messageActions, messageIdsWithReplies, messageDepthById, threadedMessages],
  );

  const keyExtractor = useCallback((item: ThreadedConversationRow) => item.message.id, []);

  // Derive the reply author name
  const replyAuthor = useAppSelector((state) =>
    replyingTo
      ? state.users.users.find((u) => u.id === replyingTo.authorId)
      : undefined,
  );

  if (!post || !currentUser) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <Text style={[styles.deletedPostTitle, { color: theme.foreground }]}>
          This conversation is not available
        </Text>
        <Text style={[styles.deletedPostBody, { color: theme.mutedForeground }]}>
          The post may have been deleted by the author.
        </Text>
        <Button variant="outline" onPress={() => router.replace('/(protected)/feed')}>
          Back to Feed
        </Button>
      </View>
    );
  }

  const colors = channel
    ? getColorPair(channel)
    : { backgroundColor: '#6366F1', textColor: '#FFF' };
  const channelBadgeLabel = channel?.isDaily ? 'Daily' : channel?.name;
  const authorName = getPostAuthorName(author, currentUser);
  const expiryInfo = channel != null
    ? getPostExpiryInfo(post.timestamp, channel.isDaily === true)
    : null;

  const canSend = editingMessage
    ? messageText.trim().length > 0
    : messageText.trim().length > 0 || pendingImages.length > 0;

  const headerBg = tierTheme.headerGradientColors[0] !== 'transparent'
    ? tierTheme.headerGradientColors[0]
    : theme.card;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      {/* Header — lives outside KeyboardAvoidingView so it stays fixed */}
      <View style={[styles.header, { backgroundColor: headerBg, borderBottomColor: theme.border, paddingTop: isDemo ? 10 : insets.top + 10 }]}>
        <Pressable onPress={goToPostDetails} style={styles.backButton}>
          <Feather name="arrow-left" size={22} color={theme.foreground} />
        </Pressable>

        <Avatar
          user={author}
          size="sm"
        />

        <View style={styles.headerText}>
          <Text style={[styles.headerTitle, { color: theme.foreground }]} numberOfLines={1}>
            {authorName}
          </Text>
          {post.text ? (
            <Text
              style={[styles.headerSubtitle, { color: theme.mutedForeground }]}
              numberOfLines={1}
            >
              {post.text}
            </Text>
          ) : null}
          {expiryInfo != null && (
            <Text style={styles.expiryBadge}>
              {expiryInfo.daysLeft === 0 ? '⏳ Going away today' : `⏳ ${expiryInfo.daysLeft}d left`}
            </Text>
          )}
        </View>

        {channel && (
          <Badge
            style={{ backgroundColor: colors.backgroundColor, borderColor: colors.backgroundColor }}
            textStyle={{ color: colors.textColor, fontSize: 11 }}
          >
            {channelBadgeLabel}
          </Badge>
        )}
      </View>

      {tierConfig && post.tier !== 'everyday' && (
        <View style={[styles.priorityBanner, { backgroundColor: tierConfig.badgeBg }]}> 
          <Text style={styles.priorityBannerEmoji}>{tierConfig.emoji}</Text>
          <Text style={[styles.priorityBannerText, { color: tierConfig.badgeText }]}> 
            {tierConfig.label}
          </Text>
        </View>
      )}

      {/* KeyboardAvoidingView wraps only the chat area so the header stays fixed */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={KEYBOARD_BEHAVIOR}
        keyboardVerticalOffset={0}
      >
        {/* Message list area */}
        <View style={styles.listContainer}>
          {threadedMessages.length === 0 ? (
            <ConversationEmptyState isHost={isHost} />
          ) : (
            <FlashList
              ref={listRef}
              data={threadedMessages}
              renderItem={renderMessage}
              keyExtractor={keyExtractor}
              keyboardShouldPersistTaps='handled'
              keyboardDismissMode='none'
              contentContainerStyle={{ paddingBottom: 8 }}
            />
          )}
        </View>

        {/* Join CTA for users who can access but haven't joined */}
        {canAccessConversation && !isInConversation && (
          <View style={[styles.joinBar, { borderTopColor: theme.border, backgroundColor: theme.background, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Button onPress={handleJoinConversation}>
              Join Conversation
            </Button>
          </View>
        )}

        {/* Input bar */}
        {canAccessConversation && isInConversation && (
          <View
            style={[
              styles.inputBar,
              {
                borderTopColor: theme.border,
                backgroundColor: theme.background,
                paddingBottom: Math.max(insets.bottom, 12),
                borderColor: tierTheme.inputBorderColor !== 'transparent'
                  ? tierTheme.inputBorderColor
                  : theme.border,
              },
            ]}
          >
            {/* Hidden while photos are picked: the strip and input already take the space. */}
            {showMessageActionsHint && threadedMessages.length > 0 && !replyingTo && !editingMessage && pendingImages.length === 0 && (
              <View style={[styles.replyHint, { backgroundColor: theme.muted, borderColor: theme.border }]}>
                {/* No leading ⋯ icon: the text already says "tap ⋯". */}
                <Text style={[styles.replyHintText, { color: theme.mutedForeground }]}>
                  Hold a message or tap ⋯ to reply, react, edit, or delete
                </Text>
                <Pressable onPress={dismissMessageActionsHint} hitSlop={8}>
                  <Feather name="x" size={13} color={theme.mutedForeground} />
                </Pressable>
              </View>
            )}

            {replyingTo && (
              <View style={styles.replyBanner}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.replyText, { color: theme.mutedForeground }]}>
                    Replying to {replyAuthor?.firstName ?? 'someone'}
                  </Text>
                  <Text style={[styles.replyPreview, { color: theme.mutedForeground }]} numberOfLines={1}>
                    {replyingTo.text.trim() ? `“${replyingTo.text.length > 60 ? replyingTo.text.slice(0, 60) + '…' : replyingTo.text}”` : buildMessagePreview(replyingTo, '')}
                  </Text>
                </View>
                <Pressable onPress={() => setReplyingTo(null)}>
                  <Feather name="x" size={16} color={theme.mutedForeground} />
                </Pressable>
              </View>
            )}

            {editingMessage && (
              <View style={styles.replyBanner}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.replyText, { color: theme.mutedForeground }]}> 
                    Editing your message
                  </Text>
                  <Text style={[styles.replyPreview, { color: theme.mutedForeground }]} numberOfLines={1}>
                    {editingMessage.text.trim() ? `“${editingMessage.text.length > 60 ? editingMessage.text.slice(0, 60) + '…' : editingMessage.text}”` : buildMessagePreview(editingMessage, '')}
                  </Text>
                </View>
                <Pressable onPress={handleCancelEditing}>
                  <Feather name="x" size={16} color={theme.mutedForeground} />
                </Pressable>
              </View>
            )}

            {replyDepthWarning && (
              <View style={[styles.replyDepthWarning, { backgroundColor: theme.muted, borderColor: theme.border }]}> 
                <Feather name="alert-circle" size={13} color={theme.mutedForeground} />
                <Text style={[styles.replyDepthWarningText, { color: theme.mutedForeground }]}>
                  {replyDepthWarning}
                </Text>
              </View>
            )}

            {!editingMessage && (
              <PendingImageStrip
                images={pendingImages}
                onRemove={imagePicker.removeImage}
                insetLeft={IMAGE_BUTTON_WIDTH + INPUT_ROW_GAP}
              />
            )}

            <View style={styles.inputRow}>
              <Pressable
                hitSlop={{ top: 8, bottom: 8, left: 16, right: 6 }}
                onPress={() => {
                  void imagePicker.pickImages();
                }}
                disabled={!!editingMessage}
                accessibilityRole="button"
                accessibilityLabel="Add photo"
                style={({ pressed }) => [
                  styles.imageButton,
                  {
                    opacity:
                      !imagePicker.canAddMore || editingMessage ? 0.4 : pressed ? 0.6 : 1,
                  },
                ]}
              >
                <Feather name="image" size={22} color={theme.mutedForeground} />
              </Pressable>
              <TextInput
                ref={inputRef}
                value={messageText}
                onChangeText={setMessageText}
                placeholder={editingMessage ? 'Polish your message…' : 'Say something sweet…'}
                placeholderTextColor={theme.mutedForeground}
                multiline
                blurOnSubmit={false}
                style={[
                  styles.textInput,
                  {
                    color: theme.foreground,
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                  },
                ]}
              />
              <Pressable
                onPress={handleSend}
                disabled={!canSend}
                style={({ pressed }) => [
                  styles.sendButton,
                  { backgroundColor: theme.primary, opacity: !canSend ? 0.4 : pressed ? 0.75 : 1 },
                ]}
              >
                <Feather name={editingMessage ? 'check' : 'send'} size={18} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>

      <MessageActionSheet
        visible={messageActions.actionMessage != null}
        message={messageActions.actionMessage}
        currentUserId={currentUser?.id ?? null}
        options={messageActions.actionOptions}
        onClose={messageActions.closeActions}
        onSelectAction={messageActions.handleSelectAction}
        onSelectReaction={(emoji) => {
          if (messageActions.actionMessage) {
            void messageActions.toggleReaction(messageActions.actionMessage, emoji);
          }
        }}
        onOpenReactionPicker={() => {
          if (messageActions.actionMessage) {
            messageActions.openReactionPicker(messageActions.actionMessage);
          }
        }}
      />

      <QuickReactionSheet
        visible={messageActions.quickReactionMessage != null}
        message={messageActions.quickReactionMessage}
        currentUserId={currentUser?.id ?? null}
        onClose={messageActions.closeQuickReactions}
        onSelectReaction={messageActions.handleSelectQuickReaction}
        onOpenReactionPicker={messageActions.openFullPickerFromQuickReactions}
        onOpenGifPicker={messageActions.openGifPickerFromQuickReactions}
      />

      <EmojiPicker
        visible={messageActions.emojiPickerMessage != null}
        variant="compact"
        onSelect={(emoji) => messageActions.handleSelectReaction(emoji)}
        onSelectGif={messageActions.handleSelectGif}
        initialTab={messageActions.reactionPickerTab}
        onClose={messageActions.closeReactionPicker}
      />

      <MediaReactionSheet
        visible={previewedMediaReaction != null}
        group={previewedMediaReaction?.group ?? null}
        currentUserId={currentUser?.id ?? null}
        onClose={messageActions.closeMediaReactionPreview}
        onToggle={() => {
          if (previewedMediaReaction) {
            void messageActions.toggleMediaReaction(previewedMediaReaction.message, previewedMediaReaction.group.reaction);
          }
        }}
      />

      <UserProfileModal
        visible={profileUser != null}
        user={profileUser}
        onClose={() => setProfileUserId(null)}
      />
    </View>
  );
}

const INPUT_BUTTON_SIZE = COMPOSER.buttonSize;
const IMAGE_BUTTON_WIDTH = COMPOSER.imageButtonWidth;
const INPUT_ROW_GAP = COMPOSER.rowGap;

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 10,
  },
  deletedPostTitle: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  deletedPostBody: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  priorityBanner: {
    marginTop: 0,
    marginHorizontal: -12,
    marginBottom: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  priorityBannerEmoji: {
    fontSize: 13,
  },
  priorityBannerText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  backButton: {
    padding: 4,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  expiryBadge: {
    fontSize: 11,
    color: '#92400E',
    fontWeight: '500',
    marginTop: 2,
  },
  listContainer: {
    flex: 1,
  },
  joinBar: {
    padding: 16,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  inputBar: {
    borderTopWidth: 1,
    paddingTop: 8,
    // Same inset as the message list and the private-note composer.
    paddingHorizontal: COMPOSER.barInset,
    paddingBottom: 8,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  replyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  replyPreview: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 1,
  },
  replyHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  replyHintText: {
    flex: 1,
    fontSize: 12,
  },
  replyDepthWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  replyDepthWarningText: {
    flex: 1,
    fontSize: 12,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: INPUT_ROW_GAP,
  },
  textInput: {
    flex: 1,
    minHeight: COMPOSER.inputMinHeight,
    maxHeight: 120,
    borderWidth: 1,
    borderRadius: COMPOSER.inputRadius,
    paddingHorizontal: COMPOSER.inputPaddingHorizontal,
    paddingVertical: COMPOSER.inputPaddingVertical,
    fontSize: COMPOSER.inputFontSize,
    lineHeight: COMPOSER.inputLineHeight,
    textAlignVertical: 'top',
  },
  // Sized to its icon so the icon sits on the bar's edge inset, like the send circle on the
  // other side (a 40pt box left the glyph ~10pt further in than the circle); hitSlop keeps the
  // tap area large.
  imageButton: {
    width: IMAGE_BUTTON_WIDTH,
    height: INPUT_BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sendButton: {
    width: INPUT_BUTTON_SIZE,
    height: INPUT_BUTTON_SIZE,
    borderRadius: INPUT_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
