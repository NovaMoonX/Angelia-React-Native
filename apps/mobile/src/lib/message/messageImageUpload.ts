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

/** Thrown for problems the person can fix; its message is safe to show as is. */
export class MessageImageError extends Error {}

/** The images an optimistic message shows while it uploads: the local file in place of a download URL. */
export function toOptimisticMessageImages(pending: PendingMessageImage[]): MessageImage[] {
  return pending.map((image) => {
    return {
      url: image.uri,
      storagePath: '',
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
  const uploaded: MessageImage[] = [];
  try {
    for (const image of pending) {
      const isGif = isGifMimeType(image.mimeType);
      const uploadUri = isGif ? image.uri : await compressImage(image.uri, image.mimeType);
      // compressImage re-encodes stills as JPEG; if it fell back to the original, keep its type.
      const wasReencoded = !isGif && uploadUri !== image.uri;
      const mimeType = wasReencoded ? 'image/jpeg' : image.mimeType;

      const size = await getLocalFileSize(uploadUri);
      if (size !== null && size > MAX_MESSAGE_IMAGE_BYTES) {
        throw new MessageImageError(`Photos and GIFs need to be under ${MAX_MESSAGE_IMAGE_MB} MB.`);
      }

      const extension = EXTENSION_BY_MIME_TYPE[mimeType.toLowerCase()] ?? 'jpg';
      const storagePath = `${storageFolder}/${generateId('nano')}.${extension}`;
      const url = await uploadMessageImage(storagePath, uploadUri, mimeType);

      const longest = Math.max(image.width, image.height);
      const scale = wasReencoded && longest > COMPRESSED_MAX_DIMENSION ? COMPRESSED_MAX_DIMENSION / longest : 1;
      uploaded.push({
        url,
        storagePath,
        width: Math.round(image.width * scale),
        height: Math.round(image.height * scale),
        mimeType,
      });
    }
    return uploaded;
  } catch (error) {
    await deleteMessageImages(uploaded);
    throw new Error(readableUploadError(error));
  }
}
