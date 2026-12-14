import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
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
/** The GIF button matches the pill's default 44pt buttons, so it shares their size and vertical centre. */
const GIF_BUTTON_SIZE = 44;
/** Space between the pill and the GIF button; also the room left of the surface's rounded end. */
const ROW_GAP = 6;

/**
 * Opened by the add-reaction button next to a message's reaction chips: the quick reactions in the
 * person's skin tone, and a button for the full picker, floating over the button like the reaction
 * bar in iMessage. Picking one reacts and closes. Where GIF reactions are on, a "GIF" button sits in the
 * same row, after the pill, and opens the full picker on its GIF tab.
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

  const options = getQuickReactionOptions({ reactions: message.reactions, currentUserId, skinTone });
  const button = anchor ?? { x: screenWidth / 2, y: screenHeight / 2, width: 0, height: 0 };
  const placement = size
    ? placeAnchoredPopover({
      anchor: button,
      popover: size,
      screen: { width: screenWidth, height: screenHeight },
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
    <View style={styles.root}>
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
            ? { left: placement.left, top: placement.top, width: size.width }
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
        <View style={[styles.row, onOpenGifPicker ? styles.rowWithGif : null]}>
          <ReactionPill
            emojis={options.map((option) => option.emoji)}
            selectedEmojis={options.filter((option) => option.selected).map((option) => option.emoji)}
            onSelect={(emoji) => {
              onSelectReaction(emoji);
              onClose();
            }}
            onOpenPicker={() => {
              onOpenReactionPicker();
              onClose();
            }}
            getEmojiLabel={getQuickReactionLabel}
            openPickerLabel="More emoji"
            style={styles.pill}
          />
          {onOpenGifPicker ? (
            <Pressable
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onClose();
                onOpenGifPicker();
              }}
              accessibilityRole="button"
              accessibilityLabel="Add a GIF reaction"
              style={[styles.gifButton, { borderColor: theme.border }]}
            >
              <Text allowFontScaling={false} style={[styles.gifLabel, { color: theme.foreground }]}>
                GIF
              </Text>
            </Pressable>
          ) : null}
        </View>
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
    // The pill's own radius, so the shadow follows its shape.
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  // The pill and the GIF button side by side, centred on each other.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ROW_GAP,
  },
  // The surface ends in the pill's 24pt radius, so the button needs room before that curve.
  rowWithGif: {
    paddingRight: ROW_GAP,
  },
  // Shrinks when the row would be wider than the screen allows (the GIF button never does), and
  // grows to fill the measured width once placed.
  pill: {
    flexShrink: 1,
    flexGrow: 1,
  },
  gifButton: {
    width: GIF_BUTTON_SIZE,
    height: GIF_BUTTON_SIZE,
    borderRadius: GIF_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Fixed-size like the emoji buttons, so it doesn't scale with Dynamic Type and outgrow the circle.
  gifLabel: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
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
