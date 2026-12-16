import { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '@/hooks/useTheme';

/**
 * Where the iOS share extension's link lands (see +native-intent.tsx). It shows nothing and
 * dismisses itself: back to whatever was open (so a post being written is still there), or the
 * start screen when the app was launched by the share. ShareIntentHandler opens the shared post.
 */
export default function ShareIntentLandingScreen() {
  const router = useRouter();
  const { theme } = useTheme();

  useEffect(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  return <View style={{ flex: 1, backgroundColor: theme.background }} />;
}
