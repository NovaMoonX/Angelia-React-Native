import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { VersionLine } from '@/components/VersionLine';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { track } from '@/lib/analytics/analytics';

export default function NotFoundScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { firebaseUser, isDemoMode, loading: authLoading } = useAuth();
  // Signed in (or in demo): home is the feed. Replacing to '/' would land on the welcome screen,
  // whose own redirect only runs once per mount, so a signed-in person could get stuck there.
  const home = firebaseUser || isDemoMode ? '/(protected)/feed' : '/';

  useEffect(() => {
    track('error_screen_shown', { kind: 'not_found' });
  }, []);

  useEffect(() => {
    if (authLoading) return undefined;
    const timeout = setTimeout(() => {
      router.replace(home);
    }, 2000);
    return () => clearTimeout(timeout);
  }, [router, home, authLoading]);

  return (
    <View
      style={[styles.container, { backgroundColor: theme.background }]}
    >
      {/* No header: this screen leaves on its own, and the stack's default title showed the group name "(protected)". */}
      <Stack.Screen options={{ headerShown: false }} />
      <Text style={styles.emoji}>🔍</Text>
      <Text style={[styles.title, { color: theme.foreground }]}>
        404 — Page Not Found
      </Text>
      <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
        Redirecting you home in 2 seconds...
      </Text>
      <VersionLine />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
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
  },
});
