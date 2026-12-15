import { MESSAGE_DRAFT_KEY, MESSAGE_DRAFT_KEY_PREFIX } from '../../models/constants';
import type { PendingMessageImage } from '../../models/types';

/**
 * Unsent message drafts, kept on the device only (never written to Firestore) so typed text,
 * a reply target and attached photos or GIFs are still there after leaving a thread, closing the
 * app or restarting it for an update. A draft never expires on its own: it goes only when it is
 * sent, emptied, its owner signs out, or its post or note is found gone. This file has no React Native imports so the rules can be
 * tested on their own; `index.ts` wires it to AsyncStorage and expo-file-system.
 */

/** What a draft holds: only a new message, never an edit of a sent one. */
export interface MessageDraft {
  text: string;
  /** The message being replied to (conversations only). */
  replyToId?: string | null;
  /** Photos and GIFs attached but not sent. */
  images?: PendingMessageImage[];
  /** When it was last saved. For information only: nothing expires or is removed by age. */
  updatedAt: number;
}

export type MessageDraftInput = Omit<MessageDraft, 'updatedAt'>;

/** The slice of AsyncStorage the store uses. */
export interface DraftStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
  multiRemove(keys: readonly string[]): Promise<void>;
}

export interface DraftStoreDeps {
  storage: DraftStorage;
  /** Whether a local file is still on disk (the picker's cache can be cleaned out). */
  fileExists: (uri: string) => Promise<boolean>;
  now?: () => number;
}

/** A conversation's composer, one per post. */
export function conversationDraftScope(postId: string): string {
  return `conversation/${postId}`;
}

/** A private note thread's composer, one per note. */
export function privateNoteThreadDraftScope(postId: string, noteId: string): string {
  return `note/${postId}/${noteId}`;
}

/** The "new private note to the host" sheet, one per post. */
export function newPrivateNoteDraftScope(postId: string): string {
  return `new_note/${postId}`;
}

/** Nothing worth keeping: no text (whitespace doesn't count) and no attachment. */
export function isDraftEmpty(draft: MessageDraftInput): boolean {
  return draft.text.trim().length === 0 && (draft.images?.length ?? 0) === 0;
}

function isPendingImage(value: unknown): value is PendingMessageImage {
  if (typeof value !== 'object' || value === null) return false;
  const image = value as Partial<PendingMessageImage>;
  return typeof image.uri === 'string' && image.uri.length > 0 && typeof image.mimeType === 'string';
}

/** The stored JSON as a draft, or null when it isn't one (older or damaged data). */
function parseDraft(raw: string | null): MessageDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MessageDraft> | null;
    if (typeof parsed !== 'object' || parsed === null) return null;
    return {
      text: typeof parsed.text === 'string' ? parsed.text : '',
      replyToId: typeof parsed.replyToId === 'string' ? parsed.replyToId : null,
      images: Array.isArray(parsed.images) ? parsed.images.filter(isPendingImage) : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function createDraftStore({ storage, fileExists, now = Date.now }: DraftStoreDeps) {
  // Users who signed out in this session: a screen unmounting after the sign-out must not write
  // their draft back. Lifted by `allowUser` when someone signs in.
  const signedOutUserIds = new Set<string>();

  async function userKeys(userId: string): Promise<string[]> {
    const prefix = MESSAGE_DRAFT_KEY_PREFIX(userId);
    const keys = await storage.getAllKeys();
    return keys.filter((key) => key.startsWith(prefix));
  }

  /** Writes the draft, or removes it when it holds nothing. Never throws. */
  async function save(userId: string, scope: string, draft: MessageDraftInput): Promise<void> {
    if (signedOutUserIds.has(userId)) return;
    const key = MESSAGE_DRAFT_KEY(userId, scope);
    try {
      if (isDraftEmpty(draft)) {
        await storage.removeItem(key);
        return;
      }
      const stored: MessageDraft = {
        text: draft.text,
        replyToId: draft.replyToId ?? null,
        images: draft.images ?? [],
        updatedAt: now(),
      };
      await storage.setItem(key, JSON.stringify(stored));
    } catch {
      // A draft that can't be saved is not worth interrupting the person for.
    }
  }

  /**
   * The saved draft, with attachments whose files are gone dropped (silently; the rest stay).
   * Null when there is none or nothing is left of it.
   */
  async function load(userId: string, scope: string): Promise<MessageDraft | null> {
    if (signedOutUserIds.has(userId)) return null;
    const key = MESSAGE_DRAFT_KEY(userId, scope);
    try {
      const draft = parseDraft(await storage.getItem(key));
      if (!draft) return null;
      const checks = await Promise.all(
        (draft.images ?? []).map((image) => fileExists(image.uri).catch(() => false)),
      );
      const images = (draft.images ?? []).filter((_, index) => checks[index]);
      const restored: MessageDraft = { ...draft, images };
      if (isDraftEmpty(restored)) {
        await storage.removeItem(key);
        return null;
      }
      return restored;
    } catch {
      return null;
    }
  }

  async function clear(userId: string, scope: string): Promise<void> {
    try {
      await storage.removeItem(MESSAGE_DRAFT_KEY(userId, scope));
    } catch {
      // Nothing more to do: the next save or clear replaces or removes it.
    }
  }

  /** The post is gone: its conversation, new-note and note-thread drafts go with it. */
  async function clearForPost(userId: string, postId: string): Promise<void> {
    try {
      const wanted = [
        MESSAGE_DRAFT_KEY(userId, conversationDraftScope(postId)),
        MESSAGE_DRAFT_KEY(userId, newPrivateNoteDraftScope(postId)),
      ];
      const threadPrefix = MESSAGE_DRAFT_KEY(userId, `note/${postId}/`);
      const keys = (await userKeys(userId)).filter((key) => {
        return wanted.includes(key) || key.startsWith(threadPrefix);
      });
      if (keys.length > 0) await storage.multiRemove(keys);
    } catch {
      // Same as `clear`.
    }
  }

  /** Sign-out: every draft of this user, and no more saves for them until `allowUser`. */
  async function clearAllForUser(userId: string): Promise<void> {
    signedOutUserIds.add(userId);
    try {
      const keys = await userKeys(userId);
      if (keys.length > 0) await storage.multiRemove(keys);
    } catch {
      // Same as `clear`.
    }
  }

  /** Called when a user signs in, so their drafts save again. */
  function allowUser(userId: string): void {
    signedOutUserIds.delete(userId);
  }

  return { save, load, clear, clearForPost, clearAllForUser, allowUser };
}

export type DraftStore = ReturnType<typeof createDraftStore>;
