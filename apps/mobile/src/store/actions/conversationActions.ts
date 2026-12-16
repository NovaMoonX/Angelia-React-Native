import { createAsyncThunk } from '@reduxjs/toolkit';
import type { RootState } from '@/store';
import type {
  CommentReplyNotification,
  ConversationMessageNotification,
  Message,
  MessageImage,
  PendingMessageImage,
} from '@/models/types';
import {
  addMessage as firestoreAddMessage,
  updateMessageText as firestoreUpdateMessageText,
  toggleMessageReaction as firestoreToggleMessageReaction,
  toggleMessageMediaReaction as firestoreToggleMessageMediaReaction,
  deleteMessage as firestoreDeleteMessage,
  removeMessageImage as firestoreRemoveMessageImage,
  createAppNotification,
} from '@/services/firebase/firestore';
import {
  addMessageOptimistic,
  updateMessageTextOptimistic,
  updateMessageImagesOptimistic,
  updateMessageReactionsOptimistic,
  updateMessageMediaReactionOptimistic,
  removeMessageOptimistic,
  setMessages,
} from '@/store/slices/conversationSlice';
import { toggleMessageReactionMap } from '@/lib/message/messageReaction.utils';
import {
  MEDIA_REACTION_LIMIT_MESSAGE,
  buildMediaReactionKey,
  toggleOwnMediaReactions,
  type MediaReactionChoice,
} from '@/lib/reaction/mediaReaction';
import { generateId } from '@/utils/generateId';
import { buildMessagePreview } from '@/lib/message/messagePreview.utils';
import {
  LAST_CONTENT,
  toOptimisticMessageImages,
  uploadPendingMessageImages,
  validateMessageContent,
} from '@/lib/message/messageImageUpload';
import { deleteMessageImages } from '@/services/firebase/storage';
import { isGifMimeType } from '@/lib/media/gif';
import { deleteKeyboardImageFiles } from '@/lib/message/keyboardImageFiles';
import { resolveMessageLineage } from '@/lib/conversation/threadLineage';
import { isDemoActive } from './globalActions';
import { track } from '@/lib/analytics/analytics';
import { userFacing } from '@/lib/errors/friendlyError';
import { rejectWithError } from '@/lib/errors/rejectWithError';
import { REACTION_IN_PROGRESS_MESSAGE } from '@/lib/reaction/reactionInProgress';

const pendingMessageReactionKeys = new Set<string>();

/**
 * Send a chat message to a post's conversation. `text` may be empty when `images` (up to
 * MAX_MESSAGE_IMAGES photos or GIFs) are attached. The optimistic message shows the local files
 * straight away; the files upload to `posts/{postId}/messages/{userId}/` before the message is written.
 */
