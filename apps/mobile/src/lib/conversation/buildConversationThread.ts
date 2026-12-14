import type { Message } from '@/models/types';

export type ThreadedConversationRow = {
  message: Message;
  /** 0 for a top-level message, 1 for a reply, 2 for a reply to a reply. */
  depth: number;
  /** Ids of the messages this row sits under, outermost first. */
  ancestorIds: string[];
  rowIndex: number;
  /** Depths whose thread line keeps running through this row. */
  continuationDepths: number[];
  /** At least one message in the list is shown as a reply to this one. */
  hasReplies: boolean;
};

/**
 * The message this one is shown under: its parent when that message still exists, else the
 * nearest surviving ancestor (a deleted parent's own parent, then the thread's root), else null
 * (shown as a top-level message). A reply must never vanish because the message it answered was
 * deleted.
 */
function resolveDisplayParentId(message: Message, byId: Map<string, Message>): string | null {
  if (message.parentId == null) {
    return null;
  }
  const candidates = [message.parentId, message.grandparentId, message.rootId];
  for (const candidate of candidates) {
    if (candidate != null && candidate !== message.id && byId.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Orders a post's messages for the conversation screen: each top-level message followed by its
 * replies, everything at one level sorted by timestamp. Messages whose parent was deleted are
 * re-parented to their nearest surviving ancestor (see resolveDisplayParentId).
 */
export function buildConversationThread(messages: Message[]): ThreadedConversationRow[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const childrenByParent = new Map<string | null, Message[]>();

  messages.forEach((message) => {
    const key = resolveDisplayParentId(message, byId);
    const siblings = childrenByParent.get(key) ?? [];
    siblings.push(message);
    childrenByParent.set(key, siblings);
  });

  childrenByParent.forEach((siblings) => {
    siblings.sort((a, b) => {
      if (a.timestamp === b.timestamp) {
        return a.id.localeCompare(b.id);
      }
      return a.timestamp - b.timestamp;
    });
  });

  const rows: Pick<ThreadedConversationRow, 'message' | 'depth' | 'ancestorIds' | 'rowIndex'>[] = [];
  // Row index of each message's last direct reply. An ancestor's line only needs to keep
  // running through a row if one of its own replies is still below it; running it down to a
  // deeper descendant leaves a line that ends without reaching any avatar.
  const lastChildIndexByMessageId = new Map<string, number>();

  const walk = (parentId: string | null, depth: number, ancestorIds: string[]) => {
    const children = childrenByParent.get(parentId) ?? [];

    children.forEach((child) => {
      const rowIndex = rows.length;
      rows.push({
        message: child,
        depth,
        ancestorIds: [...ancestorIds],
        rowIndex,
      });
      if (parentId != null) {
        lastChildIndexByMessageId.set(parentId, rowIndex);
      }

      walk(child.id, depth + 1, [...ancestorIds, child.id]);
    });
  };

  walk(null, 0, []);

  return rows.map((row) => {
    const continuationDepths = row.ancestorIds.flatMap((ancestorId, ancestorDepth) => {
      const lastChildIndex = lastChildIndexByMessageId.get(ancestorId);
      return lastChildIndex != null && row.rowIndex < lastChildIndex ? [ancestorDepth] : [];
    });

    return {
      ...row,
      continuationDepths,
      hasReplies: lastChildIndexByMessageId.has(row.message.id),
    };
  });
}
