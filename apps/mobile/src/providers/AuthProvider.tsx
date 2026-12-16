import React, { createContext, useCallback, useEffect, useRef, useState } from 'react';
import {
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithCredential,
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  type FirebaseAuthTypes,
} from '@react-native-firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppDispatch } from '@/store/hooks';
import { fetchUserProfile, updateAccountProgress } from '@/store/actions/userActions';
import { ensureDailyChannelExists } from '@/store/actions/channelActions';
import { resetAllState } from '@/store/actions/globalActions';
import { clearAllPresentedNotifications } from '@/services/notifications';
import { messageDrafts } from '@/lib/drafts';
import { allowRecentGifSearches, clearRecentGifSearches } from '@/lib/gif/recentSearchStorage';
import { clearKeyboardImageFiles } from '@/lib/message/keyboardImageFiles';
import type { User } from '@/models/types';
import { setAnalyticsDemoSource, setAnalyticsUser, track } from '@/lib/analytics/analytics';
import { authFailureReason } from '@/lib/analytics/helpers';
import { DEBUG_DETAILS_ANSWER_KEY, DEMO_MODE_KEY, FEED_LAST_SEEN_TIMESTAMP_KEY, FEED_SEEN_POST_IDS_KEY } from '@/models/constants';

/** Maximum time (ms) to wait for a Firestore profile fetch before giving up. */
const PROFILE_FETCH_TIMEOUT_MS = 8000;

const googleWebClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
if (googleWebClientId) {
  GoogleSignin.configure({ webClientId: googleWebClientId });
}

