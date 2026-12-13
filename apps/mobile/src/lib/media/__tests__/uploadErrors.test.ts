import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyUploadError, describeUploadFailure } from '../uploadErrors';

describe('classifyUploadError', () => {
  it('treats a storage rules refusal as rules', () => {
    assert.equal(
      classifyUploadError(new Error('[storage/unauthorized] User is not authorized to perform the desired action.')),
      'rules',
    );
    assert.equal(classifyUploadError(new Error('Background upload failed with status 403')), 'rules');
  });

  it('treats network failures as offline', () => {
    assert.equal(classifyUploadError(new Error('[storage/retry-limit-exceeded] Max retry time exceeded.')), 'offline');
    assert.equal(classifyUploadError(new Error('[auth/network-request-failed] A network error occurred')), 'offline');
    assert.equal(classifyUploadError('The Internet connection appears to be offline.'), 'offline');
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

  it('anything else: a short apology with try again', () => {
    const failure = describeUploadFailure(new Error('Firestore exploded'));
    assert.equal(failure.message, "Couldn't upload your post.");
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
