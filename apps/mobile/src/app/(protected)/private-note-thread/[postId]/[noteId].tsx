import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useNavigation, type EventArg } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConversationMessage } from '@/components/conversation/ConversationMessage';
import { PendingImageStrip } from '@/components/conversation/PendingImageStrip';
import { MessageActionSheet } from '@/components/conversation/MessageActionSheet';
import { QuickReactionPopover } from '@/components/conversation/QuickReactionPopover';
import { EmojiPicker } from '@/components/EmojiPicker';
import { ScreenHeader } from '@/components/ScreenHeader';
import { PrivateNoteScreenState } from '@/components/PrivateNoteScreenState';
import { UserProfileModal } from '@/components/UserProfileModal';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { selectPostById } from '@/store/slices/postsSlice';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { selectPrivateNoteById } from '@/store/slices/privateNotesSlice';
import { useTheme } from '@/hooks/useTheme';
import { usePrivateNoteThread } from '@/hooks/usePrivateNoteThread';
import { usePrivateNoteById } from '@/hooks/usePrivateNoteById';
import { useMessageActions } from '@/hooks/useMessageActions';
import { useKeyboardImageInput } from '@/hooks/useKeyboardImageInput';
import { useMessageImagePicker } from '@/hooks/useMessageImagePicker';
import { useMessageDraft, useClearDraftsWhenPostIsGone } from '@/hooks/useMessageDraft';
import { isConfirmedGone, privateNoteThreadDraftScope } from '@/lib/drafts';
import { useActionModal } from '@/hooks/useActionModal';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import {
  editPrivateNoteThreadMessage,
  sendPrivateNoteReply,
} from '@/store/actions/privateNoteThreadActions';
import { getPrivateNote, markUserInboxReadForPost } from '@/services/firebase/firestore';
import { dismissNotificationsByData } from '@/services/notifications';
import { isFromNotifications } from '@/lib/navigation/entryNavigation.utils';
import { COMPOSER, KEYBOARD_BEHAVIOR } from '@/constants/layout';
import { isMessageContinuation } from '@/lib/conversation/messageGrouping';
import { buildMessagePreview } from '@/lib/message/messagePreview.utils';
import type { Message } from '@/models/types';

type ThreadRow = {
  message: Message;
  rowIndex: number;
};

