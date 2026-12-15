import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface DraftTagProps {
  style?: ViewStyle;
  /** On a filled (primary) button: the tag inverts so it still shows. */
  onFill?: boolean;
}

/**
 * A small "Draft" tag beside an entry's label (a pill, a row, a button) when its composer holds
 * an unsent message. Not focusable: the entry it sits in adds ", has a draft" to its own
 * accessibility label instead (`withDraftLabel`).
 */
export function DraftTag({ style, onFill = false }: DraftTagProps) {
  const { theme } = useTheme();
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility='no-hide-descendants'
      style={[styles.tag, { backgroundColor: onFill ? theme.primaryForeground : theme.secondary }, style]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.text, { color: onFill ? theme.primary : theme.secondaryForeground }]}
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
  text: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
});
