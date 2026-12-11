import { compressImage } from '@/utils/compressImage';
import { generateId } from '@/utils/generateId';
import { generateVideoThumbnailFileUri } from '@/utils/generateVideoThumbnail';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import {
  sharedFilesToMediaFiles,
  splitShareContainerFiles,
  withJpegContent,
  type SharedFile,
  type PreparedSharedSession,
} from '@/lib/share/sharedFiles';

/**
 * Turns the files from the share sheet into a shared post session, preparing them like the gallery
 * does: a thumbnail for each video, and photos (not GIFs, which would lose their animation) resized
 * and compressed. Both fall back to the original file if they fail. The iOS share container copies
 * that end up unused are deleted here; see `heldUris` for the ones the post still needs.
 */
export async function prepareSharedSession(files: SharedFile[]): Promise<PreparedSharedSession> {
  try {
    const { media, overLimitCount, tooLargeCount, unsupportedCount } = sharedFilesToMediaFiles(files);

    const prepared = await Promise.all(
      media.map(async (file) => {
        if (file.type.startsWith('video/')) {
          return { ...file, thumbnailUri: await generateVideoThumbnailFileUri(file.uri) };
        }
        return withJpegContent(file, await compressImage(file.uri, file.type));
      }),
    );

    // iOS: the extension's copies of files that were skipped (size, type, beyond the file limit) or
    // replaced by a compressed copy are not needed any more; the rest wait for the post.
    const { held, unused } = splitShareContainerFiles(
      files,
      prepared.map((file) => { return file.uri; }),
    );
    void deleteSharedFiles(unused);

    return {
      id: generateId(),
      heldUris: held,
      media: prepared,
      overLimitCount,
      tooLargeCount,
      unsupportedCount,
    };
  } catch (error) {
    // Nothing will use these now.
    void deleteSharedFiles(splitShareContainerFiles(files, []).unused);
    throw error;
  }
}
