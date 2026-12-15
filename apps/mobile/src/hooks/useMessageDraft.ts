import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { AppState } from 'react-native';
import { useAppSelector } from '@/store/hooks';
import { selectPostById } from '@/store/slices/postsSlice';
import { isConfirmedGone, messageDrafts } from '@/lib/drafts';
import { useToast } from '@/hooks/useToast';
import { getPost } from '@/services/firebase/firestore';
import type { Message, PendingMessageImage } from '@/models/types';

/** Typing pauses this long before the draft is written (leaving the screen writes it at once). */
const SAVE_DEBOUNCE_MS = 400;

interface UseMessageDraftOptions {
  /** The signed-in user; drafts are theirs alone. Null (or demo mode) keeps nothing. */
  userId: string | null | undefined;
  /** Which composer: see `lib/drafts` (`conversationDraftScope`, ...). Null keeps nothing. */
  scope: string | null | undefined;
  /** False while the composer isn't on screen (a sheet that stays mounted): drafts reload when it opens. */
  enabled?: boolean;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  /** The composer's attachments, and how to put restored ones back. Omit for text-only composers. */
  images?: PendingMessageImage[];
  restoreImages?: (images: PendingMessageImage[]) => void;
  /** The conversation's reply target, restored once `messages` has it (a still-empty list keeps it waiting). */
  replyTo?: Message | null;
  setReplyTo?: (message: Message) => void;
  messages?: Message[];
  messagesLoaded?: boolean;
  /** True while editing a sent message: an edit is not a draft, so nothing is saved. */
  paused?: boolean;
}

/**
 * Keeps a composer's unsent message on the device: restores it on entry, saves it as the person
 * types (debounced), when they leave and when the app goes to the background, and removes it when
 * it's sent, emptied or discarded. The screen keeps owning the text, images and reply state; this
 * only reads them and puts a restored draft back through the setters it is given.
 */