export const sendMessage = createAsyncThunk(
  'conversation/sendMessage',
  async (
    {
      postId,
      text,
      parentId = null,
      images,
    }: { postId: string; text: string; parentId?: string | null; images?: PendingMessageImage[] },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) return rejectWithValue('User not authenticated');
    const pendingImages = images ?? [];
    const contentError = validateMessageContent(text, pendingImages);
    if (contentError) return rejectWithValue(contentError);
    const post = state.posts.items.find((item) => {
      return item.id === postId;
    });
    const isHost = post?.authorId === user.id;
    const existingMessages = state.conversation.messagesByPost[postId] ?? [];
    const parentMessage = parentId
      ? existingMessages.find((existingMessage) => {
          return existingMessage.id === parentId;
        })
      : null;
    const replyTargetUserId =
      parentMessage && parentMessage.authorId !== user.id ? parentMessage.authorId : null;
    const shouldNotifyPostAuthor =
      !!post &&
      post.authorId !== user.id &&
      (replyTargetUserId === null || post.authorId !== replyTargetUserId);
    const hasExistingNonSystemMessage = existingMessages.some((existingMessage) => {
      return existingMessage.authorId === user.id && !existingMessage.isSystem;
    });
    const shouldSendJoinMessage = !isHost && !hasExistingNonSystemMessage;
    let latestReactionEmoji: string | null = null;
    const reactions = post?.reactions ?? [];
    for (let reactionIndex = reactions.length - 1; reactionIndex >= 0; reactionIndex--) {
      if (reactions[reactionIndex].userId === user.id) {
        latestReactionEmoji = reactions[reactionIndex].emoji;
        break;
      }
    }
    const joinEmoji = latestReactionEmoji ?? '✨';
    const now = Date.now();

    const messageId = generateId('nano');
    const lineage = resolveMessageLineage(parentId, new Map(existingMessages.map((item) => [item.id, item])));
    const message: Message = {
      id: messageId,
      authorId: user.id,
      text: text.trim(),
      timestamp: now,
      parentId,
      rootId: lineage.rootId,
      grandparentId: lineage.grandparentId,
      reactions: {},
      // Only set when there are images: Firestore rejects undefined fields.
      ...(pendingImages.length > 0 ? { images: toOptimisticMessageImages(pendingImages, isDemoActive(getState)) } : {}),
    };
    const joinMessage: Message | null = shouldSendJoinMessage
      ? {
          id: generateId('nano'),
          authorId: user.id,
          text: `joined the conversation with ${joinEmoji}`,
          timestamp: now - 1,
          parentId: null,
          reactions: {},
          isSystem: true,
        }
      : null;

    if (joinMessage) {
      dispatch(addMessageOptimistic({ postId, message: joinMessage }));
    }

    dispatch(addMessageOptimistic({ postId, message }));

    if (isDemoActive(getState)) {
      return message;
    }

    let uploadedImages: MessageImage[] = [];
    let joinMessageWritten = false;
    try {
      if (pendingImages.length > 0) {
        uploadedImages = await uploadPendingMessageImages(pendingImages, `posts/${postId}/messages/${user.id}`);
      }
      const sentMessage: Message = uploadedImages.length > 0 ? { ...message, images: uploadedImages } : message;

      if (joinMessage) {
        await firestoreAddMessage(postId, joinMessage);
        joinMessageWritten = true;
      }
      await firestoreAddMessage(postId, sentMessage);

      if (uploadedImages.length > 0) {
        dispatch(updateMessageImagesOptimistic({ postId, messageId, images: uploadedImages }));
        // Sent: the uploaded copy is what the message shows now, so the cached copy can go.
        deleteKeyboardImageFiles(pendingImages.map((image) => image.uri));
      }

      const messagePreview = buildMessagePreview(sentMessage, 'New message');

      if (replyTargetUserId && parentMessage) {
        const replyNotification: CommentReplyNotification = {
          id: generateId('nano'),
          type: 'comment_reply',
          actorId: user.id,
          target: { type: 'user', userId: replyTargetUserId },
          createdAt: Date.now(),
          postId,
          parentMessageId: parentMessage.id,
          messageId,
          senderFirstName: user.firstName,
          senderLastName: user.lastName,
          messagePreview,
        };
        createAppNotification(replyNotification).catch(() => {});
      }

      if (shouldNotifyPostAuthor && post) {
        const messageNotification: ConversationMessageNotification = {
          id: generateId('nano'),
          type: 'conversation_message',
          actorId: user.id,
          target: { type: 'user', userId: post.authorId },
          createdAt: Date.now(),
          postId,
          senderFirstName: user.firstName,
          senderLastName: user.lastName,
          messagePreview,
        };
        createAppNotification(messageNotification).catch(() => {});
      }

      track('reply_sent', {
        surface: 'conversation',
        is_reply: parentId !== null,
        starts_conversation: shouldSendJoinMessage,
        image_count: pendingImages.length,
        has_gif: pendingImages.some((image) => isGifMimeType(image.mimeType)),
      });
      return sentMessage;
    } catch (err) {
      dispatch(removeMessageOptimistic({ postId, messageId }));
      if (joinMessage && !joinMessageWritten) {
        dispatch(removeMessageOptimistic({ postId, messageId: joinMessage.id }));
      }
      void deleteMessageImages(uploadedImages);
      return rejectWithError(err, 'Failed to send message', rejectWithValue);
    }
  },
);

/**
 * Post a system-style "joined" message when a user enters the conversation.
 */
