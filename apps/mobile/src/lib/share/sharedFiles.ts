import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { MAX_FILES, MAX_FILE_SIZE_MB } from '@/models/constants';
import { isGifMimeType, resolveImageMimeType } from '@/lib/media/gif';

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
  /** Files over the composer's per-file size limit. */
  tooLargeCount: number;
  /** Anything that is not a photo, GIF or video. */
  unsupportedCount: number;
}

/** What `prepareSharedSession` returns: the session before the handler stamps its owner on it. */
export type PreparedSharedSession = Omit<SharedPostSession, 'ownerUid'>;

export interface SharedFilesResult {
  media: MediaFile[];
  overLimitCount: number;
  tooLargeCount: number;
  unsupportedCount: number;
}

interface ConvertOptions {
  /** Most files the composer takes. Defaults to the composer's limit. */
  limit?: number;
  /** Largest single file, in MB. Defaults to the composer's limit. */
  maxFileMb?: number;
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
 * Converts what the share sheet delivered into the composer's `MediaFile`s, the way the gallery
 * picker builds them: the original file (name, size, mime type; GIFs keep `image/gif`), no caption.
 * Videos still need a thumbnail and photos a compression pass; those need native modules, so
 * `prepareSharedSession` does them after this.
 *
 * Files that are not photos or videos, or are over the size limit, are counted and left out. The
 * rest keep their order, and the first `limit` are kept.
 */
export function sharedFilesToMediaFiles(
  files: SharedFile[],
  options: ConvertOptions = {},
): SharedFilesResult {
  const limit = options.limit ?? MAX_FILES;
  const maxBytes = (options.maxFileMb ?? MAX_FILE_SIZE_MB) * 1024 * 1024;
  const now = options.now ?? Date.now();

  let unsupportedCount = 0;
  let tooLargeCount = 0;
  const accepted: MediaFile[] = [];

  files.forEach((file, index) => {
    const kind = getSharedKind(file);
    if (!kind || !file.path) {
      unsupportedCount += 1;
      return;
    }
    if (file.size != null && file.size > maxBytes) {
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
    unsupportedCount,
  };
}

/**
 * The same file after it was re-encoded as a JPEG (a still photo that was resized and compressed):
 * the type and the name's extension follow the new content. GIFs and videos are never passed in.
 */
export function withJpegContent(file: MediaFile, uri: string): MediaFile {
  if (uri === file.uri) {
    return file;
  }
  return {
    ...file,
    uri,
    type: 'image/jpeg',
    name: file.name.replace(/\.[A-Za-z0-9]+$/, '') + '.jpg',
  };
}
