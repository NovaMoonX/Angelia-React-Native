import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface ReactionDisplayProps {
  emoji: string;
  count: number;
  names: string[];
  currentUserReacted: boolean;
  onClick: () => void;
  onLongPress?: () => void;
  /** Emoji and count only, for rows with many different reactions. */
  compact?: boolean;
}

/** Keeps a chip short however many people reacted: "Jamie C.", "You and Sam O.", "You, Jamie C. +10". */
export function formatReactorLabel(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

export function ReactionDisplay({
  emoji,
  count,
  names,
  currentUserReacted,
  onClick,
  onLongPress,
  compact = false,
}: ReactionDisplayProps) {
  const { theme } = useTheme();

  return (
    <Pressable
      onPress={onClick}
      onLongPress={onLongPress}
      accessibilityLabel={`${emoji} ${count}: ${names.join(', ')}`}
      style={[
        styles.container,
        {
          borderColor: currentUserReacted ? theme.primary : theme.border,
          backgroundColor: currentUserReacted
            ? `${theme.primary}20`
            : theme.card,
        },
      ]}
    >
      <Text style={styles.emoji}>{emoji}</Text>
      <Text
        style={[
          styles.label,
          {
            // Neutral text on the tint: the accent is the border and fill (`primary` on its 20% tint is 2.79:1).
            color: theme.foreground,
            fontWeight: currentUserReacted ? '700' : '500',
          },
        ]}
      >
        {compact ? String(count) : formatReactorLabel(names)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  // Explicit line heights: without one, iOS sizes the line for the text font and clips the taller
  // emoji glyph at large Dynamic Type sizes.
  emoji: {
    fontSize: 16,
    lineHeight: 22,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
});
