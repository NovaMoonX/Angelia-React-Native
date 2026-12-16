import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRecentGifSearches, saveRecentGifSearches } from '@/lib/gif/recentSearchStorage';
import { addRecentSearch, removeRecentSearch, shownRecentSearches } from '@/lib/gif/recentSearches';

/**
 * The GIF picker's recent searches for one person: loaded from the device when the picker opens,
 * and saved back after every change. `userId` null (signed out, or demo mode) keeps them only while
 * the picker is open, never on disk. Storage failures never reach the screen.
 */
export function useRecentGifSearches(userId: string | null) {
  // Everything kept (up to 10); the picker shows the newest 8 (`searches`).
  const [stored, setStored] = useState<string[]>([]);
  const storedRef = useRef<string[]>([]);
  // Whether anything changed since the read began (then the merged list is saved once it's done).
  const changedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    changedRef.current = false;
    storedRef.current = [];
    setStored([]);
    if (userId) {
      void loadRecentGifSearches(userId).then((loaded) => {
        if (cancelled) return;
        // A search made before the read finished goes on top of what was already saved.
        const merged = [...storedRef.current].reverse().reduce(addRecentSearch, loaded);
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
    if (userId) void saveRecentGifSearches(userId, next);
  }, [userId]);

  /** Puts a search first (moving it up when it is already there). Too short to keep: ignored. */
  const record = useCallback((term: string) => {
    const current = storedRef.current;
    const next = addRecentSearch(current, term);
    const unchanged = next.length === current.length && next.every((item, index) => item === current[index]);
    if (!unchanged) commit(next);
  }, [commit]);

  const remove = useCallback((term: string) => {
    commit(removeRecentSearch(storedRef.current, term));
  }, [commit]);

  return { searches: shownRecentSearches(stored), record, remove };
}
