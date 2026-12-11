import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getRunningVersion } from '@/components/account/AppVersionFooter';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';

function readVersion() {
  // This line sits on crash and failure screens: looking up the version must never be what fails.
  try {
    return getRunningVersion();
  } catch {
    return null;
  }
}

/**
 * The running version ("Version 1.0.10 · Update 2"), muted and centred at the very bottom of a screen,
 * above the home indicator, so a screenshot of a crash, failure or stuck loading screen says which build it is.
 *
 * Pinned to the bottom of its parent (which must fill the screen), so it never shifts the content above it.
 * Works without the Toast provider (the root crash screen renders outside it): long-press copies the details
 * either way, and the "copied" toast shows only where a provider exists. Account uses `AppVersionFooter`.
 */
export function VersionLine() {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const insets = useSafeAreaInsets();
  const version = readVersion();
  if (!version) return null;

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(version.detail);
      addToast({ type: 'success', title: 'Version details copied' });
    } catch {
      addToast({ type: 'error', title: 'Could not copy the version details' });
    }
  };

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom + 12 }]} pointerEvents="box-none">
      <Pressable
        onLongPress={handleCopy}
        accessibilityRole="text"
        accessibilityLabel={version.label}
        accessibilityHint="Long press to copy the version details"
      >
        <Text style={[styles.text, { color: theme.mutedForeground }]}>{version.label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
  },
  text: {
    fontSize: 12,
    textAlign: 'center',
  },
});
