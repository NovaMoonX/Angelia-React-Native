import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageStyle } from 'expo-image';
import { useReduceMotion } from '@/hooks/useReduceMotion';

interface GifImageProps {
  uri: string;
  style?: StyleProp<ImageStyle | ViewStyle>;
  contentFit?: 'cover' | 'contain';
  /** Plays even with Reduce Motion on (the person asked to play this one). */
  forcePlay?: boolean;
  /** `false` shows a still frame (many thumbnails in one row don't all animate); `forcePlay` still plays it. Default `true`. */
  autoplay?: boolean;
  /** The file couldn't be loaded (the URL expired or KLIPY removed it). */
  onError?: () => void;
}

/**
 * An animated WebP/GIF from KLIPY. Loaded straight from the URL KLIPY's API gave (never copied or
 * rewritten; expo-image's default HTTP cache is the only copy), still while Reduce Motion is on.
 */
export function GifImage({ uri, style, contentFit = 'cover', forcePlay = false, autoplay = true, onError }: GifImageProps) {
  const reduceMotion = useReduceMotion();
  return (
    <Image
      source={{ uri }}
      style={style as StyleProp<ImageStyle>}
      contentFit={contentFit}
      autoplay={forcePlay || (autoplay && !reduceMotion)}
      recyclingKey={uri}
      onError={onError}
      accessible={false}
    />
  );
}
