const PREVIEW_MAX_LENGTH = 120;

export function buildTextPreview(text: string, emptyFallback: string | null = null): string | null {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return emptyFallback;
  }
  if (normalized.length <= PREVIEW_MAX_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, PREVIEW_MAX_LENGTH - 3)}...`;
}

/**
 * The one-line preview of a message for a notification or push body: its text, or for an
 * image-only message "📷 Photo" / "📷 2 photos".
 */
export function buildMessagePreview(
  message: { text: string; images?: unknown[] | null },
  emptyFallback: string,
): string {
  const textPreview = buildTextPreview(message.text, null);
  if (textPreview) {
    return textPreview;
  }
  const imageCount = message.images?.length ?? 0;
  if (imageCount === 1) {
    return '📷 Photo';
  }
  if (imageCount > 1) {
    return `📷 ${imageCount} photos`;
  }
  return emptyFallback;
}

export function getPostPreviewText(post: { text: string; media: unknown[] | null } | null | undefined): string | null {
  if (post == null) {
    return null;
  }
  const textPreview = buildTextPreview(post.text, null);
  if (textPreview) {
    return textPreview;
  }
  if (post.media != null && post.media.length > 0) {
    return 'Includes a photo or video';
  }
  return null;
}
