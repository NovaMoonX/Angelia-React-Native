import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { findNodeHandle, type TextInput } from 'react-native';
import {
  addKeyboardImagesListener,
  attachKeyboardImageInput,
  isKeyboardImageInputAvailable,
  type KeyboardImagesEvent,
} from '../../modules/keyboard-image-input';
import { useToast } from '@/hooks/useToast';
import { trackMediaAttached } from '@/lib/analytics/media';
import { planKeyboardImages } from '@/lib/message/keyboardImages';
import { MAX_MESSAGE_IMAGES, MAX_MESSAGE_IMAGE_MB } from '@/models/constants';
import type { PendingMessageImage } from '@/models/types';

interface ImageTarget {
  getRoom: () => number;
  addPending: (images: PendingMessageImage[]) => void;
}

/**
 * Makes a composer's TextInput take images from the keyboard's GIF, sticker and image buttons
 * (Android) and from paste (both platforms), adding them to the message's pending images exactly
 * like a picked photo: same limits, same strip, sent by the same upload path.
 *
 * Spread `inputProps` onto the TextInput (it needs the same `ref` as `inputRef`). Without the
 * native module (Expo Go, web, an older build) it does nothing.
 *
 * `enabled: false` (while editing a message, which can't take photos) tells the person instead of
 * dropping the image silently.
 */
export function useKeyboardImageInput(
  inputRef: RefObject<TextInput | null>,
  target: ImageTarget,
  enabled: boolean,
) {
  const { addToast } = useToast();
  const latest = useRef({ target, enabled, addToast });
  latest.current = { target, enabled, addToast };
  const attachedTagRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isKeyboardImageInputAvailable) {
      return undefined;
    }
    const subscription = addKeyboardImagesListener((event: KeyboardImagesEvent) => {
      if (event.viewTag !== attachedTagRef.current) {
        return;
      }
      const { target: current, enabled: isEnabled, addToast: toast } = latest.current;
      if (!isEnabled) {
        toast({
          type: 'info',
          title: "Photos can't be added while you're editing a message.",
          dismissKeyboard: true,
        });
        return;
      }
      const room = current.getRoom();
      const plan = planKeyboardImages(event.images, {
        room,
        nativeTooLarge: event.tooLargeCount,
        nativeFailed: event.failedCount,
      });
      current.addPending(plan.accepted);
      // Android keyboard (`keyboard`) or paste (`paste`); only what was added counts.
      if (plan.accepted.length > 0) {
        trackMediaAttached('message', event.source, plan.accepted.map((image) => image.mimeType));
      }

      if (plan.skippedForRoom > 0 || (room <= 0 && event.images.length > 0)) {
        toast({
          type: 'info',
          title: `A message can have up to ${MAX_MESSAGE_IMAGES} photos.`,
          dismissKeyboard: true,
        });
      }
      if (plan.tooLarge > 0) {
        toast({
          type: 'warning',
          dismissKeyboard: true,
          title:
            plan.tooLarge === 1
              ? `1 photo skipped: over ${MAX_MESSAGE_IMAGE_MB}MB`
              : `${plan.tooLarge} photos skipped: over ${MAX_MESSAGE_IMAGE_MB}MB`,
        });
      }
      if (plan.failed > 0) {
        toast({ type: 'error', title: "Couldn't add that image. Try again." });
      }
    });
    return () => subscription.remove();
  }, []);

  // Set when an attach didn't take, so the next focus tries once more (the view can be missing
  // from the native tree at first layout; a field that is being typed in certainly exists).
  const retryOnFocusRef = useRef(false);

  const tryAttach = useCallback(() => {
    if (!isKeyboardImageInputAvailable) {
      return;
    }
    const tag = inputRef.current ? findNodeHandle(inputRef.current) : null;
    if (tag == null) {
      if (__DEV__) {
        console.warn('[keyboard-image-input] no native tag for the TextInput yet; will retry on focus.');
      }
      retryOnFocusRef.current = true;
      return;
    }
    if (tag === attachedTagRef.current) {
      return;
    }
    // Set before the call resolves so an image can't arrive ahead of it.
    attachedTagRef.current = tag;
    void attachKeyboardImageInput(tag, MAX_MESSAGE_IMAGE_MB * 1024 * 1024).then((attached) => {
      if (!attached && attachedTagRef.current === tag) {
        attachedTagRef.current = null;
        retryOnFocusRef.current = true;
      }
    });
  }, [inputRef]);

  // The native view exists once it has laid out, so that is when to attach (not at mount, when
  // React may be ahead of the native tree). Cheap to repeat; skipped once attached.
  const onLayout = useCallback(() => {
    tryAttach();
  }, [tryAttach]);

  // One more try the next time the field is focused after a failed attach.
  const onFocus = useCallback(() => {
    if (!retryOnFocusRef.current) {
      return;
    }
    retryOnFocusRef.current = false;
    tryAttach();
  }, [tryAttach]);

  return { inputProps: { onLayout, onFocus } };
}
