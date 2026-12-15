import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AddReactionIcon } from '@/components/AddReactionIcon';
import { useTheme } from '@/hooks/useTheme';

interface ReactionPillProps {
  emojis: string[];
  /** Emoji (as they appear in `emojis`) shown selected: you've already reacted with them. */
  selectedEmojis?: string[];
  onSelect: (emoji: string) => void;
  onOpenPicker?: () => void;
  /** Adds a "GIF" button inside the pill, just before the full-picker button (GIF reactions). */
  onOpenGifPicker?: () => void;
  /** Spoken label for the GIF button. */
  openGifPickerLabel?: string;
  /** Spoken label for each emoji button (screen readers). */
  getEmojiLabel?: (emoji: string) => string;
  /** Spoken label for the button that opens the full picker. */
  openPickerLabel?: string;
  highlighted?: boolean;
  size?: 'default' | 'compact';
  style?: ViewStyle;
}

export function ReactionPill({
  emojis,
  selectedEmojis,
  onSelect,
  onOpenPicker,
  onOpenGifPicker,
  openGifPickerLabel,
  getEmojiLabel,
  openPickerLabel,
  highlighted = false,
  size = 'default',
  style,
}: ReactionPillProps) {
  const { theme } = useTheme();
  const isCompact = size === 'compact';
  const gap = isCompact ? 4 : 6;
  const baseButton = isCompact ? 36 : 44;
  const fontSize = isCompact ? 20 : 24;
  // The buttons are fixed-size, so the emoji don't scale with Dynamic Type (they'd outgrow the
  // button and clip), and an explicit lineHeight keeps iOS from clipping the glyph's lower half.
  const emojiLineHeight = Math.round(fontSize * 1.25);
  const containerPadding = isCompact ? 6 : 8;
  // An emoji glyph sits inside a wider tap target, but the add button's circle fills its target,
  // so centring the buttons leaves more space on the left of the first emoji than on the right of
  // the circle. Padding the end by that slack centres what you see.
  const endPadding = onOpenPicker ? (baseButton - fontSize) / 2 : 0;
  // Shrink the buttons (down to a floor) when they wouldn't fit the pill, so the row stays
  // centred instead of overflowing to one side (8 quick reactions + add on a 402pt phone).
  const [innerWidth, setInnerWidth] = useState(0);
  // Show only the suggestions that fit at the smallest size (the picker has the rest), so the row
  // never ends on a half-hidden emoji.
  const addSlots = (onOpenPicker ? 1 : 0) + (onOpenGifPicker ? 1 : 0);
  const maxItems = innerWidth > 0
    ? Math.floor((innerWidth - endPadding + gap) / (MIN_BUTTON + gap))
    : Number.POSITIVE_INFINITY;
  const visibleEmojis = emojis.slice(0, Math.max(1, maxItems - addSlots));
  const itemCount = visibleEmojis.length + addSlots;
  const buttonSize = innerWidth > 0 && itemCount > 0
    ? Math.max(
      MIN_BUTTON,
      Math.min(baseButton, Math.floor((innerWidth - endPadding - gap * (itemCount - 1)) / itemCount)),
    )
    : baseButton;

  return (
    <View
      style={[
        styles.container,
        {
          borderRadius: isCompact ? 20 : 24,
          paddingHorizontal: containerPadding,
          paddingVertical: isCompact ? 2 : 4,
        },
        {
          borderColor: highlighted ? theme.primary : theme.border,
          backgroundColor: theme.background,
        },
        style,
      ]}
      onLayout={(event) => {
        // Inner width: minus the horizontal padding and the 1.5pt border on each side.
        setInnerWidth(event.nativeEvent.layout.width - containerPadding * 2 - 3);
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.content, { gap, paddingRight: endPadding }]}
      >
        {visibleEmojis.map((emoji) => {
          const selected = selectedEmojis?.includes(emoji) ?? false;
          return (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={getEmojiLabel?.(emoji)}
              accessibilityState={{ selected }}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onSelect(emoji); }}
              style={[
                styles.emojiButton,
                {
                  width: buttonSize,
                  height: buttonSize,
                },
                // Same selected look as the reaction chips: primary border and a light primary fill.
                selected && {
                  borderWidth: 1,
                  borderRadius: buttonSize / 2,
                  borderColor: theme.primary,
                  backgroundColor: `${theme.primary}20`,
                },
              ]}
            >
              <Text allowFontScaling={false} style={[styles.emojiText, { fontSize, lineHeight: emojiLineHeight }]}>
                {emoji}
              </Text>
            </Pressable>
          );
        })}

        {onOpenGifPicker ? (
          <Pressable
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onOpenGifPicker(); }}
            accessibilityRole="button"
            accessibilityLabel={openGifPickerLabel}
            style={[styles.emojiButton, { width: buttonSize, height: buttonSize }]}
          >
            {/* A small "GIF" tag in the same muted colour and weight as the add icon beside it,
                and the same shape as the GIF badge on GIF photos, so it reads as one of the row's buttons. */}
            <View style={[styles.gifTag, { borderColor: theme.mutedForeground }, isCompact && styles.gifTagCompact]}>
              <Text allowFontScaling={false} style={[styles.gifTagText, { color: theme.mutedForeground }, isCompact && styles.gifTagTextCompact]}>
                GIF
              </Text>
            </View>
          </Pressable>
        ) : null}

        {onOpenPicker ? (
          <Pressable
            onPress={onOpenPicker}
            accessibilityRole="button"
            accessibilityLabel={openPickerLabel}
            style={[styles.emojiButton, styles.addButton, { borderColor: theme.border, width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2 }]}
          >
            <AddReactionIcon size={isCompact ? 22 : 26} color={theme.mutedForeground} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** Smallest a quick-reaction button shrinks to before the row scrolls instead. */
const MIN_BUTTON = 32;

const styles = StyleSheet.create({
  container: {
    borderWidth: 1.5,
    borderRadius: 24,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  content: {
    flexGrow: 1,
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiButton: {
    width: 44,
    height: 44,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButton: {
    borderWidth: 1,
    borderRadius: 22,
  },
  gifTag: {
    borderWidth: 1.5,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  gifTagCompact: {
    borderRadius: 5,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  gifTagText: {
    fontSize: 12,
    lineHeight: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  gifTagTextCompact: {
    fontSize: 10,
    lineHeight: 12,
  },
  emojiText: {
    fontSize: 24,
    lineHeight: 30,
  },
});