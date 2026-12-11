import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SharedPostSession } from '@/lib/share/sharedFiles';

interface ShareIntentState {
  /** Shared posts being set up, by id. Each one is its own composer session (post/new?shareId=<id>). */
  sessions: Record<string, SharedPostSession>;
  /** The share waiting for a signed-in, settled app before its composer opens. */
  pendingId: string | null;
}

const initialState: ShareIntentState = {
  sessions: {},
  pendingId: null,
};

// Unlike the other slices, this one is deliberately NOT cleared by resetAllState: on a cold start
// the auth listener reports "signed out" once before the saved sign-in is restored, and that reset
// would drop a share that just arrived. A share that came in while signed out waits here for sign-in.
const shareIntentSlice = createSlice({
  name: 'shareIntent',
  initialState,
  reducers: {
    shareReceived(state, action: PayloadAction<SharedPostSession>) {
      // A newer share replaces one that never got to open.
      if (state.pendingId) {
        delete state.sessions[state.pendingId];
      }
      state.sessions[action.payload.id] = action.payload;
      state.pendingId = action.payload.id;
    },
    /** The shared composer is on its way to the screen; stop holding the share. */
    shareOpened(state, action: PayloadAction<string>) {
      if (state.pendingId === action.payload) {
        state.pendingId = null;
      }
    },
    /** The shared post was posted or discarded. */
    shareSessionEnded(state, action: PayloadAction<string>) {
      delete state.sessions[action.payload];
      if (state.pendingId === action.payload) {
        state.pendingId = null;
      }
    },
  },
});

export const { shareReceived, shareOpened, shareSessionEnded } = shareIntentSlice.actions;
export default shareIntentSlice.reducer;
