import { createVideoPlayer } from 'expo-video';
import type { VideoThumbnail } from 'expo-video';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

/**
 * Waits for the player to reach 'readyToPlay' before proceeding.
 * On iOS, generateThumbnailsAsync requires currentItem to be loaded — calling
 * it immediately after createVideoPlayer returns [] because the asset is not
 * yet attached to the player. This races to the first readyToPlay status event.
 */
function waitForPlayerReady(player: ReturnType<typeof createVideoPlayer>): Promise<void> {
  return new Promise((resolve, reject) => {
    if (player.status === 'readyToPlay') {
      resolve();
      return;
    }
    if (player.status === 'error') {
      reject(new Error('VideoPlayer error'));
      return;
    }
    const sub = player.addListener('statusChange', (payload) => {
      if (payload.status === 'readyToPlay') {
        sub.remove();
        resolve();
      } else if (payload.status === 'error') {
        sub.remove();
        reject(new Error('VideoPlayer error'));
      }
    });
  });
}

/**
 * Generates a thumbnail for a local or remote video URI at t=0 using expo-video's
 * VideoPlayer.generateThumbnailsAsync. Returns a VideoThumbnail SharedRef (usable
 * as an expo-image source), or null if generation fails.
 */
export async function generateVideoThumbnail(
  uri: string,
): Promise<VideoThumbnail | null> {
  if (!uri) return null;
  const player = createVideoPlayer(uri);
  try {
    await waitForPlayerReady(player);
    const thumbnails = await player.generateThumbnailsAsync(0, { maxWidth: 400 });
    return thumbnails[0] ?? null;
  } catch {
    return null;
  } finally {
    // Release the player so it doesn't leak native resources
    player.release();
  }
}

/**
 * Generates a thumbnail for a local video URI at t=0 and saves it as a JPEG
 * in the device cache. Returns a `file://` URI suitable for uploading to
 * Firebase Storage, or null if generation fails.
 */
export async function generateVideoThumbnailFileUri(
  uri: string,
): Promise<string | null> {
  if (!uri) return null;
  const player = createVideoPlayer(uri);
  try {
    await waitForPlayerReady(player);
    const thumbnails = await player.generateThumbnailsAsync(0, { maxWidth: 640 });
    const thumbnail = thumbnails[0];
    if (!thumbnail) return null;

    const ctx = ImageManipulator.manipulate(thumbnail);
    const imageRef = await ctx.renderAsync();
    const result = await imageRef.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
    return result.uri;
  } catch {
    return null;
  } finally {
    player.release();
  }
}

export interface LocalVideoInfo {
  /** `file://` JPEG, or null when the video couldn't be opened. */
  thumbnailUri: string | null;
  /** Length in seconds as the player reads it, or null when it couldn't say. */
  durationSeconds: number | null;
}

/** A video that never reaches readyToPlay is treated as unreadable after this long. */
const READ_VIDEO_TIMEOUT_MS = 20000;

/**
 * Opens a local video once and returns its thumbnail and length. Used where the picker or
 * recorder may not report a duration (some Android originals), so a clip that can't be opened
 * is caught before it is attached.
 */
export async function readLocalVideo(uri: string): Promise<LocalVideoInfo> {
  if (!uri) return { thumbnailUri: null, durationSeconds: null };
  const player = createVideoPlayer(uri);
  try {
    await Promise.race([
      waitForPlayerReady(player),
      new Promise<void>((_, reject) => {
        setTimeout(() => reject(new Error('Video took too long to open')), READ_VIDEO_TIMEOUT_MS);
      }),
    ]);
    const durationSeconds = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : null;
    let thumbnailUri: string | null = null;
    try {
      const thumbnails = await player.generateThumbnailsAsync(0, { maxWidth: 640 });
      const thumbnail = thumbnails[0];
      if (thumbnail) {
        const ctx = ImageManipulator.manipulate(thumbnail);
        const imageRef = await ctx.renderAsync();
        const result = await imageRef.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
        thumbnailUri = result.uri;
      }
    } catch {
      thumbnailUri = null;
    }
    return { thumbnailUri, durationSeconds };
  } catch {
    return { thumbnailUri: null, durationSeconds: null };
  } finally {
    player.release();
  }
}
