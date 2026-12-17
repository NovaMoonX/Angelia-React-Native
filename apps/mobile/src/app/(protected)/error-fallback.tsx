import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { VersionLine } from '@/components/VersionLine';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { track } from '@/lib/analytics/analytics';
import { useAppSelector } from '@/store/hooks';

export default function ErrorFallbackScreen() {
  const router = useRouter();
  const { signOut } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const isDemo = useAppSelector((state) => state.demo.isActive);

  useEffect(() => {
    track('error_screen_shown', { kind: 'error_fallback' });
  }, []);

  const handleGoHome = () => {
    router.replace('/');
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      router.replace('/');
    } catch {
      // Already going home
      router.replace('/');
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.background,
          paddingTop: isDemo ? 12 : insets.top + 8,
          paddingHorizontal: 32
        }
      ]}
    >
      <Text style={styles.emoji}>⚠️</Text>
      <Text style={[styles.title, { color: theme.foreground }]}>
        Something went wrong
      </Text>
      <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
        We encountered an unexpected error. Please try again.
      </Text>

      <View style={styles.actions}>
        <Button onPress={handleGoHome}>Go Home</Button>
        <Button variant="outline" onPress={handleSignOut}>
          Sign Out
        </Button>
      </View>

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
    gap: 12,
    width: '100%',
    maxWidth: 280,
  },
});
