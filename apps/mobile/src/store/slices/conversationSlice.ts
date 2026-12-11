import { createSlice, createSelector, type PayloadAction } from '@reduxjs/toolkit';
import { mergeSnapshotWithUploading } from '@/lib/message/pendingMessages';
import type { MediaReaction, Message, MessageImage } from '@/models/types';
import { setUserMediaReaction } from '@/lib/reaction/mediaReaction';
import type { RootState } from '../index';
import { resetAllState } from '../actions/globalActions';

interface ConversationState {
  /** Messages keyed by postId. */
  messagesByPost: Record<string, Message[]>;
}

const initialState: ConversationState = {
  messagesByPost: {},
};

const conversationSlice = createSlice({
  name: 'conversation',
  initialState,
  reducers: {
    setMessages(
      state,
      action: PayloadAction<{ postId: string; messages: Message[] }>,
    ) {
      const { postId, messages } = action.payload;
      state.messagesByPost[postId] = mergeSnapshotWithUploading(messages, state.messagesByPost[postId]);
    },
    addMessageOptimistic(
      state,
      action: PayloadAction<{ postId: string; message: Message }>,
    ) {
      const { postId, message } = action.payload;
      if (!state.messagesByPost[postId]) {
        state.messagesByPost[postId] = [];
      }
      // Avoid duplicates (in case subscription beats optimistic update)
      if (!state.messagesByPost[postId].some((m) => m.id === message.id)) {
        state.messagesByPost[postId].push(message);
      }
    },
    updateMessageTextOptimistic(
      state,
      action: PayloadAction<{ postId: string; messageId: string; text: string }>,
    ) {
      const { postId, messageId, text } = action.payload;
      const messages = state.messagesByPost[postId];
      if (!messages) return;
      const target = messages.find((message) => {
        return message.id === messageId;
      });
      if (!target) return;
      target.text = text;
    },
    /** Swaps an optimistic message's local image URIs for the uploaded images. */
    updateMessageImagesOptimistic(
      state,
      action: PayloadAction<{ postId: string; messageId: string; images: MessageImage[] }>,
    ) {
      const { postId, messageId, images } = action.payload;
      const target = state.messagesByPost[postId]?.find((message) => message.id === messageId);
      if (!target) return;
      target.images = images;
    },
    updateMessageReactionsOptimistic(
      state,
      action: PayloadAction<{
        postId: string;
        messageId: string;
        reactions: Record<string, string[]>;
      }>,
    ) {
      const { postId, messageId, reactions } = action.payload;
      const messages = state.messagesByPost[postId];
      if (!messages) {
        return;
      }
      const target = messages.find((message) => message.id === messageId);
      if (!target) {
        return;
      }
      target.reactions = reactions;
    },
    /** Sets (an entry) or removes (`null`) one person's GIF reaction on a message; a rollback puts back only that key. */
    updateMessageMediaReactionOptimistic(
      state,
      action: PayloadAction<{
        postId: string;
        messageId: string;
        userId: string;
        key: string;
        entry: MediaReaction | null;
      }>,
    ) {
      const { postId, messageId, userId, key, entry } = action.payload;
      const target = state.messagesByPost[postId]?.find((message) => message.id === messageId);
      if (!target) {
        return;
      }
      target.mediaReactions = setUserMediaReaction(target.mediaReactions, userId, key, entry);
    },
    removeMessageOptimistic(
      state,
      action: PayloadAction<{ postId: string; messageId: string }>,
    ) {
      const { postId, messageId } = action.payload;
      const messages = state.messagesByPost[postId];
      if (!messages) {
        return;
      }
      state.messagesByPost[postId] = messages.filter((message) => message.id !== messageId);
    },
    clearConversation(state, action: PayloadAction<string>) {
      delete state.messagesByPost[action.payload];
    },
    loadDemoMessages(
      state,
      action: PayloadAction<Record<string, Message[]>>,
    ) {
      state.messagesByPost = { ...state.messagesByPost, ...action.payload };
    },
  },
  extraReducers: (builder) => {
    builder.addCase(resetAllState, () => initialState);
  },
});

export const {
  setMessages,
  addMessageOptimistic,
  updateMessageTextOptimistic,
  updateMessageImagesOptimistic,
  updateMessageReactionsOptimistic,
  updateMessageMediaReactionOptimistic,
  removeMessageOptimistic,
  clearConversation,
  loadDemoMessages,
} = conversationSlice.actions;

// Selectors
const EMPTY_MESSAGES: Message[] = [];

export const selectMessages = createSelector(
  [(state: RootState) => state.conversation.messagesByPost, (_state: RootState, postId: string) => postId],
  (messagesByPost, postId) => messagesByPost[postId] ?? EMPTY_MESSAGES,
);

export default conversationSlice.reducer;
