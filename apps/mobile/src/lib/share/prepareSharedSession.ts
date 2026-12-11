import { compressImage } from '@/utils/compressImage';
import { generateId } from '@/utils/generateId';
import { generateVideoThumbnailFileUri } from '@/utils/generateVideoThumbnail';
import {
  sharedFilesToMediaFiles,
  withJpegContent,
  type SharedFile,
  type PreparedSharedSession,
} from '@/lib/share/sharedFiles';

/**
 * Turns the files from the share sheet into a shared post session, preparing them like the gallery
 * does: a thumbnail for each video, and photos (not GIFs, which would lose their animation) resized
 * and compressed. Both fall back to the original file if they fail.
 */
export async function prepareSharedSession(files: SharedFile[]): Promise<PreparedSharedSession> {
  const { media, overLimitCount, tooLargeCount, unsupportedCount } = sharedFilesToMediaFiles(files);

  const prepared = await Promise.all(
    media.map(async (file) => {
      if (file.type.startsWith('video/')) {
        return { ...file, thumbnailUri: await generateVideoThumbnailFileUri(file.uri) };
      }
      return withJpegContent(file, await compressImage(file.uri, file.type));
    }),
  );

  return {
    id: generateId(),
    media: prepared,
    overLimitCount,
    tooLargeCount,
    unsupportedCount,
  };
}
