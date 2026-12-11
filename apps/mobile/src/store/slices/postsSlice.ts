import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { MediaReaction, Post, Reaction } from '@/models/types';
import { setUserMediaReaction } from '@/lib/reaction/mediaReaction';
import type { RootState } from '../index';
import { resetAllState } from '../actions/globalActions';

interface PostsState {
  items: Post[];
  loaded: boolean;
  previousReactions: Record<string, Reaction[]>;
}

const initialState: PostsState = {
  items: [],
  loaded: false,
  previousReactions: {},
};

const postsSlice = createSlice({
  name: 'posts',
  initialState,
  reducers: {
    setPosts(state, action: PayloadAction<Post[]>) {
      state.items = action.payload;
      state.loaded = true;
    },
    addPost(state, action: PayloadAction<Post>) {
      state.items.unshift(action.payload);
    },
    clearPosts(state) {
      state.items = [];
      state.loaded = false;
    },
    loadDemoPosts(state, action: PayloadAction<Post[]>) {
      state.items = action.payload;
      state.loaded = true;
    },
    updateReactionsOptimistic(
      state,
      action: PayloadAction<{ postId: string; newReaction: Reaction }>
    ) {
      const post = state.items.find((p) => p.id === action.payload.postId);
      if (post) {
        const alreadyHasReaction = post.reactions.some((reaction) => {
          return reaction.userId === action.payload.newReaction.userId && reaction.emoji === action.payload.newReaction.emoji;
        });
        if (alreadyHasReaction) {
          return;
        }
        state.previousReactions[action.payload.postId] = [...post.reactions];
        post.reactions = [...post.reactions, action.payload.newReaction];
      }
    },
    removeReactionByUserAndEmojiOptimistic(
      state,
      action: PayloadAction<{ postId: string; userId: string; emoji: string }>
    ) {
      const post = state.items.find((p) => p.id === action.payload.postId);
      if (post) {
        state.previousReactions[action.payload.postId] = [...post.reactions];
        post.reactions = post.reactions.filter((r) => {
          return !(r.userId === action.payload.userId && r.emoji === action.payload.emoji);
        });
      }
    },
    revertReactionsOptimistic(state, action: PayloadAction<{ postId: string }>) {
      const { postId } = action.payload;
      const post = state.items.find((p) => p.id === postId);
      if (post && state.previousReactions[postId]) {
        post.reactions = state.previousReactions[postId];
        delete state.previousReactions[postId];
      }
    },
    /**
     * Sets (an entry) or removes (`null`) one person's GIF reaction on a post right away. The thunk
     * puts back only that key if the write fails, so quick toggles on different GIFs don't undo each other.
     */
    setPostMediaReactionOptimistic(
      state,
      action: PayloadAction<{ postId: string; userId: string; key: string; entry: MediaReaction | null }>,
    ) {
      const { postId, userId, key, entry } = action.payload;
      const post = state.items.find((p) => p.id === postId);
      if (post) {
        post.mediaReactions = setUserMediaReaction(post.mediaReactions, userId, key, entry);
      }
    },
    addConversationEnrollee(
      state,
      action: PayloadAction<{ postId: string; userId: string }>,
    ) {
      const post = state.items.find((p) => p.id === action.payload.postId);
      if (post && !post.conversationEnrollees.includes(action.payload.userId)) {
        post.conversationEnrollees.push(action.payload.userId);
      }
    },
    removeConversationEnrollee(
      state,
      action: PayloadAction<{ postId: string; userId: string }>,
    ) {
      const post = state.items.find((p) => p.id === action.payload.postId);
      if (post) {
        post.conversationEnrollees = post.conversationEnrollees.filter(
          (id) => id !== action.payload.userId,
        );
      }
    },
    removePost(state, action: PayloadAction<{ postId: string }>) {
      state.items = state.items.filter((p) => p.id !== action.payload.postId);
    },
    updatePostFields(state, action: PayloadAction<{ postId: string; data: Partial<Post> }>) {
      const post = state.items.find((item) => {
        return item.id === action.payload.postId;
      });
      if (!post) {
        return;
      }
      Object.assign(post, action.payload.data);
    },
  },
  extraReducers: (builder) => {
    builder.addCase(resetAllState, () => initialState);
  },
});

export const {
  setPosts,
  addPost,
  clearPosts,
  loadDemoPosts,
  updateReactionsOptimistic,
  removeReactionByUserAndEmojiOptimistic,
  revertReactionsOptimistic,
  setPostMediaReactionOptimistic,
  addConversationEnrollee,
  removeConversationEnrollee,
  removePost,
  updatePostFields,
} = postsSlice.actions;

// Selectors
export const selectPostById = (state: RootState, postId: string) =>
  state.posts.items.find((p) => p.id === postId);

export const selectPostAuthor = (state: RootState, authorId: string) =>
  state.users.users.find((u) => u.id === authorId);

export const selectPostChannel = (state: RootState, channelId: string) =>
  state.channels.items.find((c) => c.id === channelId) ??
  state.channels.connectionChannels.find((c) => c.id === channelId);

export default postsSlice.reducer;
