import { MAX_MESSAGE_IMAGE_MB } from '../../models/constants';
import type { KeyboardImageFile } from '../../../modules/keyboard-image-input';
import type { PendingMessageImage } from '../../models/types';

export type { KeyboardImageFile };

/** Used when the native side couldn't read an image's size, so the thumbnail still has a shape. */
const FALLBACK_DIMENSION = 512;

const ACCEPTED_MIME_TYPES = new Set([
  'image/gif',
  'image/png',
  'image/webp',
  'image/jpeg',
  'image/heic',
  'image/heif',
]);

/** Types whose JPEG re-encode would lose something (GIF animation is handled by `isGifMimeType`). */
const TRANSPARENT_MIME_TYPES = new Set(['image/png', 'image/webp']);

export interface KeyboardImagesPlan {
  /** What goes into the composer, in the order received, at most `room`. */
  accepted: PendingMessageImage[];
  /** Valid images that didn't fit under the photo limit. */
  skippedForRoom: number;
  /** Images over the size limit, plus the ones the native side already dropped for it. */
  tooLarge: number;
  /** Images that couldn't be read or aren't a type we send. */
  failed: number;
}

/**
 * Turns what the native module reported into composer attachments, the same shape the photo
 * picker produces: limits first (type, size, then how many fit), nothing silently dropped.
 *
 * Stickers and other PNG/WebP files are marked `preserveFormat` so the send thunk uploads them as
 * they are: re-encoding as JPEG would turn their transparent background black. GIFs are never
 * re-encoded either way.
 */
export function planKeyboardImages(
  files: KeyboardImageFile[],
  options: { room: number; nativeTooLarge?: number; nativeFailed?: number; maxMb?: number },
): KeyboardImagesPlan {
  const maxBytes = (options.maxMb ?? MAX_MESSAGE_IMAGE_MB) * 1024 * 1024;
  let tooLarge = options.nativeTooLarge ?? 0;
  let failed = options.nativeFailed ?? 0;
  let skippedForRoom = 0;
  const accepted: PendingMessageImage[] = [];

  for (const file of files) {
    const mimeType = (file.mimeType ?? '').toLowerCase();
    if (!file.uri || !ACCEPTED_MIME_TYPES.has(mimeType)) {
      failed += 1;
      continue;
    }
    // storage.rules takes sizes strictly under the limit, so exactly the limit is too large.
    if (file.size >= maxBytes) {
      tooLarge += 1;
      continue;
    }
    if (accepted.length >= options.room) {
      skippedForRoom += 1;
      continue;
    }
    const hasSize = file.width > 0 && file.height > 0;
    accepted.push({
      uri: file.uri,
      width: hasSize ? file.width : FALLBACK_DIMENSION,
      height: hasSize ? file.height : FALLBACK_DIMENSION,
      mimeType,
      fileName: null,
      ...(TRANSPARENT_MIME_TYPES.has(mimeType) ? { preserveFormat: true } : {}),
    });
  }

  return { accepted, skippedForRoom, tooLarge, failed };
}
