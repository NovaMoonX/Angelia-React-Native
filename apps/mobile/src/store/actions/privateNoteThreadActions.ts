import { createAsyncThunk } from '@reduxjs/toolkit';
import type { RootState } from '@/store';
import type { Message, MessageImage, PendingMessageImage, PrivateNoteReplyNotification } from '@/models/types';
import {
  addPrivateNoteThreadMessage,
  updatePrivateNoteThreadMessageText,
  togglePrivateNoteThreadMessageReaction as firestoreTogglePrivateNoteThreadMessageReaction,
  deletePrivateNoteThreadMessage,
  removePrivateNoteThreadMessageImage as firestoreRemovePrivateNoteThreadMessageImage,
  createAppNotification,
} from '@/services/firebase/firestore';
import {
  addPrivateNoteThreadMessageOptimistic,
  removePrivateNoteThreadMessageOptimistic,
  updatePrivateNoteThreadMessageTextOptimistic,
  updatePrivateNoteThreadMessageImagesOptimistic,
  updatePrivateNoteThreadMessageReactionsOptimistic,
  setPrivateNoteThreadMessages,
  selectPrivateNoteById,
  selectPrivateNoteThreadMessages,
} from '@/store/slices/privateNotesSlice';
import { toggleMessageReactionMap } from '@/lib/message/messageReaction.utils';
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
import { isDemoActive } from './globalActions';
import { track } from '@/lib/analytics/analytics';
import { userFacing } from '@/lib/errors/friendlyError';
import { rejectWithError } from '@/lib/errors/rejectWithError';
import { REACTION_IN_PROGRESS_MESSAGE } from '@/lib/reaction/reactionInProgress';

const pendingPrivateNoteReactionKeys = new Set<string>();

/**
 * Send a reply in a private-note thread. `text` may be empty when `images` (up to
 * MAX_MESSAGE_IMAGES photos or GIFs) are attached; the files upload to
 * `posts/{postId}/privateNotes/{noteId}/{userId}/` before the reply is written.
 */
export const sendPrivateNoteReply = createAsyncThunk(
  'privateNotes/sendPrivateNoteReply',
  async (
    { postId, noteId, text, images }: { postId: string; noteId: string; text: string; images?: PendingMessageImage[] },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    const note = selectPrivateNoteById(state, postId, noteId);

    if (!currentUser) {
      return rejectWithValue('User not authenticated');
    }
    const pendingImages = images ?? [];
    const contentError = validateMessageContent(text, pendingImages);
    if (contentError) {
      return rejectWithValue(contentError);
    }
    if (!note) {
      return rejectWithValue('Private note not found');
    }

    const isParticipant =
      currentUser.id === note.hostId || currentUser.id === note.authorId;
    if (!isParticipant) {
      return rejectWithValue(userFacing("You can't reply in this conversation."));
    }

    const message: Message = {
      id: generateId('nano'),
      authorId: currentUser.id,
      text: text.trim(),
      timestamp: Date.now(),
      parentId: null,
      reactions: {},
      // Only set when there are images: Firestore rejects undefined fields.
      ...(pendingImages.length > 0 ? { images: toOptimisticMessageImages(pendingImages, isDemoActive(getState)) } : {}),
    };

    dispatch(addPrivateNoteThreadMessageOptimistic({ postId, noteId, message }));

    if (isDemoActive(getState)) {
      return message;
    }

    let uploadedImages: MessageImage[] = [];
    try {
      if (pendingImages.length > 0) {
        uploadedImages = await uploadPendingMessageImages(
          pendingImages,
          `posts/${postId}/privateNotes/${noteId}/${currentUser.id}`,
        );
      }
      const sentMessage: Message = uploadedImages.length > 0 ? { ...message, images: uploadedImages } : message;

      await addPrivateNoteThreadMessage(postId, noteId, sentMessage);

      if (uploadedImages.length > 0) {
        dispatch(updatePrivateNoteThreadMessageImagesOptimistic({
          postId,
          noteId,
          messageId: message.id,
          images: uploadedImages,
        }));
        // Sent: the uploaded copy is what the message shows now, so the cached copy can go.
        deleteKeyboardImageFiles(pendingImages.map((image) => image.uri));
      }

      const recipientUserId =
        currentUser.id === note.hostId ? note.authorId : note.hostId;

      if (recipientUserId !== currentUser.id) {
        const notification: PrivateNoteReplyNotification = {
          id: generateId('nano'),
          type: 'private_note_reply',
          actorId: currentUser.id,
          target: { type: 'user', userId: recipientUserId },
          createdAt: Date.now(),
          postId,
          noteId,
          senderFirstName: currentUser.firstName,
          senderLastName: currentUser.lastName,
          messagePreview: buildMessagePreview(sentMessage, 'New reply'),
        };
        createAppNotification(notification).catch(() => {});
      }

      track('reply_sent', {
        surface: 'private_note_thread',
        is_reply: true,
        starts_conversation: false,
        image_count: pendingImages.length,
        has_gif: pendingImages.some((image) => isGifMimeType(image.mimeType)),
      });
      return sentMessage;
    } catch (err) {
      dispatch(removePrivateNoteThreadMessageOptimistic({ postId, noteId, messageId: message.id }));
      void deleteMessageImages(uploadedImages);
      return rejectWithError(err, 'Failed to send reply', rejectWithValue);
    }
  },
);

