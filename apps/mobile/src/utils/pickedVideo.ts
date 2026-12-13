import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { getInfoAsync } from 'expo-file-system/legacy';
import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { checkVideo, meaningfulFileName, pickerDurationToSeconds, type VideoProblem } from '@/lib/media/videoLimits';
import { readLocalVideo } from '@/utils/generateVideoThumbnail';

/**
 * Picker options for videos. On iOS the picker converts each video to H.264 1080p (about 45 MB a
 * minute) instead of handing over the HEVC/HDR original; it applies to every selected video,
 * including multi-select. Android has no such option: originals come through as they are until
 * on-device compression ships.
 */
export const VIDEO_PICKER_OPTIONS: Pick<ImagePicker.ImagePickerOptions, 'videoExportPreset'> =
  Platform.OS === 'ios' ? { videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080 } : {};

export type VettedVideo =
  | { ok: true; file: MediaFile }
  /** `name` is the file's own name, or null when the picker gave none a person would recognise. */
  | { ok: false; name: string | null; problem: VideoProblem };

async function sizeOf(asset: ImagePicker.ImagePickerAsset): Promise<number | null> {
  if (typeof asset.fileSize === 'number' && asset.fileSize > 0) return asset.fileSize;
  try {
    const info = await getInfoAsync(asset.uri);
    return info.exists && typeof info.size === 'number' ? info.size : null;
  } catch {
    return null;
  }
}

/**
 * Checks a picked video's length, size and readability before anything is uploaded, and builds
 * its attachment (with thumbnail) when it passes. The length and size checks run first so a
 * clip that is plainly too long or big is refused without opening it.
 */
export async function vetPickedVideo(asset: ImagePicker.ImagePickerAsset): Promise<VettedVideo> {
  const shownName = meaningfulFileName(asset.fileName);
  const name = asset.fileName || `media-${Date.now()}.mp4`;
  const sizeBytes = await sizeOf(asset);
  const pickerSeconds = pickerDurationToSeconds(asset.duration);

  if (pickerSeconds != null) {
    const early = checkVideo({ durationSeconds: pickerSeconds, sizeBytes, thumbnailOk: true, platform: Platform.OS });
    if (early) return { ok: false, name: shownName, problem: early };
  }

  const info = await readLocalVideo(asset.uri);
  const durationSeconds = pickerSeconds ?? info.durationSeconds;
  const problem = checkVideo({ durationSeconds, sizeBytes, thumbnailOk: info.thumbnailUri != null, platform: Platform.OS });
  if (problem) return { ok: false, name: shownName, problem };

  return {
    ok: true,
    file: {
      uri: asset.uri,
      name,
      // Android can report "application/octet-stream" (or nothing); Storage rules only accept video/*.
      type: asset.mimeType?.startsWith('video/') ? asset.mimeType : 'video/mp4',
      size: sizeBytes ?? undefined,
      thumbnailUri: info.thumbnailUri,
      caption: null,
    },
  };
}
