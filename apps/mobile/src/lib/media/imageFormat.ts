/**
 * Image format sniffing from a file's first bytes, so a still with transparency (or an animated
 * WebP/APNG) isn't flattened by a JPEG re-encode. Pure functions over a `Uint8Array`; reading the
 * bytes is `compressImage`'s job.
 */

export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'heic' | 'unknown';

export interface ImageTraits {
  format: ImageFormat;
  /** The image can have see-through pixels (an alpha channel, or a transparent colour). */
  hasAlpha: boolean;
  /** More than one frame (GIF, APNG, animated WebP). */
  animated: boolean;
}

/** How much of the start of a file `detectImageTraits` needs. */
export const IMAGE_HEADER_BYTES = 64 * 1024;

const UNKNOWN: ImageTraits = { format: 'unknown', hasAlpha: false, animated: false };

const MIME_TYPE_BY_FORMAT: Record<ImageFormat, string | null> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  unknown: null,
};

/** The mime type of a detected format, or null when the format is unknown. */
export function mimeTypeForFormat(format: ImageFormat): string | null {
  return MIME_TYPE_BY_FORMAT[format];
}

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

/** `name` with its extension swapped for the one that matches `mimeType` (kept as is for an unknown type). */
export function withExtensionForMimeType(name: string, mimeType: string): string {
  const extension = EXTENSION_BY_MIME_TYPE[mimeType.toLowerCase()];
  if (!extension) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}.${extension}`;
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset < 0 || offset + text.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function uint32BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function uint32LE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset + 3] << 24) | (bytes[offset + 2] << 16) | (bytes[offset + 1] << 8) | bytes[offset]) >>> 0;
}

function detectPng(bytes: Uint8Array): ImageTraits {
  // IHDR is the first chunk: length(4) "IHDR"(4) width(4) height(4) bit depth(1) colour type(1).
  if (bytes.length < 26 || !ascii(bytes, 12, 'IHDR')) {
    return { format: 'png', hasAlpha: true, animated: false };
  }
  const colourType = bytes[25];
  let hasAlpha = colourType === 4 || colourType === 6;
  let animated = false;

  // Walk the chunks up to the first IDAT: a tRNS (transparent colour or palette alpha) and the
  // APNG acTL chunk both have to come before it.
  let offset = 8;
  let reachedImageData = false;
  while (offset + 8 <= bytes.length) {
    const length = uint32BE(bytes, offset);
    if (ascii(bytes, offset + 4, 'IDAT') || ascii(bytes, offset + 4, 'IEND')) {
      reachedImageData = true;
      break;
    }
    if (ascii(bytes, offset + 4, 'tRNS')) {
      hasAlpha = true;
    } else if (ascii(bytes, offset + 4, 'acTL')) {
      animated = true;
    }
    // length + type(4) + crc(4) + the 8 bytes already counted for length and type.
    offset += length + 12;
  }

  // A huge metadata chunk pushed IDAT past what we read: we can't rule out a tRNS chunk, so
  // assume the image is see-through rather than risk flattening it.
  if (!reachedImageData && !hasAlpha) {
    hasAlpha = true;
  }
  return { format: 'png', hasAlpha, animated };
}

function detectWebp(bytes: Uint8Array): ImageTraits {
  // "RIFF" size(4) "WEBP", then the first chunk: fourcc(4) size(4) payload.
  const chunk = 12;
  if (ascii(bytes, chunk, 'VP8X') && bytes.length > chunk + 8) {
    // VP8X payload starts with a flags byte: 0x10 = alpha, 0x02 = animation.
    const flags = bytes[chunk + 8];
    return { format: 'webp', hasAlpha: (flags & 0x10) !== 0, animated: (flags & 0x02) !== 0 };
  }
  if (ascii(bytes, chunk, 'VP8L') && bytes.length > chunk + 12) {
    // Lossless: signature 0x2F, then 14 bits width-1, 14 bits height-1, 1 alpha bit, 3 version
    // bits, all little-endian from the byte after the signature. The alpha bit is bit 28.
    const hasSignature = bytes[chunk + 8] === 0x2f;
    const header = uint32LE(bytes, chunk + 9);
    return { format: 'webp', hasAlpha: hasSignature && ((header >>> 28) & 1) === 1, animated: false };
  }
  // A lossy "VP8 " stream has no alpha.
  return { format: 'webp', hasAlpha: false, animated: false };
}

/** Alpha-plane markers in a HEIF/HEIC `auxC` property: how an image with transparency is stored. */
const HEIF_ALPHA_MARKERS = ['urn:mpeg:hevc:2015:auxid:1', 'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha'];

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

function indexOfAscii(bytes: Uint8Array, text: string, start: number, end: number): number {
  const last = Math.min(end, bytes.length) - text.length;
  for (let i = start; i <= last; i += 1) {
    if (ascii(bytes, i, text)) {
      return i;
    }
  }
  return -1;
}

function detectHeic(bytes: Uint8Array): ImageTraits {
  // The alpha plane is an auxiliary image declared in the `meta` box, which sits near the start.
  let hasAlpha = false;
  let offset = 0;
  while (offset + 8 <= bytes.length) {
    const size = uint32BE(bytes, offset);
    if (ascii(bytes, offset + 4, 'meta')) {
      const end = size >= 8 ? offset + size : bytes.length;
      hasAlpha = HEIF_ALPHA_MARKERS.some((marker) => indexOfAscii(bytes, marker, offset + 8, end) >= 0);
      break;
    }
    if (size < 8) {
      break;
    }
    offset += size;
  }
  return { format: 'heic', hasAlpha, animated: false };
}

/** What the first bytes of an image file say about it (`IMAGE_HEADER_BYTES` is enough). */
export function detectImageTraits(bytes: Uint8Array): ImageTraits {
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 'PNG\r\n\x1a\n')) {
    return detectPng(bytes);
  }
  if (ascii(bytes, 0, 'GIF8')) {
    return { format: 'gif', hasAlpha: true, animated: true };
  }
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) {
    return detectWebp(bytes);
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { format: 'jpeg', hasAlpha: false, animated: false };
  }
  if (ascii(bytes, 4, 'ftyp') && HEIC_BRANDS.some((brand) => ascii(bytes, 8, brand))) {
    return detectHeic(bytes);
  }
  return UNKNOWN;
}

export type ImageAction =
  /** Upload the file as picked. */
  | { kind: 'keep' }
  /** Re-encode (resizing when over the limit) as this format. */
  | { kind: 'reencode'; format: 'jpeg' | 'png' };

/**
 * What to do with a picked still before upload.
 * - GIF, animated WebP and APNG: keep, since any re-encode drops all but the first frame.
 * - Transparency: JPEG would fill it with a solid colour, so a PNG/WebP within the size limit is
 *   kept, a larger one is resized and saved as PNG, and a HEIC is converted to PNG.
 * - Anything else: JPEG, as before.
 */
export function planImageAction(traits: ImageTraits, longestSide: number, maxDimension: number): ImageAction {
  if (traits.animated) {
    return { kind: 'keep' };
  }
  if (traits.hasAlpha) {
    if (traits.format === 'heic') {
      return { kind: 'reencode', format: 'png' };
    }
    return longestSide <= maxDimension ? { kind: 'keep' } : { kind: 'reencode', format: 'png' };
  }
  return { kind: 'reencode', format: 'jpeg' };
}
