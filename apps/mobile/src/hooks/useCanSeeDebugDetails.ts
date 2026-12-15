import { useSyncExternalStore } from 'react';
import { getDebugAccess, subscribeToDebugAccess } from '@/lib/debugProfiles/debugAccess';
import { canSeeDebugDetails } from '@/lib/debugProfiles/debugProfiles';

/**
 * Whether errors offer "Details" (the copyable debug report): development builds, the admin, and
 * people the admin listed on the website. When nobody is signed in (the sign-in screen), the phone's last
 * answer for a signed-in account stands, so a tester sees Details on a sign-in failure. Works outside every provider, so the crash screen can use it.
 */
export function useCanSeeDebugDetails(): boolean {
  const access = useSyncExternalStore(subscribeToDebugAccess, getDebugAccess);
  return canSeeDebugDetails({
    isDevBuild: __DEV__,
    isAdmin: access.isAdmin,
    isListed: access.isListed,
    signedIn: access.uid !== null,
    deviceAnswer: access.deviceAnswer,
  });
}
