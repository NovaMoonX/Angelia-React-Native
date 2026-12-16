import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReactionPill } from '@/components/ReactionPill';
import { useTheme } from '@/hooks/useTheme';
import { getQuickReactionOptions } from '@/lib/message/messageReaction.utils';
import { getQuickReactionLabel } from '@/lib/message/quickReactions';
import { placeAnchoredPopover, POPOVER_EDGE_MARGIN, type AnchorRect } from '@/lib/ui/anchoredPopover';
import { useAppSelector } from '@/store/hooks';
import { selectEmojiSkinTone } from '@/store/slices/usersSlice';
import type { Message } from '@/models/types';

interface QuickReactionPopoverProps {
  visible: boolean;
  message: Message | null;
  /** The add-reaction button the popover floats over (window coordinates). */
  anchor: AnchorRect | null;
  currentUserId: string | null;
  onClose: () => void;
  onSelectReaction: (emoji: string) => void;
  /** "More": closes this popover and opens the full emoji picker. */
  onOpenReactionPicker: () => void;
  /** "GIF": closes this popover and opens the full picker on its GIF tab. Left out where GIF reactions aren't available. */
  onOpenGifPicker?: () => void;
}

/** Room a screen's header takes under the safe area; the popover flips under its button instead of covering it. */
const HEADER_CLEARANCE = 56;
/** The popover starts this much smaller and grows to full size from the button. */
const START_SCALE = 0.9;
const ANIMATION_MS = 150;

/**
 * Opened by the add-reaction button next to a message's reaction chips: the quick reactions in the
 * person's skin tone, and a button for the full picker, floating over the button like the reaction
 * bar in iMessage. Picking one reacts and closes. Where GIF reactions are on, the pill has a "GIF"
 * button before More emoji, which opens the full picker on its GIF tab.
 */
export function QuickReactionPopover({
  visible,
  message,
  anchor,
  currentUserId,
  onClose,
  onSelectReaction,
  onOpenReactionPicker,
  onOpenGifPicker,
}: QuickReactionPopoverProps) {
  if (!message) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      {/* Mounted only while the Modal is open, so its measured size and animation start fresh each time. */}
      <PopoverContent
        message={message}
        anchor={anchor}
        currentUserId={currentUserId}
        onClose={onClose}
        onSelectReaction={onSelectReaction}
        onOpenReactionPicker={onOpenReactionPicker}
        onOpenGifPicker={onOpenGifPicker}
      />
    </Modal>
  );
}

function PopoverContent({
  message,
  anchor,
  currentUserId,
  onClose,
  onSelectReaction,
  onOpenReactionPicker,
  onOpenGifPicker,
}: Omit<QuickReactionPopoverProps, 'visible' | 'message'> & { message: Message }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const skinTone = useAppSelector(selectEmojiSkinTone);
  const progress = useRef(new Animated.Value(0)).current;
  // The pill's natural size: measured once on a hidden first pass, then used to place it.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  // The popover's own full-screen layer, which can differ from the window size on Android (bars).
  const [layerHeight, setLayerHeight] = useState<number | null>(null);

  const options = getQuickReactionOptions({ reactions: message.reactions, currentUserId, skinTone });
  // On Android, measureInWindow leaves out the status bar, but this Modal draws from the very top
  // of the screen (statusBarTranslucent), so the button sits a status bar lower here.
  const statusBarOffset = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
  const button = anchor
    ? { ...anchor, y: anchor.y + statusBarOffset }
    : { x: screenWidth / 2, y: screenHeight / 2, width: 0, height: 0 };
  const layerBottom = layerHeight ?? screenHeight;
  const placement = size
    ? placeAnchoredPopover({
      anchor: button,
      popover: size,
      screen: { width: screenWidth, height: layerBottom },
      topClearance: insets.top + HEADER_CLEARANCE,
      bottomClearance: insets.bottom,
    })
    : null;

  useEffect(() => {
    if (!size) {
      return;
    }
    Animated.timing(progress, {
      toValue: 1,
      duration: ANIMATION_MS,
      useNativeDriver: true,
    }).start();
  }, [progress, size]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    // Ignore the re-layout that follows once the width is fixed.
    setSize((current) => current ?? { width, height });
  };

  // Grow from the button: scale about the point of the pill nearest it, not about its centre.
  const originX = placement && size ? button.x + button.width / 2 - placement.left - size.width / 2 : 0;
  const originY = placement && size ? (placement.side === 'above' ? size.height / 2 : -size.height / 2) : 0;
  const shift = 1 - START_SCALE;

  return (
    <View style={styles.root} onLayout={(event) => setLayerHeight(event.nativeEvent.layout.height)}>
      {/* Not announced: a screen reader gets the hidden Close below and the system back/escape gesture. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
      />
      <Animated.View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        onLayout={size ? undefined : handleLayout}
        style={[
          styles.popover,
          {
            backgroundColor: theme.popover,
            maxWidth: screenWidth - POPOVER_EDGE_MARGIN * 2,
          },
          size && placement
            ? {
              left: placement.left,
              width: size.width,
              // Above the button, pin the pill's bottom edge to the 8pt gap so its rendered height
              // (which can differ from the hidden first pass) can't move it; under it, pin the top.
              ...(placement.side === 'above'
                ? { bottom: layerBottom - (placement.top + size.height) }
                : { top: placement.top }),
            }
            : styles.measuring,
          {
            opacity: progress,
            transform: [
              { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [originX * shift, 0] }) },
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [originY * shift, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [START_SCALE, 1] }) },
            ],
          },
        ]}
      >
        <ReactionPill
          emojis={options.map((option) => option.emoji)}
          selectedEmojis={options.filter((option) => option.selected).map((option) => option.emoji)}
          onSelect={(emoji) => {
            onSelectReaction(emoji);
            onClose();
          }}
          onOpenGifPicker={onOpenGifPicker ? () => {
            onClose();
            onOpenGifPicker();
          } : undefined}
          openGifPickerLabel="Add a GIF reaction"
          onOpenPicker={() => {
            onOpenReactionPicker();
            onClose();
          }}
          getEmojiLabel={getQuickReactionLabel}
          openPickerLabel="More emoji"
          // Compact like the feed and message-menu pills: it floats over the conversation, so it stays small.
          size="compact"
        />
        {/* Invisible, for screen readers: the way out of the popover (the backdrop is hidden from them). */}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.closeForScreenReaders}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  popover: {
    position: 'absolute',
    // The compact pill's own radius, so the shadow follows its shape.
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  // First pass: laid out at its natural size at the corner, drawn once placed.
  measuring: {
    left: 0,
    top: 0,
  },
  closeForScreenReaders: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 1,
    height: 1,
  },
});
