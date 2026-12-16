import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRecentGifSearches, saveRecentGifSearches } from '@/lib/gif/recentSearchStorage';
import { addRecentSearch, mergeLoadedRecentSearches, removeRecentSearch, shownRecentSearches } from '@/lib/gif/recentSearches';

/**
 * The GIF picker's recent searches for one person: loaded from the device when the picker opens,
 * and saved back after every change. `userId` null (signed out, or demo mode) keeps them only while
 * the picker is open, never on disk. Storage failures never reach the screen.
 */
export function useRecentGifSearches(userId: string | null) {
  // Everything kept (up to 10); the picker shows the newest 8 (`searches`).
  const [stored, setStored] = useState<string[]>([]);
  const storedRef = useRef<string[]>([]);
  // Whether the first read has finished: until it has, changes are held in memory and merged with
  // what was saved (`removedRef` lists the searches removed meanwhile), then saved once.
  const loadedRef = useRef(false);
  const changedRef = useRef(false);
  const removedRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    loadedRef.current = false;
    changedRef.current = false;
    removedRef.current = [];
    storedRef.current = [];
    setStored([]);
    if (userId) {
      void loadRecentGifSearches(userId).then((loaded) => {
        if (cancelled) return;
        const merged = mergeLoadedRecentSearches(loaded, storedRef.current, removedRef.current);
        loadedRef.current = true;
        storedRef.current = merged;
        setStored(merged);
        if (changedRef.current) void saveRecentGifSearches(userId, merged);
      });
    }
    return () => { cancelled = true; };
  }, [userId]);

  const commit = useCallback((next: string[]) => {
    changedRef.current = true;
    storedRef.current = next;
    setStored(next);
    // Saving is also refused for a person who has signed out (see `recentSearchStorage`).
    if (userId && loadedRef.current) void saveRecentGifSearches(userId, next);
  }, [userId]);

  /** Puts a search first (moving it up when it is already there). Too short to keep: ignored. */
  const record = useCallback((term: string) => {
    const current = storedRef.current;
    const next = addRecentSearch(current, term);
    const unchanged = next.length === current.length && next.every((item, index) => item === current[index]);
    if (!unchanged) commit(next);
  }, [commit]);

  const remove = useCallback((term: string) => {
    if (!loadedRef.current) removedRef.current = [...removedRef.current, term];
    commit(removeRecentSearch(storedRef.current, term));
  }, [commit]);

  return { searches: shownRecentSearches(stored), record, remove };
}
