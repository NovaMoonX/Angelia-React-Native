import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ZoomableImage } from '@/components/ZoomableImage';
import { AudioAttachmentPlayer } from '@/components/AudioAttachmentPlayer';
import { isGifMimeType } from '@/lib/media/gif';

export interface GalleryItem {
  /** Stable id, so the viewer keeps its place when items are removed. */
  key: string;
  type: 'image' | 'video' | 'audio';
  uri: string;
  mimeType?: string | null;
  /** Shown on a video page until it is the visible page. */
  thumbnailUri?: string | null;
  /** Shown on an audio page. */
  title?: string | null;
  /** Shown at the bottom of the page. */
  caption?: string | null;
}

interface MediaGalleryViewerProps {
  items: GalleryItem[];
  /** The page the viewer opens on. */
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  /**
   * Shows a remove button on the pages `canRemove` allows. The caller confirms and updates the data;
   * when `items` shrinks the viewer stays on the next page, or closes when none are left.
   */
  onRemove?: (index: number) => void;
  canRemove?: (index: number) => boolean;
  /** Label of the remove button, e.g. "Unsend photo". */
  removeLabel?: string | ((index: number) => string);
  /**
   * Confirm before `onRemove`, shown inside the viewer: the app's confirm dialog is a modal of its
   * own and iOS won't present it over this one.
   */
  confirmRemove?: (index: number) => { title: string; message: string; confirmText: string };
}

const BUTTON_SIZE = 44;
/** One inset for every control on the viewer's edges (✕ and both arrows). */
const EDGE_INSET = 16;
const REMOVE_COLOR = '#F87171';

function itemNoun(item: GalleryItem): string {
  if (item.type === 'video') return 'Video';
  if (item.type === 'audio') return 'Audio clip';
  return isGifMimeType(item.mimeType) ? 'GIF' : 'Photo';
}

