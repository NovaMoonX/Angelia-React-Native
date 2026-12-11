import type { Message } from '@/models/types';
import { buildTextPreview } from '@/lib/message/messagePreview.utils';
import { isMessageContinuation } from '@/lib/conversation/messageGrouping';

/**
 * What a reply shows above its text: a small quote of the message it answers. It is read live from
 * the parent on every render (never copied into the reply), so a deleted message does not linger.
 */
export type ReplyQuote =
  | {
      kind: 'message';
      messageId: string;
      authorId: string;
      /** One line of the parent's text, or null for a photo-only message. */
      text: string | null;
      /** Photos on the parent; with no text, the quote reads "Photo" / "2 photos". */
      imageCount: number;
      /** First photo of the parent, for a small thumbnail. */
      thumbnailUrl: string | null;
    }
  | { kind: 'deleted' };

export interface LinearConversationRow {
  message: Message;
  /** Null unless the message is a reply. */
  quote: ReplyQuote | null;
  /** Continues the previous row's burst (no avatar or name line). */
  isContinuation: boolean;
  /** The next row continues this one's burst. */
  isFollowedByContinuation: boolean;
}

/** Oldest first; ties broken by id so the order is stable between snapshots. */
export function sortMessagesByTime(messages: Message[]): Message[] {
  return [...messages].sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The quote for `message`, or null when it isn't a reply. A parent that no longer exists reads as deleted. */
export function resolveReplyQuote(message: Message, byId: Map<string, Message>): ReplyQuote | null {
  if (message.parentId == null) {
    return null;
  }
  const parent = byId.get(message.parentId);
  if (!parent || parent.id === message.id) {
    return { kind: 'deleted' };
  }
  const images = parent.images ?? [];
  return {
    kind: 'message',
    messageId: parent.id,
    authorId: parent.authorId,
    text: buildTextPreview(parent.text, null),
    imageCount: images.length,
    thumbnailUrl: images[0]?.url ?? null,
  };
}

/** The text a quote shows: the parent's line, else "Photo" / "N photos", else deleted. */
export function getReplyQuoteLabel(quote: ReplyQuote): string {
  if (quote.kind === 'deleted') {
    return 'Original message was deleted';
  }
  if (quote.text) {
    return quote.text;
  }
  if (quote.imageCount === 1) {
    return 'Photo';
  }
  if (quote.imageCount > 1) {
    return `${quote.imageCount} photos`;
  }
  return 'Message';
}

/**
 * The conversation as one linear list: every message in time order, replies included. A reply
 * carries its quote; a reply may continue a burst (same author within the burst window) and still
 * shows its quote above its text.
 */
export function buildConversationRows(messages: Message[]): LinearConversationRow[] {
  const sorted = sortMessagesByTime(messages);
  const byId = new Map(sorted.map((message) => [message.id, message]));

  return sorted.map((message, index) => {
    const previous = index > 0 ? sorted[index - 1] : null;
    const next = index + 1 < sorted.length ? sorted[index + 1] : null;
    return {
      message,
      quote: resolveReplyQuote(message, byId),
      isContinuation: isMessageContinuation(previous, message),
      isFollowedByContinuation: next != null && isMessageContinuation(message, next),
    };
  });
}

/**
 * The direct replies to a message, oldest first. The data access for a future "N replies" view:
 * every reply stores `parentId` = the message it answers.
 */
export function getRepliesToMessage(messages: Message[], parentId: string): Message[] {
  return sortMessagesByTime(messages.filter((message) => message.parentId === parentId));
}
