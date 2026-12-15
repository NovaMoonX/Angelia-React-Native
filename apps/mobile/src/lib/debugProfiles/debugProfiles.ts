/**
 * Debug users: people who see the full report behind an error (what failed, the raw error, the app
 * version) so they can copy it and pass it on. The admin lists them by email on the website's admin
 * page (`apps/web`, `/admin`); each is a `debugProfiles/{emailLower}` document. Same shape as the
 * Moondreams Dev Apps debug list.
 *
 * Pure: no React Native imports, so node tests can load it.
 */

/** `debugProfiles/{emailLower}`: someone who sees the debug report behind every error. */
export interface DebugProfile {
  /** Lowercased, trimmed; also the document id. */
  email: string;
  /** Epoch ms. */
  addedAt: number;
  /** The admin's uid. */
  addedBy: string;
}

export const DEBUG_PROFILES_COLLECTION = 'debugProfiles';

/**
 * The admin: this email, signed in and verified, or any account with the `admin` custom claim.
 * Mirrors `isAdmin()` in `firestore.rules` and the website's admin page; change all three together.
 */
export const ADMIN_EMAIL = 'nova@moondreams.dev';

export function toDebugProfileId(email: string): string {
  return email.trim().toLowerCase();
}

export function isAdminAccount(account: {
  email: string | null | undefined;
  emailVerified: boolean;
  adminClaim?: unknown;
}): boolean {
  if (account.adminClaim === true) return true;
  return Boolean(account.email) && account.emailVerified && toDebugProfileId(account.email ?? '') === ADMIN_EMAIL;
}

/**
 * Who sees debug Details: development builds, the admin, and listed emails. With nobody signed in (the sign-in
 * screen) the account answers nothing, so the phone's last answer stands (`deviceAnswer`): a debug tester sees
 * Details on a sign-in failure. Unknown is no.
 */
export function canSeeDebugDetails(access: {
  isDevBuild: boolean;
  isAdmin: boolean;
  isListed: boolean;
  /** Is anyone signed in? Defaults to yes. */
  signedIn?: boolean;
  /** Could the last signed-in account on this phone see Details? Used only when nobody is signed in. */
  deviceAnswer?: boolean;
}): boolean {
  if (access.isDevBuild) return true;
  if (access.signedIn === false) return access.deviceAnswer === true;
  return access.isAdmin || access.isListed;
}
