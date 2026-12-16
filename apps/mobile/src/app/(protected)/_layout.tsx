import React from 'react';
import { Stack, Redirect } from 'expo-router';
import { useAuth } from '@/hooks/useAuth';
import { useAppSelector } from '@/store/hooks';
import { useTheme } from '@/hooks/useTheme';
import { Loading } from '@/components/Loading';
import { DemoModeBanner } from '@/components/DemoModeBanner';
import { DataListenerWrapper } from '@/components/DataListenerWrapper';
import { AuthorPostActivityProvider } from '@/providers/AuthorPostActivityProvider';
import { View } from 'react-native';


export default function ProtectedLayout() {
  const { firebaseUser, loading } = useAuth();
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const { theme } = useTheme();

  // Demo mode bypasses all auth checks
  if (!isDemo) {
    if (loading) return <Loading />;

    if (!firebaseUser) {
      return <Redirect href="/auth" />;
    }

    // Profile not loaded yet — could be a new signup or still fetching
    if (!currentUser) {
      return <Redirect href="/complete-profile" />;
    }

    // Signup incomplete
    if (!currentUser.accountProgress.signUpComplete) {
      return <Redirect href="/complete-profile" />;
    }

    // Onboarding not yet finished
    if (currentUser.accountProgress.onboardingComplete === false) {
      return <Redirect href="/complete-profile" />;
    }

    // Email not verified — allow access if Redux profile already recorded
    // emailVerified=true (e.g. right after the verify-email polling detects it)
    if (!firebaseUser.emailVerified && !currentUser.accountProgress.emailVerified) {
      return <Redirect href="/verify-email" />;
    }
  }

  return (
    <DataListenerWrapper>
      <AuthorPostActivityProvider>
        <View style={{ flex: 1 }}>
          <DemoModeBanner />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: theme.background },
              headerTintColor: theme.foreground,
              headerTitleStyle: { fontWeight: '600' },
              contentStyle: { backgroundColor: theme.background },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen name="feed" options={{ headerShown: false }} />
            <Stack.Screen name="camera" options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="gallery" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
            <Stack.Screen name="audio-record" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
            <Stack.Screen
              name="post/new"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="post/uploading"
              options={{ headerShown: false, animation: 'fade', gestureEnabled: false }}
            />
            <Stack.Screen
              name="post/[id]"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="conversation"
              options={{
                headerShown: false,
                animation: 'slide_from_right',
              }}
            />
            <Stack.Screen
              name="account"
              options={{ headerShown: false }}
            />
            <Stack.Screen name="notifications" options={{ headerShown: false }} />
            <Stack.Screen
              name="notification-settings"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="post-notification-settings"
              options={{ headerShown: false }}
            />
            <Stack.Screen name="daily-reminder-settings" options={{ headerShown: false }} />
            <Stack.Screen name="delete-account" options={{ headerShown: false }} />
            <Stack.Screen name="join-request/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="connection-request/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="my-people" options={{ headerShown: false }} />
            <Stack.Screen
              name="share-connection"
              options={{ headerShown: false }}
            />
            <Stack.Screen name="channel-accepted" options={{ headerShown: false }} />
            <Stack.Screen
              name="private-notes-host/[postId]"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="private-notes-sender/[postId]"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="private-note-thread/[postId]/[noteId]"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="post-activity"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="tasks"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="error-fallback"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="error-reports"
              options={{ headerShown: false }}
            />
          </Stack>
        </View>
      </AuthorPostActivityProvider>
    </DataListenerWrapper>
  );
}
