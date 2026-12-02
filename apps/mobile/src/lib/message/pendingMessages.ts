import type { Message } from '@/models/types';

/** A message shown optimistically whose photos are still uploading (not written to Firestore yet). */
export function isUploadingMessage(message: Message): boolean {
  return (message.images ?? []).some((image) => image.storagePath === '');
}

/**
 * A listener snapshot replaces the whole message list, which would drop a message whose photos
 * are still uploading (it's written only after the upload). Keep those until the write lands.
 */
export function mergeSnapshotWithUploading(snapshot: Message[], current: Message[] | undefined): Message[] {
  const uploading = (current ?? []).filter((message) => {
    return isUploadingMessage(message) && !snapshot.some((item) => item.id === message.id);
  });
  if (uploading.length === 0) {
    return snapshot;
  }
  return [...snapshot, ...uploading].sort((a, b) => a.timestamp - b.timestamp);
}
