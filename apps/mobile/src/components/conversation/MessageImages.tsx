import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { MediaGalleryViewer, type GalleryItem } from '@/components/media/MediaGalleryViewer';
import { useTheme } from '@/hooks/useTheme';
import { isGifMimeType } from '@/lib/media/gif';
import type { MessageImage } from '@/models/types';

const RADIUS = 12;
const GRID_GAP = 4;
/** A single photo is never taller than this. */
const SINGLE_MAX_HEIGHT = 260;
/** Beyond 1:2 or 2:1 a single photo is cover-cropped to that shape. */
const SINGLE_MIN_RATIO = 0.5;
const SINGLE_MAX_RATIO = 2;
/**
 * Photos (one or a grid) are never wider than this, so a full grid stays about as tall as one photo
 * and every photo message in a thread ends on the same right edge.
 */
const GRID_MAX_WIDTH = 280;
const FALLBACK_RATIO = 4 / 3;
// Body width of a top-level conversation message on a phone (screen minus row padding, avatar
// and gap); `onLayout` replaces it with the real width, which differs by screen and thread depth.
const BODY_WIDTH_ESTIMATE_INSET = 16 + 16 + 36 + 10;

interface MessageImagesProps {
  images: MessageImage[];
  /** Long-press on a photo opens the same actions as long-pressing the message. */
  onOpenActions?: () => void;
  /** Called from the full-screen viewer's remove button ("Unsend photo"). */
  onRemoveImage?: (image: MessageImage) => void;
  /** The message's only content is one photo: unsending it means deleting the message. */
  onDeleteMessage?: () => void;
  isOnlyContent?: boolean;
  /** Shows the remove button in the viewer. */
  canRemoveImages?: boolean;
  style?: ViewStyle;
}

function singleSize(image: MessageImage, bodyWidth: number) {
  const natural = image.width > 0 && image.height > 0 ? image.width / image.height : FALLBACK_RATIO;
  const ratio = Math.min(Math.max(natural, SINGLE_MIN_RATIO), SINGLE_MAX_RATIO);
  if (bodyWidth / ratio <= SINGLE_MAX_HEIGHT) {
    return { width: bodyWidth, height: bodyWidth / ratio };
  }
  return { width: SINGLE_MAX_HEIGHT * ratio, height: SINGLE_MAX_HEIGHT };
}

/** The photos and GIFs on a message, below its text. Tap opens the full-screen viewer. */
export function MessageImages({
  images,
  onOpenActions,
  onRemoveImage,
  onDeleteMessage,
  isOnlyContent = false,
  canRemoveImages,
  style,
}: MessageImagesProps) {
  const { theme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [bodyWidth, setBodyWidth] = useState(Math.max(windowWidth - BODY_WIDTH_ESTIMATE_INSET, 0));
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const galleryItems = useMemo<GalleryItem[]>(
    () => {
      // Keyed by file, not position, so the viewer keeps its place when a photo is removed.
      const seen = new Map<string, number>();
      return images.map((image) => {
        const base = image.storagePath || image.url;
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        return {
          key: count === 0 ? base : `${base}#${count}`,
          type: 'image' as const,
          uri: image.url,
          mimeType: image.mimeType,
        };
      });
    },
    [images],
  );

  if (images.length === 0) {
    return null;
  }

  const total = images.length;
  const gridWidth = Math.min(bodyWidth, GRID_MAX_WIDTH);
  const half = (gridWidth - GRID_GAP) / 2;

  const renderTile = (index: number, tileStyle: { width: number; height: number }) => {
    const image = images[index];
    const isGif = isGifMimeType(image.mimeType);
    const kind = isGif ? 'GIF' : 'Photo';
    // Optimistic messages carry the local file until the upload finishes and fills storagePath.
    const isUploading = !image.storagePath;
    return (
      <Pressable
        key={`${image.url}-${index}`}
        onPress={() => setViewerIndex(index)}
        onLongPress={onOpenActions}
        accessibilityRole="image"
        accessibilityLabel={total > 1 ? `${kind} ${index + 1} of ${total}` : kind}
        accessibilityHint="Opens full screen"
        style={[styles.tile, tileStyle, { borderColor: theme.border, backgroundColor: theme.muted }]}
      >
        <Image
          source={{ uri: image.url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          recyclingKey={image.url}
          accessible={false}
        />
        {isGif ? (
          // Tells a GIF from a photo before it's opened.
          <View style={styles.gifBadge} pointerEvents="none">
            <Text style={styles.gifBadgeText}>GIF</Text>
          </View>
        ) : null}
        {isUploading ? (
          <View style={styles.uploading} pointerEvents="none">
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
      </Pressable>
    );
  };

  let content: React.ReactNode;
  if (total === 1) {
    content = renderTile(0, singleSize(images[0], gridWidth));
  } else if (total === 3) {
    // One wide photo over two squares: both edges line up with the grid's.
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
    // Two squares over three: every row spans the grid, so both edges line up.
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
    // 2 photos side by side, or 4 in a 2x2 grid.
    const rows: number[][] = [];
    for (let i = 0; i < total; i += 2) {
      rows.push([i, i + 1]);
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
      style={style}
      onLayout={(event) => {
        const next = Math.floor(event.nativeEvent.layout.width);
        if (next > 0 && next !== bodyWidth) {
          setBodyWidth(next);
        }
      }}
    >
      {content}
      <MediaGalleryViewer
        items={galleryItems}
        initialIndex={viewerIndex ?? 0}
        visible={viewerIndex != null}
        onClose={() => setViewerIndex(null)}
        onRemove={onRemoveImage ? (index) => {
          if (isOnlyContent && onDeleteMessage) {
            // Close first: the delete runs behind the viewer otherwise.
            setViewerIndex(null);
            onDeleteMessage();
            return;
          }
          onRemoveImage(images[index]);
        } : undefined}
        confirmRemove={(index) => (isOnlyContent && onDeleteMessage
          ? { title: 'Delete this message?', message: "This is the message's only photo, so unsending it deletes the message.", confirmText: 'Delete' }
          : isGifMimeType(images[index]?.mimeType)
            ? { title: 'Unsend this GIF?', message: "It's removed for everyone.", confirmText: 'Unsend' }
            : { title: 'Unsend this photo?', message: "It's removed for everyone.", confirmText: 'Unsend' })}
        // Not while a photo is still uploading (no storagePath yet): unsending it would fail.
        canRemove={canRemoveImages ? (index) => Boolean(images[index]?.storagePath) : undefined}
        removeLabel={(index) => (isGifMimeType(images[index]?.mimeType) ? 'Unsend GIF' : 'Unsend photo')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  gridRow: {
    flexDirection: 'row',
    gap: GRID_GAP,
  },
  gifBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    paddingHorizontal: 5,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  gifBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  uploading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
});
