import type { Message } from '@/models/types';
import { buildTextPreview } from '@/lib/message/messagePreview.utils';
import { isMessageContinuation } from '@/lib/conversation/messageGrouping';
import { isGifMimeType } from '@/lib/media/gif';

/** A non-breaking space: keeps "2 photos" and "a GIF" on one line when a quote wraps. */
const NBSP = '\u00A0';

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
      /** Photos on the parent. GIFs are counted apart; with no text, the quote names both. */
      photoCount: number;
      /** GIFs on the parent. */
      gifCount: number;
      /** First photo or GIF of the parent (in the order it was sent), for a small thumbnail. */
      thumbnailUrl: string | null;
      /** The thumbnail is a GIF: the quote shows a still frame of it, never an animation. */
      thumbnailIsGif: boolean;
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
  const gifCount = images.filter((image) => isGifMimeType(image.mimeType)).length;
  return {
    kind: 'message',
    messageId: parent.id,
    authorId: parent.authorId,
    text: buildTextPreview(parent.text, null),
    photoCount: images.length - gifCount,
    gifCount,
    thumbnailUrl: images[0]?.url ?? null,
    thumbnailIsGif: images.length > 0 && isGifMimeType(images[0].mimeType),
  };
}

type MessageQuote = Extract<ReplyQuote, { kind: 'message' }>;

/**
 * What the parent holds besides text, as a lower-case phrase: "a photo", "3 photos", "a GIF",
 * "2 GIFs", "2 photos and a GIF". A number and its noun (and "a" and its noun) never split across
 * lines. Null when there is no media.
 *
 * Messages carry only photos and GIFs today (`MessageImage`; stills are re-encoded as JPEG on
 * upload, so a transparent sticker can't be told from a photo and reads as one). When messages gain
 * video or voice, the quote must gain a case for each, here and in the thumbnail.
 */
export function describeQuoteMedia(quote: MessageQuote): string | null {
  const part = (count: number, noun: string) => (count === 1 ? `a${NBSP}${noun}` : `${count}${NBSP}${noun}s`);
  const parts = [
    quote.photoCount > 0 ? part(quote.photoCount, 'photo') : null,
    quote.gifCount > 0 ? part(quote.gifCount, 'GIF') : null,
  ].filter((value): value is string => value != null);
  return parts.length > 0 ? parts.join(' and ') : null;
}

/** How many photos and GIFs the parent holds. */
export function getQuoteMediaCount(quote: MessageQuote): number {
  return quote.photoCount + quote.gifCount;
}

/**
 * The text on the small badge over a quote's thumbnail: "+2" when there are more items than the
 * one shown, "GIF" for a lone GIF, otherwise none. One badge only: the label names the rest.
 */
export function getQuoteThumbnailBadge(quote: MessageQuote): string | null {
  const extra = getQuoteMediaCount(quote) - 1;
  if (extra > 0) {
    return `+${extra}`;
  }
  return quote.thumbnailIsGif ? 'GIF' : null;
}

/**
 * The text a quote shows: the parent's line; else what it holds ("Photo", "GIF", "3 photos",
 * "2 photos and a GIF"); else deleted. With text and media together the text wins and the
 * thumbnail (with its badge) carries the media.
 */
export function getReplyQuoteLabel(quote: ReplyQuote): string {
  if (quote.kind === 'deleted') {
    return 'Original message was deleted';
  }
  if (quote.text) {
    return quote.text;
  }
  if (getQuoteMediaCount(quote) === 1) {
    return quote.gifCount === 1 ? 'GIF' : 'Photo';
  }
  const media = describeQuoteMedia(quote);
  if (media) {
    return media.charAt(0).toUpperCase() + media.slice(1);
  }
  return 'Message';
}

/**
 * What a screen reader says for a quote, "Reply to Sam: 3 photos. Show the original message",
 * with the media named after the text when there is both ("Reply to Sam: Dinner at 7, with 2 photos").
 */
export function getReplyQuoteAccessibilityLabel(quote: ReplyQuote, authorName: string | null): string {
  if (quote.kind === 'deleted') {
    return 'Original message was deleted';
  }
  const media = describeQuoteMedia(quote);
  const described = quote.text && media ? `${quote.text}, with ${media}` : getReplyQuoteLabel(quote);
  return `Reply to ${authorName ?? 'Unknown'}: ${described}. Show the original message`;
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
