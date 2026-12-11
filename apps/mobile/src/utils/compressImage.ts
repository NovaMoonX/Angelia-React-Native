import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { isGifMimeType } from '@/lib/media/gif';
import {
  detectImageTraits,
  IMAGE_HEADER_BYTES,
  mimeTypeForFormat,
  planImageAction,
  type ImageTraits,
} from '@/lib/media/imageFormat';

const MAX_DIMENSION = 1920;
const COMPRESSION_QUALITY = 0.75;

/** The file to upload and its real type: the mime type always matches what is in the file. */
export interface CompressedImage {
  uri: string;
  mimeType: string;
}

/**
 * Prepares a local image for upload, capping the longest dimension at MAX_DIMENSION.
 * - Opaque stills are re-encoded as JPEG.
 * - Stills with transparency (PNG with alpha, WebP with alpha, HEIC with an alpha plane) keep it:
 *   a PNG/WebP that already fits is used as is, a larger one is resized and saved as PNG, and a
 *   HEIC is converted to PNG.
 * - Videos, GIFs, animated WebP and APNG are passed through unchanged (a re-encode would keep
 *   only the first frame).
 * If anything fails, the original is returned with its original type.
 */
export async function compressImage(uri: string, mimeType: string): Promise<CompressedImage> {
  const original: CompressedImage = { uri, mimeType };
  if (!mimeType.startsWith('image/')) return original;
  // Re-encoding a GIF as JPEG keeps only its first frame.
  if (isGifMimeType(mimeType)) return original;

  try {
    const traits = readImageTraits(uri) ?? traitsFromMimeType(mimeType);
    // Fetch the image dimensions first to determine which axis to constrain
    const { width, height } = await getImageDimensions(uri);
    const longest = Math.max(width, height);
    const action = planImageAction(traits, longest, MAX_DIMENSION);

    if (action.kind === 'keep') {
      // Name the file by what it really is, in case the picker's mime type was off.
      return { uri, mimeType: mimeTypeForFormat(traits.format) ?? mimeType };
    }

    const format = action.format === 'png' ? SaveFormat.PNG : SaveFormat.JPEG;
    // Constrain the longest side; expo-image-manipulator preserves aspect ratio
    // when only one dimension is provided. An image already within bounds is only re-encoded.
    const actions =
      longest <= MAX_DIMENSION
        ? []
        : [{ resize: width >= height ? { width: MAX_DIMENSION } : { height: MAX_DIMENSION } }];

    const result = await manipulateAsync(uri, actions, {
      // PNG is lossless; the quality only applies to JPEG.
      compress: COMPRESSION_QUALITY,
      format,
    });
    return { uri: result.uri, mimeType: action.format === 'png' ? 'image/png' : 'image/jpeg' };
  } catch {
    // If compression fails for any reason, fall back to the original
    return original;
  }
}

/** The format and transparency of the file at `uri` from its first bytes, or null if it can't be read. */
function readImageTraits(uri: string): ImageTraits | null {
  try {
    const handle = new File(uri).open();
    try {
      const length = Math.min(handle.size ?? IMAGE_HEADER_BYTES, IMAGE_HEADER_BYTES);
      const traits = detectImageTraits(handle.readBytes(length));
      return traits.format === 'unknown' ? null : traits;
    } finally {
      handle.close();
    }
  } catch {
    return null;
  }
}

/**
 * When the header can't be read or isn't recognised, go by the mime type: a PNG or WebP might be
 * see-through, so assume it is rather than flatten it. Everything else is re-encoded as before.
 */
function traitsFromMimeType(mimeType: string): ImageTraits {
  const type = mimeType.toLowerCase();
  if (type === 'image/png') return { format: 'png', hasAlpha: true, animated: false };
  if (type === 'image/webp') return { format: 'webp', hasAlpha: true, animated: false };
  return { format: 'unknown', hasAlpha: false, animated: false };
}

function getImageDimensions(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    // React Native's Image.getSize is the standard way to fetch dimensions
    // without loading the full bitmap into JS memory.
    const { Image } = require('react-native') as typeof import('react-native');
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      () => resolve({ width: 0, height: 0 }), // fallback; compressImage will skip resize
    );
  });
}
