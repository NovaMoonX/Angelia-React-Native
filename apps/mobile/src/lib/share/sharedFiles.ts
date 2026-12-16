import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { MAX_FILES, MAX_FILE_SIZE_MB } from '@/models/constants';
import { isGifMimeType, resolveImageMimeType } from '@/lib/media/gif';
import { withExtensionForMimeType } from '@/lib/media/imageFormat';
import {
  checkVideo,
  meaningfulFileName,
  pickerDurationToSeconds,
  videoLimitsHint,
  type VideoProblem,
} from '@/lib/media/videoLimits';

/**
 * One file handed to Angelia from the system share sheet. This is the shape expo-share-intent
 * reports (`ShareIntentFile`), with every field nullable because the native side can leave
 * any of them out. `duration` is in milliseconds.
 */
export interface SharedFile {
  path: string | null;
  mimeType: string | null;
  fileName: string | null;
  size: number | null;
  width: number | null;
  height: number | null;
  duration: number | null;
}

/** A shared video left out because it is too long or big, or can't be opened (see `checkVideo`). */
export interface SkippedVideo {
  /** The file's own name, or null when the source gave none a person would recognise. */
  name: string | null;
  problem: VideoProblem;
}

/** A shared post being set up: the files that arrived, plus what was left out and why. */
export interface SharedPostSession {
  id: string;
  /**
   * Files the iOS share extension copied into the app's share container that this post still needs
   * (they are deleted when the post is discarded, or by the upload queue once it has posted them).
   * Always empty on Android, where the files are the person's own and are never deleted.
   */
  heldUris: string[];
  /**
   * The account that was signed in when the files arrived, or null when nobody was (the share is
   * held for whoever signs in). A session whose owner is a different account is dropped.
   */
  ownerUid: string | null;
  media: MediaFile[];
  /** Photos and videos beyond the composer's file limit (the first ones are kept). */
  overLimitCount: number;
  /** Photos and GIFs over the composer's per-file size limit. */
  tooLargeCount: number;
  /** Videos over the video limits (length, size) or that can't be opened; the gallery refuses the same ones. */
  skippedVideos: SkippedVideo[];
  /** Anything that is not a photo, GIF or video. */
  unsupportedCount: number;
  /** Items the source gave no file for (or no type to tell what they are), so there was nothing to open. */
  unreadableCount: number;
}

/** What `prepareSharedSession` returns: the session before the handler stamps its owner on it. */
export type PreparedSharedSession = Omit<SharedPostSession, 'ownerUid'>;

export interface SharedFilesResult {
  media: MediaFile[];
  overLimitCount: number;
  tooLargeCount: number;
  skippedVideos: SkippedVideo[];
  unsupportedCount: number;
  unreadableCount: number;
}

interface ConvertOptions {
  /** Most files the composer takes. Defaults to the composer's limit. */
  limit?: number;
  /** Largest single photo or GIF, in MB. Defaults to the composer's limit. Videos have their own limits. */
  maxFileMb?: number;
  /** `Platform.OS`; only decides where a "too long" video's advice says to trim. */
  platform?: string;
  /** Stamp used for names when the sharing app gives none. */
  now?: number;
}

type SharedKind = 'image' | 'video';

const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|heic|heif|webp|bmp)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|3gp|webm)$/i;

