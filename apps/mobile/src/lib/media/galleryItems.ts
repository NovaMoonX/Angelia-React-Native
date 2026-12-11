import type { GalleryItem } from '@/components/media/MediaGalleryViewer';
import type { MediaItem } from '@/models/types';
import { isGifUrl } from '@/lib/media/gif';

/**
 * A post's attachments as pages for the swipeable viewer, in order. Keys are the URL plus the index so
 * the same file attached twice still gets two stable pages. Post media carries no mime type, so a GIF
 * is spotted from its URL.
 */
export function toGalleryItems(media: MediaItem[]): GalleryItem[] {
  return media.map((item, index) => ({
    key: `${item.url}#${index}`,
    type: item.type,
    uri: item.url,
    mimeType: item.type === 'image' && isGifUrl(item.url) ? 'image/gif' : null,
    thumbnailUri: item.thumbnailUrl ?? null,
    title: item.title ?? null,
    caption: item.caption ?? null,
  }));
}
