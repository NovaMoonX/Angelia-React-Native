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
/**
 * The ✕'s tap box: its own size inside the thumbnail (Android drops touches outside a view's
 * bounds, so hitSlop past the thumbnail's edge wouldn't count), plus hitSlop inwards to 44pt.
 */
const REMOVE_BOX = REMOVE_SIZE + REMOVE_INSET * 2;
const REMOVE_INWARD_SLOP = 44 - REMOVE_BOX;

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

  // Not floored: a full strip ends exactly on the row's right edge (the send button's).
  const size =
    width > 0
      ? Math.min(MAX_THUMB, (width - GAP * (MAX_MESSAGE_IMAGES - 1)) / MAX_MESSAGE_IMAGES)
      : MAX_THUMB;

  return (
    <View
      style={[styles.strip, { paddingLeft: insetLeft }]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width - insetLeft)}
    >
      {images.map((image) => (
        <View
          key={image.uri}
          style={{ width: size, height: size }}
        >
          <View style={[styles.thumb, { borderColor: theme.border, backgroundColor: theme.muted }]}>
            <Image
              source={{ uri: image.uri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              recyclingKey={image.uri}
            />
          </View>
          <Pressable
            onPress={() => onRemove(image.uri)}
            hitSlop={{ bottom: REMOVE_INWARD_SLOP, left: REMOVE_INWARD_SLOP }}
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
            style={styles.removeBox}
          >
            <View style={styles.remove}>
              <Feather name="x" size={13} color="#FFFFFF" />
            </View>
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
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  removeBox: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: REMOVE_BOX,
    height: REMOVE_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remove: {
    width: REMOVE_SIZE,
    height: REMOVE_SIZE,
    borderRadius: REMOVE_SIZE / 2,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
