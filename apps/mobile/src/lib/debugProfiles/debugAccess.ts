/**
 * Whether this account sees debug Details, kept outside React so the root crash screen (which renders
 * outside the Auth and Toast providers) can ask too. Started once from the root layout.
 *
 * The answer for the signed-in account is remembered on the phone (`DEBUG_DETAILS_ANSWER_KEY`), so an
 * error with no connection still shows Details; each fresh answer from Firestore replaces it.
 */
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAuth, onAuthStateChanged, type FirebaseAuthTypes } from '@react-native-firebase/auth';
import { doc, getDoc, getFirestore } from '@react-native-firebase/firestore';
import { DEBUG_DETAILS_ANSWER_KEY } from '@/models/constants';
import { readErrorCode } from '@/lib/errors/friendlyError';
import { DEBUG_PROFILES_COLLECTION, isAdminAccount, toDebugProfileId } from './debugProfiles';

export interface DebugAccess {
  uid: string | null;
  isAdmin: boolean;
  isListed: boolean;
}

/** How long a fresh answer stands before coming back to the app checks again. */
const RECHECK_AFTER_MS = 5 * 60 * 1000;

let access: DebugAccess = { uid: null, isAdmin: false, isListed: false };
let lastCheckedAt = 0;
let started = false;
const listeners = new Set<() => void>();

function setAccess(next: DebugAccess) {
  if (next.uid === access.uid && next.isAdmin === access.isAdmin && next.isListed === access.isListed) return;
  access = next;
  listeners.forEach((listener) => {
    listener();
  });
}

export function getDebugAccess(): DebugAccess {
  return access;
}

export function subscribeToDebugAccess(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function readAdminClaim(user: FirebaseAuthTypes.User): Promise<unknown> {
  try {
    const token = await user.getIdTokenResult();
    return token.claims?.admin;
  } catch {
    return undefined;
  }
}

/** Is this account's own email listed? A refusal (an unverified email) is a no; anything else is unknown. */
async function fetchIsListed(email: string): Promise<boolean | null> {
  try {
    const snap = await getDoc(doc(getFirestore(), DEBUG_PROFILES_COLLECTION, toDebugProfileId(email)));
    // `=== true`: if `exists` ever became a method, this fails closed rather than listing everyone.
    return snap?.exists === true;
  } catch (error) {
    return readErrorCode(error) === 'firestore/permission-denied' ? false : null;
  }
}

async function check(user: FirebaseAuthTypes.User | null) {
  if (!user) {
    setAccess({ uid: null, isAdmin: false, isListed: false });
    return;
  }
  const uid = user.uid;
  const stillSignedIn = () => {
    return getAuth().currentUser?.uid === uid;
  };

  // The remembered answer first, so Details show straight away (and offline).
  let remembered = false;
  try {
    remembered = (await AsyncStorage.getItem(DEBUG_DETAILS_ANSWER_KEY(uid))) === 'true';
  } catch {
    remembered = false;
  }
  const emailAdmin = isAdminAccount({ email: user.email, emailVerified: user.emailVerified });
  if (stillSignedIn()) setAccess({ uid, isAdmin: emailAdmin, isListed: remembered });

  const adminClaim = await readAdminClaim(user);
  const isAdmin = isAdminAccount({ email: user.email, emailVerified: user.emailVerified, adminClaim });
  const listed = isAdmin || !user.email ? false : await fetchIsListed(user.email);
  if (!stillSignedIn()) return;
  lastCheckedAt = Date.now();
  if (listed !== null) {
    try {
      await AsyncStorage.setItem(DEBUG_DETAILS_ANSWER_KEY(uid), String(listed));
    } catch {
      // Storage full or blocked: the next check answers instead.
    }
  }
  setAccess({ uid, isAdmin, isListed: listed ?? remembered });
}

/** Follows the signed-in account, and checks again when the app comes back after a while. Safe to call twice. */
export function startDebugAccess(): void {
  if (started) return;
  started = true;
  onAuthStateChanged(getAuth(), (user) => {
    void check(user);
  });
  AppState.addEventListener('change', (state) => {
    if (state !== 'active' || Date.now() - lastCheckedAt < RECHECK_AFTER_MS) return;
    void check(getAuth().currentUser);
  });
}
