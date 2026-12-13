import { createAsyncThunk } from '@reduxjs/toolkit';
import { clearPosts, loadDemoPosts } from '@/store/slices/postsSlice';
import { clearChannels, loadDemoChannels } from '@/store/slices/channelsSlice';
import { clearUsers, loadDemoUsers } from '@/store/slices/usersSlice';
import { clearInvites, loadDemoInvites } from '@/store/slices/invitesSlice';
import { loadDemoMessages } from '@/store/slices/conversationSlice';
import { loadDemoComments } from '@/store/slices/commentsSlice';
import { loadDemoConnections } from '@/store/slices/connectionsSlice';
import { loadDemoPrivateNotes } from '@/store/slices/privateNotesSlice';
import {
  enterDemoMode as enterDemoModeAction,
  exitDemoMode as exitDemoModeAction,
} from '@/store/slices/demoSlice';
import { resetAllState } from '@/store/actions/globalActions';
import { DEMO_DATA } from '@/lib/demoData';
import { setAnalyticsDemoMode } from '@/lib/analytics/analytics';

// Thunk to enter demo mode - loads all demo data
export const enterDemoMode = createAsyncThunk(
  'demo/enter',
  async (_, { dispatch }) => {
    // First, clear any existing data
    dispatch(clearPosts());
    dispatch(clearChannels());
    dispatch(clearUsers());
    dispatch(clearInvites());

    // Then load demo data
    dispatch(loadDemoPosts(DEMO_DATA.posts));
    dispatch(loadDemoChannels(DEMO_DATA.channels));
    dispatch(loadDemoUsers(DEMO_DATA.users));
    dispatch(loadDemoInvites(DEMO_DATA.invites));
    dispatch(loadDemoMessages(DEMO_DATA.messages));
    dispatch(loadDemoComments(DEMO_DATA.comments));
    dispatch(loadDemoConnections(DEMO_DATA.connections));
    dispatch(loadDemoPrivateNotes(DEMO_DATA.privateNotes));

    // Finally, activate demo mode
    dispatch(enterDemoModeAction());
    setAnalyticsDemoMode(true);
  }
);

// Thunk to exit demo mode - clears all demo data
export const exitDemoMode = createAsyncThunk(
  'demo/exit',
  async (_, { dispatch }) => {
    // Exit demo mode and clear all state using global reset
    dispatch(exitDemoModeAction());
    setAnalyticsDemoMode(false);
    dispatch(resetAllState());
  }
);
