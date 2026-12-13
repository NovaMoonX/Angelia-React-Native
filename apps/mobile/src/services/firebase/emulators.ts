import { Platform } from 'react-native';
import { getApp } from '@react-native-firebase/app';
import { connectAuthEmulator, getAuth } from '@react-native-firebase/auth';
import { connectFirestoreEmulator, getFirestore } from '@react-native-firebase/firestore';
import { connectStorageEmulator, getStorage } from '@react-native-firebase/storage';

/** Must match `emulators` in firebase.json. Angelia uses its own ports so its suite can run
 * alongside other local Firebase projects (the defaults 8080/9099 are often taken). */
export const EMULATOR_PORTS = { auth: 9109, firestore: 8090, storage: 9209 } as const;

/**
 * Dev-only: point the app at the local Firebase Emulator Suite
 * (`npm run emulators` in apps/mobile) instead of the production project.
 *
 * Enabled only when Metro is started with EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true, and never
 * in a release build (`__DEV__` is false there). Must run before anything touches Auth,
 * Firestore or Storage, so the app entry (`index.js`) requires this module first.
 *
 * Host: the iOS simulator reaches the Mac at 127.0.0.1; the Android emulator reaches it at
 * 10.0.2.2. Override with EXPO_PUBLIC_FIREBASE_EMULATOR_HOST (e.g. a LAN IP for a real device).
 */
export const USE_FIREBASE_EMULATORS =
  __DEV__ && process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS === 'true';

/** Where the emulators are reachable from this device (see the host note above). */
export const FIREBASE_EMULATOR_HOST =
  process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST
  ?? (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1');

if (USE_FIREBASE_EMULATORS) {
  const host = FIREBASE_EMULATOR_HOST;

  getApp();
  connectAuthEmulator(getAuth(), `http://${host}:${EMULATOR_PORTS.auth}`);
  connectFirestoreEmulator(getFirestore(), host, EMULATOR_PORTS.firestore);
  connectStorageEmulator(getStorage(), host, EMULATOR_PORTS.storage);

  console.log(`[firebase] Using local emulators at ${host}`, EMULATOR_PORTS);
}
