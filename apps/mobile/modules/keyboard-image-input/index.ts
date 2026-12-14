import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo-modules-core/types';

/** An image the keyboard (GIF, sticker, image) or the clipboard handed over, copied into the app's cache. */
export interface KeyboardImageFile {
  /** `file://` URI in the app's cache. */
  uri: string;
  mimeType: string;
  /** 0 when the native side couldn't read the size. */
  width: number;
  height: number;
  /** Bytes. */
  size: number;
}

export interface KeyboardImagesEvent {
  /** The React tag of the TextInput that received them (see `attachKeyboardImageInput`). */
  viewTag: number;
  /** `keyboard`: the keyboard inserted it (Android). `paste`: pasted from the clipboard. */
  source: 'keyboard' | 'paste';
  images: KeyboardImageFile[];
  /** Images the native side dropped for being over `maxBytes`. */
  tooLargeCount: number;
  /** Images it couldn't read. */
  failedCount: number;
}

type KeyboardImageInputEvents = {
  onImages: (event: KeyboardImagesEvent) => void;
};

interface KeyboardImageInputNativeModule extends NativeModule<KeyboardImageInputEvents> {
  attach(viewTag: number, maxBytes: number): Promise<boolean>;
}

// Optional: Expo Go, the web, and development builds from before this module was added don't have it.
const native = requireOptionalNativeModule<KeyboardImageInputNativeModule>('KeyboardImageInput');

/** Whether this build can take images from the keyboard or clipboard. */
export const isKeyboardImageInputAvailable = native != null;

/**
 * Makes the TextInput with this React tag accept images: on Android the keyboard's GIF, sticker and
 * image buttons turn on and pasted images arrive too; on iOS pasted images do. Idempotent. Resolves
 * false when the native view isn't there yet (try again after it has laid out).
 */
export async function attachKeyboardImageInput(viewTag: number, maxBytes: number): Promise<boolean> {
  if (!native) {
    return false;
  }
  try {
    const attached = await native.attach(viewTag, maxBytes);
    if (!attached && __DEV__) {
      console.warn(
        `[keyboard-image-input] attach(${viewTag}) found no native text field for that tag; will retry on focus.`,
      );
    }
    return attached;
  } catch (error) {
    if (__DEV__) {
      console.warn(`[keyboard-image-input] attach(${viewTag}) failed:`, error);
    }
    return false;
  }
}

/** Listens for images received by any attached TextInput; filter on `viewTag`. */
export function addKeyboardImagesListener(listener: (event: KeyboardImagesEvent) => void): { remove: () => void } {
  if (!native) {
    return { remove: () => {} };
  }
  return native.addListener('onImages', listener);
}
