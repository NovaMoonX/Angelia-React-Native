/** GIF helpers: animated GIFs must skip JPEG compression and keep their type end to end. */

/** The mime type for a picked asset, from the picker's value or else the file name. */
export function resolveImageMimeType(mimeType: string | null | undefined, fileName: string | null | undefined): string {
  if (mimeType) {
    return mimeType;
  }
  if (fileName && /\.gif$/i.test(fileName)) {
    return 'image/gif';
  }
  return 'image/jpeg';
}

export function isGifMimeType(mimeType: string | null | undefined): boolean {
  return (mimeType ?? '').toLowerCase() === 'image/gif';
}

/**
 * Whether a URL points at a GIF. Firebase download URLs end in `?alt=media&token=…` and encode the
 * path (`posts%2Fid%2Fname.gif`), so look at the path before the query.
 */
export function isGifUrl(url: string): boolean {
  const raw = url.split('?')[0] ?? '';
  let path = raw;
  try {
    path = decodeURIComponent(raw);
  } catch {
    // A stray % (e.g. a local file named "100%.gif") isn't valid encoding; test the raw path.
  }
  return /\.gif$/i.test(path);
}
