import { MAX_VIDEO_MB, MAX_VIDEO_SECONDS, VIDEO_DURATION_GRACE_SECONDS } from '../../models/constants';

const BYTES_PER_MB = 1024 * 1024;
/** Between a number and its unit, so "150 MB" never wraps with the unit alone on the next line. */
const NBSP = '\u00A0';

export type VideoProblemKind = 'unreadable' | 'too_long' | 'too_large';

export interface VideoProblem {
  kind: VideoProblemKind;
  /** Warm, ready-to-show copy. */
  message: string;
}

export interface VideoFacts {
  /** From the picker (already in seconds) or the recorder; null when it couldn't say. */
  durationSeconds?: number | null;
  sizeBytes?: number | null;
  /** False when a thumbnail couldn't be made, which means the clip can't be opened here. */
  thumbnailOk?: boolean;
  /**
   * Default true: a clip with no known length can't be checked, so it is refused as unreadable.
   * Pass false where the length is capped anyway (the in-app recorder stops at the limit) and a
   * missing or zero duration only means "unknown".
   */
  requireDuration?: boolean;
}

/** 134 -> "2:14", 59.6 -> "1:00". */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  const m = Math.floor(whole / 60);
  const s = (whole % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

/** "1 minute", "2 minutes", "45 seconds": the limit as it reads in a sentence. */
export function formatVideoLimit(limitSeconds: number = MAX_VIDEO_SECONDS): string {
  if (limitSeconds % 60 === 0) {
    const minutes = limitSeconds / 60;
    return minutes === 1 ? `1${NBSP}minute` : `${minutes}${NBSP}minutes`;
  }
  return `${limitSeconds}${NBSP}seconds`;
}

/** Size of a file for a message. Rounds up, so "162 MB, limit 150 MB" never reads "150 MB, limit 150 MB". */
export function formatMegabytes(bytes: number): string {
  return `${Math.ceil(bytes / BYTES_PER_MB)}${NBSP}MB`;
}

export function videoTooLongMessage(durationSeconds: number): string {
  return `This video is ${formatDuration(durationSeconds)}. Videos can be up to ${formatVideoLimit()}. Trim it in Photos, then add it again.`;
}

export function videoTooLargeMessage(sizeBytes: number): string {
  return `This video is too big to share (${formatMegabytes(sizeBytes)}, limit ${MAX_VIDEO_MB}${NBSP}MB). Try a shorter clip.`;
}

export const VIDEO_UNREADABLE_MESSAGE = "Angelia can't open this video. Try another one.";

/**
 * What's wrong with a video before it is added, or null when it's fine. Checked in the order a
 * person would fix them: can't open it, then too long, then too big.
 */
export function checkVideo(facts: VideoFacts): VideoProblem | null {
  const { durationSeconds, sizeBytes, thumbnailOk, requireDuration = true } = facts;
  const knownDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : null;

  if (thumbnailOk === false || (knownDuration == null && requireDuration)) {
    return { kind: 'unreadable', message: VIDEO_UNREADABLE_MESSAGE };
  }

  if (knownDuration != null && knownDuration > MAX_VIDEO_SECONDS + VIDEO_DURATION_GRACE_SECONDS) {
    return { kind: 'too_long', message: videoTooLongMessage(knownDuration) };
  }

  if (typeof sizeBytes === 'number' && sizeBytes > MAX_VIDEO_MB * BYTES_PER_MB) {
    return { kind: 'too_large', message: videoTooLargeMessage(sizeBytes) };
  }

  return null;
}

/** The picker reports video length in milliseconds; everything here is seconds. */
export function pickerDurationToSeconds(durationMs: number | null | undefined): number | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return durationMs / 1000;
}
