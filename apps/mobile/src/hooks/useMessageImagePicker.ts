import { useCallback, useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useToast } from '@/hooks/useToast';
import { trackMediaAttached, trackMediaRefused } from '@/lib/analytics/media';
import { useShowError } from '@/hooks/useShowError';
import { resolveImageMimeType } from '@/lib/media/gif';
import { MAX_MESSAGE_IMAGES, MAX_MESSAGE_IMAGE_MB } from '@/models/constants';
import type { PendingMessageImage } from '@/models/types';

/**
 * The photos and GIFs picked for a message that hasn't been sent yet (at most
 * `MAX_MESSAGE_IMAGES`). Uploading and compressing happen in the send thunk, not here.
 */
export function useMessageImagePicker() {
  const { addToast } = useToast();
  const showError = useShowError();
  const [images, setImages] = useState<PendingMessageImage[]>([]);
  // Guards a double tap on the button while the system picker is opening.
  const isPickingRef = useRef(false);
  // Latest list for `pickImages`, so its `selectionLimit` is never a render behind.
  const imagesRef = useRef<PendingMessageImage[]>([]);
  imagesRef.current = images;

  const remaining = MAX_MESSAGE_IMAGES - images.length;
  const canAddMore = remaining > 0;

  const pickImages = useCallback(async () => {
    const room = MAX_MESSAGE_IMAGES - imagesRef.current.length;
    if (isPickingRef.current) {
      return;
    }
    if (room <= 0) {
      // The button stays tappable (dimmed) at the limit so a tap explains itself.
      trackMediaRefused('message', 'too_many', 'image/jpeg');
      addToast({ type: 'info', title: `A message can have up to ${MAX_MESSAGE_IMAGES} photos.` });
      return;
    }
    isPickingRef.current = true;
    try {
      // Only a hard "denied" blocks us: iOS and the Android photo picker work without a grant
      // until the person has said no once.
      const permission = await ImagePicker.getMediaLibraryPermissionsAsync();
      if (permission.status === ImagePicker.PermissionStatus.DENIED) {
        const asked = permission.canAskAgain
          ? await ImagePicker.requestMediaLibraryPermissionsAsync()
          : permission;
        if (!asked.granted && asked.status === ImagePicker.PermissionStatus.DENIED) {
          trackMediaRefused('message', 'permission_denied', 'image/jpeg');
          addToast({
            type: 'error',
            title: 'Photo access is off',
            description: 'Allow photo access in Settings to add photos.',
            onPress: () => {
              void Linking.openSettings();
            },
          });
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: room,
        // Full quality and the original file: the send thunk compresses JPEGs itself, and
        // anything lower makes iOS re-encode, which turns an animated GIF into a still JPEG.
        quality: 1,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
      if (result.canceled) {
        return;
      }

      const maxBytes = MAX_MESSAGE_IMAGE_MB * 1024 * 1024;
      let skipped = 0;
      const picked: PendingMessageImage[] = [];
      for (const asset of result.assets) {
        if (asset.fileSize && asset.fileSize >= maxBytes) {
          skipped += 1;
          trackMediaRefused('message', 'too_large', resolveImageMimeType(asset.mimeType, asset.fileName));
          continue;
        }
        picked.push({
          uri: asset.uri,
          width: asset.width,
          height: asset.height,
          mimeType: resolveImageMimeType(asset.mimeType, asset.fileName),
          fileName: asset.fileName ?? null,
        });
      }

      if (skipped > 0) {
        addToast({
          type: 'warning',
          title:
            skipped === 1
              ? `1 photo skipped: over ${MAX_MESSAGE_IMAGE_MB}MB`
              : `${skipped} photos skipped: over ${MAX_MESSAGE_IMAGE_MB}MB`,
        });
      }
      if (picked.length > 0) {
        trackMediaAttached('message', 'library', picked.map((image) => image.mimeType));
        setImages((prev) => {
          // The same file picked twice would share a key, and removing one would remove both.
          const have = new Set(prev.map((image) => image.uri));
          const fresh = picked.filter((image) => !have.has(image.uri));
          return [...prev, ...fresh].slice(0, MAX_MESSAGE_IMAGES);
        });
      }
    } catch (err) {
      showError({ action: 'open your photos', error: err });
    } finally {
      isPickingRef.current = false;
    }
  }, [addToast, showError]);

  /** How many more images fit right now (never a render behind, unlike `remaining`). */
  const getRoom = useCallback(() => MAX_MESSAGE_IMAGES - imagesRef.current.length, []);

  /**
   * Adds images that arrived another way than the picker (the keyboard's GIF button, a paste).
   * Updates the ref right away, so a second insert a moment later plans against the new count
   * instead of one render behind (which would let `slice` drop the extra without a word).
   */
  const addPending = useCallback((incoming: PendingMessageImage[]) => {
    if (incoming.length === 0) {
      return;
    }
    const have = new Set(imagesRef.current.map((image) => image.uri));
    const fresh = incoming.filter((image) => !have.has(image.uri));
    if (fresh.length === 0) {
      return;
    }
    const next = [...imagesRef.current, ...fresh].slice(0, MAX_MESSAGE_IMAGES);
    imagesRef.current = next;
    setImages(next);
  }, []);

  const removeImage = useCallback((uri: string) => {
    setImages((prev) => prev.filter((image) => image.uri !== uri));
  }, []);

  const clear = useCallback(() => {
    setImages([]);
  }, []);

  /** Puts images back after a failed send, ahead of anything picked since. */
  const restore = useCallback((previous: PendingMessageImage[]) => {
    setImages((prev) => {
      const uris = new Set(previous.map((image) => image.uri));
      return [...previous, ...prev.filter((image) => !uris.has(image.uri))].slice(
        0,
        MAX_MESSAGE_IMAGES,
      );
    });
  }, []);

  return { images, remaining, canAddMore, pickImages, getRoom, addPending, removeImage, clear, restore };
}
