import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { SharedPostSession } from '@/lib/share/sharedFiles';

interface ShareIntentState {
  /** Shared posts being set up, by id. Each one is its own composer session (post/new?shareId=<id>). */
  sessions: Record<string, SharedPostSession>;
  /** The share waiting for a signed-in, settled app before its composer opens. */
  pendingId: string | null;
}

/** The sessions that belong to a different account than `uid`. Shares held while signed out (no owner) belong to whoever signs in. */
export function sessionsOwnedByOtherUsers(
  sessions: Record<string, SharedPostSession>,
  uid: string | null,
): SharedPostSession[] {
  return Object.values(sessions).filter((session) => {
    return session.ownerUid != null && session.ownerUid !== uid;
  });
}

const initialState: ShareIntentState = {
  sessions: {},
  pendingId: null,
};

// Unlike the other slices, this one is deliberately NOT cleared by resetAllState: on a cold start
// the auth listener reports "signed out" once before the saved sign-in is restored, and that reset
// would drop a share that just arrived. A share that came in while signed out waits here for sign-in.
// Instead each session records its owner and `signedInUserChanged` drops the other accounts' shares.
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
    /**
     * Someone signed out or another account signed in: drop the shares that belong to a different
     * account, so they can never open for the next person on the phone. Shares captured while signed
     * out (no owner, the cold-start case) are kept.
     */
    signedInUserChanged(state, action: PayloadAction<string | null>) {
      sessionsOwnedByOtherUsers(state.sessions, action.payload).forEach((session) => {
        delete state.sessions[session.id];
        if (state.pendingId === session.id) {
          state.pendingId = null;
        }
      });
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

export const { shareReceived, shareOpened, shareSessionEnded, signedInUserChanged } = shareIntentSlice.actions;
export default shareIntentSlice.reducer;