export default function PrivateNoteThreadScreen() {
  const { postId, noteId, from } = useLocalSearchParams<{ postId: string; noteId: string; from?: string }>();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const navigation = useNavigation();
  const { theme } = useTheme();
  const { confirm } = useActionModal();
  const { addToast } = useToast();
  const showError = useShowError();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlashListRef<ThreadRow>>(null);
  const inputRef = useRef<TextInput>(null);
  const isRoutingAwayRef = useRef(false);

  const post = useAppSelector((state) => selectPostById(state, postId ?? ''));
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const usersMap = useAppSelector(selectAllUsersMapById);
  const postsLoaded = useAppSelector((state) => { return state.posts.loaded; });
  const storeNote = useAppSelector((state) => selectPrivateNoteById(state, postId ?? '', noteId ?? ''));
  // Opened from a push notification or inbox item, nothing has put this note in Redux yet,
  // so load it directly. The Redux copy (list screens, demo mode) still wins when present.
  const { note: fetchedNote, loaded: noteLoaded } = usePrivateNoteById({ postId, noteId });
  const note = storeNote ?? fetchedNote;
  const { messages: threadMessages, loaded } = usePrivateNoteThread({ postId, noteId });

  const [messageText, setMessageText] = useState('');
  const imagePicker = useMessageImagePicker();
  const { images: pendingImages, clear: clearPendingImages, restore: restorePendingImages } = imagePicker;
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const { inputProps: keyboardImageProps } = useKeyboardImageInput(inputRef, imagePicker, !editingMessage);
  const [isSending, setIsSending] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const isHost = currentUser?.id === post?.authorId;
  const isParticipant =
    !!note &&
    !!currentUser &&
    (currentUser.id === note.hostId || currentUser.id === note.authorId);

  // Unsent text and photos stay on this device until sent, emptied or discarded.
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const { beginSend, clearDraft, discardDraft } = useMessageDraft({
    userId: isDemo ? null : currentUser?.id,
    scope: postId && noteId ? privateNoteThreadDraftScope(postId, noteId) : null,
    text: messageText,
    setText: setMessageText,
    images: pendingImages,
    restoreImages: restorePendingImages,
    paused: !!editingMessage,
  });
  // The note is gone, or this person isn't part of it: its draft goes too. A missing note is
  // checked with the server first (a failed or offline fetch also looks like "no note").
  useClearDraftsWhenPostIsGone(postId);
  useEffect(() => {
    if (isDemo || !currentUser) return undefined;
    if (note && !isParticipant) {
      void discardDraft();
      return undefined;
    }
    if (!noteLoaded || note || !postId || !noteId) return undefined;
    let cancelled = false;
    void isConfirmedGone(() => getPrivateNote(postId, noteId)).then((gone) => {
      if (gone && !cancelled) void discardDraft();
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser, discardDraft, isDemo, isParticipant, note, noteId, noteLoaded, postId]);

  const goBack = useCallback(() => {
    isRoutingAwayRef.current = true;
    if (isFromNotifications(from)) {
      router.dismissTo('/(protected)/notifications');
      return;
    }
    if (!postId || !post || !note) {
      // Nothing to go "back" to (post/note deleted or never loaded) — land somewhere real.
      router.dismissTo('/(protected)/feed');
      return;
    }
    if (isHost) {
      router.dismissTo({
        pathname: '/(protected)/private-notes-host/[postId]',
        params: { postId },
      });
      return;
    }
    router.dismissTo({
      pathname: '/(protected)/private-notes-sender/[postId]',
      params: { postId },
    });
  }, [from, isHost, note, post, postId, router]);

  useEffect(() => {
    const unsubscribe = navigation.addListener(
      'beforeRemove',
      (event: EventArg<'beforeRemove', true, { action: { type: string } }>) => {
        if (isRoutingAwayRef.current) {
          return;
        }
        event.preventDefault();
        goBack();
      },
    );

    return unsubscribe;
  }, [goBack, navigation]);

  const inboxItems = useAppSelector((state) => state.userInbox.items);
  const inboxItemsRef = useRef(inboxItems);
  useEffect(() => {
    inboxItemsRef.current = inboxItems;
  }, [inboxItems]);

  useFocusEffect(
    useCallback(() => {
      if (!postId || !noteId || !currentUser) {
        return undefined;
      }

      void markUserInboxReadForPost(
        currentUser.id,
        inboxItemsRef.current,
        postId,
        ['private_note_reply'],
        noteId,
      ).catch(() => {});
      void dismissNotificationsByData({ type: 'private_note_reply', postId, noteId }).catch(() => {});

      return undefined;
    }, [currentUser?.id, noteId, postId]),
  );

  const seedMessage: Message | null = useMemo(() => {
    if (!note) {
      return null;
    }
    return {
      id: `seed-${note.id}`,
      authorId: note.authorId,
      text: note.text,
      timestamp: note.timestamp,
      parentId: null,
      reactions: {},
    };
  }, [note]);

  const rows: ThreadRow[] = useMemo(() => {
    const combined = seedMessage ? [seedMessage, ...threadMessages] : threadMessages;
    return combined.map((message, rowIndex) => ({ message, rowIndex }));
  }, [seedMessage, threadMessages]);

  const profileUser = profileUserId ? usersMap[profileUserId] ?? null : null;

  const otherParticipant = useMemo(() => {
    if (!note || !currentUser) {
      return null;
    }
    const otherUserId = currentUser.id === note.hostId ? note.authorId : note.hostId;
    return usersMap[otherUserId] ?? null;
  }, [currentUser, note, usersMap]);

  const handleStartEdit = useCallback(async (message: Message) => {
    if (!currentUser || message.authorId !== currentUser.id) {
      return;
    }

    const pendingDraft = messageText.trim() || pendingImages.length > 0;
    if (pendingDraft && (!editingMessage || editingMessage.id !== message.id)) {
      const ok = await confirm({
        title: 'Edit this message instead?',
        message: 'This will clear your current draft so you can edit the older message.',
        destructive: true,
      });
      if (!ok) {
        return;
      }
      // The draft is given up for the edit, so it isn't back when the edit ends.
      void clearDraft();
    }

    setEditingMessage(message);
    setMessageText(message.text);
    clearPendingImages();
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [clearDraft, clearPendingImages, confirm, currentUser, editingMessage, messageText, pendingImages.length]);

  const messageActions = useMessageActions({
    context: { kind: 'privateNote', postId: postId ?? '', noteId: noteId ?? '' },
    currentUserId: currentUser?.id,
    onEdit: (message) => {
      void handleStartEdit(message);
    },
  });

  const handleSend = useCallback(async () => {
    const trimmed = messageText.trim();
    const imagesToSend = editingMessage ? [] : pendingImages;
    if ((!trimmed && imagesToSend.length === 0) || !postId || !noteId || isSending) {
      return;
    }

    setIsSending(true);
    try {
      if (editingMessage) {
        await dispatch(
          editPrivateNoteThreadMessage({
            postId,
            noteId,
            messageId: editingMessage.id,
            text: trimmed,
          }),
        ).unwrap();
        setEditingMessage(null);
        setMessageText('');
        addToast({ type: 'success', title: 'Message updated' });
        return;
      }

      // The optimistic message (with its photos) is already in the list while it uploads, so
      // empty the composer now and put it back if the send fails.
      // Its saved draft goes now; a failed send puts the text back, which saves it again.
      beginSend();
      setMessageText('');
      clearPendingImages();
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
      try {
        await dispatch(
          sendPrivateNoteReply({ postId, noteId, text: trimmed, images: imagesToSend }),
        ).unwrap();
      } catch (err) {
        setMessageText((current) => current || trimmed);
        restorePendingImages(imagesToSend);
        throw err;
      }
    } catch (err) {
      showError({ action: 'send your message', error: err, context: { postId, noteId } });
    } finally {
      setIsSending(false);
    }
  }, [
    addToast,
    showError,
    clearPendingImages,
    dispatch,
    editingMessage,
    isSending,
    messageText,
    noteId,
    pendingImages,
    postId,
    restorePendingImages,
    beginSend,
  ]);

  const handleCancelEditing = useCallback(() => {
    setEditingMessage(null);
    setMessageText('');
  }, []);

  useEffect(() => {
    if (!loaded || rows.length === 0) {
      return;
    }
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: false });
    });
  }, [loaded, rows.length]);

  if (!post || !currentUser || !note || !isParticipant) {
    const stillLoading = !currentUser
      || (!note && !noteLoaded)
      || (!post && !postsLoaded);
    return (
      <PrivateNoteScreenState
        headerTitle="Private note"
        status={stillLoading ? 'loading' : 'unavailable'}
        onBack={goBack}
        backLabel={isFromNotifications(from) ? 'Back to Notifications' : 'Back to Feed'}
      />
    );
  }

  const canSend = editingMessage
    ? messageText.trim().length > 0
    : messageText.trim().length > 0 || pendingImages.length > 0;

  const headerTitle = otherParticipant
    ? `${otherParticipant.firstName} ${otherParticipant.lastName}`
    : 'Private note';

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title={headerTitle} onBack={goBack} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={KEYBOARD_BEHAVIOR}
        keyboardVerticalOffset={0}
      >
        <View style={styles.listContainer}>
          <FlashList
            ref={listRef}
            data={rows}
            keyExtractor={(row) => row.message.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingTop: 12,
              paddingBottom: 8,
            }}
            renderItem={({ item, index }) => (
              <ConversationMessage
                message={item.message}
                isContinuation={isMessageContinuation(index > 0 ? rows[index - 1]?.message : null, item.message)}
                currentUserId={currentUser.id}
                onSinglePress={() => {
                  Keyboard.dismiss();
                }}
                onOpenActions={() => messageActions.openActions(item.message)}
                onAvatarPress={() => setProfileUserId(item.message.authorId)}
                onToggleReaction={(emoji) => {
                  void messageActions.toggleReaction(item.message, emoji, 'joined');
                }}
                onAddReaction={(anchor) => messageActions.openQuickReactions(item.message, anchor)}
                onRemoveImage={(image) => {
                  void messageActions.removeImage(item.message, image, { confirmed: true });
                }}
                onDeleteMessage={() => {
                  void messageActions.handleDelete(item.message, undefined, { confirmed: true });
                }}
              />
            )}
          />
        </View>

        <View
          style={[
            styles.inputContainer,
            {
              borderTopColor: theme.border,
              paddingBottom: Math.max(insets.bottom, 12),
              backgroundColor: theme.background,
            },
          ]}
        >
          {editingMessage && (
            <View style={styles.editBanner}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.editBannerLabel, { color: theme.mutedForeground }]}>
                  Editing your message
                </Text>
                <Text style={[styles.editBannerPreview, { color: theme.mutedForeground }]} numberOfLines={1}>
                  {editingMessage.text.trim() ? `“${editingMessage.text.length > 60 ? `${editingMessage.text.slice(0, 60)}…` : editingMessage.text}”` : buildMessagePreview(editingMessage, '')}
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
              disabled={isSending || !!editingMessage}
              accessibilityRole="button"
              accessibilityLabel="Add photo"
              style={({ pressed }) => [
                styles.imageButton,
                {
                  opacity:
                    !imagePicker.canAddMore || isSending || editingMessage
                      ? 0.4
                      : pressed
                        ? 0.6
                        : 1,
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
              placeholder={editingMessage ? 'Polish your message…' : 'Keep the conversation going…'}
              placeholderTextColor={theme.mutedForeground}
              multiline
              blurOnSubmit={false}
              style={[
                styles.textInput,
                {
                  color: theme.foreground,
                  backgroundColor: theme.card,
                  borderColor: theme.border,
                },
              ]}
            />
            <Pressable
              onPress={() => {
                void handleSend();
              }}
              disabled={!canSend || isSending}
              style={({ pressed }) => [
                styles.sendButton,
                {
                  backgroundColor: theme.primary,
                  opacity: !canSend || isSending ? 0.4 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Feather name={editingMessage ? 'check' : 'send'} size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <MessageActionSheet
        visible={messageActions.actionMessage != null}
        message={messageActions.actionMessage}
        currentUserId={currentUser.id}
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
      />

      <QuickReactionPopover
        visible={messageActions.quickReactionMessage != null}
        message={messageActions.quickReactionMessage}
        anchor={messageActions.quickReactionAnchor}
        currentUserId={currentUser?.id ?? null}
        onClose={messageActions.closeQuickReactions}
        onSelectReaction={messageActions.handleSelectQuickReaction}
        onOpenReactionPicker={messageActions.openFullPickerFromQuickReactions}
      />

      <EmojiPicker
        visible={messageActions.emojiPickerMessage != null}
        variant="compact"
        onSelect={(emoji) => messageActions.handleSelectReaction(emoji)}
        onClose={messageActions.closeReactionPicker}
      />

      <UserProfileModal
        visible={profileUser != null}
        user={profileUser}
        onClose={() => setProfileUserId(null)}
      />
    </View>
  );
}

const INPUT_BUTTON_SIZE = COMPOSER.buttonSize;
const IMAGE_BUTTON_WIDTH = COMPOSER.imageButtonWidth;
const INPUT_ROW_GAP = COMPOSER.rowGap;

const styles = StyleSheet.create({
  listContainer: {
    flex: 1,
  },
  inputContainer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: COMPOSER.barInset,
    paddingTop: 12,
  },
  editBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  editBannerLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  editBannerPreview: {
    fontSize: 12,
    marginTop: 2,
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
  },
});
