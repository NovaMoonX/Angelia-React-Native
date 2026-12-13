import { useEffect, useState } from 'react';
import { subscribeToAccountDeletionRequest } from '@/services/firebase/firestore';
import type { AccountDeletionRequest } from '@/models/types';

/**
 * The signed-in user's account deletion request (`accountDeletionRequests/{uid}`), live.
 * `request` is `null` when they never made one; `loaded` is false until the first answer, so
 * screens don't flash the wrong state. Pass `null` (demo mode, signed out) to skip listening.
 */
export function useAccountDeletionRequest(uid: string | null): {
  request: AccountDeletionRequest | null;
  loaded: boolean;
} {
  const [state, setState] = useState<{ uid: string | null; request: AccountDeletionRequest | null; loaded: boolean }>({
    uid: null,
    request: null,
    loaded: false,
  });

  useEffect(() => {
    if (!uid) return undefined;
    return subscribeToAccountDeletionRequest(
      uid,
      (request) => { setState({ uid, request, loaded: true }); },
      // Fail closed: show no request rather than crash (the cancel button simply doesn't appear).
      () => { setState({ uid, request: null, loaded: true }); },
    );
  }, [uid]);

  if (!uid || state.uid !== uid) return { request: null, loaded: false };
  return { request: state.request, loaded: state.loaded };
}
