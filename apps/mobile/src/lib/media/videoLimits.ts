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
  /** `Platform.OS`; decides where the "too long" advice says to trim and what the "too big" advice says. */
  platform?: string;
  /**
   * True for a video that came in through the share sheet. On iOS the gallery picker makes a clip
   * smaller as it hands it over and the share sheet doesn't, so a "too big" clip is told to be
   * picked from the gallery rather than shortened.
   */
  fromShareSheet?: boolean;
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

/** Where to trim a clip: the Photos app on iOS, whichever gallery app the phone has on Android. */
export function trimAdvice(platform?: string): string {
  return platform === 'android' ? 'Trim it in your gallery app' : 'Trim it in Photos';
}

export function videoTooLongMessage(durationSeconds: number, platform?: string): string {
  return `This video is ${formatDuration(durationSeconds)}. Videos can be up to ${formatVideoLimit()}. ${trimAdvice(platform)}, then add it again.`;
}

/**
 * A picked file's name when it is one a person would recognise, else null. Android's picker can
 * hand over the MediaStore id ("20.mp4", "1000012345") in place of a name, and a missing name
 * is just as unhelpful in a message.
 */
export function meaningfulFileName(fileName: string | null | undefined): string | null {
  const name = fileName?.trim();
  if (!name) return null;
  const base = name.replace(/\.[^.]*$/, '');
  return /^\d{1,10}$/.test(base) ? null : name;
}

export function videoTooLargeMessage(
  sizeBytes: number,
  options: { fromShareSheet?: boolean; platform?: string } = {},
): string {
  const facts = `This video is too big to share (${formatMegabytes(sizeBytes)}, limit ${MAX_VIDEO_MB}${NBSP}MB).`;
  // Only iOS makes a gallery pick smaller (H.264 1080p); on Android a shorter clip is still the way.
  if (options.fromShareSheet && options.platform !== 'android') {
    return `${facts} Open Angelia and pick it from your gallery instead; Angelia makes it smaller there.`;
  }
  return `${facts} Try a shorter clip.`;
}

export const VIDEO_UNREADABLE_MESSAGE = "Angelia can't open this video. Try another one.";

/** The problem for a video the system picker itself couldn't hand over (damaged, or only in the cloud). */
export const VIDEO_UNREADABLE_PROBLEM: VideoProblem = { kind: 'unreadable', message: VIDEO_UNREADABLE_MESSAGE };

/** Told before picking, so the limits aren't a surprise afterwards. */
export function videoLimitsHint(): string {
  return `Videos can be up to ${formatVideoLimit()} and ${MAX_VIDEO_MB}${NBSP}MB.`;
}

/**
 * What's wrong with a video before it is added, or null when it's fine. Checked in the order a
 * person would fix them: can't open it, then too long, then too big.
 */
export function checkVideo(facts: VideoFacts): VideoProblem | null {
  const { durationSeconds, sizeBytes, thumbnailOk, requireDuration = true, platform, fromShareSheet } = facts;
  const knownDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : null;

  if (thumbnailOk === false || (knownDuration == null && requireDuration)) {
    return VIDEO_UNREADABLE_PROBLEM;
  }

  if (knownDuration != null && knownDuration > MAX_VIDEO_SECONDS + VIDEO_DURATION_GRACE_SECONDS) {
    return { kind: 'too_long', message: videoTooLongMessage(knownDuration, platform) };
  }

  if (typeof sizeBytes === 'number' && sizeBytes > MAX_VIDEO_MB * BYTES_PER_MB) {
    return { kind: 'too_large', message: videoTooLargeMessage(sizeBytes, { fromShareSheet, platform }) };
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