interface AuthContextType {
  firebaseUser: FirebaseAuthTypes.User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<FirebaseAuthTypes.User>;
  signUp: (email: string, password: string) => Promise<FirebaseAuthTypes.User>;
  signInWithGoogle: () => Promise<FirebaseAuthTypes.User>;
  signOut: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  isDemoMode: boolean;
  enterDemo: () => Promise<void>;
  exitDemo: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType>({
  firebaseUser: null,
  loading: true,
  signIn: () => Promise.reject(new Error('AuthProvider not initialized')),
  signUp: () => Promise.reject(new Error('AuthProvider not initialized')),
  signInWithGoogle: () => Promise.reject(new Error('AuthProvider not initialized')),
  signOut: () => Promise.reject(new Error('AuthProvider not initialized')),
  sendVerificationEmail: () => Promise.reject(new Error('AuthProvider not initialized')),
  sendPasswordReset: () => Promise.reject(new Error('AuthProvider not initialized')),
  isDemoMode: false,
  enterDemo: () => Promise.reject(new Error('AuthProvider not initialized')),
  exitDemo: () => Promise.reject(new Error('AuthProvider not initialized')),
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseAuthTypes.User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const dispatch = useAppDispatch();
  // Whose unsent message drafts are on this device right now, so they can be removed at sign-out.
  const signedInUidRef = useRef<string | null>(null);

  // Restore persisted demo mode flag on mount
  useEffect(() => {
    AsyncStorage.getItem(DEMO_MODE_KEY).then((value) => {
      if (value === 'true') setIsDemoMode(true);
    });
  }, []);

  // Native Firebase auth state is automatically persisted.
  // We race the Firestore profile fetch against an 8-second timeout so that a
  // network stall can never leave the app stuck on a blank loading screen.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(getAuth(), async (user) => {
      if (user) {
        // Straight from one account to another (no signed-out call in between): the first one's
        // recent GIF searches don't stay for the second.
        if (signedInUidRef.current && signedInUidRef.current !== user.uid) {
          void clearRecentGifSearches(signedInUidRef.current);
        }
        signedInUidRef.current = user.uid;
        messageDrafts.allowUser(user.uid);
        allowRecentGifSearches(user.uid);
        try {
          const profileFetch = dispatch(fetchUserProfile(user.uid)).unwrap();
          const timeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('profile_fetch_timeout')), PROFILE_FETCH_TIMEOUT_MS)
          );
          const profile = await Promise.race([profileFetch, timeout]);

          if (user.emailVerified && profile && !profile.accountProgress.emailVerified) {
            await dispatch(
              updateAccountProgress({ uid: user.uid, field: 'emailVerified', value: true })
            ).unwrap();
          }

          if (
            profile?.accountProgress.signUpComplete &&
            (user.emailVerified || profile.accountProgress.emailVerified)
          ) {
            dispatch(ensureDailyChannelExists(user.uid));
          }
        } catch {
          // Profile not yet created (new sign-up in progress) or fetch timed out
        }
      } else {
        dispatch(resetAllState());
        // Signed out (by any route): the account's unsent drafts leave the device with it.
        if (signedInUidRef.current) {
          void messageDrafts.clearAllForUser(signedInUidRef.current);
          // Their recent GIF searches go with them.
          void clearRecentGifSearches(signedInUidRef.current);
        }
        signedInUidRef.current = null;
        // Signed out: the previous account's pushes and badge don't belong on screen.
        void clearAllPresentedNotifications();
      }
      // Events and crashes are linked to the Firebase uid while signed in, and unlinked on sign-out.
      setAnalyticsUser(user?.uid ?? null);
      setFirebaseUser(user);
      setLoading(false);
    });
    return unsubscribe;
  }, [dispatch]);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const result = await signInWithEmailAndPassword(getAuth(), email, password);
      track('login', { method: 'email' });
      return result.user;
    } catch (err) {
      track('auth_failed', { action: 'login', method: 'email', reason: authFailureReason(err) });
      throw err;
    }
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    try {
      const result = await createUserWithEmailAndPassword(getAuth(), email, password);
      track('sign_up', { method: 'email' });
      return result.user;
    } catch (err) {
      track('auth_failed', { action: 'sign_up', method: 'email', reason: authFailureReason(err) });
      throw err;
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!googleWebClientId) {
      throw new Error('Google sign-in is not configured. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.');
    }
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const signInResult = await GoogleSignin.signIn();
    const idToken = signInResult.data?.idToken;
    if (!idToken) throw new Error('Google sign-in failed — no ID token');
    const googleCredential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(getAuth(), googleCredential);
    track(result.additionalUserInfo?.isNewUser ? 'sign_up' : 'login', { method: 'google' });
    return result.user;
  }, []);

  const handleSignOut = useCallback(async () => {
    const uid = getAuth().currentUser?.uid;
    await firebaseSignOut(getAuth());
    await clearKeyboardImageFiles();
    if (uid) await messageDrafts.clearAllForUser(uid);
    if (uid) await clearRecentGifSearches(uid);
    await AsyncStorage.multiRemove([
      DEMO_MODE_KEY,
      FEED_LAST_SEEN_TIMESTAMP_KEY,
      FEED_SEEN_POST_IDS_KEY,
      ...(uid ? [DEBUG_DETAILS_ANSWER_KEY(uid)] : []),
    ]);
    setIsDemoMode(false);
    setAnalyticsDemoSource('storage', false);
  }, []);

  const handleSendVerificationEmail = useCallback(async () => {
    await getAuth().currentUser?.sendEmailVerification();
  }, []);

  const handleSendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(getAuth(), email);
  }, []);

  const enterDemo = useCallback(async () => {
    setIsDemoMode(true);
    setAnalyticsDemoSource('storage', true);
    await AsyncStorage.setItem(DEMO_MODE_KEY, 'true');
  }, []);

  const exitDemo = useCallback(async () => {
    setIsDemoMode(false);
    setAnalyticsDemoSource('storage', false);
    await AsyncStorage.removeItem(DEMO_MODE_KEY);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        loading,
        signIn,
        signUp,
        signInWithGoogle,
        signOut: handleSignOut,
        sendVerificationEmail: handleSendVerificationEmail,
        sendPasswordReset: handleSendPasswordReset,
        isDemoMode,
        enterDemo,
        exitDemo,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
