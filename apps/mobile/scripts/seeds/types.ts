import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

export { FIXTURE_PASSWORD, FIXTURE_USERS } from '../../src/lib/dev/fixtureAccounts';

/** Same project id as the app's google-services.json / GoogleService-Info.plist, so emulator
 * Auth tokens, Firestore rules and the seed all share one project identity. */
export const SEED_PROJECT_ID = 'angelia-020726';

export type SeedScope = 'all' | 'core' | 'activity' | 'feed' | 'circles' | 'reactions-scale';

export interface SeedContext {
  auth: Auth;
  firestore: Firestore;
  projectId: string;
  now: number;
}

export interface SeedResult {
  authUsers: number;
  firestoreDocuments: number;
}

export function combineSeedResults(...results: SeedResult[]): SeedResult {
  return results.reduce(
    (total, current) => {
      return {
        authUsers: total.authUsers + current.authUsers,
        firestoreDocuments: total.firestoreDocuments + current.firestoreDocuments,
      };
    },
    { authUsers: 0, firestoreDocuments: 0 },
  );
}

export const HOUR = 60 * 60 * 1000;
export const MINUTE = 60 * 1000;