/** Mounted only while its page is the visible one, so leaving the page (or closing) stops playback. */
function VideoPage({ uri }: { uri: string }) {
  // Cache remote videos so a replay (or swiping back to one) doesn't download it again.
  const player = useVideoPlayer({ uri, useCaching: /^https?:/i.test(uri) }, (p) => {
    p.loop = false;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="contain"
      nativeControls
    />
  );
}

interface GalleryPageProps {
  item: GalleryItem;
  isActive: boolean;
  width: number;
  height: number;
  position: number;
  total: number;
  onZoomedChange: (zoomed: boolean) => void;
}

const GalleryPage = React.memo(function GalleryPage({
  item,
  isActive,
  width,
  height,
  position,
  total,
  onZoomedChange,
}: GalleryPageProps) {
  let content: React.ReactNode;
  if (item.type === 'video') {
    content = isActive ? (
      <VideoPage uri={item.uri} />
    ) : item.thumbnailUri ? (
      <Image source={{ uri: item.thumbnailUri }} style={StyleSheet.absoluteFill} contentFit="contain" />
    ) : null;
  } else if (item.type === 'audio') {
    content = (
      <View style={styles.audioWrap}>
        <AudioAttachmentPlayer uri={item.uri} variant="full" title={item.title} isActive={isActive} />
      </View>
    );
  } else {
    content = (
      <ZoomableImage
        uri={item.uri}
        // Zoom resets when the page is left.
        visible={isActive}
        onZoomedChange={isActive ? onZoomedChange : undefined}
      />
    );
  }

  const isImage = item.type === 'image';
  return (
    <View
      style={{ width, height }}
      accessible={isImage}
      accessibilityRole={isImage ? 'image' : undefined}
      accessibilityLabel={isImage ? `${itemNoun(item)} ${position + 1} of ${total}` : undefined}
    >
      {content}
    </View>
  );
});

function GalleryContent({
  items,
  initialIndex,
  onClose,
  onRemove,
  canRemove,
  removeLabel,
  confirmRemove,
}: Omit<MediaGalleryViewerProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const total = items.length;
  const [index, setIndex] = useState(() => Math.min(Math.max(initialIndex, 0), Math.max(total - 1, 0)));
  const [zoomed, setZoomed] = useState(false);
  const [confirmingIndex, setConfirmingIndex] = useState<number | null>(null);
  const listRef = useRef<FlatList<GalleryItem>>(null);
  const indexRef = useRef(index);

  const goTo = useCallback((next: number) => {
    indexRef.current = next;
    setZoomed(false);
    setIndex(next);
  }, []);

  // Items shrank (a photo was removed): stay on the next page, or close when none are left.
  useEffect(() => {
    setZoomed(false);
    if (total === 0) {
      onClose();
      return;
    }
    if (indexRef.current > total - 1) {
      const last = total - 1;
      goTo(last);
      listRef.current?.scrollToIndex({ index: last, animated: false });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  // While an arrow scrolls the list, its in-between offsets round to the old page; acting on them
  // flipped the counter back and forth and remounted video/audio pages. Ignore them until the
  // target page is reached.
  const arrowTargetRef = useRef<number | null>(null);
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (width <= 0) return;
      const next = Math.round(event.nativeEvent.contentOffset.x / width);
      if (arrowTargetRef.current !== null) {
        if (Math.abs(event.nativeEvent.contentOffset.x - arrowTargetRef.current * width) < 1) {
          arrowTargetRef.current = null;
        }
        return;
      }
      if (next !== indexRef.current && next >= 0 && next < total) {
        goTo(next);
      }
    },
    [width, total, goTo],
  );

  const step = (delta: number) => {
    const next = indexRef.current + delta;
    if (next < 0 || next > total - 1) return;
    arrowTargetRef.current = next;
    listRef.current?.scrollToIndex({ index: next, animated: true });
    goTo(next);
  };

  const current = items[Math.min(index, total - 1)];
  if (!current) {
    return null;
  }

  const showNav = total > 1;
  const showRemove = !!onRemove && !!canRemove && canRemove(index);
  const removeText = typeof removeLabel === 'function' ? removeLabel(index) : removeLabel ?? 'Remove';
  const sideInset = (safe: number) => Math.max(EDGE_INSET, safe + 8);

  return (
    // GestureHandlerRootView is required inside a Modal on Android so that GestureDetector
    // receives touch events from the modal's separate native window.
    <GestureHandlerRootView style={styles.overlay}>
      <FlatList
        // A new width (rotation) re-lays out the pages on the current one.
        key={width}
        ref={listRef}
        data={items}
        keyExtractor={(item) => item.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        // Paging waits while the image is zoomed so a drag pans the image instead.
        scrollEnabled={showNav && !zoomed && confirmingIndex === null}
        initialScrollIndex={index}
        initialNumToRender={3}
        windowSize={3}
        removeClippedSubviews={false}
        getItemLayout={(_data, i) => ({ length: width, offset: width * i, index: i })}
        onScroll={handleScroll}
        onMomentumScrollEnd={() => {
          arrowTargetRef.current = null;
        }}
        onScrollBeginDrag={() => {
          // A finger takes over from an arrow.
          arrowTargetRef.current = null;
        }}
        scrollEventThrottle={16}
        extraData={index}
        renderItem={({ item, index: i }) => (
          <GalleryPage
            item={item}
            isActive={i === index}
            width={width}
            height={height}
            position={i}
            total={total}
            onZoomedChange={setZoomed}
          />
        )}
      />

      <Pressable
        style={[styles.roundButton, { top: insets.top + 12, right: sideInset(insets.right) }]}
        onPress={onClose}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <Feather name="x" size={26} color="#FFF" />
      </Pressable>

      {showNav ? (
        <View
          style={[styles.counterRow, { top: insets.top + 12 }]}
          pointerEvents="none"
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={`${itemNoun(current)} ${index + 1} of ${total}`}
        >
          <Text style={styles.counterText}>{`${index + 1} of ${total}`}</Text>
        </View>
      ) : null}

      {showNav && !zoomed && confirmingIndex === null && index > 0 ? (
        <Pressable
          style={[styles.roundButton, styles.arrow, { left: sideInset(insets.left) }]}
          onPress={() => step(-1)}
          accessibilityRole="button"
          accessibilityLabel="Previous"
        >
          <Feather name="chevron-left" size={26} color="#FFF" />
        </Pressable>
      ) : null}
      {showNav && !zoomed && confirmingIndex === null && index < total - 1 ? (
        <Pressable
          style={[styles.roundButton, styles.arrow, { right: sideInset(insets.right) }]}
          onPress={() => step(1)}
          accessibilityRole="button"
          accessibilityLabel="Next"
        >
          <Feather name="chevron-right" size={26} color="#FFF" />
        </Pressable>
      ) : null}

      {!!current.caption || showRemove ? (
        <View style={[styles.bottomStack, { bottom: insets.bottom + 16 }]} pointerEvents="box-none">
          {!!current.caption && (
            <View style={styles.captionContainer}>
              <Text style={styles.captionText}>{current.caption}</Text>
            </View>
          )}
          {showRemove ? (
            <Pressable
              style={styles.removeButton}
              onPress={() => {
                if (confirmRemove) {
                  setConfirmingIndex(index);
                  return;
                }
                onRemove?.(index);
              }}
              accessibilityRole="button"
              accessibilityLabel={removeText}
            >
              <Feather name="trash-2" size={18} color={REMOVE_COLOR} />
              <Text style={styles.removeText}>{removeText}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {confirmingIndex !== null && confirmRemove ? (
        <View style={styles.confirmBackdrop}>
          {/* Tapping outside the card cancels, like sheets elsewhere. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setConfirmingIndex(null)}
            accessibilityLabel="Cancel"
          />
          <View style={styles.confirmCard} accessibilityViewIsModal>
            <Text style={styles.confirmTitle}>{confirmRemove(confirmingIndex).title}</Text>
            <Text style={styles.confirmMessage}>{confirmRemove(confirmingIndex).message}</Text>
            <View style={styles.confirmActions}>
              <Pressable
                style={styles.confirmButton}
                onPress={() => setConfirmingIndex(null)}
                accessibilityRole="button"
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.confirmButton, styles.confirmDestructive]}
                onPress={() => {
                  const target = confirmingIndex;
                  setConfirmingIndex(null);
                  onRemove?.(target);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.confirmDestructiveText}>{confirmRemove(confirmingIndex).confirmText}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </GestureHandlerRootView>
  );
}

/**
 * Full-screen viewer for a set of images, GIFs, videos and audio clips: swipe (or use the arrows)
 * to move between them. Images pinch-zoom and pan; while zoomed a drag pans the image and paging
 * waits. Only the visible page plays.
 */
export function MediaGalleryViewer({ visible, ...rest }: MediaGalleryViewerProps) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={rest.onClose}
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      {/* Content mounts per open, so it starts on `initialIndex` and players are released on close. */}
      {visible ? <GalleryContent {...rest} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  confirmBackdrop: {
    ...StyleSheet.absoluteFillObject,
    // Above ✕, the counter and the remove button, which otherwise stayed lit and tappable.
    zIndex: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    backgroundColor: '#1F2937',
    padding: 20,
    gap: 8,
  },
  confirmTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  confirmMessage: {
    color: '#D1D5DB',
    fontSize: 14,
    lineHeight: 20,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  confirmButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDestructive: {
    backgroundColor: '#DC2626',
  },
  confirmCancelText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  confirmDestructiveText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  overlay: {
    flex: 1,
    backgroundColor: '#000',
  },
  roundButton: {
    position: 'absolute',
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    // A dark scrim with a hairline: a translucent white circle vanished over light photos.
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  arrow: {
    top: '50%',
    marginTop: -BUTTON_SIZE / 2,
  },
  counterRow: {
    position: 'absolute',
    left: 72,
    right: 72,
    height: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  counterText: {
    color: '#FFF',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  bottomStack: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 12,
    zIndex: 10,
  },
  captionContainer: {
    alignSelf: 'stretch',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  captionText: {
    color: '#FFF',
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: BUTTON_SIZE,
    paddingHorizontal: 18,
    borderRadius: BUTTON_SIZE / 2,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  removeText: {
    color: REMOVE_COLOR,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  audioWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // Clear of the side arrows (edge inset 16 + 44pt button + 8pt gap), so the seek bar's start
    // isn't under the Previous arrow.
    paddingHorizontal: EDGE_INSET + BUTTON_SIZE + 8,
  },
});
