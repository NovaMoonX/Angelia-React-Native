import * as Updates from 'expo-updates';
import { APP_VERSION } from '@/models/constants';

// The release workflow (and `npm run release:ota`) builds each over-the-air update with these set, so the
// bundle knows its own number: update 2 of 1.0.10 has EXPO_PUBLIC_OTA_LABEL="2" and shows as 1.0.10+2 (the
// Semantic Versioning build suffix: the same store version, plus update 2). A store build has neither.
// Keep the literal `process.env.EXPO_PUBLIC_*` form: Metro inlines it at export time.
const OTA_LABEL = process.env.EXPO_PUBLIC_OTA_LABEL?.trim() || null;
const OTA_SHA = process.env.EXPO_PUBLIC_OTA_SHA?.trim() || null;

export type RunningVersion = {
  /** Shown under Account: "Version 1.0.10+2" on update 2, "Version 1.0.10" on the store build. */
  label: string;
  /** Copied on long-press, for a bug report: "1.0.10+2 · 1a2b3c4d · 2026-12-03 · abc1234". */
  detail: string;
};

/**
 * What this device is running: the store build's version, plus the over-the-air update on top of it, if any.
 * `Updates.isEmbeddedLaunch` is false exactly when an update downloaded over the air is running.
 */
export function getRunningVersion(): RunningVersion {
  const updatesActive = Updates.isEnabled && !__DEV__;
  const onUpdate = updatesActive && !Updates.isEmbeddedLaunch;
  const shortId = Updates.updateId ? Updates.updateId.slice(0, 8) : null;

  // An update published by hand with the EAS CLI has no number: fall back to its id so it's still traceable.
  const build = onUpdate ? (OTA_LABEL ?? shortId ?? 'update') : null;
  const version = build ? `${APP_VERSION}+${build}` : APP_VERSION;

  const label = `Version ${version}`;

  const parts = [version];
  if (onUpdate && shortId) parts.push(shortId);
  if (onUpdate && Updates.createdAt) parts.push(Updates.createdAt.toISOString().slice(0, 10));
  if (onUpdate && OTA_SHA) parts.push(OTA_SHA);
  if (!updatesActive) parts.push(__DEV__ ? 'development build' : 'updates off');
  return { label, detail: parts.join(' · ') };
}
