import React from 'react';
import { Pressable, StyleSheet, Text, StyleProp, ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { getRunningVersion } from '@/lib/version/runningVersion';

/** The running app version, muted and centred at the bottom of Account. Long-press copies the details. */
export function AppVersionFooter({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const { label, detail } = getRunningVersion();

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(detail);
      addToast({ type: 'success', title: 'Version details copied' });
    } catch {
      addToast({ type: 'error', title: 'Could not copy the version details' });
    }
  };

  return (
    <Pressable
      onLongPress={handleCopy}
      style={[styles.container, style]}
      accessibilityRole="text"
      accessibilityLabel={label}
      accessibilityHint="Long press to copy the version details"
    >
      <Text style={[styles.text, { color: theme.mutedForeground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 8,
  },
  text: {
    fontSize: 12,
    textAlign: 'center',
  },
});
