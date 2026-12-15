import AsyncStorage from '@react-native-async-storage/async-storage';
import { getInfoAsync } from 'expo-file-system/legacy';
import { createDraftStore } from './draftStore';

export {
  conversationDraftScope,
  hasAnyPrivateNoteThreadDraft,
  hasConversationDraft,
  hasNewPrivateNoteDraft,
  hasPrivateNoteThreadDraft,
  isConfirmedGone,
  newPrivateNoteDraftScope,
  privateNoteThreadDraftScope,
  type MessageDraft,
  type MessageDraftInput,
} from './draftStore';

/** The app's drafts, kept in AsyncStorage; attachments are checked against the file system. */
export const messageDrafts = createDraftStore({
  storage: AsyncStorage,
  fileExists: async (uri) => {
    const info = await getInfoAsync(uri);
    return info.exists;
  },
});
