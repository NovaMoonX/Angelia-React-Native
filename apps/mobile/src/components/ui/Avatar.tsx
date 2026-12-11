import React from 'react';
import { View, Text, StyleSheet, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { AvatarPreset, User, UserStatus } from '@/models/types';

interface AvatarProps {
  /**
   * Provide a User (or partial User with `avatar`, `avatarUrl`, and optionally `status`) to
   * automatically resolve the preset emoji, custom photo URL, and status badge.
   * When set, `preset`, `uri`, and `statusEmoji` are ignored.
   * Falls back to the 'moon' preset when the user has no avatarUrl.
   */
  user?: Pick<User, 'avatar' | 'avatarUrl'> & { status?: UserStatus | null } | null;
  /** Required when `user` is not provided. */
  preset?: AvatarPreset;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'square';
  style?: ViewStyle;
  /**
   * Override emoji badge when `user` is not provided.
   * When `user` is provided, the status emoji is resolved automatically.
   */
  statusEmoji?: string;
  /** Firebase Storage download URL for a custom profile photo. Used only when `user` is not provided. */
  uri?: string | null;
  /** When false, the status emoji badge is hidden even if the user has an active status. Defaults to true. */
  showStatus?: boolean;
}

const SIZE_MAP = {
  sm: 32,
  md: 40,
  lg: 64,
  xl: 96,
};

const BADGE_SCALE = 0.45;

const PRESET_EMOJIS: Record<AvatarPreset, string> = {
  astronaut: '🧑‍🚀',
  moon: '🌙',
  star: '⭐',
  galaxy: '🌌',
  nebula: '🔮',
  planet: '🪐',
  'cosmic-cat': '🐱',
  'dream-cloud': '☁️',
  rocket: '🚀',
  constellation: '✨',
  comet: '☄️',
  twilight: '🌅',
  aurora: '🌈',
  supernova: '💥',
  'lunar-moth': '🦋',
  satellite: '🛰️',
  alien: '👽',
  'black-hole': '🕳️',
};

const PRESET_COLORS: Record<AvatarPreset, string> = {
  astronaut: '#6366F1',
  moon: '#1E3A5F',       // deep navy — no conflict with crescent emoji
  star: '#F59E0B',
  galaxy: '#8B5CF6',
  nebula: '#A855F7',
  planet: '#3B82F6',
  'cosmic-cat': '#EC4899',
  'dream-cloud': '#06B6D4',
  rocket: '#EF4444',
  constellation: '#10B981',
  comet: '#F97316',
  twilight: '#F43F5E',
  aurora: '#059669',
  supernova: '#DC2626',
  'lunar-moth': '#7C3AED',
  satellite: '#0EA5E9',
  alien: '#22C55E',
  'black-hole': '#18181B',
};

export function Avatar({ user, preset, size = 'md', shape = 'circle', style, statusEmoji, uri, showStatus = true }: AvatarProps) {
  const resolvedPreset: AvatarPreset = user?.avatar ?? preset ?? 'moon';
  const resolvedUri: string | null | undefined = user !== undefined && user !== null ? user.avatarUrl : uri;

  // Auto-resolve status emoji from user.status when user prop is provided
  const resolvedStatusEmoji: string | undefined = showStatus
    ? (user !== undefined && user !== null
      ? (user.status && Date.now() < user.status.expiresAt ? user.status.emoji : undefined)
      : statusEmoji)
    : undefined;

  const dimension = SIZE_MAP[size];
  const borderRadius = shape === 'circle' ? dimension / 2 : 8;
  const fontSize = dimension * 0.5;
  const badgeSize = Math.round(dimension * BADGE_SCALE);
  const badgeFontSize = Math.round(badgeSize * 0.7);

  return (
    <View style={[{ width: dimension, height: dimension }, style]}>
      {resolvedUri ? (
        <Image
          source={{ uri: resolvedUri }}
          style={[styles.container, { width: dimension, height: dimension, borderRadius }]}
          contentFit="cover"
        />
      ) : (
        <View
          style={[
            styles.container,
            {
              width: dimension,
              height: dimension,
              borderRadius,
              backgroundColor: PRESET_COLORS[resolvedPreset] || '#6366F1',
            },
          ]}
        >
          {/* The circle is a fixed size, so its emoji doesn't scale with the text size setting. */}
          <Text allowFontScaling={false} style={{ fontSize }}>{PRESET_EMOJIS[resolvedPreset] || '🌙'}</Text>
        </View>
      )}
      {resolvedStatusEmoji ? (
        <View
          style={[
            styles.badge,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize / 2,
            },
          ]}
        >
          <Text allowFontScaling={false} style={{ fontSize: badgeFontSize, lineHeight: badgeSize }}>{resolvedStatusEmoji}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
