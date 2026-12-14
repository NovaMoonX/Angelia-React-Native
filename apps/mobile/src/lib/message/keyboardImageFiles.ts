import { cacheDirectory, deleteAsync } from 'expo-file-system/legacy';

/** Where the native module copies keyboard and pasted images (same name on both platforms). */
const KEYBOARD_IMAGES_DIRECTORY = 'keyboard-images';

function isKeyboardImageFile(uri: string): boolean {
  return uri.startsWith('file://') && uri.includes(`/${KEYBOARD_IMAGES_DIRECTORY}/`) && !uri.includes('..');
}

/**
 * Deletes the cached copies of keyboard and pasted images once their message has been sent (the
 * uploaded file is what the message keeps). Picked photos and anything outside the module's folder
 * are left alone. Best effort: a failure just leaves the file for the next stale sweep.
 */
export function deleteKeyboardImageFiles(uris: string[]): void {
  for (const uri of uris) {
    if (isKeyboardImageFile(uri)) {
      void deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }
}

/** Removes every cached keyboard image, e.g. on sign-out. Best effort. */
export async function clearKeyboardImageFiles(): Promise<void> {
  if (!cacheDirectory) {
    return;
  }
  try {
    await deleteAsync(`${cacheDirectory}${KEYBOARD_IMAGES_DIRECTORY}/`, { idempotent: true });
  } catch {
    // Left for the stale sweep or the OS clearing the cache.
  }
}
