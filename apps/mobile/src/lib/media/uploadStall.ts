/**
 * Offline detection without a network module. The Storage SDK can sit on an offline upload for
 * minutes without throwing, so "Uploading now... 0%" would read as progress that isn't happening.
 * An upload that has not moved for this long is shown with the waiting wording instead. It only
 * changes what is shown: the upload is not cancelled and no retry is spent.
 */
export const UPLOAD_STALL_MS = 20_000;

/** How often the screens re-check for a stall while something is uploading. */
export const UPLOAD_STALL_CHECK_MS = 5_000;

/** The part of an upload's progress state this needs (see `PostUploadProgress` in uploadsSlice). */
export interface StallCheckEntry {
  status: string;
  /** When the progress value last moved (or the upload last started sending). */
  progressAt?: number;
}

/**
 * The time the progress value last moved. A repeated or lower value (progress only goes up) does
 * not count as movement, and the first value after any other status starts the clock.
 */
export function nextProgressAt(
  prev: { status: string; progress: number; progressAt?: number } | undefined,
  nextProgress: number,
  now: number,
): number {
  if (!prev || prev.status !== 'uploading' || prev.progressAt == null) return now;
  return nextProgress > prev.progress ? now : prev.progressAt;
}

/** True when the upload is sending but nothing has moved for `thresholdMs`. */
export function isUploadStalled(
  entry: StallCheckEntry | undefined,
  now: number,
  thresholdMs: number = UPLOAD_STALL_MS,
): boolean {
  if (!entry || entry.status !== 'uploading' || entry.progressAt == null) return false;
  return now - entry.progressAt >= thresholdMs;
}

/** Waiting for a connection: told so by an offline error, or inferred from a stalled upload. */
export function isShownAsWaiting(
  entry: StallCheckEntry | undefined,
  now: number,
  thresholdMs: number = UPLOAD_STALL_MS,
): boolean {
  return entry?.status === 'waiting' || isUploadStalled(entry, now, thresholdMs);
}

/** Ids from `postIds` to show as waiting for a connection. */
export function waitingUploadIdsAt(
  postIds: readonly string[],
  byPostId: Readonly<Record<string, StallCheckEntry | undefined>>,
  now: number,
  thresholdMs: number = UPLOAD_STALL_MS,
): string[] {
  return postIds.filter((id) => isShownAsWaiting(byPostId[id], now, thresholdMs));
}
