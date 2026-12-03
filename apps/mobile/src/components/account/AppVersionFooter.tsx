import React from 'react';
import { Pressable, StyleSheet, Text, StyleProp, ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { APP_VERSION } from '@/models/constants';

// The release workflow (and `npm run release:ota`) builds each over-the-air update with these set, so the
// bundle knows its own number: update 2 of 1.0.10 has EXPO_PUBLIC_OTA_LABEL="2". A store build has neither.
// Keep the literal `process.env.EXPO_PUBLIC_*` form: Metro inlines it at export time.
const OTA_LABEL = process.env.EXPO_PUBLIC_OTA_LABEL?.trim() || null;
const OTA_SHA = process.env.EXPO_PUBLIC_OTA_SHA?.trim() || null;

type RunningVersion = {
  /** Shown under Account: "Version 1.0.10 · Update 2". */
  label: string;
  /** Copied on long-press, for a bug report: "1.0.10 update 2 · 1a2b3c4d · 2026-12-03 · abc1234". */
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
  const updateName = onUpdate ? (OTA_LABEL ? `Update ${OTA_LABEL}` : shortId ? `Update ${shortId}` : 'Update') : null;

  const label = updateName ? `Version ${APP_VERSION} · ${updateName}` : `Version ${APP_VERSION}`;

  const parts = [updateName ? `${APP_VERSION} ${updateName.toLowerCase()}` : APP_VERSION];
  if (onUpdate && shortId) parts.push(shortId);
  if (onUpdate && Updates.createdAt) parts.push(Updates.createdAt.toISOString().slice(0, 10));
  if (onUpdate && OTA_SHA) parts.push(OTA_SHA);
  if (!updatesActive) parts.push(__DEV__ ? 'development build' : 'updates off');
  return { label, detail: parts.join(' · ') };
}

/** The running app version, muted and centred at the bottom of Account. Long-press copies the details. */
export function AppVersionFooter({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const { label, detail } = getRunningVersion();

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(detail);
      addToast({ type: 'success', title: 'Version details copied' });
    } catch {
      addToast({ type: 'error', title: 'Could not copy the version details' });
    }
  };

  return (
    <Pressable
      onLongPress={handleCopy}
      style={[styles.container, style]}
      accessibilityRole="text"
      accessibilityLabel={label}
      accessibilityHint="Long press to copy the version details"
    >
      <Text style={[styles.text, { color: theme.mutedForeground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 8,
  },
  text: {
    fontSize: 12,
    textAlign: 'center',
  },
});
