import type { Message } from '@/models/types';

/** Messages from one person within this long of each other read as one burst. */
export const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000;

/**
 * Whether `current` continues `previous` as one burst from the same person (no repeated avatar and
 * name): both are real top-level messages by the same author, sent within MESSAGE_GROUP_WINDOW_MS.
 * Callers add their own layout conditions (e.g. no thread lines involved).
 */
export function isMessageContinuation(previous: Message | null | undefined, current: Message): boolean {
  if (!previous) return false;
  if (previous.isSystem || current.isSystem) return false;
  if (previous.authorId !== current.authorId) return false;
  if (previous.parentId != null || current.parentId != null) return false;
  const gap = current.timestamp - previous.timestamp;
  return gap >= 0 && gap <= MESSAGE_GROUP_WINDOW_MS;
}
