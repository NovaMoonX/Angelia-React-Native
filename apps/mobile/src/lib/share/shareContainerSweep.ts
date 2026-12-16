import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getInfoAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import { shareContainerUris } from '@/lib/share/sharedFiles';
import {
  shareContainerDirOf,
  staleFilesToDelete,
  type ShareContainerEntry,
} from '@/lib/share/shareContainerPaths';

/** Where the app last saw the iOS share container (JS has no other way to find it). */
const SHARE_CONTAINER_DIR_KEY = 'angelia:shareContainerDir';

/** Remembers where the share container is, from the files of a share that just arrived. Never throws. */
export async function rememberShareContainer(uris: string[]): Promise<void> {
  try {
    const [first] = shareContainerUris(uris);
    const dir = first ? shareContainerDirOf(first) : null;
    if (dir) {
      await AsyncStorage.setItem(SHARE_CONTAINER_DIR_KEY, dir);
    }
  } catch {
    // The sweep just has nothing to look at.
  }
}

/**
 * At launch on iOS: deletes copies the share extension left in the App Group container that are
 * over a day old and that no pending share or queued post uses (a post that was never finished,
 * an error screen closed some other way, a force-quit). Deletion goes through `deleteSharedFiles`,
 * which only ever touches that container, so gallery photos and Android files are out of reach.
 * Housekeeping only: it never throws and does nothing on Android or before a share has been seen.
 */
export async function sweepShareContainer(getReferencedUris: () => Promise<string[]>): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    const dir = await AsyncStorage.getItem(SHARE_CONTAINER_DIR_KEY);
    if (!dir || !shareContainerDirOf(dir)) return;

    const names = await readDirectoryAsync(dir);
    const entries = await Promise.all(
      names.map(async (name): Promise<ShareContainerEntry | null> => {
        try {
          const uri = `${dir}${encodeURIComponent(name)}`;
          const info = await getInfoAsync(uri);
          if (!info.exists) return null;
          const modifiedSeconds = 'modificationTime' in info ? info.modificationTime : null;
          return {
            name,
            uri,
            isDirectory: info.isDirectory,
            modifiedAtMs: typeof modifiedSeconds === 'number' ? modifiedSeconds * 1000 : null,
          };
        } catch {
          return null;
        }
      }),
    );

    // Throws when what is still in use can't be read, so nothing is deleted (the catch below).
    const stale = await staleFilesToDelete(
      entries.filter((entry): entry is ShareContainerEntry => { return entry != null; }),
      { nowMs: Date.now(), getReferencedUris },
    );
    await deleteSharedFiles(stale.map((entry) => { return entry.uri; }));
  } catch {
    // Housekeeping only.
  }
}
