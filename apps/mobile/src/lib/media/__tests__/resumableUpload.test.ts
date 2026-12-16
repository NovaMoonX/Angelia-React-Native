import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildResumableStartRequest,
  buildResumableUploadHeaders,
  FIREBASE_STORAGE_HOST,
  startResumableUpload,
  storageBaseUrl,
} from '../resumableUpload';

const input = {
  baseUrl: FIREBASE_STORAGE_HOST,
  bucket: 'angelia-020726.firebasestorage.app',
  storagePath: 'posts/p1/clip one.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 123456,
  idToken: 'tok',
};

describe('storageBaseUrl', () => {
  it('is the production host unless on the emulators', () => {
    assert.equal(storageBaseUrl(), 'https://firebasestorage.googleapis.com');
    assert.equal(storageBaseUrl(null), 'https://firebasestorage.googleapis.com');
    assert.equal(storageBaseUrl({ host: '10.0.2.2', port: 9209 }), 'http://10.0.2.2:9209');
  });
});

describe('buildResumableStartRequest', () => {
  it('starts a resumable upload that records the content type and length', () => {
    const { url, init } = buildResumableStartRequest(input);
    assert.equal(
      url,
      'https://firebasestorage.googleapis.com/v0/b/angelia-020726.firebasestorage.app/o?name=posts%2Fp1%2Fclip%20one.mp4',
    );
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['X-Goog-Upload-Protocol'], 'resumable');
    assert.equal(init.headers['X-Goog-Upload-Command'], 'start');
    assert.equal(init.headers['X-Goog-Upload-Header-Content-Length'], '123456');
    assert.equal(init.headers['X-Goog-Upload-Header-Content-Type'], 'video/mp4');
    assert.equal(init.headers.Authorization, 'Firebase tok');
    assert.deepEqual(JSON.parse(init.body), { name: 'posts/p1/clip one.mp4', contentType: 'video/mp4' });
  });
});

describe('buildResumableUploadHeaders', () => {
  it('sends the whole file from offset 0 and finalizes', () => {
    assert.deepEqual(buildResumableUploadHeaders('tok'), {
      Authorization: 'Firebase tok',
      'X-Goog-Upload-Command': 'upload, finalize',
      'X-Goog-Upload-Offset': '0',
    });
  });
});

describe('startResumableUpload', () => {
  const reply = (status: number, headers: Record<string, string>) =>
    (async () => new Response(null, { status, headers })) as unknown as typeof fetch;

  it('returns the upload URL Storage hands back', async () => {
    const url = await startResumableUpload(
      input,
      reply(200, { 'X-Goog-Upload-URL': 'https://example.test/up?id=1', 'X-Goog-Upload-Status': 'active' }),
    );
    assert.equal(url, 'https://example.test/up?id=1');
  });

  it('throws on a refusal or a reply with no upload URL', async () => {
    await assert.rejects(startResumableUpload(input, reply(403, {})), /status 403/);
    await assert.rejects(startResumableUpload(input, reply(200, {})), /upload URL/);
  });
});
