import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ViewToken } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppSelector } from '@/store/hooks';
import { FEED_LAST_SEEN_TIMESTAMP_KEY, FEED_SEEN_POST_IDS_KEY } from '@/models/constants';
import {
  classifyNewPosts,
  firstVisitTimestamp,
  nextLastSeenTimestamp,
} from '@/lib/post/newPosts';
import type { Post } from '@/models/types';

/**
 * A pill only appears once its posts have stayed off screen this long. Right after posts land the
 * viewable range lags the list by a beat (FlashList reports viewability after the layout
 * settles), and a post that is about to be on screen must not flash a pill. Hiding is immediate.
 */
const SETTLE_MS = 450;
/** Most seen-post ids kept across launches (the newest ones). */
const MAX_REMEMBERED_SEEN_IDS = 500;

interface ViewableIds {
  firstId: string;
  lastId: string;
}

/** Holds `items` back until they have been non-empty for SETTLE_MS; empty clears at once. */
function useSettled(items: Post[]): Post[] {
  const [settled, setSettled] = useState<Post[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const idsKey = items.map((post) => post.id).join(',');
  const hasSettledRef = useRef(false);
  hasSettledRef.current = settled.length > 0;

  useEffect(() => {
    if (items.length === 0) {
      setSettled((prev) => (prev.length === 0 ? prev : []));
      return undefined;
    }
    if (hasSettledRef.current) {
      setSettled(items);
      return undefined;
    }
    const timer = setTimeout(() => setSettled(itemsRef.current), SETTLE_MS);
    return () => clearTimeout(timer);
    // Keyed on the ids, not the array: snapshots rebuild the array constantly at startup, and
    // restarting the timer on each would hold a real pill back until the stream went quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  return settled;
}

/**
 * Drives the feed's two directional "new posts" pills.
 *
 * Feed passes the whole sorted, filtered feed (`listPosts`, not just the loaded page) and wires
 * `onViewableChange` to a FlashList viewability callback. Posts count as seen the moment they are
 * viewable; the stored last-seen timestamp (AsyncStorage, device-only) advances once every newer
 * post in the list has been seen. See `src/lib/post/newPosts.ts` for the exact rules.
 */
export function useNewPostsPills(
  listPosts: Post[],
  { canAdvanceLastSeen = true }: { canAdvanceLastSeen?: boolean } = {},
) {
  const allPosts = useAppSelector((state) => state.posts.items);
  const postsLoaded = useAppSelector((state) => state.posts.loaded);
  const currentUserId = useAppSelector((state) => state.users.currentUser?.id ?? null);

  // null until AsyncStorage has been read; 0 means never stored (first-ever visit).
  const [lastSeenTimestamp, setLastSeenTimestamp] = useState<number | null>(null);
  const [seenIds, setSeenIds] = useState<ReadonlySet<string>>(() => new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const [viewable, setViewable] = useState<ViewableIds | null>(null);

  const persistLastSeen = useCallback((timestamp: number) => {
    setLastSeenTimestamp(timestamp);
    void AsyncStorage.setItem(FEED_LAST_SEEN_TIMESTAMP_KEY, String(timestamp)).catch(() => {});
  }, []);

  useEffect(() => {
    // Seen ids load with the timestamp (before any pill is computed), so posts seen in an earlier
    // session don't count as new again after a relaunch.
    Promise.all([
      AsyncStorage.getItem(FEED_LAST_SEEN_TIMESTAMP_KEY),
      AsyncStorage.getItem(FEED_SEEN_POST_IDS_KEY).catch(() => null),
    ])
      .then(([value, seenJson]) => {
        try {
          const stored: unknown = seenJson ? JSON.parse(seenJson) : [];
          if (Array.isArray(stored)) {
            for (const id of stored) {
              if (typeof id === 'string') seenIdsRef.current.add(id);
            }
            setSeenIds(new Set(seenIdsRef.current));
          }
        } catch {
          // A corrupt list just means nothing is remembered.
        }
        const parsed = value ? Number(value) : 0;
        setLastSeenTimestamp(Number.isFinite(parsed) ? parsed : 0);
        return null;
      })
      .catch(() => {
        // Storage unavailable: behave like a first visit rather than flagging every post.
        setLastSeenTimestamp(0);
      });
  }, []);

  // Remember what's been seen across launches: only ids of posts still newer than the stored
  // timestamp matter (older ones aren't new anyway), capped so the list can't grow without bound.
  useEffect(() => {
    // Wait for posts: filtering against a half-loaded list would drop remembered ids.
    if (lastSeenTimestamp === null || !postsLoaded) return;
    const keep = allPosts
      .filter((post) => post.timestamp > lastSeenTimestamp && seenIds.has(post.id))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_REMEMBERED_SEEN_IDS)
      .map((post) => post.id);
    void AsyncStorage.setItem(FEED_SEEN_POST_IDS_KEY, JSON.stringify(keep)).catch(() => {});
  }, [allPosts, lastSeenTimestamp, postsLoaded, seenIds]);

  // First-ever visit: every existing post counts as seen, so a fresh install gets no pills.
  useEffect(() => {
    if (lastSeenTimestamp !== 0 || !postsLoaded || currentUserId === null) return;
    const timestamp = firstVisitTimestamp(allPosts);
    if (timestamp !== null) persistLastSeen(timestamp);
  }, [lastSeenTimestamp, postsLoaded, currentUserId, allPosts, persistLastSeen]);

  // Marks posts seen without touching the viewable range (the second viewability rule, for posts
  // too tall to show half of themselves).
  const markSeen = useCallback((viewableItems: ViewToken[]) => {
    let added = false;
    for (const token of viewableItems) {
      const id = (token.item as { id?: unknown } | undefined)?.id;
      if (!token.isViewable || typeof id !== 'string' || seenIdsRef.current.has(id)) continue;
      seenIdsRef.current.add(id);
      added = true;
    }
    if (added) setSeenIds(new Set(seenIdsRef.current));
  }, []);

  // FlashList callback: everything viewable is seen; the viewable range gives the direction.
  const onViewableChange = useCallback((viewableItems: ViewToken[]) => {
    let first: { index: number; id: string } | null = null;
    let last: { index: number; id: string } | null = null;
    let addedSeen = false;
    for (const token of viewableItems) {
      const id = (token.item as { id?: unknown } | undefined)?.id;
      if (!token.isViewable || typeof id !== 'string' || token.index === null) continue;
      if (!seenIdsRef.current.has(id)) {
        seenIdsRef.current.add(id);
        addedSeen = true;
      }
      if (first === null || token.index < first.index) first = { index: token.index, id };
      if (last === null || token.index > last.index) last = { index: token.index, id };
    }
    if (addedSeen) setSeenIds(new Set(seenIdsRef.current));
    setViewable((prev) => {
      const next = first && last ? { firstId: first.id, lastId: last.id } : null;
      if (prev === next) return prev;
      if (prev && next && prev.firstId === next.firstId && prev.lastId === next.lastId) return prev;
      return next;
    });
  }, []);

  const context = useMemo(
    () =>
      currentUserId === null || lastSeenTimestamp === null
        ? null
        : { currentUserId, lastSeenTimestamp, seenIds },
    [currentUserId, lastSeenTimestamp, seenIds],
  );

  // Once every post newer than the stored timestamp has been seen, store the newest one.
  useEffect(() => {
    // With a filter on, posts it hides aren't in the list; advancing past them would skip them.
    if (!context || !canAdvanceLastSeen) return;
    const next = nextLastSeenTimestamp(listPosts, context);
    if (next !== null && next > context.lastSeenTimestamp) persistLastSeen(next);
  }, [canAdvanceLastSeen, context, listPosts, persistLastSeen]);

  const raw = useMemo(() => {
    const none = { above: [] as Post[], below: [] as Post[] };
    if (!context || !viewable) return none;
    // The range is kept as ids so it survives posts landing above it; an id that has left the
    // list (a filter change) means the range is stale until FlashList reports again.
    const firstIndex = listPosts.findIndex((post) => post.id === viewable.firstId);
    const lastIndex = listPosts.findIndex((post) => post.id === viewable.lastId);
    if (firstIndex < 0 || lastIndex < 0) return none;
    return classifyNewPosts(listPosts, context, { firstIndex, lastIndex });
  }, [context, listPosts, viewable]);

  const above = useSettled(raw.above);
  const below = useSettled(raw.below);

  return { above, below, onViewableChange, markSeen };
}
