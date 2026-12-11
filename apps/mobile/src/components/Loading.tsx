import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { VersionLine } from '@/components/VersionLine';
import { useTheme } from '@/hooks/useTheme';

export function Loading() {
  const { theme } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ActivityIndicator size="large" color={theme.primary} />
      <VersionLine />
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
