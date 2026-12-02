import React, { useMemo } from 'react';
import { MediaGalleryViewer, type GalleryItem } from '@/components/media/MediaGalleryViewer';

interface MediaViewerModalProps {
  /** URI or URL of the media to display */
  uri: string;
  /** 'image' | 'video' | 'audio' */
  mediaType: 'image' | 'video' | 'audio';
  visible: boolean;
  onClose: () => void;
  /** Optional caption to show at the bottom of the full-screen view */
  caption?: string | null;
  /** Optional title to show for audio in the full-screen view */
  title?: string | null;
}

/**
 * Full-screen viewer for a single image, video or audio clip: a one-item `MediaGalleryViewer`
 * (pinch-zoom for images, native controls for video). Use the gallery directly to swipe between
 * several attachments.
 */
export function MediaViewerModal({
  uri,
  mediaType,
  visible,
  onClose,
  caption,
  title,
}: MediaViewerModalProps) {
  const items = useMemo<GalleryItem[]>(
    () => [{ key: uri, type: mediaType, uri, caption, title }],
    [uri, mediaType, caption, title],
  );
  return <MediaGalleryViewer items={items} initialIndex={0} visible={visible} onClose={onClose} />;
}