/** Photo, GIF or video, from the mime type or else the file name. Anything else is left out. */
function getSharedKind(file: SharedFile): SharedKind | null {
  const mime = (file.mimeType ?? '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  // Some sources hand over a generic or empty type; the extension still says what it is.
  const name = file.fileName ?? file.path ?? '';
  if (IMAGE_EXTENSIONS.test(name)) return 'image';
  if (VIDEO_EXTENSIONS.test(name)) return 'video';
  return null;
}

/** A local URI the composer can show and upload. Android may hand over a bare path. */
export function toLocalUri(path: string): string {
  return path.startsWith('/') ? `file://${path}` : path;
}

/**
 * Where the iOS share extension puts the files it receives: the App Group container, shared between
 * the extension and the app. Nothing else lives under it, so a URI containing this is a copy the app
 * owns and may delete. Android hands over the person's own files and content URIs, which never match.
 */
const SHARE_CONTAINER_MARKER = '/Containers/Shared/AppGroup/';

/** The URIs that are copies in the share container (the only files this feature may delete), without repeats. */
export function shareContainerUris(uris: string[]): string[] {
  return Array.from(new Set(uris.filter((uri) => { return uri.includes(SHARE_CONTAINER_MARKER); })));
}

/**
 * Sorts the share container copies of the files that arrived: `held` are still used by the post
 * (`usedUris`: what ended up in the composer), `unused` can go right away (skipped for size, type or
 * the file limit, or replaced by a compressed copy).
 */
export function splitShareContainerFiles(
  files: SharedFile[],
  usedUris: string[],
): { held: string[]; unused: string[] } {
  const all = shareContainerUris(
    files.flatMap((file) => { return file.path ? [toLocalUri(file.path)] : []; }),
  );
  return {
    held: all.filter((uri) => { return usedUris.includes(uri); }),
    unused: all.filter((uri) => { return !usedUris.includes(uri); }),
  };
}

/**
 * What's wrong with a shared video (same limits and wording as the gallery), or null when it's fine.
 * The share sheet reports the length in milliseconds. Before the video is opened (`opened` false)
 * an unknown length is let through; once it has been opened, `readDurationSeconds` stands in for a
 * missing one and a clip with no length or no thumbnail is refused as unreadable.
 */
export function checkSharedVideo(facts: {
  durationMs: number | null;
  sizeBytes: number | null;
  platform?: string;
  opened?: { readDurationSeconds: number | null; thumbnailOk: boolean };
}): VideoProblem | null {
  const { durationMs, sizeBytes, platform, opened } = facts;
  return checkVideo({
    durationSeconds: pickerDurationToSeconds(durationMs) ?? opened?.readDurationSeconds ?? null,
    sizeBytes,
    thumbnailOk: opened ? opened.thumbnailOk : undefined,
    requireDuration: opened != null,
    platform,
    fromShareSheet: true,
  });
}

/** How long a share toast with a title and a description stays up: three lines take longer than the usual 4 s to read. */
export const SHARE_NOTICE_MS = 7000;

/** A toast for videos that were left out: what is wrong when there is one, the limits when there are several. */
export function skippedVideosNotice(skipped: SkippedVideo[]): { title: string; description: string } | null {
  if (skipped.length === 0) return null;
  if (skipped.length === 1) {
    const [only] = skipped;
    return { title: only.name ? `Video skipped — ${only.name}` : 'Video skipped', description: only.problem.message };
  }
  return { title: `${skipped.length} videos skipped`, description: videoLimitsHint() };
}

/**
 * Converts what the share sheet delivered into the composer's `MediaFile`s, the way the gallery
 * picker builds them: the original file (name, size, mime type; GIFs keep `image/gif`), no caption.
 * Videos still need a thumbnail and photos a compression pass; those need native modules, so
 * `prepareSharedSession` does them after this.
 *
 * Files that are not photos or videos, photos and GIFs over the size limit, and videos over the video
 * limits (length, size) are counted and left out. A video whose length the source didn't report is
 * kept here and checked once it is opened. The rest keep their order, and the first `limit` are kept.
 */
export function sharedFilesToMediaFiles(
  files: SharedFile[],
  options: ConvertOptions = {},
): SharedFilesResult {
  const limit = options.limit ?? MAX_FILES;
  const maxBytes = (options.maxFileMb ?? MAX_FILE_SIZE_MB) * 1024 * 1024;
  const now = options.now ?? Date.now();

  let unsupportedCount = 0;
  let unreadableCount = 0;
  let tooLargeCount = 0;
  const skippedVideos: SkippedVideo[] = [];
  const accepted: MediaFile[] = [];

  files.forEach((file, index) => {
    const kind = getSharedKind(file);
    const declaredType = (file.mimeType ?? '').trim();
    if (!file.path) {
      // Android can hand over an item it couldn't resolve to a file (no path, often no type either):
      // that is "couldn't open", not a type Angelia doesn't take.
      if (kind || declaredType === '') unreadableCount += 1;
      else unsupportedCount += 1;
      return;
    }
    if (declaredType === '' && file.path.startsWith('content://')) {
      // expo-share-intent falls back to the content URI as the path when the file couldn't be
      // resolved, and the source then reports no type. Whatever the name's extension says, there is
      // nothing readable behind it. (A readable item always comes with a type, or a file path.)
      unreadableCount += 1;
      return;
    }
    if (!kind) {
      unsupportedCount += 1;
      return;
    }
    if (kind === 'video') {
      const problem = checkSharedVideo({ durationMs: file.duration, sizeBytes: file.size, platform: options.platform });
      if (problem) {
        skippedVideos.push({ name: meaningfulFileName(file.fileName), problem });
        return;
      }
    } else if (file.size != null && file.size > maxBytes) {
      tooLargeCount += 1;
      return;
    }

    const declaredMime = (file.mimeType ?? '').toLowerCase();
    const type =
      kind === 'video'
        ? (declaredMime.startsWith('video/') ? declaredMime : 'video/mp4')
        : resolveImageMimeType(declaredMime.startsWith('image/') ? declaredMime : null, file.fileName ?? file.path);
    // Keep an extension when the source gives no name, so a GIF's path still ends in .gif.
    const fallbackExtension = kind === 'video' ? 'mp4' : isGifMimeType(type) ? 'gif' : 'jpg';

    const media: MediaFile = {
      uri: toLocalUri(file.path),
      name: file.fileName || `shared-${now}-${index}.${fallbackExtension}`,
      type,
      caption: null,
    };
    if (file.size != null) {
      media.size = file.size;
    }
    accepted.push(media);
  });

  return {
    media: accepted.slice(0, limit),
    overLimitCount: Math.max(0, accepted.length - limit),
    tooLargeCount,
    skippedVideos,
    unsupportedCount,
    unreadableCount,
  };
}

/** A toast for items that couldn't be opened at all, or null when there were none. */
export function unreadableItemsNotice(count: number): { title: string } | null {
  if (count <= 0) return null;
  return { title: `Couldn't open ${count} of the items you shared.` };
}

/**
 * The same file after `compressImage`: the uri, type and the name's extension follow what it
 * returned (an opaque still becomes a JPEG, a transparent one stays PNG/WebP, a GIF is passed
 * through untouched and stays a GIF). Videos are never passed in.
 */
export function withCompressedContent(file: MediaFile, compressed: { uri: string; mimeType: string }): MediaFile {
  if (compressed.uri === file.uri && compressed.mimeType === file.type) {
    return file;
  }
  return {
    ...file,
    uri: compressed.uri,
    type: compressed.mimeType,
    name: withExtensionForMimeType(file.name, compressed.mimeType),
  };
}
