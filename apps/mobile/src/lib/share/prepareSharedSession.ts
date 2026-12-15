import { Platform } from 'react-native';
import { compressImage } from '@/utils/compressImage';
import { generateId } from '@/utils/generateId';
import { readLocalVideo } from '@/utils/generateVideoThumbnail';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import { meaningfulFileName } from '@/lib/media/videoLimits';
import {
  checkSharedVideo,
  sharedFilesToMediaFiles,
  splitShareContainerFiles,
  toLocalUri,
  withCompressedContent,
  type SharedFile,
  type SkippedVideo,
  type PreparedSharedSession,
} from '@/lib/share/sharedFiles';

/**
 * Turns the files from the share sheet into a shared post session, preparing them like the gallery
 * does: each video is opened for its thumbnail and checked against the video limits (length, size,
 * can it be opened), and photos are resized and compressed (`compressImage` leaves GIFs, which would
 * lose their animation, as they are). Photos fall back to the original file if that fails. The iOS
 * share container copies that end up unused are deleted here; see `heldUris` for the ones the post
 * still needs.
 */
export async function prepareSharedSession(files: SharedFile[]): Promise<PreparedSharedSession> {
  try {
    const { media, overLimitCount, tooLargeCount, skippedVideos, unsupportedCount } = sharedFilesToMediaFiles(files, {
      platform: Platform.OS,
    });
    const sourceByUri = new Map(files.flatMap((file) => { return file.path ? [[toLocalUri(file.path), file] as const] : []; }));
    const refusedVideos: SkippedVideo[] = [...skippedVideos];

    const prepared = (
      await Promise.all(
        media.map(async (file) => {
          if (file.type.startsWith('video/')) {
            const source = sourceByUri.get(file.uri);
            const info = await readLocalVideo(file.uri);
            const problem = checkSharedVideo({
              durationMs: source?.duration ?? null,
              sizeBytes: file.size ?? null,
              platform: Platform.OS,
              opened: { readDurationSeconds: info.durationSeconds, thumbnailOk: info.thumbnailUri != null },
            });
            if (problem) {
              refusedVideos.push({ name: meaningfulFileName(source?.fileName), problem });
              return null;
            }
            return { ...file, thumbnailUri: info.thumbnailUri };
          }
          return withCompressedContent(file, await compressImage(file.uri, file.type));
        }),
      )
    ).filter((file) => { return file != null; });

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
      skippedVideos: refusedVideos,
      unsupportedCount,
    };
  } catch (error) {
    // Nothing will use these now.
    void deleteSharedFiles(splitShareContainerFiles(files, []).unused);
    throw error;
  }
}
