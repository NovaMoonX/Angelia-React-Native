import type { MessageImage, PendingMessageImage } from '@/models/types';
import { MAX_MESSAGE_IMAGE_MB, MAX_MESSAGE_IMAGES } from '@/models/constants';
import { deleteMessageImages, uploadMessageImage } from '@/services/firebase/storage';
import { compressImage } from '@/utils/compressImage';
import { generateId } from '@/utils/generateId';
import { isGifMimeType } from '@/lib/media/gif';
import { getInfoAsync } from 'expo-file-system/legacy';

/** Longest side `compressImage` caps still images at (keep in sync with src/utils/compressImage.ts). */
const COMPRESSED_MAX_DIMENSION = 1920;
const MAX_MESSAGE_IMAGE_BYTES = MAX_MESSAGE_IMAGE_MB * 1024 * 1024;

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/webp': 'webp',
};

/**
 * Rejection value of the unsend-photo thunks when the photo is the message's only content (no
 * text, one image): nothing changed, and the caller should offer to delete the message instead.
 */
export const LAST_CONTENT = 'LAST_CONTENT';

/** Thrown for problems the person can fix; its message is safe to show as is. */
export class MessageImageError extends Error {}

/** The images an optimistic message shows while it uploads: the local file in place of a download URL. */
export function toOptimisticMessageImages(pending: PendingMessageImage[], isDemo = false): MessageImage[] {
  return pending.map((image) => {
    return {
      url: image.uri,
      storagePath: isDemo ? DEMO_IMAGE_STORAGE_PATH : '',
      width: image.width,
      height: image.height,
      mimeType: image.mimeType,
    };
  });
}

/** Returns an error message when the message can't be sent as is, otherwise null. */
export function validateMessageContent(text: string, images: PendingMessageImage[] | undefined): string | null {
  const imageCount = images?.length ?? 0;
  if (!text.trim() && imageCount === 0) {
    return 'Message cannot be empty';
  }
  if (imageCount > MAX_MESSAGE_IMAGES) {
    return `You can add up to ${MAX_MESSAGE_IMAGES} photos to a message.`;
  }
  return null;
}

async function getLocalFileSize(uri: string): Promise<number | null> {
  try {
    const info = await getInfoAsync(uri);
    return info.exists && typeof info.size === 'number' ? info.size : null;
  } catch {
    return null;
  }
}

function readableUploadError(error: unknown): string {
  if (error instanceof MessageImageError) {
    return error.message;
  }
  return "We couldn't upload your photo. Check your connection and try again.";
}

/**
 * Compresses (stills only: GIFs keep their animation, type and extension) and uploads each picked
 * image under `storageFolder` (`posts/{postId}/messages/{uploaderId}` or
 * `posts/{postId}/privateNotes/{noteId}/{uploaderId}`). If any image fails, the ones already
 * uploaded are deleted (best effort) and this throws an Error with a message fit to show the person.
 */
export async function uploadPendingMessageImages(
  pending: PendingMessageImage[],
  storageFolder: string,
): Promise<MessageImage[]> {
  // Upload in parallel; `uploaded` collects finished files so a failure can delete them.
  const uploaded: MessageImage[] = [];
  const uploadOne = async (image: PendingMessageImage): Promise<MessageImage> => {
    const isGif = isGifMimeType(image.mimeType);
    const keepAsIs = isGif || image.preserveFormat === true;
    const uploadUri = keepAsIs ? image.uri : await compressImage(image.uri, image.mimeType);
    // compressImage re-encodes stills as JPEG; if it fell back to the original, keep its type.
    const wasReencoded = !keepAsIs && uploadUri !== image.uri;
    const mimeType = wasReencoded ? 'image/jpeg' : image.mimeType;

    const size = await getLocalFileSize(uploadUri);
    if (size !== null && size >= MAX_MESSAGE_IMAGE_BYTES) {
      throw new MessageImageError(`Photos and GIFs need to be under ${MAX_MESSAGE_IMAGE_MB} MB.`);
    }

    const extension = EXTENSION_BY_MIME_TYPE[mimeType.toLowerCase()] ?? 'jpg';
    const storagePath = `${storageFolder}/${generateId('nano')}.${extension}`;
    const url = await uploadMessageImage(storagePath, uploadUri, mimeType);

    const longest = Math.max(image.width, image.height);
    const scale = wasReencoded && longest > COMPRESSED_MAX_DIMENSION ? COMPRESSED_MAX_DIMENSION / longest : 1;
    const result: MessageImage = {
      url,
      storagePath,
      width: Math.round(image.width * scale),
      height: Math.round(image.height * scale),
      mimeType,
    };
    uploaded.push(result);
    return result;
  };

  const results = await Promise.allSettled(pending.map(uploadOne));
  const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failure) {
    await deleteMessageImages(uploaded);
    throw new Error(readableUploadError(failure.reason));
  }
  // Fulfilled results keep the picked order.
  return results.map((result) => (result as PromiseFulfilledResult<MessageImage>).value);
}

/** Demo mode keeps the local files; a non-empty path marks them as done (no upload spinner). */
export const DEMO_IMAGE_STORAGE_PATH = 'demo-local';
