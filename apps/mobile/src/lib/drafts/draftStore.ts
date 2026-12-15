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

/** What every note-thread scope of one post starts with (for "any thread of this post has a draft"). */
function privateNoteThreadDraftScopePrefix(postId: string): string {
  return privateNoteThreadDraftScope(postId, '');
}

/** Whether the post's conversation composer holds a saved draft. `scopes` comes from `scopesWithDrafts`. */
export function hasConversationDraft(scopes: ReadonlySet<string>, postId: string): boolean {
  return scopes.has(conversationDraftScope(postId));
}

/** Whether the post's "new private note" sheet holds a saved draft. */
export function hasNewPrivateNoteDraft(scopes: ReadonlySet<string>, postId: string): boolean {
  return scopes.has(newPrivateNoteDraftScope(postId));
}

/** Whether any of the post's private note threads holds a saved draft. */
export function hasAnyPrivateNoteThreadDraft(scopes: ReadonlySet<string>, postId: string): boolean {
  const prefix = privateNoteThreadDraftScopePrefix(postId);
  for (const scope of scopes) {
    if (scope.startsWith(prefix)) return true;
  }
  return false;
}

/** Whether one private note thread holds a saved draft. */
export function hasPrivateNoteThreadDraft(scopes: ReadonlySet<string>, postId: string, noteId: string): boolean {
  return scopes.has(privateNoteThreadDraftScope(postId, noteId));
}

/** The post a draft scope belongs to. */
function postIdOfScope(scope: string): string | null {
  const [kind, postId] = scope.split('/');
  return (kind === 'conversation' || kind === 'new_note' || kind === 'note') && postId ? postId : null;
}

/** What a direct server read of a post or note came back with. */
export type ServerReadOutcome =
  | { status: 'exists' }
  | { status: 'missing' }
  | { status: 'error'; error: unknown };

function isPermissionDenied(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const text = `${typeof code === 'string' ? code : ''} ${error instanceof Error ? error.message : ''}`.toLowerCase();
  return text.includes('permission-denied') || text.includes('permission_denied');
}

/**
 * Whether a read of a post or note proves it is gone for this person, so its drafts can go:
 * only when the server says it doesn't exist or no longer lets them read it. Any other failure
 * (offline, timeout, unknown) proves nothing, and a document that exists keeps its drafts, even
 * a post past its expiry (it is invisible and harmless, and sign-out removes it).
 */
export function shouldClearDraftsAfterRead(outcome: ServerReadOutcome): boolean {
  if (outcome.status === 'missing') return true;
  if (outcome.status === 'error') return isPermissionDenied(outcome.error);
  return false;
}

/**
 * Runs `read` (a fetch that resolves to the document, to `null` when the server confirms it
 * doesn't exist, and throws when it can't tell) and applies `shouldClearDraftsAfterRead`.
 */
