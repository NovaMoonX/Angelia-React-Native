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
import { QuickReactionPopover } from '@/components/conversation/QuickReactionPopover';
import { MediaReactionSheet } from '@/components/gif/MediaReactionSheet';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { findMediaReactionGroup } from '@/lib/reaction/mediaReaction';
import { mediaReactionPendingKey } from '@/hooks/useMediaReactionToggle';
import { hasUserReactedToPost } from '@/lib/post/post.utils';
import { EmojiPicker } from '@/components/EmojiPicker';

import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { selectPostById, selectPostAuthor, selectPostChannel } from '@/store/slices/postsSlice';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { UserProfileModal } from '@/components/UserProfileModal';
import { VersionLine } from '@/components/VersionLine';
import { selectMessages, setMessages } from '@/store/slices/conversationSlice';
import { joinConversation } from '@/store/actions/postActions';
import { markUserInboxReadForPost, subscribeToMessages } from '@/services/firebase/firestore';
import { dismissNotificationsByData } from '@/services/notifications';
import { normalizeMessageList } from '@/lib/conversation/threadLineage';
import { buildConversationRows, type LinearConversationRow } from '@/lib/conversation/linearConversation';
import { buildMessagePreview } from '@/lib/message/messagePreview.utils';

import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useActionModal } from '@/hooks/useActionModal';
import { usePostComments } from '@/hooks/usePostComments';
import { useMessageActions } from '@/hooks/useMessageActions';
import { useKeyboardImageInput } from '@/hooks/useKeyboardImageInput';
import { useMessageImagePicker } from '@/hooks/useMessageImagePicker';
import { useMessageDraft, useClearDraftsWhenPostIsGone } from '@/hooks/useMessageDraft';
import { conversationDraftScope } from '@/lib/drafts';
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

