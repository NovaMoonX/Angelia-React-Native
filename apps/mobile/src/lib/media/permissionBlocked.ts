/** What react-native-vision-camera reports for the camera and microphone. */
export type PermissionStatus = 'granted' | 'not-determined' | 'denied' | 'restricted';

export interface BlockedFacts {
  platform: string;
  /** From `Camera.getCameraPermissionStatus()` / `getMicrophonePermissionStatus()`, read just now. */
  status: PermissionStatus;
  /** True once this screen has called `requestPermission()` and it came back. */
  requested: boolean;
}

/**
 * True when the only way on is Settings: the system won't show its prompt again.
 *
 * The two platforms use "denied" differently, so the status alone can't decide it:
 * - iOS: "not-determined" until the first ask, "denied" after any refusal (the system never asks
 *   again), "restricted" under parental controls. "denied" always means Settings.
 * - Android: vision-camera returns "denied" for a permission that was never asked too, and only
 *   "not-determined" while the system would still show its rationale (after one refusal). So
 *   "denied" means Settings only after a real request has come back and the status is still
 *   "denied" (the "don't ask again" case). Before that, ask.
 */
export function isPermissionBlocked({ platform, status, requested }: BlockedFacts): boolean {
  if (status === 'granted') return false;
  if (status === 'restricted') return true;
  if (platform === 'android') return requested && status === 'denied';
  return status === 'denied';
}
