import { useCallback, useMemo, useState } from 'react';
import { useAppDispatch } from '@/store/hooks';
import { useActionModal } from '@/hooks/useActionModal';
import { useToast } from '@/hooks/useToast';
import { track } from '@/lib/analytics/analytics';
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
import type { Message, MessageImage } from '@/models/types';

export type MessageActionContext =
  | { kind: 'conversation'; postId: string; canReply?: boolean }
  | { kind: 'privateNote'; postId: string; noteId: string };

interface UseMessageActionsOptions {
  context: MessageActionContext;
  currentUserId: string | undefined;
  onReply?: (message: Message) => void;
  onEdit?: (message: Message) => void;
  canReplyToMessage?: (message: Message) => boolean;
}

export function useMessageActions({
  context,
  currentUserId,
  onReply,
  onEdit,
  canReplyToMessage,
}: UseMessageActionsOptions) {
  const dispatch = useAppDispatch();
  const { confirm } = useActionModal();
  const { addToast } = useToast();

  const [actionMessage, setActionMessage] = useState<Message | null>(null);
  const [emojiPickerMessage, setEmojiPickerMessage] = useState<Message | null>(null);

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
        if (isAdding) track('reaction_added', { target: 'message', source });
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
      if (isAdding) track('reaction_added', { target: 'message', source });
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
    void toggleReaction(target, emoji, emojiPickerMessage ? 'picker' : 'quick');
    setEmojiPickerMessage(null);
  }, [actionMessage, emojiPickerMessage, toggleReaction]);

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

    if (context.kind === 'conversation' && context.canReply !== false) {
      const canReply = canReplyToMessage ? canReplyToMessage(actionMessage) : true;
      if (canReply) {
        options.push({ id: 'reply', label: 'Reply', icon: 'corner-up-left' });
      }
    }

    if (canPersist) {
      options.push({ id: 'react', label: 'React with emoji', icon: 'smile' });
    }

    if (isOwnMessage && canPersist) {
      options.push({ id: 'edit', label: 'Edit', icon: 'edit-2' });
      options.push({ id: 'delete', label: 'Delete', icon: 'trash-2', destructive: true });
    }

    return options;
  }, [actionMessage, canReplyToMessage, context, currentUserId]);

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
    actionOptions,
    openActions,
    closeActions,
    openReactionPicker,
    closeReactionPicker,
    toggleReaction,
    handleSelectAction,
    handleSelectReaction,
    handleDelete,
    removeImage,
  };
}