export const editPrivateNoteThreadMessage = createAsyncThunk(
  'privateNotes/editPrivateNoteThreadMessage',
  async (
    {
      postId,
      noteId,
      messageId,
      text,
    }: { postId: string; noteId: string; messageId: string; text: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    if (!currentUser) {
      return rejectWithValue('User not authenticated');
    }

    const trimmedText = text.trim();
    if (!trimmedText) {
      return rejectWithValue(userFacing('Add a few words before sending.'));
    }

    const existingMessages = selectPrivateNoteThreadMessages(state, postId, noteId);
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== currentUser.id) {
      return rejectWithValue(userFacing('You can only edit your own messages.'));
    }

    const previousText = targetMessage.text;
    dispatch(updatePrivateNoteThreadMessageTextOptimistic({ postId, noteId, messageId, text: trimmedText }));

    if (isDemoActive(getState)) {
      return { postId, noteId, messageId, text: trimmedText };
    }

    try {
      await updatePrivateNoteThreadMessageText(postId, noteId, messageId, trimmedText);
      return { postId, noteId, messageId, text: trimmedText };
    } catch (err) {
      dispatch(updatePrivateNoteThreadMessageTextOptimistic({ postId, noteId, messageId, text: previousText }));
      return rejectWithError(err, 'Failed to edit message', rejectWithValue);
    }
  },
);

export const togglePrivateNoteThreadMessageReaction = createAsyncThunk(
  'privateNotes/togglePrivateNoteThreadMessageReaction',
  async (
    {
      postId,
      noteId,
      messageId,
      emoji,
    }: { postId: string; noteId: string; messageId: string; emoji: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    if (!currentUser) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = selectPrivateNoteThreadMessages(state, postId, noteId);
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }

    const reactionKey = `${postId}:${noteId}:${messageId}:${emoji}`;
    if (pendingPrivateNoteReactionKeys.has(reactionKey)) {
      return rejectWithValue(REACTION_IN_PROGRESS_MESSAGE);
    }

    const previousReactions = targetMessage.reactions ?? {};
    const nextReactions = toggleMessageReactionMap(previousReactions, currentUser.id, emoji);

    pendingPrivateNoteReactionKeys.add(reactionKey);
    dispatch(updatePrivateNoteThreadMessageReactionsOptimistic({
      postId,
      noteId,
      messageId,
      reactions: nextReactions,
    }));

    if (isDemoActive(getState)) {
      pendingPrivateNoteReactionKeys.delete(reactionKey);
      return { postId, noteId, messageId, emoji };
    }

    try {
      await firestoreTogglePrivateNoteThreadMessageReaction(postId, noteId, messageId, currentUser.id, emoji);
      return { postId, noteId, messageId, emoji };
    } catch (err) {
      dispatch(updatePrivateNoteThreadMessageReactionsOptimistic({
        postId,
        noteId,
        messageId,
        reactions: previousReactions,
      }));
      return rejectWithError(err, 'Failed to update reaction', rejectWithValue);
    } finally {
      pendingPrivateNoteReactionKeys.delete(reactionKey);
    }
  },
);

export const deletePrivateNoteThreadMessageAction = createAsyncThunk(
  'privateNotes/deletePrivateNoteThreadMessage',
  async (
    { postId, noteId, messageId }: { postId: string; noteId: string; messageId: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    if (!currentUser) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = selectPrivateNoteThreadMessages(state, postId, noteId);
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== currentUser.id) {
      return rejectWithValue(userFacing('You can only delete your own messages.'));
    }

    dispatch(removePrivateNoteThreadMessageOptimistic({ postId, noteId, messageId }));

    if (isDemoActive(getState)) {
      return { postId, noteId, messageId };
    }

    try {
      await deletePrivateNoteThreadMessage(postId, noteId, messageId);
      // Best effort: the files also go with the post when it is deleted or expires.
      void deleteMessageImages(targetMessage.images ?? []);
      return { postId, noteId, messageId };
    } catch (err) {
      dispatch(setPrivateNoteThreadMessages({ postId, noteId, messages: existingMessages }));
      return rejectWithError(err, 'Failed to delete message', rejectWithValue);
    }
  },
);

/**
 * Unsend one photo/GIF from your own reply without deleting it. Rejects with `LAST_CONTENT`
 * (nothing changed) when the reply has no text and this is its only image.
 */
export const removePrivateNoteThreadMessageImage = createAsyncThunk(
  'privateNotes/removePrivateNoteThreadMessageImage',
  async (
    { postId, noteId, messageId, storagePath }: { postId: string; noteId: string; messageId: string; storagePath: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    if (!currentUser) {
      return rejectWithValue('User not authenticated');
    }

    const existingMessages = selectPrivateNoteThreadMessages(state, postId, noteId);
    const targetMessage = existingMessages.find((message) => message.id === messageId);
    if (!targetMessage) {
      return rejectWithValue('Message not found');
    }
    if (targetMessage.authorId !== currentUser.id) {
      return rejectWithValue(userFacing('You can only unsend your own photos.'));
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
    dispatch(updatePrivateNoteThreadMessageImagesOptimistic({ postId, noteId, messageId, images: nextImages }));

    if (isDemoActive(getState)) {
      return { postId, noteId, messageId, storagePath };
    }

    try {
      await firestoreRemovePrivateNoteThreadMessageImage(postId, noteId, messageId, storagePath);
      // Best effort: the file also goes with the post when it is deleted or expires.
      void deleteMessageImages([removedImage]);
      return { postId, noteId, messageId, storagePath };
    } catch (err) {
      dispatch(updatePrivateNoteThreadMessageImagesOptimistic({ postId, noteId, messageId, images: previousImages }));
      return rejectWithError(err, 'Failed to unsend photo', rejectWithValue);
    }
  },
);
