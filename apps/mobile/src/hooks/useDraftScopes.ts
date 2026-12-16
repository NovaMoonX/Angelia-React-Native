import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAppSelector } from '@/store/hooks';
import { messageDrafts } from '@/lib/drafts';

const NO_SCOPES: ReadonlySet<string> = new Set();

function sameScopes(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const scope of a) {
    if (!b.has(scope)) return false;
  }
  return true;
}

/**
 * The scopes the signed-in user has a saved draft for, for the "Draft" tags on the entries that
 * lead to a composer (read them with the `has...Draft` helpers in `lib/drafts`). Reloads when the
 * screen mounts or gains focus and whenever a draft is saved or removed. Empty in demo mode (which
 * keeps no drafts) and when signed out. The returned set only changes when its contents do.
 */
export function useDraftScopes(): ReadonlySet<string> {
  const userId = useAppSelector((state) => state.users.currentUser?.id);
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const [scopes, setScopes] = useState<ReadonlySet<string>>(NO_SCOPES);
  // Only the latest load may set state, so a slow earlier read never overwrites a newer one.
  const loadIdRef = useRef(0);

  const reload = useCallback(() => {
    const loadId = ++loadIdRef.current;
    if (!userId || isDemo) {
      setScopes(NO_SCOPES);
      return;
    }
    void messageDrafts.scopesWithDrafts(userId).then((loaded) => {
      if (loadId !== loadIdRef.current) return;
      setScopes((current) => (sameScopes(current, loaded) ? current : loaded));
    });
  }, [userId, isDemo]);

  useFocusEffect(reload);

  useEffect(() => {
    reload();
    const unsubscribe = messageDrafts.subscribe(reload);
    return () => {
      unsubscribe();
      loadIdRef.current += 1;
    };
  }, [reload]);

  return scopes;
}
