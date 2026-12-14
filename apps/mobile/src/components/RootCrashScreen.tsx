import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { VersionLine } from '@/components/VersionLine';
import { useTheme } from '@/hooks/useTheme';

interface RootCrashScreenProps {
  error: Error;
  onRetry: () => void;
}

/**
 * What the root ErrorBoundary shows instead of a blank screen when a render crashes.
 * It renders OUTSIDE the Toast, Auth and navigation providers, so it uses only the theme, safe-area insets
 * and plain components: no router, no toast, no store.
 */
export function RootCrashScreen({ error, onRetry }: RootCrashScreenProps) {
  const { theme, resolvedTheme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 },
      ]}
    >
      {/* The navigation layout's StatusBar isn't mounted here, so set one that contrasts with this background. */}
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <Text style={styles.emoji}>⚠️</Text>
      <Text style={[styles.title, { color: theme.foreground }]}>Something went wrong</Text>
      <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
        Sorry about that. Angelia hit an unexpected problem. Trying again usually fixes it.
      </Text>

      <View style={styles.actions}>
        <Button onPress={onRetry} style={styles.retryButton}>Try again</Button>
      </View>

      {/* The raw message is for developers: people get the version line below to quote to support. */}
      {__DEV__ ? (
        <Text style={[styles.errorMessage, { color: theme.mutedForeground }]} numberOfLines={4} selectable>
          {error.message || 'Unknown error'}
        </Text>
      ) : null}

      <VersionLine />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  emoji: {
    fontSize: 64,
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  actions: {
    width: '100%',
    maxWidth: 280,
  },
  retryButton: {
    minHeight: Platform.select({ android: 48, default: 44 }),
  },
  errorMessage: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 24,
  },
});
