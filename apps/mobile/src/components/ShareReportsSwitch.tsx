import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui/Card';
import { Toggle } from '@/components/ui/Toggle';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { getShareReportsPreference, setShareReportsPreference } from '@/lib/analytics/analytics';

interface ShareReportsSwitchProps {
  /** `card` in Account; `row` where space is tight and there is no card (the signed-out About screen). */
  variant?: 'card' | 'row';
}

/**
 * "Share usage and crash reports": on by default, kept on this device, turns Firebase Analytics and
 * Crashlytics off together (src/lib/analytics, docs/analytics.md). Shown in Account and on the About
 * screen, so it can be turned off before there is an account.
 */
export function ShareReportsSwitch({ variant = 'card' }: ShareReportsSwitchProps) {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const [shareReports, setShareReports] = useState(true);

  useEffect(() => {
    void getShareReportsPreference().then(setShareReports);
  }, []);

  const handleToggle = async () => {
    const next = !shareReports;
    setShareReports(next);
    const stored = await setShareReportsPreference(next);
    if (!stored) {
      setShareReports(!next);
      addToast({ type: 'error', title: "Couldn't save that. Try again." });
    }
  };

  const content = (
    <>
      <View style={styles.text}>
        <Text style={[styles.title, { color: theme.foreground }]}>Share usage and crash reports</Text>
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>
          {'Helps us fix problems and see what to improve. Never your name, messages or\u00A0photos.'}
        </Text>
      </View>
      <Toggle checked={shareReports} onToggle={() => { void handleToggle(); }} />
    </>
  );

  if (variant === 'row') {
    return <View style={[styles.row, styles.rowPlain]}>{content}</View>;
  }
  return <Card style={{ ...styles.row, ...styles.card }}>{content}</Card>;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  card: {
    marginTop: 16,
    padding: 16,
  },
  // Same column as the buttons above it (About's `ctaButtons`): full width of the padded step, no
  // inset of its own, so the text starts on the buttons' left edge and the switch ends on their right.
  rowPlain: {
    alignSelf: 'center',
    width: '100%',
    marginTop: 20,
  },
  text: {
    flex: 1,
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
});