export async function isConfirmedGone(read: () => Promise<unknown | null>): Promise<boolean> {
  try {
    const found = await read();
    // Deleting a post only marks it (`markedForDeletionAt`) until a Function removes it: to the person it is gone.
    const markedForDeletion =
      typeof found === 'object' && found !== null && (found as { markedForDeletionAt?: unknown }).markedForDeletionAt != null;
    return shouldClearDraftsAfterRead(found == null || markedForDeletion ? { status: 'missing' } : { status: 'exists' });
  } catch (error) {
    return shouldClearDraftsAfterRead({ status: 'error', error });
  }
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
  // Posts confirmed gone this session ("userId|postId"): a screen closing on one mustn't write back.
  // Lifted by `allowPost` once the post is seen again.
  const gonePosts = new Set<string>();
  // Screens showing a "Draft" tag listen here, so the tag appears and goes as drafts change.
  const listeners = new Set<() => void>();

  /** Calls `listener` after every save, clear or removal that changed what is stored. Returns how to stop. */
  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // One listener's failure must not stop the others or the write that triggered it.
      }
    }
  }

  async function userKeys(userId: string): Promise<string[]> {
    const prefix = MESSAGE_DRAFT_KEY_PREFIX(userId);
    const keys = await storage.getAllKeys();
    return keys.filter((key) => key.startsWith(prefix));
  }

  /** Writes the draft, or removes it when it holds nothing. Never throws. */
  async function save(userId: string, scope: string, draft: MessageDraftInput): Promise<void> {
    if (signedOutUserIds.has(userId)) return;
    const postId = postIdOfScope(scope);
    if (postId && gonePosts.has(`${userId}|${postId}`)) return;
    const key = MESSAGE_DRAFT_KEY(userId, scope);
    try {
      if (isDraftEmpty(draft)) {
        const existed = (await storage.getItem(key)) !== null;
        await storage.removeItem(key);
        if (existed) notify();
        return;
      }
      const stored: MessageDraft = {
        text: draft.text,
        replyToId: draft.replyToId ?? null,
        images: draft.images ?? [],
        updatedAt: now(),
      };
      // Only a draft that is new tells the "Draft" tags anything: typing rewrites the same key
      // every few hundred milliseconds and must not make every listener re-scan storage.
      const existed = (await storage.getItem(key)) !== null;
      await storage.setItem(key, JSON.stringify(stored));
      if (!existed) notify();
    } catch {
      // A draft that can't be saved is not worth interrupting the person for.
    }
  }

  /**
   * The saved draft, with attachments whose files are gone dropped (the rest stay), and how many
   * were dropped so the screen can say so. `draft` is null when there is none or nothing is left.
   */
  async function loadWithNotice(
    userId: string,
    scope: string,
  ): Promise<{ draft: MessageDraft | null; droppedAttachments: number }> {
    if (signedOutUserIds.has(userId)) return { draft: null, droppedAttachments: 0 };
    const key = MESSAGE_DRAFT_KEY(userId, scope);
    try {
      const draft = parseDraft(await storage.getItem(key));
      if (!draft) return { draft: null, droppedAttachments: 0 };
      const checks = await Promise.all(
        (draft.images ?? []).map((image) => fileExists(image.uri).catch(() => false)),
      );
      const images = (draft.images ?? []).filter((_, index) => checks[index]);
      const droppedAttachments = (draft.images ?? []).length - images.length;
      const restored: MessageDraft = { ...draft, images };
      if (isDraftEmpty(restored)) {
        await storage.removeItem(key);
        notify();
        return { draft: null, droppedAttachments };
      }
      return { draft: restored, droppedAttachments };
    } catch {
      return { draft: null, droppedAttachments: 0 };
    }
  }

  /** The saved draft with missing attachments dropped; null when there is none or nothing is left. */
  async function load(userId: string, scope: string): Promise<MessageDraft | null> {
    return (await loadWithNotice(userId, scope)).draft;
  }

  async function clear(userId: string, scope: string): Promise<void> {
    try {
      const key = MESSAGE_DRAFT_KEY(userId, scope);
      const existed = (await storage.getItem(key)) !== null;
      await storage.removeItem(key);
      if (existed) notify();
    } catch {
      // Nothing more to do: the next save or clear replaces or removes it.
    }
  }

  /** The post is confirmed gone: its conversation, new-note and note-thread drafts go with it. */
  async function clearForPost(userId: string, postId: string): Promise<void> {
    gonePosts.add(`${userId}|${postId}`);
    try {
      const wanted = [
        MESSAGE_DRAFT_KEY(userId, conversationDraftScope(postId)),
        MESSAGE_DRAFT_KEY(userId, newPrivateNoteDraftScope(postId)),
      ];
      const threadPrefix = MESSAGE_DRAFT_KEY(userId, `note/${postId}/`);
      const keys = (await userKeys(userId)).filter((key) => {
        return wanted.includes(key) || key.startsWith(threadPrefix);
      });
      if (keys.length > 0) {
        await storage.multiRemove(keys);
        notify();
      }
    } catch {
      // Same as `clear`.
    }
  }

  /**
   * The post is seen again (it is in the person's store), so its drafts save again. Confirmed
   * "gone" can be undone: someone re-added to a Circle can read the post once more.
   */
  function allowPost(userId: string, postId: string): void {
    gonePosts.delete(`${userId}|${postId}`);
  }

  /** Sign-out: every draft of this user, and no more saves for them until `allowUser`. */
  async function clearAllForUser(userId: string): Promise<void> {
    signedOutUserIds.add(userId);
    try {
      const keys = await userKeys(userId);
      if (keys.length > 0) {
        await storage.multiRemove(keys);
        notify();
      }
    } catch {
      // Same as `clear`.
    }
  }

  /**
   * The scopes (see the `...DraftScope` builders) this user has a stored draft for: what the
   * "Draft" tags read. Empty for a signed-out user, and when storage can't be read. Never throws.
   */
  async function scopesWithDrafts(userId: string): Promise<Set<string>> {
    if (signedOutUserIds.has(userId)) return new Set();
    try {
      const prefix = MESSAGE_DRAFT_KEY_PREFIX(userId);
      return new Set((await userKeys(userId)).map((key) => key.slice(prefix.length)));
    } catch {
      return new Set();
    }
  }

  /** Called when a user signs in, so their drafts save again. */
  function allowUser(userId: string): void {
    signedOutUserIds.delete(userId);
    for (const key of [...gonePosts]) {
      if (key.startsWith(`${userId}|`)) gonePosts.delete(key);
    }
  }

  return { save, load, loadWithNotice, clear, clearForPost, allowPost, clearAllForUser, allowUser, scopesWithDrafts, subscribe };
}

export type DraftStore = ReturnType<typeof createDraftStore>;