export const sendJoinMessage = createAsyncThunk(
  'conversation/sendJoinMessage',
  async (
    { postId, emoji }: { postId: string; emoji: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) return rejectWithValue('User not authenticated');

    const message: Message = {
      id: generateId('nano'),
      authorId: user.id,
      text: `joined the conversation with ${emoji}`,
      timestamp: Date.now(),
      parentId: null,
      reactions: {},
      isSystem: true,
    };

    dispatch(addMessageOptimistic({ postId, message }));

    if (isDemoActive(getState)) {
      return message;
    }

    try {
      await firestoreAddMessage(postId, message);
      return message;
    } catch (err) {
      return rejectWithError(err, 'Failed to send join message', rejectWithValue);
    }
  },
);

/**
 * Edit an existing chat message in a post conversation.
 */
export const editMessage = createAsyncThunk(
  'conversation/editMessage',
  async (
    {
      postId,
      messageId,
      text,
    }: { postId: string; messageId: string; text: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const trimmedText = text.trim();
    if (!trimmedText) {
      return rejectWithValue(userFacing('Add a few words before sending.'));
    }

    const existingMessages = state.conversation.messagesByPost[postId] ?? [];
    const targetMessage = existingMessages.find((existingMessage) => {
      return existingMessage.id === messageId;
    });

    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== user.id) {
      return rejectWithValue(userFacing('You can only edit your own messages.'));
    }
    if (targetMessage.isSystem) {
      return rejectWithValue(userFacing("Messages from Angelia can't be edited."));
    }

    const previousText = targetMessage.text;

    dispatch(updateMessageTextOptimistic({ postId, messageId, text: trimmedText }));

    if (isDemoActive(getState)) {
      return { postId, messageId, text: trimmedText };
    }

    try {
      await firestoreUpdateMessageText(postId, messageId, trimmedText);
      return { postId, messageId, text: trimmedText };
    } catch (err) {
      dispatch(updateMessageTextOptimistic({ postId, messageId, text: previousText }));
      return rejectWithError(err, 'Failed to edit message', rejectWithValue);
    }
  },
);

export const toggleConversationMessageReaction = createAsyncThunk(
  'conversation/toggleMessageReaction',
  async (
    {
      postId,
      messageId,
      emoji,
    }: { postId: string; messageId: string; emoji: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = state.conversation.messagesByPost[postId] ?? [];
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage || targetMessage.isSystem) {
      return rejectWithValue('Message not found');
    }

    const reactionKey = `${postId}:${messageId}:${emoji}`;
    if (pendingMessageReactionKeys.has(reactionKey)) {
      return rejectWithValue(REACTION_IN_PROGRESS_MESSAGE);
    }

    const previousReactions = targetMessage.reactions ?? {};
    const nextReactions = toggleMessageReactionMap(previousReactions, user.id, emoji);

    pendingMessageReactionKeys.add(reactionKey);
    dispatch(updateMessageReactionsOptimistic({ postId, messageId, reactions: nextReactions }));

    if (isDemoActive(getState)) {
      pendingMessageReactionKeys.delete(reactionKey);
      return { postId, messageId, emoji };
    }

    try {
      await firestoreToggleMessageReaction(postId, messageId, user.id, emoji);
      return { postId, messageId, emoji };
    } catch (err) {
      dispatch(updateMessageReactionsOptimistic({ postId, messageId, reactions: previousReactions }));
      return rejectWithError(err, 'Failed to update reaction', rejectWithValue);
    } finally {
      pendingMessageReactionKeys.delete(reactionKey);
    }
  },
);

const pendingMessageMediaReactionKeys = new Set<string>();

/**
 * Reacts to a conversation message with a GIF, or takes the person's reaction with that GIF back.
 * Writes only their own key of `mediaReactions`. No notification (message emoji reactions don't send one either).
 */
