import { deleteAsync } from 'expo-file-system/legacy';
import { shareContainerUris } from '@/lib/share/sharedFiles';

/**
 * Deletes copies the iOS share extension left in the app's share container. Anything else in
 * `uris` (the person's own files on Android, the camera roll, caches, remote URLs) is ignored, and
 * a file that is already gone or can't be deleted is not an error: this is housekeeping only.
 */
export async function deleteSharedFiles(uris: string[]): Promise<void> {
  await Promise.all(
    shareContainerUris(uris).map(async (uri) => {
      try {
        await deleteAsync(uri, { idempotent: true });
      } catch {
        // The operating system also clears these when the app is removed.
      }
    }),
  );
}
