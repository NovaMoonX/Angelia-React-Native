import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { MediaViewerModal } from '@/components/MediaViewerModal';
import { useTheme } from '@/hooks/useTheme';
import type { MessageImage } from '@/models/types';

const RADIUS = 12;
const GRID_GAP = 4;
/** A single photo is never taller than this. */
const SINGLE_MAX_HEIGHT = 260;
/** Beyond 1:2 or 2:1 a single photo is cover-cropped to that shape. */
const SINGLE_MIN_RATIO = 0.5;
const SINGLE_MAX_RATIO = 2;
const GRID_MAX_WIDTH = 280;
const FALLBACK_RATIO = 4 / 3;
// Body width of a top-level message (screen minus row padding, avatar and gap); `onLayout` replaces
// it with the real width, which differs by screen and thread depth.
const BODY_WIDTH_ESTIMATE_INSET = 16 + 16 + 36 + 10;

interface MessageImagesProps {
  images: MessageImage[];
}

function singleSize(image: MessageImage, bodyWidth: number) {
  const natural = image.width > 0 && image.height > 0 ? image.width / image.height : FALLBACK_RATIO;
  const ratio = Math.min(Math.max(natural, SINGLE_MIN_RATIO), SINGLE_MAX_RATIO);
  if (bodyWidth / ratio <= SINGLE_MAX_HEIGHT) {
    return { width: bodyWidth, height: bodyWidth / ratio };
  }
  return { width: SINGLE_MAX_HEIGHT * ratio, height: SINGLE_MAX_HEIGHT };
}

/**
 * Read-only photos and GIFs on a message (sent from 1.0.10 or later), below its text.
 * Tap opens the photo full screen. GIFs animate (expo-image).
 */
export function MessageImages({ images }: MessageImagesProps) {
  const { theme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [bodyWidth, setBodyWidth] = useState(Math.max(windowWidth - BODY_WIDTH_ESTIMATE_INSET, 0));
  const [viewerUri, setViewerUri] = useState<string | null>(null);

  const total = images.length;
  if (total === 0) {
    return null;
  }

  const gridWidth = Math.min(bodyWidth, GRID_MAX_WIDTH);
  const half = (gridWidth - GRID_GAP) / 2;

  const renderTile = (index: number, tileSize: { width: number; height: number }) => {
    const image = images[index];
    return (
      <Pressable
        key={`${image.url}-${index}`}
        onPress={() => setViewerUri(image.url)}
        accessibilityRole="image"
        accessibilityLabel="Photo"
        accessibilityHint="Opens full screen"
        style={[styles.tile, tileSize, { borderColor: theme.border, backgroundColor: theme.muted }]}
      >
        {/* Shows through while the photo loads, or if it can't be loaded. */}
        <View style={styles.altWrap} pointerEvents="none">
          <Text style={[styles.altText, { color: theme.mutedForeground }]}>Photo</Text>
        </View>
        <Image
          source={{ uri: image.url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          recyclingKey={image.url}
          accessible={false}
        />
      </Pressable>
    );
  };

  let content: React.ReactNode;
  if (total === 1) {
    content = renderTile(0, singleSize(images[0], gridWidth));
  } else if (total === 3) {
    // One wide photo over two squares.
    content = (
      <View style={{ width: gridWidth, gap: GRID_GAP }}>
        {renderTile(0, { width: gridWidth, height: half })}
        <View style={styles.gridRow}>
          {renderTile(1, { width: half, height: half })}
          {renderTile(2, { width: half, height: half })}
        </View>
      </View>
    );
  } else if (total === 5) {
    // Two squares over three.
    const third = (gridWidth - GRID_GAP * 2) / 3;
    content = (
      <View style={{ width: gridWidth, gap: GRID_GAP }}>
        <View style={styles.gridRow}>
          {renderTile(0, { width: half, height: half })}
          {renderTile(1, { width: half, height: half })}
        </View>
        <View style={styles.gridRow}>
          {renderTile(2, { width: third, height: third })}
          {renderTile(3, { width: third, height: third })}
          {renderTile(4, { width: third, height: third })}
        </View>
      </View>
    );
  } else {
    // 2 photos side by side, or 4 in a 2x2 grid (anything longer wraps in pairs).
    const rows: number[][] = [];
    for (let i = 0; i < total; i += 2) {
      rows.push(i + 1 < total ? [i, i + 1] : [i]);
    }
    content = (
      <View style={{ width: gridWidth, gap: GRID_GAP }}>
        {rows.map((row) => (
          <View key={row[0]} style={styles.gridRow}>
            {row.map((index) => renderTile(index, { width: half, height: half }))}
          </View>
        ))}
      </View>
    );
  }

  return (
    <View
      style={styles.container}
      onLayout={(event) => {
        const next = Math.floor(event.nativeEvent.layout.width);
        if (next > 0 && next !== bodyWidth) {
          setBodyWidth(next);
        }
      }}
    >
      {content}
      <MediaViewerModal
        uri={viewerUri ?? ''}
        mediaType="image"
        visible={viewerUri != null}
        onClose={() => setViewerUri(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 6,
  },
  tile: {
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  gridRow: {
    flexDirection: 'row',
    gap: GRID_GAP,
  },
  altWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  altText: {
    fontSize: 12,
    opacity: 0.8,
  },
});
