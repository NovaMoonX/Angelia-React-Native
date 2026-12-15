/**
 * The admin page's data: who the admin is, and the debug list (`debugProfiles/{emailLower}`) the app reads
 * to decide who sees the full report behind an error. Same shape and rules as the Moondreams Dev Apps list.
 */
import type { User } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { getFirebase } from './firebase';

/**
 * The admin: this email, signed in and verified, or any account with the `admin` custom claim. Mirrors
 * `isAdmin()` in apps/mobile/firestore.rules and ADMIN_EMAIL in the app; change all three together.
 */
export const ADMIN_EMAIL = 'nova@moondreams.dev';

export interface DebugProfile {
  /** Lowercased, trimmed; also the document id. */
  email: string;
  addedAt: number;
  /** The admin's uid. */
  addedBy: string;
}

export function toDebugProfileId(email: string): string {
  return email.trim().toLowerCase();
}

export const EMAIL_PATTERN = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

export async function isAdminUser(user: User): Promise<boolean> {
  if (user.emailVerified && toDebugProfileId(user.email ?? '') === ADMIN_EMAIL) return true;
  try {
    const token = await user.getIdTokenResult();
    return token.claims.admin === true;
  } catch {
    return false;
  }
}

export async function listDebugProfiles(): Promise<DebugProfile[]> {
  const { db } = getFirebase();
  const snapshot = await getDocs(collection(db, 'debugProfiles'));
  return snapshot.docs
    .map((snap) => {
      return snap.data() as DebugProfile;
    })
    .sort((a, b) => {
      return a.email.localeCompare(b.email);
    });
}

export async function addDebugProfile(email: string, adminUid: string): Promise<void> {
  const { db } = getFirebase();
  const id = toDebugProfileId(email);
  const profile: DebugProfile = { email: id, addedAt: Date.now(), addedBy: adminUid };
  await setDoc(doc(db, 'debugProfiles', id), profile);
}

export async function removeDebugProfile(email: string): Promise<void> {
  const { db } = getFirebase();
  await deleteDoc(doc(db, 'debugProfiles', toDebugProfileId(email)));
}

export interface ShownError {
  /** Plain words for the page. */
  text: string;
  /** The raw error, for the copyable details (the admin is always a debug user). */
  raw: string;
}

const REASONS: Record<string, string> = {
  'permission-denied': "This account can't change the debug list. Sign in as the admin and try again.",
  unavailable: 'Check your connection and try again.',
  'deadline-exceeded': 'It took too long to hear back. Check your connection and try again.',
  unauthenticated: 'Your sign-in needs a refresh. Sign out and back in, then try again.',
  'auth/network-request-failed': 'Check your connection and try again.',
  'auth/invalid-credential': 'Incorrect email or password. Please try again.',
  'auth/wrong-password': 'Incorrect email or password. Please try again.',
  'auth/user-not-found': 'Incorrect email or password. Please try again.',
  'auth/invalid-email': "That email doesn't look quite right.",
  'auth/too-many-requests': 'Too many tries in a row. Give it a minute and try again.',
  'auth/popup-closed-by-user': 'The sign-in window closed before it finished.',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  'auth/unauthorized-domain': "Google sign-in isn't set up for this address yet. Use your email and password instead.",
};

/** A failure in plain words, keeping the raw error for the details (same idea as the app's friendlyError). */
export function describeFailure(error: unknown, action: string): ShownError {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  const message = error instanceof Error ? error.message : String(error);
  const bare = code.startsWith('firestore/') ? code.slice('firestore/'.length) : code;
  const reason = REASONS[code] ?? REASONS[bare] ?? 'Try again in a moment.';
  return {
    text: `Couldn't ${action}. ${reason}`,
    raw: [`What: ${action}`, `Code: ${code || 'none'}`, `Message: ${message}`, `When: ${new Date().toISOString()}`].join('\n'),
  };
}
