import { getAuth } from '@react-native-firebase/auth';
import { getApp } from '@react-native-firebase/app';
import { getStorage, ref, putFile, getDownloadURL, deleteObject } from '@react-native-firebase/storage';
import {
  createUploadTask,
  getInfoAsync,
  FileSystemSessionType,
  FileSystemUploadType,
  type UploadProgressData,
} from 'expo-file-system/legacy';
import { retryWithBackoff } from '@/utils/retryWithBackoff';
import {
  buildResumableUploadHeaders,
  startResumableUpload,
  storageBaseUrl,
} from '@/lib/media/resumableUpload';
import { EMULATOR_PORTS, FIREBASE_EMULATOR_HOST, USE_FIREBASE_EMULATORS } from './emulators';
import type { MessageImage } from '@/models/types';

const UPLOAD_RULE_RETRY_DELAYS_MS = [250, 600, 1200];
const UPLOAD_PROGRESS_MIN_DELTA = 0.02;
const UPLOAD_PROGRESS_MIN_INTERVAL_MS = 250;

function isStorageUnauthorizedError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes('[storage/unauthorized]');
}

function isStorageObjectNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes('[storage/object-not-found]');
}

function getStoragePathFromDownloadUrl(downloadUrl: string): string {
  if (downloadUrl.startsWith('gs://')) {
    const withoutScheme = downloadUrl.replace(/^gs:\/\//, '');
    const firstSlash = withoutScheme.indexOf('/');
    if (firstSlash >= 0) {
      return withoutScheme.slice(firstSlash + 1);
    }
  }

  const parsed = new URL(downloadUrl);
  const objectSegment = '/o/';
  const objectIndex = parsed.pathname.indexOf(objectSegment);
  if (objectIndex < 0) {
    throw new Error('Invalid Firebase Storage URL');
  }

  const encodedPath = parsed.pathname.slice(objectIndex + objectSegment.length);
  if (!encodedPath) {
    throw new Error('Missing Firebase Storage object path');
  }

  return decodeURIComponent(encodedPath);
}

export async function uploadPostMedia(
  postId: string,
  fileUri: string,
  fileName: string,
  mimeType: string,
  onProgress?: (progress: number) => void,
): Promise<string> {
  const currentUser = getAuth().currentUser;
  if (!currentUser) {
    throw new Error('You need to be signed in before uploading media.');
  }

  // A file the phone no longer has can't be uploaded by either path below. Say so plainly (the
  // upload queue gives up on this error instead of retrying) rather than letting the native
  // fallback fail with its own error.
  // (Only file:// URIs: getInfoAsync wants a URI, and a bare path or another kind of URI is left to
  // the paths below rather than risk reading a file that is there as gone.)
  const isLocalFile = fileUri.startsWith('file://');
  const fileCheck = isLocalFile ? await getInfoAsync(fileUri).catch(() => null) : null;
  if (fileCheck && !fileCheck.exists) {
    throw new Error(`[storage/file-not-found] The file to upload is no longer on this phone: ${fileName}`);
  }

  const storagePath = `posts/${postId}/${fileName}`;
  const storageRef = ref(getStorage(), storagePath);
  let lastProgress = 0;
  let lastProgressAt = 0;

  const reportProgress = (next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    const now = Date.now();
    const shouldReport =
      clamped >= 1
      || clamped - lastProgress >= UPLOAD_PROGRESS_MIN_DELTA
      || now - lastProgressAt >= UPLOAD_PROGRESS_MIN_INTERVAL_MS;

    if (!shouldReport) {
      return;
    }

    lastProgress = clamped;
    lastProgressAt = now;
    onProgress?.(clamped);
  };

  // First attempt: native background-capable upload task.
  // This can continue more reliably when the app is backgrounded.
  // Two steps, as the Firebase SDK does it: a resumable "start" request that records the content
  // type (a raw `uploadType=media` POST is stored as application/octet-stream, which the post-media
  // storage rule refuses once the whole file is up), then the bytes to the URL it returns.
  try {
    const appOptions = getApp().options;
    const bucket = appOptions.storageBucket;
    if (!bucket) {
      throw new Error('Missing Firebase storage bucket configuration.');
    }

    const info = await getInfoAsync(fileUri);
    if (!info.exists || typeof info.size !== 'number' || info.size <= 0) {
      throw new Error('Could not read the size of the file to upload.');
    }

    const idToken = await currentUser.getIdToken();
    const uploadUrl = await startResumableUpload({
      baseUrl: storageBaseUrl(
        USE_FIREBASE_EMULATORS ? { host: FIREBASE_EMULATOR_HOST, port: EMULATOR_PORTS.storage } : null,
      ),
      bucket,
      storagePath,
      mimeType,
      sizeBytes: info.size,
      idToken,
    });

    const uploadTask = createUploadTask(
      uploadUrl,
      fileUri,
      {
        httpMethod: 'POST',
        headers: buildResumableUploadHeaders(idToken),
        uploadType: FileSystemUploadType.BINARY_CONTENT,
        sessionType: FileSystemSessionType.BACKGROUND,
      },
      (progressEvent: UploadProgressData) => {
        const expected = progressEvent.totalBytesExpectedToSend;
        if (!expected || expected <= 0) {
          return;
        }
        const fraction = progressEvent.totalBytesSent / expected;
        reportProgress(fraction);
      },
    );

    const response = await uploadTask.uploadAsync();
    if (!response || typeof response.status !== 'number') {
      throw new Error('Background upload returned no response.');
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Background upload failed with status ${response.status}`);
    }

    reportProgress(1);
    return await getDownloadURL(storageRef);
  } catch {
    // Fallback: Firebase native SDK putFile path.
    // Keeps uploads working if the background API path fails for any reason.
  }

  // Strip file:// prefix — putFile expects a bare file system path
  const localPath = fileUri.replace(/^file:\/\//, '');

  try {
    await retryWithBackoff(
      async () => {
        await putFile(storageRef, localPath, { contentType: mimeType });
      },
      UPLOAD_RULE_RETRY_DELAYS_MS,
      { shouldRetry: isStorageUnauthorizedError },
    );
  } catch (error) {
    throw error;
  }

  reportProgress(1);

  const downloadUrl = await getDownloadURL(storageRef);

  return downloadUrl;
}

/**
 * Uploads a local image file as the current user's profile avatar.
 * Stored at `avatars/{userId}/avatar.jpg` in Firebase Storage.
 * Returns the public download URL.
 */
export async function uploadUserAvatar(userId: string, fileUri: string): Promise<string> {
  if (!getAuth().currentUser) {
    throw new Error('You need to be signed in before uploading an avatar.');
  }

  const storageRef = ref(getStorage(), `avatars/${userId}/avatar.jpg`);

  // Strip file:// prefix — putFile expects a bare file system path
  const localPath = fileUri.replace(/^file:\/\//, '');

  await retryWithBackoff(
    async () => {
      await putFile(storageRef, localPath, { contentType: 'image/jpeg' });
    },
    UPLOAD_RULE_RETRY_DELAYS_MS,
    { shouldRetry: isStorageUnauthorizedError },
  );

  return getDownloadURL(storageRef);
}

export async function deletePostMediaByUrl(downloadUrl: string): Promise<void> {
  const currentUser = getAuth().currentUser;
  if (!currentUser) {
    throw new Error('You need to be signed in before removing media.');
  }

  const storagePath = getStoragePathFromDownloadUrl(downloadUrl);
  const storageRef = ref(getStorage(), storagePath);

  try {
    await retryWithBackoff(
      async () => {
        await deleteObject(storageRef);
      },
      UPLOAD_RULE_RETRY_DELAYS_MS,
      { shouldRetry: isStorageUnauthorizedError },
    );
  } catch (error) {
    if (isStorageObjectNotFoundError(error)) {
      return;
    }
    throw error;
  }
}

/**
 * Uploads a photo or GIF attached to a message and returns its download URL.
 * Uses the native SDK `putFile` only (no direct REST host), so it also works against the Storage
 * emulator. `path` is `posts/{postId}/messages/{uploaderId}/{fileName}` for a conversation or
 * `posts/{postId}/privateNotes/{noteId}/{uploaderId}/{fileName}` for a private-note thread.
 */
export async function uploadMessageImage(path: string, fileUri: string, mimeType: string): Promise<string> {
  if (!getAuth().currentUser) {
    throw new Error('You need to be signed in before uploading a photo.');
  }

  const storageRef = ref(getStorage(), path);
  // Strip file:// prefix — putFile expects a bare file system path
  const localPath = fileUri.replace(/^file:\/\//, '');

  await retryWithBackoff(
    async () => {
      await putFile(storageRef, localPath, { contentType: mimeType });
    },
    UPLOAD_RULE_RETRY_DELAYS_MS,
    { shouldRetry: isStorageUnauthorizedError },
  );

  return getDownloadURL(storageRef);
}

/**
 * Deletes message images from Storage. Best effort: a file that is already gone, or any other
 * failure, never throws (the post's deletion Cloud Function removes the whole folder anyway).
 */
export async function deleteMessageImages(images: MessageImage[]): Promise<void> {
  await Promise.all(
    images.map(async (image) => {
      if (!image.storagePath) {
        return;
      }
      try {
        await deleteObject(ref(getStorage(), image.storagePath));
      } catch {
        // Not found or any other failure: ignore (best effort).
      }
    }),
  );
}