export const toggleConversationMessageMediaReaction = createAsyncThunk(
  'conversation/toggleMessageMediaReaction',
  async (
    { postId, messageId, gif }: { postId: string; messageId: string; gif: MediaReactionChoice },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const targetMessage = (state.conversation.messagesByPost[postId] ?? []).find((message) => {
      return message.id === messageId;
    });
    if (!targetMessage || targetMessage.isSystem) {
      return rejectWithValue('Message not found');
    }

    const pendingKey = `${postId}:${messageId}:${buildMediaReactionKey(gif.source, gif.providerId)}`;
    if (pendingMessageMediaReactionKeys.has(pendingKey)) {
      return rejectWithValue(REACTION_IN_PROGRESS_MESSAGE);
    }

    const mediaKey = buildMediaReactionKey(gif.source, gif.providerId);
    // Only this one key is put back if the write fails, so a quick toggle on another GIF isn't undone.
    const previousEntry = targetMessage.mediaReactions?.[user.id]?.[mediaKey] ?? null;
    const toggled = toggleOwnMediaReactions(targetMessage.mediaReactions?.[user.id], gif, Date.now());
    if (!toggled.ok) {
      return rejectWithValue(MEDIA_REACTION_LIMIT_MESSAGE);
    }
    const rollBack = () => {
      dispatch(updateMessageMediaReactionOptimistic({ postId, messageId, userId: user.id, key: mediaKey, entry: previousEntry }));
    };

    pendingMessageMediaReactionKeys.add(pendingKey);
    dispatch(updateMessageMediaReactionOptimistic({ postId, messageId, userId: user.id, key: mediaKey, entry: toggled.entry }));

    if (isDemoActive(getState)) {
      pendingMessageMediaReactionKeys.delete(pendingKey);
      return { postId, messageId };
    }

    try {
      const result = await firestoreToggleMessageMediaReaction(postId, messageId, user.id, gif);
      if (!result.ok) {
        rollBack();
        return rejectWithValue(MEDIA_REACTION_LIMIT_MESSAGE);
      }
      return { postId, messageId };
    } catch (err) {
      rollBack();
      return rejectWithError(err, 'Failed to update reaction', rejectWithValue);
    } finally {
      pendingMessageMediaReactionKeys.delete(pendingKey);
    }
  },
);

export const deleteConversationMessage = createAsyncThunk(
  'conversation/deleteMessage',
  async (
    { postId, messageId }: { postId: string; messageId: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = state.conversation.messagesByPost[postId] ?? [];
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== user.id) {
      return rejectWithValue(userFacing('You can only delete your own messages.'));
    }
    if (targetMessage.isSystem) {
      return rejectWithValue(userFacing("Messages from Angelia can't be deleted."));
    }

    dispatch(removeMessageOptimistic({ postId, messageId }));

    if (isDemoActive(getState)) {
      return { postId, messageId };
    }

    try {
      await firestoreDeleteMessage(postId, messageId);
      // Best effort: the files also go with the post when it is deleted or expires.
      void deleteMessageImages(targetMessage.images ?? []);
      return { postId, messageId };
    } catch (err) {
      dispatch(setMessages({ postId, messages: existingMessages }));
      return rejectWithError(err, 'Failed to delete message', rejectWithValue);
    }
  },
);

/**
 * Unsend one photo/GIF from your own message without deleting the message. Rejects with
 * `LAST_CONTENT` (nothing changed) when the message has no text and this is its only image;
 * the caller should offer to delete the message instead.
 */
export const removeConversationMessageImage = createAsyncThunk(
  'conversation/removeMessageImage',
  async (
    { postId, messageId, storagePath }: { postId: string; messageId: string; storagePath: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;
    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = state.conversation.messagesByPost[postId] ?? [];
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== user.id) {
      return rejectWithValue(userFacing('You can only unsend your own photos.'));
    }
    if (targetMessage.isSystem) {
      return rejectWithValue(userFacing("Messages from Angelia can't be changed."));
    }

    const previousImages = targetMessage.images ?? [];
    const removedImage = previousImages.find((image) => image.storagePath === storagePath);
    if (!removedImage || storagePath === '') {
      return rejectWithValue('Photo not found');
    }
    if (previousImages.length === 1 && targetMessage.text.trim() === '') {
      return rejectWithValue(LAST_CONTENT);
    }

    const nextImages = previousImages.filter((image) => image.storagePath !== storagePath);
    dispatch(updateMessageImagesOptimistic({ postId, messageId, images: nextImages }));

    if (isDemoActive(getState)) {
      return { postId, messageId, storagePath };
    }

    try {
      await firestoreRemoveMessageImage(postId, messageId, storagePath);
      // Best effort: the file also goes with the post when it is deleted or expires.
      void deleteMessageImages([removedImage]);
      return { postId, messageId, storagePath };
    } catch (err) {
      dispatch(updateMessageImagesOptimistic({ postId, messageId, images: previousImages }));
      return rejectWithError(err, 'Failed to unsend photo', rejectWithValue);
    }
  },
);
