import { useCallback, useMemo, useState } from 'react';
import { useAppDispatch } from '@/store/hooks';
import { useActionModal } from '@/hooks/useActionModal';
import { useToast } from '@/hooks/useToast';
import {
  deleteConversationMessage,
  removeConversationMessageImage,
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
  const { addToast } = useToast();

  const [actionMessage, setActionMessage] = useState<Message | null>(null);
  const [emojiPickerMessage, setEmojiPickerMessage] = useState<Message | null>(null);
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
  }, []);

  const openQuickReactions = useCallback((message: Message, anchor: AnchorRect | null) => {
    if (message.isSystem || !isPersistedMessage(message)) {
      return;
    }
    setQuickReaction({ message, anchor });
  }, []);

  const closeQuickReactions = useCallback(() => {
    setQuickReaction(null);
  }, []);

  const toggleReaction = useCallback(async (message: Message, emoji: string) => {
    if (!currentUserId || message.isSystem || !isPersistedMessage(message)) {
      return;
    }

    try {
      if (context.kind === 'conversation') {
        await dispatch(
          toggleConversationMessageReaction({
            postId: context.postId,
            messageId: message.id,
            emoji,
          }),
        ).unwrap();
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
    } catch (err) {
      addToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'Failed to update reaction',
      });
    }
  }, [addToast, context, currentUserId, dispatch]);

  const handleSelectReaction = useCallback((emoji: string) => {
    if (!actionMessage && !emojiPickerMessage) {
      return;
    }
    const target = emojiPickerMessage ?? actionMessage;
    if (!target) {
      return;
    }
    void toggleReaction(target, emoji);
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
      addToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'Failed to delete message',
      });
    }
  }, [addToast, confirm, context, currentUserId, dispatch]);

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
      addToast({
        type: 'error',
        title: typeof err === 'string' ? err : err instanceof Error ? err.message : 'Failed to unsend photo',
      });
    }
  }, [addToast, confirm, currentUserId, dispatchRemoveImage, handleDelete]);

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
    toggleReaction,
    handleSelectAction,
    handleSelectReaction,
    handleDelete,
    removeImage,
  };
}
