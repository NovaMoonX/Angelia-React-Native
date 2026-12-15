import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useCanSeeDebugDetails } from '@/hooks/useCanSeeDebugDetails';
import { useTheme } from '@/hooks/useTheme';
import { DebugReportSheet } from './DebugReportSheet';

interface ErrorDetailsLinkProps {
  /** From `reportError`; nothing shows without one. */
  reportId: string | null | undefined;
  style?: StyleProp<ViewStyle>;
}

/**
 * "Details" beside an error shown in place (inline text, a failure screen), for debug users only:
 * opens the copyable report. Everyone else sees nothing here, only the friendly message.
 */
export function ErrorDetailsLink({ reportId, style }: ErrorDetailsLinkProps) {
  const canSee = useCanSeeDebugDetails();
  const { theme } = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);
  if (!canSee || !reportId) return null;

  return (
    <>
      <Pressable
        onPress={() => {
          setOpenId(reportId);
        }}
        hitSlop={12}
        style={[styles.button, style]}
        accessibilityRole="button"
        accessibilityLabel="Error details"
        accessibilityHint="Opens the full report of what failed, to copy"
      >
        <Text style={[styles.text, { color: theme.mutedForeground }]}>Details</Text>
      </Pressable>
      <DebugReportSheet
        reportId={openId}
        onClose={() => {
          setOpenId(null);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  text: {
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
