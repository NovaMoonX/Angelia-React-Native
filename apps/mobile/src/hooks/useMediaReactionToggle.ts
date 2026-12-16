import { useCallback, useRef, useState } from 'react';
import { buildMediaReactionKey, type MediaReactionChoice } from '@/lib/reaction/mediaReaction';

/**
 * What identifies one GIF reaction being written: the post or message it is on, and the GIF's
 * `klipy:<providerId>` key. Pass the same scope the sheet reads (`isPending`) as the one that was toggled.
 */
export function mediaReactionPendingKey(scopeId: string, gifOrKey: MediaReactionChoice | string): string {
  const key = typeof gifOrKey === 'string' ? gifOrKey : buildMediaReactionKey(gifOrKey.source, gifOrKey.providerId);
  return `${scopeId}:${key}`;
}

/**
 * One pending pattern for every screen that opens the GIF reaction sheet. `run` wraps a toggle
 * (the thunk dispatch and its error toast): while it is in flight for a key, a second press of the same
 * GIF is ignored (no toast), and `isPending(key)` tells the sheet to show its "Updating…" state.
 * The reaction thunks refuse a second toggle of the same GIF until the first settles, so this keeps
 * the control honest about why a press did nothing.
 */
export function useMediaReactionToggle() {
  const inFlightRef = useRef(new Set<string>());
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(() => new Set());

  const run = useCallback(async <T>(pendingKey: string, task: () => Promise<T>): Promise<T | undefined> => {
    if (inFlightRef.current.has(pendingKey)) {
      return undefined;
    }
    inFlightRef.current.add(pendingKey);
    setInFlight(new Set(inFlightRef.current));
    try {
      return await task();
    } finally {
      inFlightRef.current.delete(pendingKey);
      setInFlight(new Set(inFlightRef.current));
    }
  }, []);

  const isPending = useCallback((pendingKey: string) => inFlight.has(pendingKey), [inFlight]);

  return { run, isPending };
}
