import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, ExternalPathString } from 'expo-router';
import { AuthForm } from '@/components/ui/AuthForm';
import { AngeliaLogo } from '@/components/AngeliaLogo';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { useTheme } from '@/hooks/useTheme';
import { useAppDispatch } from '@/store/hooks';
import { enterDemoMode } from '@/store/actions/demoActions';
import { KEYBOARD_VERTICAL_OFFSET, KEYBOARD_BEHAVIOR } from '@/constants/layout';
import { Loading } from '@/components/Loading';
import { openPrivacyPolicy } from '@/lib/privacyPolicy';
import { reportError } from '@/lib/errors/reportError';

/** Sign-in failures in plain words (sign-in codes have their own sentences); the raw error goes to the debug report. */
function describeAuthFailure(err: unknown, action: 'login' | 'signup'): { message: string; reportId: string } {
  const shown = reportError({ action: action === 'signup' ? 'create your account' : 'sign you in', error: err });
  return { message: shown.kind === 'auth' && shown.message ? shown.message : shown.text, reportId: shown.reportId };
}

export default function AuthScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    mode?: string;
    redirect?: string;
  }>();
  const { signIn, signUp, enterDemo, loading: authLoading, firebaseUser, sendPasswordReset } = useAuth();
  const { addToast } = useToast();
  const { theme } = useTheme();
  const dispatch = useAppDispatch();
  const signUpInProgress = useRef(false);
  const initialAuthMode = params.mode === 'signup' ? 'signup' : 'login' as const;
  const [, setAuthMode] = useState<'login' | 'sign up'>(
    params.mode === 'signup' ? 'sign up' : 'login'
  );

  // The destination to navigate to after a successful sign-in.
  // Captured once so param changes mid-render don't affect in-flight sign-ins.
  const redirectDest = useRef<string>(
    (params.redirect as string) || '/(protected)/feed'
  );

  // Navigate to the feed (or redirect param) once Firebase confirms the user
  // is signed in and the profile is loaded.  We do this in a useEffect rather
  // than calling router.replace() immediately inside handleEmailSubmit because
  // signInWithEmailAndPassword() resolves before onAuthStateChanged() has
  // finished fetching the profile — meaning the protected layout would see
  // firebaseUser=null and bounce back to /auth.  Waiting for firebaseUser to
  // become non-null guarantees the protected layout will let us through.
  useEffect(() => {
    if (signUpInProgress.current || !firebaseUser || authLoading) return;
    router.replace(redirectDest.current as ExternalPathString);
  }, [firebaseUser, authLoading, router]);

  const handleEmailSubmit = async ({
    data,
    action,
  }: {
    data: { email: string; password: string };
    action: 'login' | 'signup';
  }): Promise<{ error?: { message: string; reportId?: string } }> => {
    try {
      if (action === 'signup') {
        signUpInProgress.current = true;
        await signUp(data.email, data.password);
        router.replace('/complete-profile');
      } else {
        await signIn(data.email, data.password);
        addToast({ type: 'success', title: 'Welcome back!' });
        // Navigation is handled by the firebaseUser useEffect above.
      }
      return {};
    } catch (err: unknown) {
      return { error: describeAuthFailure(err, action) };
    }
  };

  const handleForgotPassword = async (email: string) => {
    try {
      await sendPasswordReset(email);
    } catch (err) {
      // The form says "sent" either way, so it never reveals whether the email is registered; a debug
      // user can still see what really happened in Account → Error reports.
      reportError({ action: 'send the password reset email', error: err });
      throw err;
    }
  };

  const handleOpenPrivacyPolicy = async () => {
    const result = await openPrivacyPolicy();
    if (result === 'copied') {
      addToast({ type: 'success', title: 'Could not open link, so we copied it for you.' });
    } else if (result === 'failed') {
      addToast({ type: 'error', title: 'Could not open or copy the privacy policy link right now.' });
    }
  };

  const handleDemoMode = async () => {
    await enterDemo();
    dispatch(enterDemoMode());
    router.replace('/(protected)/feed');
  };

    // While auth state is resolving or resolved, render a plain background 
    // so that authenticated users never see the welcome screen flash before 
    // the redirect to the feed fires.
    if (!signUpInProgress.current && (authLoading || firebaseUser)) {
      return <Loading />;
    }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={KEYBOARD_BEHAVIOR}
      keyboardVerticalOffset={KEYBOARD_VERTICAL_OFFSET}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background }}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 20 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.logoArea}>
          <AngeliaLogo size={48} />
          <Text style={[styles.logoText, { color: theme.foreground }]}>
            Angelia
          </Text>
        </View>

        <AuthForm
          methods={['email']}
          action="both"
          onActionChange={(newMode) => setAuthMode(newMode)}
          onEmailSubmit={handleEmailSubmit}
          onForgotPassword={handleForgotPassword}
          defaultMethod="email"
          initialMode={initialAuthMode}
          onBack={() => router.replace('/')}
        />

        <View style={styles.demoArea}>
          <Text style={[styles.demoText, { color: theme.mutedForeground }]}>
            Just looking around?
          </Text>
          <Button variant="link" onPress={handleDemoMode}>
            Try Demo Mode
          </Button>
        </View>

        <Pressable
          onPress={handleOpenPrivacyPolicy}
          accessibilityRole="link"
          accessibilityLabel="Privacy policy"
          style={({ pressed }) => [styles.privacyLink, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.privacyLinkText, { color: theme.mutedForeground }]}>Privacy policy</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
  },
  logoArea: {
    alignItems: 'center',
    marginBottom: 32,
    gap: 8,
  },
  logoText: {
    fontSize: 28,
    fontWeight: '800',
  },
  demoArea: {
    alignItems: 'center',
    marginTop: 32,
    gap: 4,
  },
  demoText: {
    fontSize: 14,
  },
  // 44pt tap height; the text is small and quiet, like the footer rows in Account.
  privacyLink: {
    minHeight: 44,
    marginTop: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyLinkText: {
    fontSize: 13,
    lineHeight: 18,
    textDecorationLine: 'underline',
  },
});
