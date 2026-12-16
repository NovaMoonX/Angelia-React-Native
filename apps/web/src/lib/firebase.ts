/**
 * Firebase for the admin page only (`/admin`). Loaded lazily with that page, so the public pages never
 * download it. Uses the same project as the app (angelia-020726) through the `VITE_FIREBASE_*` values the
 * hosting workflow passes at build time; `VITE_USE_FIREBASE_EMULATORS=true` points it at the app's local
 * emulators (the ports in `apps/mobile/firebase.json`).
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

const USE_EMULATORS = import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';
const EMULATOR_HOST = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || (USE_EMULATORS ? 'angelia-020726' : undefined),
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/** False when this build has no Firebase web config (the page then says so instead of failing). */
export const isFirebaseConfigured = USE_EMULATORS || Boolean(config.apiKey && config.projectId && config.appId);

let services: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;

export function getFirebase() {
  if (services) return services;
  const app = initializeApp(USE_EMULATORS ? { ...config, apiKey: config.apiKey || 'emulator' } : config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (USE_EMULATORS) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9109`, { disableWarnings: true });
    connectFirestoreEmulator(db, EMULATOR_HOST, 8090);
  }
  services = { app, auth, db };
  return services;
}
