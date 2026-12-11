import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Publishes the app version gate in `appConfig/mobile` (see docs/ota-modals.md): devices on an
 * older version get the "update available" prompt. Run by the release workflow after the store
 * submissions for a NEW version succeed, so nobody is prompted for a build they can't install yet.
 *
 * env: APP_VERSION (e.g. 1.0.10, required), PLATFORMS (default "ios,android"),
 *      GOOGLE_APPLICATION_CREDENTIALS (service account with Firestore write access).
 * Set FIRESTORE_EMULATOR_HOST to try it against the local emulators.
 */
const PROJECT_ID = 'angelia-020726';
const version = process.env.APP_VERSION ?? '';
const platforms = (process.env.PLATFORMS ?? 'ios,android').split(',').map((p) => { return p.trim(); });

if (!/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`Set APP_VERSION to a semantic version like 1.0.10 (got "${version}").`);
}
if (platforms.some((p) => { return p !== 'ios' && p !== 'android'; })) {
  throw new Error(`PLATFORMS must be ios, android or both (got "${platforms.join(',')}").`);
}

const app = getApps()[0] ?? initializeApp(
  process.env.FIRESTORE_EMULATOR_HOST
    ? { projectId: PROJECT_ID }
    : { credential: applicationDefault(), projectId: PROJECT_ID },
);

async function main(): Promise<void> {
  const update: Record<string, string> = {};
  if (platforms.includes('ios')) update.iosVersion = version;
  if (platforms.includes('android')) update.androidVersion = version;

  await getFirestore(app).collection('appConfig').doc('mobile').set(update, { merge: true });
  console.log(`Published appConfig/mobile ${JSON.stringify(update)}${process.env.FIRESTORE_EMULATOR_HOST ? ' (emulator)' : ''}`);
}

main().then(() => { process.exit(0); }).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
