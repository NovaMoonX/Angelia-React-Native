import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AddReactionIcon } from '@/components/AddReactionIcon';
import { useTheme } from '@/hooks/useTheme';

interface ReactionPillProps {
  emojis: string[];
  onSelect: (emoji: string) => void;
  onOpenPicker?: () => void;
  highlighted?: boolean;
  size?: 'default' | 'compact';
  style?: ViewStyle;
}

export function ReactionPill({
  emojis,
  onSelect,
  onOpenPicker,
  highlighted = false,
  size = 'default',
  style,
}: ReactionPillProps) {
  const { theme } = useTheme();
  const isCompact = size === 'compact';

  return (
    <View
      style={[
        styles.container,
        {
          borderRadius: isCompact ? 20 : 24,
          paddingHorizontal: isCompact ? 6 : 8,
          paddingVertical: isCompact ? 2 : 4,
        },
        {
          borderColor: highlighted ? theme.primary : theme.border,
          backgroundColor: theme.background,
        },
        style,
      ]}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { gap: isCompact ? 4 : 6 },
          // An emoji glyph sits inside a wider tap target, but the add button's circle fills its
          // target, so centring the buttons leaves more space on the left of the first emoji than
          // on the right of the circle. Padding the end by that slack centres what you see.
          onOpenPicker ? { paddingRight: isCompact ? (36 - 20) / 2 : (44 - 24) / 2 } : null,
        ]}
      >
        {emojis.map((emoji) => {
          return (
            <Pressable
              key={emoji}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onSelect(emoji); }}
              style={[
                styles.emojiButton,
                {
                  width: isCompact ? 36 : 44,
                  height: isCompact ? 36 : 44,
                },
              ]}
            >
              <Text style={[styles.emojiText, { fontSize: isCompact ? 20 : 24 }]}>{emoji}</Text>
            </Pressable>
          );
        })}

        {onOpenPicker ? (
          <Pressable
            onPress={onOpenPicker}
            style={[styles.emojiButton, styles.addButton, { borderColor: theme.border, width: isCompact ? 36 : 44, height: isCompact ? 36 : 44 }]}
          >
            <AddReactionIcon size={isCompact ? 22 : 26} color={theme.mutedForeground} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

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
  emojiText: {
    fontSize: 24,
  },
});