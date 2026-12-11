import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

import { SEED_PROJECT_ID, SEED_STORAGE_BUCKET, type SeedContext } from './types';

const REQUIRED_EMULATORS = [
  'FIREBASE_AUTH_EMULATOR_HOST',
  'FIRESTORE_EMULATOR_HOST',
  'FIREBASE_STORAGE_EMULATOR_HOST',
] as const;

function isLocalEmulatorHost(host: string): boolean {
  const hostname = host.split(':')[0];
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

/**
 * Refuses to run unless every Firebase service the seed touches points at a local
 * emulator. This runs before the Admin SDK initializes, so the seed can never write
 * to the real `angelia-020726` project.
 */
export function assertLocalEmulators(): void {
  const invalid = REQUIRED_EMULATORS.filter((name) => {
    const value = process.env[name];
    return !value || !isLocalEmulatorHost(value);
  });

  if (invalid.length > 0) {
    throw new Error(
      `Seeding is restricted to local Firebase emulators. Set local values for: ${invalid.join(', ')}.`,
    );
  }
}

export function createSeedContext(now = Date.now()): SeedContext {
  assertLocalEmulators();

  const projectId = process.env.GCLOUD_PROJECT ?? SEED_PROJECT_ID;
  const app = getApps()[0] ?? initializeApp({ projectId, storageBucket: SEED_STORAGE_BUCKET });

  return {
    auth: getAuth(app),
    firestore: getFirestore(app),
    bucket: getStorage(app).bucket(),
    projectId,
    now,
  };
}

/** Wipes every Firestore document and Auth user in the emulators (never production). */
export async function resetEmulatorData(context: SeedContext): Promise<void> {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const response = await fetch(
    `http://${firestoreHost}/emulator/v1/projects/${context.projectId}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    throw new Error(`Could not clear Firestore emulator data: ${response.statusText}`);
  }

  let pageToken: string | undefined;
  do {
    const page = await context.auth.listUsers(1000, pageToken);
    const uids = page.users.map((user) => { return user.uid; });
    if (uids.length > 0) {
      await context.auth.deleteUsers(uids);
    }
    pageToken = page.pageToken;
  } while (pageToken);
}
