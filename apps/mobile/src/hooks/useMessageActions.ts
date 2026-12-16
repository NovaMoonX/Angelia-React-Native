import { useCallback, useMemo, useState } from 'react';
import { useAppDispatch } from '@/store/hooks';
import { useActionModal } from '@/hooks/useActionModal';
import { useShowError } from '@/hooks/useShowError';
import { track } from '@/lib/analytics/analytics';
import {
  deleteConversationMessage,
  removeConversationMessageImage,
  toggleConversationMessageMediaReaction,
  toggleConversationMessageReaction,
} from '@/store/actions/conversationActions';
import {
  deletePrivateNoteThreadMessageAction,
  removePrivateNoteThreadMessageImage,
  togglePrivateNoteThreadMessageReaction,
} from '@/store/actions/privateNoteThreadActions';
import type { MessageActionId, MessageActionOption } from '@/components/conversation/MessageActionSheet';
import { isPersistedMessage } from '@/lib/message/messageReaction.utils';
import { LAST_CONTENT } from '@/lib/message/messageImageUpload';
import { toMediaReactionChoice, type GifResult } from '@/lib/gif/klipy';
import { buildMediaReactionKey, type MediaReactionChoice } from '@/lib/reaction/mediaReaction';
import { isReactionInProgressRejection } from '@/lib/reaction/reactionInProgress';
import { mediaReactionPendingKey, useMediaReactionToggle } from '@/hooks/useMediaReactionToggle';
import type { AnchorRect } from '@/lib/ui/anchoredPopover';
import type { Message, MessageImage } from '@/models/types';

export type MessageActionContext =
  | { kind: 'conversation'; postId: string }
  | { kind: 'privateNote'; postId: string; noteId: string };

interface UseMessageActionsOptions {
  context: MessageActionContext;
  currentUserId: string | undefined;
  onReply?: (message: Message) => void;
  onEdit?: (message: Message) => void;
}

