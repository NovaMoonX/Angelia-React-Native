import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface DraftTagProps {
  style?: ViewStyle;
  /** On a filled (primary) button: the tag inverts so it still shows. */
  onFill?: boolean;
  /**
   * In a fixed-width pill: at the larger accessibility text sizes the word would squeeze the label,
   * so the tag becomes a small dot (the entry's accessibility label still says "has a draft").
   */
  dotAtLargeText?: boolean;
}

/** Text scale above which a pill's tag turns into a dot. */
const LARGE_TEXT_SCALE = 1.3;

/**
 * A small "Draft" tag beside an entry's label (a pill, a row, a button) when its composer holds
 * an unsent message. Not focusable: the entry it sits in adds ", has a draft" to its own
 * accessibility label instead (`withDraftLabel`).
 */
export function DraftTag({ style, onFill = false, dotAtLargeText = false }: DraftTagProps) {
  const { theme, resolvedTheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // On a filled button in light mode, primary text on white is 3.2:1; the darker secondary text is 10:1.
  const fillTextColor = resolvedTheme === 'light' ? theme.secondaryForeground : theme.primary;
  if (dotAtLargeText && fontScale > LARGE_TEXT_SCALE) {
    return (
      <View
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility='no-hide-descendants'
        style={[styles.dot, { backgroundColor: onFill ? theme.primaryForeground : theme.primary }, style]}
      />
    );
  }
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility='no-hide-descendants'
      style={[styles.tag, { backgroundColor: onFill ? theme.primaryForeground : theme.secondary }, style]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.text, { color: onFill ? fillTextColor : theme.secondaryForeground }]}
      >
        Draft
      </Text>
    </View>
  );
}

/**
 * The entry's accessibility label, with ", has a draft" when it has one. Always a string: Android keeps
 * the old label when it changes to undefined, so TalkBack went on saying "has a draft" after sending.
 */
export function withDraftLabel(label: string, hasDraft: boolean): string {
  return hasDraft ? `${label}, has a draft` : label;
}

const styles = StyleSheet.create({
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    flexShrink: 0,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  text: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
});
