import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_MARK_ERROR_RETRIES,
  MAX_UPLOAD_RETRIES,
  applyJobFailure,
  decideAfterMarkErrorFailure,
  decideAfterPostCreateFailure,
  decideMissingPostSnapshot,
  decideAfterUploadFailure,
  decideQueuedPostState,
  isMissingFileError,
  isNotFoundError,
  removeJob,
} from '../uploadQueue';

const OFFLINE = new Error('[firestore/unavailable] The service is currently unavailable.');
const OTHER = new Error('Something else went wrong');
const NOT_FOUND = Object.assign(new Error('[firestore/not-found] Some requested document was not found.'), {
  code: 'firestore/not-found',
});

const MISSING_FILE = new Error('[storage/file-not-found] The specified file does not exist.');

const job = (postId: string, retries = 0) => ({ postId, retries });

describe('decideQueuedPostState', () => {
  it('drops a job whose post document is gone', () => {
    assert.equal(decideQueuedPostState(null), 'drop');
  });

  it('drops a job whose post is marked for deletion', () => {
    assert.equal(decideQueuedPostState({ markedForDeletionAt: 1_700_000_000_000 }), 'drop');
  });

  it('uploads for a live post, including documents written before the field existed', () => {
    assert.equal(decideQueuedPostState({ markedForDeletionAt: null }), 'upload');
    assert.equal(decideQueuedPostState({}), 'upload');
  });
});

describe('decideMissingPostSnapshot', () => {
  it('treats a missing document the server confirmed as gone', () => {
    assert.equal(decideMissingPostSnapshot({ fromCache: false }), 'gone');
    assert.equal(decideMissingPostSnapshot({}), 'gone');
  });

  it('treats a missing document read from the cache (offline) as unknown, never gone', () => {
    assert.equal(decideMissingPostSnapshot({ fromCache: true }), 'unknown');
  });
});

describe('decideAfterPostCreateFailure', () => {
  it('fails on a real refusal such as a rules denial', () => {
    assert.equal(
      decideAfterPostCreateFailure(new Error('[firestore/permission-denied] Missing or insufficient permissions.')),
      'fail',
    );
    assert.equal(decideAfterPostCreateFailure(OTHER), 'fail');
  });

  it('ignores a clear network failure: the write is kept and sent when back online', () => {
    assert.equal(decideAfterPostCreateFailure(OFFLINE), 'ignore');
  });
});

describe('isNotFoundError', () => {
  it('recognises Firestore not-found by code or text', () => {
    assert.equal(isNotFoundError(NOT_FOUND), true);
    assert.equal(isNotFoundError(new Error('5 NOT_FOUND: No document to update: projects/x/posts/y')), true);
  });

  it('does not treat other failures as not-found', () => {
    assert.equal(isNotFoundError(OFFLINE), false);
    assert.equal(isNotFoundError(OTHER), false);
    assert.equal(isNotFoundError(undefined), false);
  });
});

describe('decideAfterUploadFailure', () => {
  it('waits, without spending a retry, when offline (even on the last attempt)', () => {
    assert.equal(decideAfterUploadFailure(OFFLINE, 0), 'wait');
    assert.equal(decideAfterUploadFailure(OFFLINE, MAX_UPLOAD_RETRIES - 1), 'wait');
  });

  it('retries until the last allowed attempt, then gives up', () => {
    assert.equal(decideAfterUploadFailure(OTHER, 0), 'retry');
    assert.equal(decideAfterUploadFailure(OTHER, MAX_UPLOAD_RETRIES - 2), 'retry');
    assert.equal(decideAfterUploadFailure(OTHER, MAX_UPLOAD_RETRIES - 1), 'give-up');
    assert.equal(decideAfterUploadFailure(OTHER, 46), 'give-up');
  });
});

describe('a missing media file', () => {
  it('is recognised by its storage code', () => {
    assert.equal(isMissingFileError(MISSING_FILE), true);
    assert.equal(isMissingFileError(Object.assign(new Error('x'), { code: 'storage/file-not-found' })), true);
    assert.equal(isMissingFileError(OFFLINE), false);
    assert.equal(isMissingFileError(OTHER), false);
    assert.equal(isMissingFileError(undefined), false);
  });

  it('gives up at once, on the first attempt, instead of retrying', () => {
    assert.equal(decideAfterUploadFailure(MISSING_FILE, 0), 'give-up');
  });
});

describe('decideAfterMarkErrorFailure (the final update to status "error" failed)', () => {
  it('drops the job quietly when the post is gone', () => {
    assert.equal(decideAfterMarkErrorFailure(NOT_FOUND, MAX_UPLOAD_RETRIES), 'drop');
    assert.equal(decideAfterMarkErrorFailure(NOT_FOUND, 46), 'drop');
  });

  it('waits when offline', () => {
    assert.equal(decideAfterMarkErrorFailure(OFFLINE, MAX_UPLOAD_RETRIES), 'wait');
  });

  it('retries other failures later, a bounded number of times, then drops the job anyway', () => {
    assert.equal(decideAfterMarkErrorFailure(OTHER, MAX_UPLOAD_RETRIES - 1), 'retry');
    assert.equal(decideAfterMarkErrorFailure(OTHER, MAX_UPLOAD_RETRIES + MAX_MARK_ERROR_RETRIES - 2), 'retry');
    assert.equal(decideAfterMarkErrorFailure(OTHER, MAX_UPLOAD_RETRIES + MAX_MARK_ERROR_RETRIES - 1), 'drop');
    assert.equal(decideAfterMarkErrorFailure(OTHER, 46), 'drop');
  });
});

describe('applyJobFailure', () => {
  it('moves a failing head job to the back with one more retry, and keeps going', () => {
    const result = applyJobFailure([job('stuck', 4), job('b'), job('c')], 'stuck', OTHER);
    assert.deepEqual(result.queue, [job('b'), job('c'), job('stuck', 5)]);
    assert.equal(result.stop, false);
  });

  it('leaves the queue as it is and stops when offline (no retry spent)', () => {
    const queue = [job('a', 1), job('b')];
    const result = applyJobFailure(queue, 'a', OFFLINE);
    assert.deepEqual(result.queue, queue);
    assert.equal(result.stop, true);
  });

  it('ignores a job that is no longer queued', () => {
    const queue = [job('a')];
    assert.deepEqual(applyJobFailure(queue, 'gone', OTHER), { queue, stop: false });
  });

  it('lets later jobs proceed while the head job keeps failing', () => {
    // Mirrors runUploadQueue: one attempt per job per run; the failing job rotates behind the rest.
    let queue = [job('stuck', 46), job('b'), job('c')];
    const attempted = new Set<string>();
    const processed: string[] = [];
    while (true) {
      const next = queue.find((j) => {
        return !attempted.has(j.postId);
      });
      if (!next) {
        break;
      }
      attempted.add(next.postId);
      if (next.postId === 'stuck') {
        queue = applyJobFailure(queue, next.postId, OTHER).queue;
      } else {
        processed.push(next.postId);
        queue = removeJob(queue, next.postId);
      }
    }
    assert.deepEqual(processed, ['b', 'c']);
    assert.deepEqual(queue, [job('stuck', 47)]);
  });
});
