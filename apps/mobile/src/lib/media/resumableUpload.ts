/**
 * The Firebase Storage resumable-upload handshake, as the Firebase JS SDK does it
 * (`createResumableUpload` / `continueResumableUpload` in @firebase/storage), as pure functions.
 *
 * Why not a plain `POST ...?uploadType=media` with the type in `Content-Type`: Storage stores that
 * as `application/octet-stream`, which the post-media rule (`image|video|audio/*`) refuses after the
 * whole file has gone up. The resumable start request carries the type as metadata, so the object
 * is stored with its real type.
 *
 *   1. start:  POST {base}/v0/b/{bucket}/o?name={path}  with the type and length  -> X-Goog-Upload-URL
 *   2. bytes:  POST {X-Goog-Upload-URL}  with `upload, finalize` at offset 0 (the background task)
 */

export const FIREBASE_STORAGE_HOST = 'https://firebasestorage.googleapis.com';

export interface ResumableStartInput {
  /** `https://firebasestorage.googleapis.com`, or `http://host:port` for the Storage emulator. */
  baseUrl: string;
  bucket: string;
  /** Object path inside the bucket, e.g. `posts/{postId}/{fileName}`. */
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  idToken: string;
}

export interface ResumableRequest {
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: string };
}

export function storageBaseUrl(emulator?: { host: string; port: number } | null): string {
  return emulator ? `http://${emulator.host}:${emulator.port}` : FIREBASE_STORAGE_HOST;
}

/** Step 1: the request that starts the upload and sets the object's content type. */
export function buildResumableStartRequest(input: ResumableStartInput): ResumableRequest {
  const { baseUrl, bucket, storagePath, mimeType, sizeBytes, idToken } = input;
  return {
    url: `${baseUrl}/v0/b/${bucket}/o?name=${encodeURIComponent(storagePath)}`,
    init: {
      method: 'POST',
      headers: {
        // The SDK's scheme for a Firebase ID token.
        Authorization: `Firebase ${idToken}`,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(sizeBytes),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ name: storagePath, contentType: mimeType }),
    },
  };
}

/** Step 2: headers for sending the whole file in one request and finalizing the object. */
export function buildResumableUploadHeaders(idToken: string): Record<string, string> {
  return {
    Authorization: `Firebase ${idToken}`,
    'X-Goog-Upload-Command': 'upload, finalize',
    'X-Goog-Upload-Offset': '0',
  };
}

/** Runs step 1 and returns the URL the file bytes go to. Throws when Storage doesn't hand one back. */
export async function startResumableUpload(
  input: ResumableStartInput,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const request = buildResumableStartRequest(input);
  const response = await fetchImpl(request.url, request.init);
  if (!response.ok) {
    throw new Error(`Starting the upload failed with status ${response.status}`);
  }
  const uploadUrl = response.headers.get('X-Goog-Upload-URL');
  if (!uploadUrl || response.headers.get('X-Goog-Upload-Status') !== 'active') {
    throw new Error('Storage did not return an upload URL.');
  }
  return uploadUrl;
}
