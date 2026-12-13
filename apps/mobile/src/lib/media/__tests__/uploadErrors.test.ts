import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyUploadError, describeUploadFailure, WAITING_FOR_CONNECTION_MESSAGE } from '../uploadErrors';

const GENERIC = "Couldn't upload your post.";

describe('classifyUploadError', () => {
  it('treats only storage/unauthorized as a rules refusal', () => {
    assert.equal(
      classifyUploadError(new Error('[storage/unauthorized] User is not authorized to perform the desired action.')),
      'rules',
    );
  });

  it('does not call other permission errors a rules refusal', () => {
    assert.equal(classifyUploadError(new Error('[storage/unauthenticated] User is not authenticated.')), 'other');
    assert.equal(classifyUploadError(new Error('[firestore/permission-denied] Missing or insufficient permissions.')), 'other');
    assert.equal(classifyUploadError(new Error('Background upload failed with status 403')), 'other');
  });

  it('a rules refusal of a post with no media is not about a file', () => {
    assert.equal(classifyUploadError(new Error('[storage/unauthorized] nope'), { hasMedia: false }), 'other');
    assert.equal(classifyUploadError(new Error('[storage/unauthorized] nope'), { hasMedia: true }), 'rules');
  });

  it('treats clear network failures as offline', () => {
    assert.equal(classifyUploadError(new Error('[storage/retry-limit-exceeded] Max retry time exceeded.')), 'offline');
    assert.equal(classifyUploadError(new Error('[auth/network-request-failed] A network error occurred')), 'offline');
    assert.equal(classifyUploadError('The Internet connection appears to be offline.'), 'offline');
  });

  it('timeouts are not offline (they spend a retry so a stuck upload cannot block the queue)', () => {
    assert.equal(classifyUploadError(new Error('The request timed out.')), 'other');
  });

  it('falls back to other, including for empty or odd values', () => {
    assert.equal(classifyUploadError(new Error('Background upload returned no response.')), 'other');
    assert.equal(classifyUploadError(undefined), 'other');
    assert.equal(classifyUploadError({}), 'other');
  });
});

describe('describeUploadFailure', () => {
  it('offline in the upload queue: the post will upload when they are back', () => {
    const failure = describeUploadFailure(new Error('[storage/retry-limit-exceeded]'), { queued: true });
    assert.equal(failure.message, "You're offline. Your post will upload when you're back.");
    assert.equal(failure.canRetry, true);
  });

  it('offline where nothing is kept: no promise, just try again', () => {
    const failure = describeUploadFailure(new Error('[storage/retry-limit-exceeded]'));
    assert.equal(failure.message, "You're offline. Check your connection, then try again.");
    assert.equal(failure.canRetry, true);
  });

  it('rules refusal: no retry, and no raw error text', () => {
    const failure = describeUploadFailure(new Error('[storage/unauthorized] nope'));
    assert.equal(failure.message, "This file is too large or isn't a supported type, so it wasn't posted.");
    assert.equal(failure.canRetry, false);
    assert.ok(!failure.message.includes('['));
  });

  it('permission errors that are not a rules refusal get the generic message with try again', () => {
    for (const raw of [
      '[firestore/permission-denied] Missing or insufficient permissions.',
      '[storage/unauthenticated] User is not authenticated.',
      'Background upload failed with status 403',
    ]) {
      const failure = describeUploadFailure(new Error(raw));
      assert.equal(failure.message, GENERIC, raw);
      assert.equal(failure.canRetry, true, raw);
    }
  });

  it('a text-only post refused by storage rules gets the generic message', () => {
    const failure = describeUploadFailure(new Error('[storage/unauthorized] nope'), { hasMedia: false });
    assert.equal(failure.message, GENERIC);
    assert.equal(failure.canRetry, true);
  });

  it('anything else: a short apology with try again', () => {
    const failure = describeUploadFailure(new Error('Firestore exploded'));
    assert.equal(failure.message, GENERIC);
    assert.equal(failure.canRetry, true);
  });

  it('words an edit differently', () => {
    assert.equal(describeUploadFailure(new Error('x'), { isEdit: true }).message, "Couldn't save your changes.");
    assert.equal(
      describeUploadFailure(new Error('network error'), { isEdit: true, queued: true }).message,
      "You're offline. Your changes will save when you're back.",
    );
  });
});

describe('WAITING_FOR_CONNECTION_MESSAGE', () => {
  it('tells the person the post is waiting and will upload on its own', () => {
    assert.equal(WAITING_FOR_CONNECTION_MESSAGE, "Waiting for a connection. Your post will upload when you're back.");
  });
});