export default function ConversationScreen() {
  // `messageId`: a reply's push or inbox row opens the conversation scrolled to that message.
  const { postId, from, messageId } = useLocalSearchParams<{ postId: string; from?: string; messageId?: string }>();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const navigation = useNavigation();
  const { theme } = useTheme();
  const { addToast } = useToast();
  const showError = useShowError();
  const { confirm } = useActionModal();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlashListRef<LinearConversationRow>>(null);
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
  const { inputProps: keyboardImageProps } = useKeyboardImageInput(inputRef, imagePicker, !editingMessage);
  const [showMessageActionsHint, setShowMessageActionsHint] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  // `token` changes on every highlight, so tapping the same quote again restarts the tint.
  const [highlight, setHighlight] = useState<{ id: string; token: number } | null>(null);
  // FlashList has drawn its first rows (it can't scroll to an index before that).
  const [listReady, setListReady] = useState(false);
  // The first snapshot has arrived, so a message missing from the list is gone, not still loading.
  const [messagesLoaded, setMessagesLoaded] = useState(isDemo);
  const profileUser = profileUserId ? usersMap[profileUserId] ?? null : null;
  const isRoutingToPostRef = useRef(false);
  // Bumped by each scroll request, on postId change and on unmount: an older request stops there.
  const scrollRequestRef = useRef(0);
  const normalizedMessages = useMemo(() => normalizeMessageList(messages), [messages]);

  // Unsent text, photos and the reply target stay on this device until sent, emptied or discarded.
  const { beginSend, clearDraft } = useMessageDraft({
    userId: isDemo ? null : currentUser?.id,
    scope: postId ? conversationDraftScope(postId) : null,
    text: messageText,
    setText: setMessageText,
    images: pendingImages,
    restoreImages: restorePendingImages,
    replyTo: replyingTo,
    setReplyTo: setReplyingTo,
    messages: normalizedMessages,
    messagesLoaded,
    paused: !!editingMessage,
  });
  // Confirmed with the server that the post is gone: its drafts go too.
  useClearDraftsWhenPostIsGone(postId);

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

  // A different conversation on the same screen: its first snapshot hasn't arrived, and nothing
  // from the previous one (highlight, scroll in flight) carries over.
  useEffect(() => {
    setMessagesLoaded(isDemo);
    setHighlight(null);
    scrollRequestRef.current += 1;
  }, [postId, isDemo]);

  useEffect(() => {
    if (!postId || isDemo) return;
    const unsub = subscribeToMessages(postId, (msgs) => {
      dispatch(setMessages({ postId, messages: msgs }));
      setMessagesLoaded(true);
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

  // One linear list in time order; a reply carries a quote of the message it answers.
  const rows = useMemo(() => buildConversationRows(normalizedMessages), [normalizedMessages]);
  const rowIndexById = useMemo(() => new Map(rows.map((row, index) => [row.message.id, index])), [rows]);
  // Read at tap time, so the row renderer doesn't change (and every row re-render) on each snapshot.
  const rowIndexByIdRef = useRef(rowIndexById);
  rowIndexByIdRef.current = rowIndexById;

  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTokenRef = useRef(0);
  useEffect(() => {
    return () => {
      scrollRequestRef.current += 1;
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  // The list unmounts when there are no rows, and its first draw happens again once it returns.
  useEffect(() => {
    if (rows.length === 0) setListReady(false);
  }, [rows.length]);
  const handleListLoad = useCallback(() => setListReady(true), []);

  // Every message of the post is in the list (the subscription has no page limit), so a quote's
  // original is either a row or gone. If it isn't a row, or the list can't scroll to it, say so:
  // a tap never does nothing.
  const scrollToMessage = useCallback(async (targetId: string) => {
    const index = rowIndexByIdRef.current.get(targetId);
    if (index == null) {
      addToast({ type: 'warning', title: "Couldn't find that message" });
      return;
    }
    Keyboard.dismiss();
    const requestId = ++scrollRequestRef.current;
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    setHighlight(null);

    const scrollTo = (viewPosition?: number) =>
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition });
    let scrolled = true;
    try {
      await scrollTo(0.35);
    } catch {
      // The row wasn't measured yet: try once more, without the position math that needs it.
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        await scrollTo();
      } catch {
        scrolled = false;
      }
    }

    // The scroll has settled (the promise resolves after the animation). A newer request, a
    // different conversation or leaving the screen supersedes this one.
    if (requestId !== scrollRequestRef.current) return;
    if (!scrolled) {
      addToast({ type: 'warning', title: "Couldn't find that message" });
      return;
    }
    highlightTokenRef.current += 1;
    setHighlight({ id: targetId, token: highlightTokenRef.current });
    highlightTimeoutRef.current = setTimeout(() => setHighlight(null), HIGHLIGHT_DURATION_MS);
  }, [addToast]);

  // A push or inbox row for a reply opens the conversation at that reply. Until it's found (or the
  // first snapshot says it's gone) the list doesn't jump to the bottom.
  const pendingTargetIdRef = useRef<string | null>(messageId ?? null);
  const [pendingTargetCount, setPendingTargetCount] = useState(0);
  useEffect(() => {
    pendingTargetIdRef.current = messageId ?? null;
    setPendingTargetCount((count) => count + 1);
  }, [messageId, postId]);

  // Auto-scroll to bottom on new messages (declared first: it must see a target the effect below
  // is about to handle in the same pass, and leave the scrolling to it).
  useEffect(() => {
    if (rows.length > 0 && !pendingTargetIdRef.current) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [rows.length]);

  useEffect(() => {
    const targetId = pendingTargetIdRef.current;
    if (!targetId) return;
    if (rowIndexById.has(targetId)) {
      // On first open, wait for the list's first draw: before it nothing is measured to scroll to.
      if (!listReady) return;
      pendingTargetIdRef.current = null;
      scrollTimeoutRef.current = setTimeout(() => void scrollToMessage(targetId), 150);
      return;
    }
    if (!messagesLoaded) return;
    if (rowIndexById.size === 0) {
      pendingTargetIdRef.current = null;
      return;
    }
    if (!listReady) return;
    pendingTargetIdRef.current = null;
    scrollTimeoutRef.current = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
  }, [rowIndexById, messagesLoaded, pendingTargetCount, scrollToMessage, listReady]);

  // A GIF you add to the last message grows its row below the fold (behind the composer): bring it into view.
  const lastMessageOwnGifCount = useMemo(() => {
    const lastMessage = rows[rows.length - 1]?.message;
    const own = currentUser?.id ? lastMessage?.mediaReactions?.[currentUser.id] : undefined;
    return own ? Object.keys(own).length : 0;
  }, [rows, currentUser?.id]);
  const previousOwnGifCountRef = useRef<{ messageId: string | null; count: number }>({ messageId: null, count: 0 });
  useEffect(() => {
    const lastMessageId = rows[rows.length - 1]?.message.id ?? null;
    const previous = previousOwnGifCountRef.current;
    previousOwnGifCountRef.current = { messageId: lastMessageId, count: lastMessageOwnGifCount };
    if (lastMessageId != null && previous.messageId === lastMessageId && lastMessageOwnGifCount > previous.count) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [lastMessageOwnGifCount, rows]);

  const handleSend = useCallback(async () => {
    const editingTarget = editingMessage;
    const imagesToSend = editingTarget ? [] : pendingImages;
    if ((!messageText.trim() && imagesToSend.length === 0) || !postId) return;
    const text = messageText.trim();
    // A new message's draft goes now (a failed send puts the text back); an edit never was a draft.
    if (!editingTarget) beginSend();
    setMessageText('');
    clearPendingImages();
    setReplyingTo(null);
    setEditingMessage(null);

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
      showError({
        action: editingTarget ? 'update your message' : 'send your message',
        error: err,
        context: { postId, messageId: editingTarget?.id ?? null, replyToId: replyingTo?.id ?? null },
      });
    }
  }, [messageText, postId, editingMessage, dispatch, addToast, showError, replyingTo, pendingImages, clearPendingImages, restorePendingImages, beginSend]);

  const handleJoinConversation = useCallback(async () => {
    if (!postId || !currentUser) return;

    try {
      await dispatch(
        joinConversation({ postId, userId: currentUser.id }),
      ).unwrap();
    } catch (err) {
      showError({ action: 'join the conversation', error: err, context: { postId } });
    }
  }, [postId, currentUser, dispatch, showError]);

  const dismissMessageActionsHint = useCallback(() => {
    setShowMessageActionsHint(false);
    void AsyncStorage.setItem(CONVERSATION_REPLY_HINT_SEEN_KEY, 'true');
  }, []);

  const handleReply = useCallback((message: Message) => {
    void Haptics.selectionAsync().catch(() => {});
    setReplyingTo(message);
    setEditingMessage(null);
  }, []);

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
      // The draft is given up for the edit, so it isn't back when the edit ends.
      void clearDraft();
    }

    setReplyingTo(null);
    setEditingMessage(message);
    setMessageText(message.text);
    clearPendingImages();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    void Haptics.selectionAsync().catch(() => {});
  }, [confirm, currentUser, editingMessage, messageText, pendingImages, clearPendingImages, clearDraft]);

  const messageActions = useMessageActions({
    context: { kind: 'conversation', postId: postId ?? '' },
    currentUserId: currentUser?.id,
    onReply: (message) => {
      dismissMessageActionsHint();
      handleReply(message);
    },
    onEdit: (message) => {
      dismissMessageActionsHint();
      void handleStartEdit(message);
    },
  });

  const fixtureGifsAllowed = useAreFixtureGifsAllowed();
  // The GIF reaction whose preview is open, read from the live message so it stays current.
  const previewedMediaReaction = useMemo(() => {
    if (!messageActions.mediaPreview) {
      return null;
    }
    const message = rows.find((row) => row.message.id === messageActions.mediaPreview?.messageId)?.message;
    const group = message
      ? findMediaReactionGroup(message.mediaReactions, currentUser?.id ?? null, messageActions.mediaPreview.key, fixtureGifsAllowed)
      : null;
    return message && group ? { message, group } : null;
  }, [messageActions.mediaPreview, rows, currentUser?.id, fixtureGifsAllowed]);

  // Row handlers read the latest actions at call time; keeping them out of renderMessage's
  // dependencies stops every row re-rendering whenever the screen does.
  const messageActionsRef = useRef(messageActions);
  messageActionsRef.current = messageActions;

  const showDeletedOriginal = useCallback(() => {
    Keyboard.dismiss();
    addToast({ type: 'info', title: 'The original message was deleted' });
  }, [addToast]);

  const renderMessage = useCallback(
    ({ item }: { item: LinearConversationRow }) => {
      const quote = item.quote;
      return (
        <ConversationMessage
          message={item.message}
          isContinuation={item.isContinuation}
          quote={quote}
          onPressQuote={
            quote?.kind === 'message'
              ? () => void scrollToMessage(quote.messageId)
              : quote?.kind === 'deleted'
                ? showDeletedOriginal
                : undefined
          }
          highlightToken={highlight?.id === item.message.id ? highlight.token : 0}
          currentUserId={currentUser?.id ?? null}
          onSinglePress={() => {
            Keyboard.dismiss();
          }}
          onOpenActions={() => messageActionsRef.current.openActions(item.message)}
          onAvatarPress={() => setProfileUserId(item.message.authorId)}
          onToggleReaction={(emoji) => {
            void messageActionsRef.current.toggleReaction(item.message, emoji, 'joined');
          }}
          onAddReaction={(anchor) => messageActionsRef.current.openQuickReactions(item.message, anchor)}
          onOpenMediaReaction={(key) => messageActionsRef.current.openMediaReactionPreview(item.message, key)}
          onRemoveImage={(image) => {
            void messageActionsRef.current.removeImage(item.message, image, { confirmed: true });
          }}
          onDeleteMessage={() => {
            void messageActionsRef.current.handleDelete(item.message, undefined, { confirmed: true });
          }}
        />
      );
    },
    [currentUser?.id, highlight, scrollToMessage, showDeletedOriginal],
  );

  const keyExtractor = useCallback((item: LinearConversationRow) => item.message.id, []);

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
        <VersionLine />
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
          {rows.length === 0 ? (
            <ConversationEmptyState isHost={isHost} />
          ) : (
            <FlashList
              ref={listRef}
              data={rows}
              renderItem={renderMessage}
              keyExtractor={keyExtractor}
              onLoad={handleListLoad}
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
            {showMessageActionsHint && rows.length > 0 && !replyingTo && !editingMessage && pendingImages.length === 0 && (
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
                {...keyboardImageProps}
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
            void messageActions.toggleReaction(messageActions.actionMessage, emoji, 'quick');
          }
        }}
        onOpenReactionPicker={() => {
          if (messageActions.actionMessage) {
            messageActions.openReactionPicker(messageActions.actionMessage);
          }
        }}
        onOpenGifPicker={() => {
          if (messageActions.actionMessage) {
            messageActions.openGifPicker(messageActions.actionMessage);
          }
        }}
      />

      <QuickReactionPopover
        visible={messageActions.quickReactionMessage != null}
        message={messageActions.quickReactionMessage}
        anchor={messageActions.quickReactionAnchor}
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
        ownReactions={currentUser?.id ? previewedMediaReaction?.message.mediaReactions?.[currentUser.id] : undefined}
        onClose={messageActions.closeMediaReactionPreview}
        pending={previewedMediaReaction != null
          && messageActions.isMediaReactionPending(mediaReactionPendingKey(previewedMediaReaction.message.id, previewedMediaReaction.group.key))}
        onToggle={() => {
          if (previewedMediaReaction) {
            void messageActions.toggleMediaReaction(previewedMediaReaction.message, previewedMediaReaction.group.reaction, 'joined');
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

/** How long a message stays highlighted after a quote or a push leads to it. */
const HIGHLIGHT_DURATION_MS = 2200;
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