export function useMessageActions({
  context,
  currentUserId,
  onReply,
  onEdit,
}: UseMessageActionsOptions) {
  const dispatch = useAppDispatch();
  const { confirm } = useActionModal();
  const showError = useShowError();
  /** The ids a debug report needs for a failure on `message`. */
  const reportIds = useCallback((message: Message) => {
    return {
      postId: context.postId,
      noteId: context.kind === 'conversation' ? null : context.noteId,
      messageId: message.id,
    };
  }, [context]);

  const [actionMessage, setActionMessage] = useState<Message | null>(null);
  const [emojiPickerMessage, setEmojiPickerMessage] = useState<Message | null>(null);
  // Which tab the full picker opens on: "Add a GIF" on the quick-reaction popover opens the GIF tab.
  const [reactionPickerTab, setReactionPickerTab] = useState<'emoji' | 'gif'>('emoji');
  // The GIF reaction whose sheet is open (a tap or long-press on its chip): the message id and `mediaReactions` key.
  const [mediaPreview, setMediaPreview] = useState<{ messageId: string; key: string } | null>(null);
  // GIF reactions are for conversation messages only (not private-note threads, for now).
  const supportsGifReactions = context.kind === 'conversation';
  // A second press of the same GIF while its write is in flight is ignored; the sheet shows it is working.
  const { run: runMediaReactionToggle, isPending: isMediaReactionPending } = useMediaReactionToggle();
  // The quick-reaction popover opened by the add-reaction button beside a message's reaction chips:
  // the message, and where that button is in the window (null when it couldn't be measured).
  const [quickReaction, setQuickReaction] = useState<{ message: Message; anchor: AnchorRect | null } | null>(null);
  const quickReactionMessage = quickReaction?.message ?? null;
  const quickReactionAnchor = quickReaction?.anchor ?? null;

  const openActions = useCallback((message: Message) => {
    if (message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    setActionMessage(message);
  }, []);

  const closeActions = useCallback(() => {
    setActionMessage(null);
  }, []);

  const openReactionPicker = useCallback((message: Message) => {
    if (message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    setEmojiPickerMessage(message);
  }, []);

  const closeReactionPicker = useCallback(() => {
    setEmojiPickerMessage(null);
    setReactionPickerTab('emoji');
  }, []);

  const openGifPicker = useCallback((message: Message) => {
    if (!supportsGifReactions || message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    setReactionPickerTab('gif');
    setEmojiPickerMessage(message);
  }, [supportsGifReactions]);

  const openQuickReactions = useCallback((message: Message, anchor: AnchorRect | null) => {
    if (message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    setQuickReaction({ message, anchor });
  }, []);

  const closeQuickReactions = useCallback(() => {
    setQuickReaction(null);
  }, []);

  const toggleReaction = useCallback(async (
    message: Message,
    emoji: string,
    source: 'quick' | 'picker' | 'joined' = 'joined',
  ) => {
    if (!currentUserId || message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    // Toggling an emoji you already used removes it; only an added reaction counts.
    const isAdding = !(message.reactions?.[emoji] ?? []).includes(currentUserId);

    try {
      if (context.kind === 'conversation') {
        await dispatch(
          toggleConversationMessageReaction({
            postId: context.postId,
            messageId: message.id,
            emoji,
          }),
        ).unwrap();
        if (isAdding) track('reaction_added', { target: 'message', kind: 'emoji', source });
        return;
      }

      await dispatch(
        togglePrivateNoteThreadMessageReaction({
          postId: context.postId,
          noteId: context.noteId,
          messageId: message.id,
          emoji,
        }),
      ).unwrap();
      if (isAdding) track('reaction_added', { target: 'message', kind: 'emoji', source });
    } catch (err) {
      if (isReactionInProgressRejection(err)) return;
      showError({ action: 'update your reaction', error: err, context: { ...reportIds(message), emoji } });
    }
  }, [showError, reportIds, context, currentUserId, dispatch]);

  /** "React with this GIF" / "Remove my reaction" in a GIF's sheet, or a GIF picked in the picker: adds yours or takes it back. */
  const toggleMediaReaction = useCallback(async (message: Message, gif: MediaReactionChoice, source: 'picker' | 'joined' = 'joined') => {
    if (!currentUserId || context.kind !== 'conversation' || message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    // Toggling a GIF you already used takes it back; only an added reaction counts.
    const isAdding = !message.mediaReactions?.[currentUserId]?.[buildMediaReactionKey(gif.source, gif.providerId)];
    await runMediaReactionToggle(mediaReactionPendingKey(message.id, gif), async () => {
      try {
        await dispatch(
          toggleConversationMessageMediaReaction({ postId: context.postId, messageId: message.id, gif }),
        ).unwrap();
        if (isAdding) track('reaction_added', { target: 'message', kind: 'gif', source });
      } catch (err) {
        if (isReactionInProgressRejection(err)) return;
        showError({ action: 'update your GIF reaction', error: err, context: { ...reportIds(message), gif: gif.providerId } });
      }
    });
  }, [showError, reportIds, context, currentUserId, dispatch, runMediaReactionToggle]);

  /** A GIF picked in the picker's GIF tab: reacts with it (picking one you already used keeps it). */
  const handleSelectGif = useCallback((gif: GifResult) => {
    const target = emojiPickerMessage;
    setEmojiPickerMessage(null);
    setReactionPickerTab('emoji');
    if (!target || !currentUserId) {
      return;
    }
    const key = buildMediaReactionKey(gif.source, gif.providerId);
    if (target.mediaReactions?.[currentUserId]?.[key]) {
      return;
    }
    void toggleMediaReaction(target, toMediaReactionChoice(gif), 'picker');
  }, [currentUserId, emojiPickerMessage, toggleMediaReaction]);

  const openMediaReactionPreview = useCallback((message: Message, key: string) => {
    setMediaPreview({ messageId: message.id, key });
  }, []);

  const closeMediaReactionPreview = useCallback(() => {
    setMediaPreview(null);
  }, []);

  const handleSelectReaction = useCallback((emoji: string) => {
    if (!actionMessage && !emojiPickerMessage) {
      return;
    }
    const target = emojiPickerMessage ?? actionMessage;
    if (!target) {
      return;
    }
    void toggleReaction(target, emoji, emojiPickerMessage ? 'picker' : 'quick');
    setEmojiPickerMessage(null);
  }, [actionMessage, emojiPickerMessage, toggleReaction]);

  const handleSelectQuickReaction = useCallback((emoji: string) => {
    if (quickReactionMessage) {
      void toggleReaction(quickReactionMessage, emoji);
    }
  }, [quickReactionMessage, toggleReaction]);

  /** "More" on the quick-reaction popover: the full picker for the same message. */
  const openFullPickerFromQuickReactions = useCallback(() => {
    if (quickReactionMessage) {
      openReactionPicker(quickReactionMessage);
    }
  }, [openReactionPicker, quickReactionMessage]);

  /** "Add a GIF" on the quick-reaction popover: the full picker on its GIF tab. */
  const openGifPickerFromQuickReactions = useCallback(() => {
    if (quickReactionMessage) {
      openGifPicker(quickReactionMessage);
    }
  }, [openGifPicker, quickReactionMessage]);

  const handleDelete = useCallback(async (
    message: Message,
    copy?: { title: string; message: string },
    options?: { confirmed?: boolean },
  ) => {
    if (!currentUserId || message.authorId !== currentUserId || !isPersistedMessage(message)) {
      return;
    }

    const hasImages = (message.images?.length ?? 0) > 0;
    const ok = options?.confirmed || await confirm({
      title: copy?.title ?? 'Delete this message?',
      message: copy?.message
        ?? (hasImages ? 'Its photos will be deleted too. This cannot be undone.' : 'This cannot be undone.'),
      destructive: true,
    });
    if (!ok) {
      return;
    }

    try {
      if (context.kind === 'conversation') {
        await dispatch(deleteConversationMessage({
          postId: context.postId,
          messageId: message.id,
        })).unwrap();
        return;
      }

      await dispatch(deletePrivateNoteThreadMessageAction({
        postId: context.postId,
        noteId: context.noteId,
        messageId: message.id,
      })).unwrap();
    } catch (err) {
      showError({ action: 'delete your message', error: err, context: reportIds(message) });
    }
  }, [showError, reportIds, confirm, context, currentUserId, dispatch]);

  const dispatchRemoveImage = useCallback((message: Message, storagePath: string) => {
    if (context.kind === 'conversation') {
      return dispatch(removeConversationMessageImage({
        postId: context.postId,
        messageId: message.id,
        storagePath,
      })).unwrap();
    }
    return dispatch(removePrivateNoteThreadMessageImage({
      postId: context.postId,
      noteId: context.noteId,
      messageId: message.id,
      storagePath,
    })).unwrap();
  }, [context, dispatch]);

  /** Unsend one photo/GIF of your own message; offers to delete the message when it's the only content. */
  // `confirmed`: the caller already asked (the full-screen viewer confirms inside itself, since the
  // app's confirm dialog can't show over it on iOS).
  const removeImage = useCallback(async (
    message: Message,
    image: MessageImage,
    options?: { confirmed?: boolean },
  ) => {
    if (!currentUserId || message.authorId !== currentUserId || !isPersistedMessage(message)) {
      return;
    }

    const ok = options?.confirmed || await confirm({
      title: 'Unsend this photo?',
      message: "It's removed for everyone.",
      confirmText: 'Unsend',
      destructive: true,
    });
    if (!ok) {
      return;
    }

    try {
      await dispatchRemoveImage(message, image.storagePath);
    } catch (err) {
      if (err === LAST_CONTENT) {
        await handleDelete(message, {
          title: 'Delete this message?',
          message: "This is the message's only photo. Delete the message?",
        });
        return;
      }
      showError({ action: 'unsend that photo', error: err, context: { ...reportIds(message), storagePath: image.storagePath } });
    }
  }, [showError, reportIds, confirm, currentUserId, dispatchRemoveImage, handleDelete]);

  const actionOptions = useMemo((): MessageActionOption[] => {
    if (!actionMessage || !currentUserId) {
      return [];
    }

    const isOwnMessage = actionMessage.authorId === currentUserId;
    const canPersist = isPersistedMessage(actionMessage);
    const options: MessageActionOption[] = [];

    if (context.kind === 'conversation') {
      options.push({ id: 'reply', label: 'Reply', icon: 'corner-up-left' });
    }

    if (canPersist) {
      options.push({ id: 'react', label: 'React with emoji', icon: 'smile' });
    }

    if (isOwnMessage && canPersist) {
      options.push({ id: 'edit', label: 'Edit', icon: 'edit-2' });
      options.push({ id: 'delete', label: 'Delete', icon: 'trash-2', destructive: true });
    }

    return options;
  }, [actionMessage, context, currentUserId]);

  const handleSelectAction = useCallback((actionId: MessageActionId) => {
    if (!actionMessage) {
      return;
    }

    if (actionId === 'reply') {
      onReply?.(actionMessage);
      return;
    }

    if (actionId === 'react') {
      openReactionPicker(actionMessage);
      return;
    }

    if (actionId === 'edit') {
      onEdit?.(actionMessage);
      return;
    }

    if (actionId === 'delete') {
      void handleDelete(actionMessage);
    }
  }, [actionMessage, handleDelete, onEdit, onReply, openReactionPicker]);

  return {
    actionMessage,
    emojiPickerMessage,
    reactionPickerTab,
    mediaPreview,
    supportsGifReactions,
    quickReactionMessage,
    quickReactionAnchor,
    actionOptions,
    openActions,
    closeActions,
    openReactionPicker,
    closeReactionPicker,
    openQuickReactions,
    closeQuickReactions,
    handleSelectQuickReaction,
    openFullPickerFromQuickReactions,
    openGifPicker,
    openGifPickerFromQuickReactions,
    handleSelectGif,
    toggleMediaReaction,
    isMediaReactionPending,
    openMediaReactionPreview,
    closeMediaReactionPreview,
    toggleReaction,
    handleSelectAction,
    handleSelectReaction,
    handleDelete,
    removeImage,
  };
}
