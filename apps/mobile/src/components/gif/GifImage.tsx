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
}

/**
 * An animated WebP/GIF from KLIPY. Loaded straight from the URL KLIPY gave (never copied or
 * rewritten), still while Reduce Motion is on.
 */
export function GifImage({ uri, style, contentFit = 'cover', forcePlay = false }: GifImageProps) {
  const reduceMotion = useReduceMotion();
  return (
    <Image
      source={{ uri }}
      style={style as StyleProp<ImageStyle>}
      contentFit={contentFit}
      autoplay={forcePlay || !reduceMotion}
      recyclingKey={uri}
      accessible={false}
    />
  );
}