export function useMessageDraft({
  userId,
  scope,
  enabled = true,
  text,
  setText,
  images,
  restoreImages,
  replyTo = null,
  setReplyTo,
  messages,
  messagesLoaded = true,
  paused = false,
}: UseMessageDraftOptions) {
  const { addToast } = useToast();
  const active = Boolean(enabled && userId && scope);
  const [hydrated, setHydrated] = useState(false);
  // A restored reply target waits here until `messages` can say whether it still exists.
  const [pendingReplyId, setPendingReplyId] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const discardedRef = useRef(false);
  const pendingReplyIdRef = useRef<string | null>(null);
  const latestRef = useRef({ text, images, replyToId: replyTo?.id ?? null });
  latestRef.current = { text, images, replyToId: replyTo?.id ?? null };
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    hydratedRef.current = hydrated;
  }, [hydrated]);

  const persist = useCallback((forUserId: string, forScope: string) => {
    if (!hydratedRef.current || pausedRef.current || discardedRef.current) return;
    const latest = latestRef.current;
    void messageDrafts.save(forUserId, forScope, {
      text: latest.text,
      images: latest.images,
      replyToId: latest.replyToId ?? pendingReplyIdRef.current,
    });
  }, []);

  // Restore on entry (and again for a different thread or when the composer reopens).
  useEffect(() => {
    hydratedRef.current = false;
    discardedRef.current = false;
    pendingReplyIdRef.current = null;
    setHydrated(false);
    setPendingReplyId(null);
    if (!userId || !scope || !enabled) return undefined;

    let cancelled = false;
    void messageDrafts.loadWithNotice(userId, scope).then(({ draft, droppedAttachments }) => {
      if (cancelled) return;
      if (droppedAttachments > 0) {
        addToast({
          type: 'info',
          description: 'The rest of your draft is still here.',
          title: droppedAttachments === 1
            ? "A photo from your draft isn't on this phone anymore."
            : "Some photos from your draft aren't on this phone anymore.",
        });
      }
      if (draft) {
        // Anything typed while this was loading wins over the saved text.
        setText((current) => (current.trim() ? current : draft.text));
        if (draft.images && draft.images.length > 0) restoreImages?.(draft.images);
        if (draft.replyToId) {
          pendingReplyIdRef.current = draft.replyToId;
          setPendingReplyId(draft.replyToId);
        }
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
    // `setText` and `restoreImages` are stable; restoring must not rerun when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, scope, enabled]);

  // Put the restored reply target back if its message is still there; otherwise drop just that.
  useEffect(() => {
    if (!hydrated || !pendingReplyId || !messagesLoaded) return;
    const target = messages?.find((message) => message.id === pendingReplyId);
    // An empty list may be a first or failed snapshot, not proof the message is gone: keep waiting.
    if (!target && !(messages && messages.length > 0)) return;
    pendingReplyIdRef.current = null;
    setPendingReplyId(null);
    if (target && !latestRef.current.replyToId) setReplyTo?.(target);
  }, [hydrated, pendingReplyId, messagesLoaded, messages, setReplyTo]);

  // Save shortly after typing stops.
  const replyToId = replyTo?.id ?? null;
  useEffect(() => {
    if (!active || !hydrated || paused || !userId || !scope) return undefined;
    const timer = setTimeout(() => persist(userId, scope), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [active, hydrated, paused, userId, scope, text, images, replyToId, persist]);

  // Save at once on leaving (unmount, a different thread, the composer closing) and when the app
  // goes to the background, so a fast Back or an update restart doesn't lose the last keystrokes.
  useEffect(() => {
    if (!active || !userId || !scope) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') persist(userId, scope);
    });
    return () => {
      subscription.remove();
      persist(userId, scope);
    };
  }, [active, userId, scope, persist]);

  /**
   * Call as the composer empties for a new message: the saved draft goes at once. Waiting for the
   * server would be wrong offline, where Firestore queues the write and never rejects it, so the
   * sent text came back as a draft and could be sent twice. A send that does fail puts the text
   * back in the composer, which saves it again; anything typed while it is pending saves as usual.
   */
  const beginSend = useCallback(() => {
    if (userId && scope) void messageDrafts.clear(userId, scope);
  }, [userId, scope]);

  /** Removes the saved draft. The composer's own state is the screen's to reset. */
  const clearDraft = useCallback(async () => {
    if (userId && scope) await messageDrafts.clear(userId, scope);
  }, [userId, scope]);

  /** The thread is gone: remove the draft and don't write it back when the screen closes. */
  const discardDraft = useCallback(async () => {
    discardedRef.current = true;
    await clearDraft();
  }, [clearDraft]);

  return { beginSend, clearDraft, discardDraft };
}

/**
 * When the store has no such post (after posts have loaded), asks the server before removing
 * anything: the post's drafts (conversation, private notes, the new-note sheet) go only if it
 * says the post doesn't exist or this person may no longer read it. The store alone proves
 * nothing: connection posts arrive after own posts, and a Circle change reloads them. Offline or
 * any other failure keeps the drafts, and so does a post that exists (even past its expiry).
 * Never time-based.
 */
export function useClearDraftsWhenPostIsGone(postId: string | null | undefined) {
  const userId = useAppSelector((state) => state.users.currentUser?.id);
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const postsLoaded = useAppSelector((state) => state.posts.loaded);
  const postExists = useAppSelector((state) => selectPostById(state, postId ?? '') != null);

  useEffect(() => {
    if (!postId || !userId || isDemo) return undefined;
    // The post is there (again): lift any earlier "gone" block, e.g. after being re-added to a Circle.
    if (postExists) {
      messageDrafts.allowPost(userId, postId);
      return undefined;
    }
    if (!postsLoaded) return undefined;
    let cancelled = false;
    void isConfirmedGone(() => getPost(postId)).then((gone) => {
      if (gone && !cancelled) void messageDrafts.clearForPost(userId, postId);
    });
    return () => {
      cancelled = true;
    };
  }, [postId, userId, isDemo, postsLoaded, postExists]);
}
