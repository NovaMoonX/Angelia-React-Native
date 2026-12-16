import { classifyUploadError } from './uploadErrors';

/** Just what the queue rules need to know about a queued job. */
export interface QueueJobRef {
  postId: string;
  retries: number;
}

/**
 * Failed attempts before a post is marked `error` and its job given up on. Marking the post can
 * itself fail (no connection, rules), so a given-up job gets this many more tries at that one
 * write before it is dropped anyway: a job that has reached its end never stays in the queue.
 */
export const MAX_UPLOAD_RETRIES = 3;
export const MAX_MARK_ERROR_RETRIES = 3;

/** Firestore's "no such document" (`firestore/not-found`, or gRPC `NOT_FOUND` as text). */
export function isNotFoundError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const text = `${typeof code === 'string' ? code : ''} ${error instanceof Error ? error.message : String(error ?? '')}`.toLowerCase();
  return text.includes('not-found') || text.includes('not_found') || text.includes('no document to update');
}

/**
 * The file to upload is gone (`storage/file-not-found`, or the app's own check before uploading):
 * the phone no longer has it, so no retry can work.
 */
export function isMissingFileError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const text = `${typeof code === 'string' ? code : ''} ${error instanceof Error ? error.message : String(error ?? '')}`.toLowerCase();
  return text.includes('storage/file-not-found');
}

/** What to do with a queued job before uploading, given its post document (`null` = no such document). */
export function decideQueuedPostState(post: { markedForDeletionAt?: number | null } | null): 'upload' | 'drop' {
  if (!post) {
    return 'drop';
  }
  return post.markedForDeletionAt != null ? 'drop' : 'upload';
}

/**
 * A post read that found no document: `gone` only when the server said so. A "missing" answer
 * read from the local cache (`fromCache`) is just what this device knows while offline, so it is
 * `unknown` and the job waits instead of being dropped.
 */
export function decideMissingPostSnapshot(snapshot: { fromCache?: boolean }): 'gone' | 'unknown' {
  return snapshot.fromCache === true ? 'unknown' : 'gone';
}

/**
 * The post document write (`setDoc`) of a new post that is already queued for upload. Offline it
 * never fails: Firestore keeps it and sends it when back, so a rejection is the server refusing it
 * (rules) or another real failure: `fail`. A clear network error is `ignore` (kept for later).
 */
export function decideAfterPostCreateFailure(error: unknown): 'ignore' | 'fail' {
  return classifyUploadError(error) === 'offline' ? 'ignore' : 'fail';
}

/**
 * After an upload attempt fails: `wait` when clearly offline (keep the job, spend no retry),
 * `give-up` when the file is gone or this was the last allowed attempt, otherwise `retry` (spend one).
 */
export function decideAfterUploadFailure(error: unknown, retries: number): 'wait' | 'retry' | 'give-up' {
  // A file that is gone stays gone: give up now instead of spending retries (and waiting offline).
  if (isMissingFileError(error)) {
    return 'give-up';
  }
  if (classifyUploadError(error) === 'offline') {
    return 'wait';
  }
  return retries + 1 >= MAX_UPLOAD_RETRIES ? 'give-up' : 'retry';
}

/**
 * After writing `status: 'error'` to the post of a given-up job failed: `drop` when the post is
 * gone (nothing to mark) or the extra tries are used up, `wait` when offline, else `retry` later.
 */
export function decideAfterMarkErrorFailure(error: unknown, retries: number): 'drop' | 'wait' | 'retry' {
  if (isNotFoundError(error)) {
    return 'drop';
  }
  if (classifyUploadError(error) === 'offline') {
    return 'wait';
  }
  return retries + 1 >= MAX_UPLOAD_RETRIES + MAX_MARK_ERROR_RETRIES ? 'drop' : 'retry';
}

export function removeJob<T extends QueueJobRef>(queue: T[], postId: string): T[] {
  return queue.filter((job) => {
    return job.postId !== postId;
  });
}

/**
 * The queue after `postId`'s job failed with `error`. Offline: unchanged and `stop`, since every
 * job would fail the same way and none spends a retry. Anything else: the job spends a retry and
 * goes to the back, so one failing job never holds up the jobs behind it, and the run goes on.
 */
export function applyJobFailure<T extends QueueJobRef>(
  queue: T[],
  postId: string,
  error: unknown,
): { queue: T[]; stop: boolean } {
  const failed = queue.find((job) => {
    return job.postId === postId;
  });
  if (!failed) {
    return { queue, stop: false };
  }
  if (classifyUploadError(error) === 'offline') {
    return { queue, stop: true };
  }
  return { queue: [...removeJob(queue, postId), { ...failed, retries: failed.retries + 1 }], stop: false };
}
