import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';

export { FIXTURE_PASSWORD, FIXTURE_USERS } from '../../src/lib/dev/fixtureAccounts';

/** Same project id as the app's google-services.json / GoogleService-Info.plist, so emulator
 * Auth tokens, Firestore rules and the seed all share one project identity. */
export const SEED_PROJECT_ID = 'angelia-020726';

/** The app's Storage bucket (STORAGE_BUCKET in GoogleService-Info.plist); on the emulator only the name matters. */
export const SEED_STORAGE_BUCKET = 'angelia-020726.firebasestorage.app';

export type SeedScope = 'all' | 'core' | 'activity' | 'feed' | 'circles' | 'reactions-scale';

export interface SeedContext {
  auth: Auth;
  firestore: Firestore;
  bucket: ReturnType<Storage['bucket']>;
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
