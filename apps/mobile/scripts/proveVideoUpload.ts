import { randomBytes } from 'node:crypto';

import {
  buildResumableUploadHeaders,
  startResumableUpload,
  storageBaseUrl,
} from '../src/lib/media/resumableUpload';
import { assertLocalEmulators } from './seeds/client';
import { SEED_PROJECT_ID, SEED_STORAGE_BUCKET } from './seeds/types';

/**
 * Proves, against the local Firebase emulators only, that the app's background upload
 * (`uploadPostMedia` in src/services/firebase/storage.ts) stores a video with its real content
 * type and passes storage.rules, and that the old raw `uploadType=media` POST did not.
 *
 * It runs the same code the app runs for the start request (src/lib/media/resumableUpload.ts),
 * as a freshly created emulator user who is the author of a fresh post.
 *
 * Usage (from apps/mobile, emulators running, see SEEDING.md): `npm run test:storage-upload`.
 */

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '';
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '';
const projectId = process.env.GCLOUD_PROJECT ?? SEED_PROJECT_ID;
const bucket = SEED_STORAGE_BUCKET;

const [storageHostName, storagePort] = storageHost.split(':');
const baseUrl = storageBaseUrl({ host: storageHostName, port: Number(storagePort) });

let failures = 0;
function check(label: string, ok: boolean, detail: string): void {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  (${detail})`);
}

async function createUser(): Promise<{ uid: string; idToken: string }> {
  const response = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `upload-proof-${Date.now()}@angelia.test`,
        password: 'angelia-fixture',
        returnSecureToken: true,
      }),
    },
  );
  const json = (await response.json()) as { localId: string; idToken: string };
  return { uid: json.localId, idToken: json.idToken };
}

async function createPost(authorId: string): Promise<string> {
  const postId = `upload-proof-${Date.now()}`;
  const response = await fetch(
    `http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents/posts?documentId=${postId}`,
    {
      method: 'POST',
      // "owner" bypasses Firestore rules in the emulator: this is only fixture setup.
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({
        fields: { authorId: { stringValue: authorId }, status: { stringValue: 'uploading' } },
      }),
    },
  );
  if (!response.ok) throw new Error(`Could not create the fixture post: ${response.status}`);
  return postId;
}

async function storedContentType(path: string, idToken: string): Promise<string | null> {
  const response = await fetch(`${baseUrl}/v0/b/${bucket}/o/${encodeURIComponent(path)}`, {
    headers: { Authorization: `Firebase ${idToken}` },
  });
  if (!response.ok) return null;
  return ((await response.json()) as { contentType?: string }).contentType ?? null;
}

/** What the app used to do: one POST, the type only in the Content-Type header. */
async function oldRawUpload(path: string, mimeType: string, bytes: Uint8Array<ArrayBuffer>, idToken: string): Promise<number> {
  const response = await fetch(
    `${baseUrl}/v0/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(path)}`,
    { method: 'POST', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': mimeType }, body: bytes },
  );
  return response.status;
}

/** What the app does now: resumable start (type as metadata), then the bytes with `upload, finalize`. */
async function newResumableUpload(path: string, mimeType: string, bytes: Uint8Array<ArrayBuffer>, idToken: string): Promise<number> {
  const uploadUrl = await startResumableUpload({
    baseUrl,
    bucket,
    storagePath: path,
    mimeType,
    sizeBytes: bytes.length,
    idToken,
  });
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: buildResumableUploadHeaders(idToken),
    body: bytes,
  });
  return response.status;
}

async function main(): Promise<void> {
  assertLocalEmulators();
  console.log(`Emulators: auth ${authHost}, firestore ${firestoreHost}, storage ${storageHost}; project ${projectId}\n`);

  const { uid, idToken } = await createUser();
  const postId = await createPost(uid);
  const bytes = new Uint8Array(
    Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.from('isom', 'ascii'), randomBytes(512 * 1024)]),
  );

  // 1. What each upload is stored as, on a path with no content-type rule (the avatar path).
  const avatarOld = `avatars/${uid}/old.mp4`;
  const avatarNew = `avatars/${uid}/new.mp4`;
  const oldAvatarStatus = await oldRawUpload(avatarOld, 'video/mp4', bytes, idToken);
  const newAvatarStatus = await newResumableUpload(avatarNew, 'video/mp4', bytes, idToken);
  const oldType = await storedContentType(avatarOld, idToken);
  const newType = await storedContentType(avatarNew, idToken);
  console.log('Stored content type, on a path with no type rule:');
  check('old raw POST is stored as octet-stream', oldType === 'application/octet-stream', `status ${oldAvatarStatus}, stored ${oldType}`);
  check('new resumable upload is stored as video/mp4', newType === 'video/mp4', `status ${newAvatarStatus}, stored ${newType}`);

  // 2. The real post-media path, under the 200 MB / image|video|audio rule.
  console.log('\nPost media path (storage.rules isPostMediaUpload):');
  const oldPath = `posts/${postId}/old.mp4`;
  const newPath = `posts/${postId}/new.mp4`;
  const oldStatus = await oldRawUpload(oldPath, 'video/mp4', bytes, idToken);
  check('old raw POST is refused by the rules', oldStatus === 403, `status ${oldStatus}, stored ${await storedContentType(oldPath, idToken)}`);
  const newStatus = await newResumableUpload(newPath, 'video/mp4', bytes, idToken);
  check('new resumable upload passes the rules', newStatus === 200, `status ${newStatus}`);
  const storedType = await storedContentType(newPath, idToken);
  check('stored object has the real content type', storedType === 'video/mp4', `contentType ${storedType}`);

  // 3. The rule still bites: a non-media type through the new path is refused.
  const pdfStatus = await newResumableUpload(`posts/${postId}/doc.pdf`, 'application/pdf', bytes, idToken);
  check('a non-media type is still refused', pdfStatus === 403, `status ${pdfStatus}`);

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
