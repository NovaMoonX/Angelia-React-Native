import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { MAX_MESSAGE_IMAGES } from '@/models/constants';
import type { PendingMessageImage } from '@/models/types';

const GAP = 8;
const MAX_THUMB = 64;
const REMOVE_SIZE = 22;
const REMOVE_INSET = 4;

interface PendingImageStripProps {
  images: PendingMessageImage[];
  onRemove: (uri: string) => void;
  /** Left inset so the first thumbnail lines up with the text input, not the image button. */
  insetLeft?: number;
}

/**
 * The photos picked for a message, above the composer's input row. Thumbnails shrink so a full
 * strip of `MAX_MESSAGE_IMAGES` always fits the row, even on a narrow phone.
 */
export function PendingImageStrip({ images, onRemove, insetLeft = 0 }: PendingImageStripProps) {
  const { theme } = useTheme();
  const [width, setWidth] = useState(0);

  if (images.length === 0) {
    return null;
  }

  const size =
    width > 0
      ? Math.min(MAX_THUMB, Math.floor((width - GAP * (MAX_MESSAGE_IMAGES - 1)) / MAX_MESSAGE_IMAGES))
      : MAX_THUMB;

  return (
    <View
      style={[styles.strip, { paddingLeft: insetLeft }]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width - insetLeft)}
    >
      {images.map((image) => (
        <View
          key={image.uri}
          style={[
            styles.thumb,
            { width: size, height: size, borderColor: theme.border, backgroundColor: theme.muted },
          ]}
        >
          <Image
            source={{ uri: image.uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            recyclingKey={image.uri}
          />
          <Pressable
            onPress={() => onRemove(image.uri)}
            hitSlop={(44 - REMOVE_SIZE) / 2}
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
            style={styles.remove}
          >
            <Feather name="x" size={13} color="#FFFFFF" />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: 8,
  },
  thumb: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  remove: {
    position: 'absolute',
    top: REMOVE_INSET,
    right: REMOVE_INSET,
    width: REMOVE_SIZE,
    height: REMOVE_SIZE,
    borderRadius: REMOVE_SIZE / 2,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
