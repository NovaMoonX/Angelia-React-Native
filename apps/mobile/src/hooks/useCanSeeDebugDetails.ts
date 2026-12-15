import { useSyncExternalStore } from 'react';
import { getDebugAccess, subscribeToDebugAccess } from '@/lib/debugProfiles/debugAccess';
import { canSeeDebugDetails } from '@/lib/debugProfiles/debugProfiles';

/**
 * Whether errors offer "Details" (the copyable debug report): development builds, the admin, and
 * people the admin listed on the website. Works outside every provider, so the crash screen can use it.
 */
export function useCanSeeDebugDetails(): boolean {
  const access = useSyncExternalStore(subscribeToDebugAccess, getDebugAccess);
  return canSeeDebugDetails({ isDevBuild: __DEV__, isAdmin: access.isAdmin, isListed: access.isListed });
}
