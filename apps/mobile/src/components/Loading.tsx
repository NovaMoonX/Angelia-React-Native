import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { VersionLine } from '@/components/VersionLine';
import { useTheme } from '@/hooks/useTheme';

/** A normal load takes well under this; past it the spinner may be stuck, and a screenshot should name the build. */
const SHOW_VERSION_AFTER_MS = 3000;

export function Loading() {
  const { theme } = useTheme();
  // Not at once: every cold start passes through this screen, and the version flashing by each time is noise.
  const [showVersion, setShowVersion] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShowVersion(true), SHOW_VERSION_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ActivityIndicator size="large" color={theme.primary} />
      {showVersion ? <VersionLine /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
