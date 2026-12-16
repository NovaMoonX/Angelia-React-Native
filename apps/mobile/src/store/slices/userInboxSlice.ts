import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { UserInboxItem } from '@/models/types';
import { resetAllState } from '../actions/globalActions';

interface UserInboxState {
  /** Unread items whose post / circle is loaded (what the inbox screens show). */
  items: UserInboxItem[];
  loaded: boolean;
  /**
   * The newest inbox items as stored, read ones included and not filtered for display;
   * `null` until the first snapshot. Lets the tray sync see that an item has been read.
   */
  recentItems: UserInboxItem[] | null;
}

const initialState: UserInboxState = {
  items: [],
  loaded: false,
  recentItems: null,
};

const userInboxSlice = createSlice({
  name: 'userInbox',
  initialState,
  reducers: {
    setUserInboxItems(state, action: PayloadAction<UserInboxItem[]>) {
      state.items = action.payload;
      state.loaded = true;
    },
    setUserInboxRecentItems(state, action: PayloadAction<UserInboxItem[] | null>) {
      state.recentItems = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(resetAllState, () => {
      return initialState;
    });
  },
});

export const { setUserInboxItems, setUserInboxRecentItems } = userInboxSlice.actions;
export default userInboxSlice.reducer;
