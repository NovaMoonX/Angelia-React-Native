import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui/Card';
import { Toggle } from '@/components/ui/Toggle';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { getShareReportsPreference, setShareReportsPreference } from '@/lib/analytics/analytics';

interface ShareReportsSwitchProps {
  /** `card` in Account; `row` where space is tight and there is no card (the signed-out About screen). */
  variant?: 'card' | 'row';
}

const LABEL = 'Share usage and crash reports';
const HINT = 'Helps us fix problems and see what to improve. Never your name, messages or photos.';

/**
 * "Share usage and crash reports": on by default, kept on this device, turns Firebase Analytics and
 * Crashlytics off together (src/lib/analytics, docs/analytics.md). Shown in Account and on the About
 * screen, so it can be turned off before there is an account.
 */
export function ShareReportsSwitch({ variant = 'card' }: ShareReportsSwitchProps) {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const [shareReports, setShareReports] = useState(true);
  // What the switch shows right now. Every tap flips this, not the value from the render it was
  // handled in, so a fast second tap flips the latest value.
  const latest = useRef(true);
  // The last value known to be saved: where a failed save goes back to.
  const saved = useRef(true);
  // Saves run one after another, so the last tap is the last write to storage.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    void getShareReportsPreference().then((value) => {
      latest.current = value;
      saved.current = value;
      setShareReports(value);
    });
  }, []);

  const handleToggle = () => {
    const next = !latest.current;
    latest.current = next;
    setShareReports(next);
    queue.current = queue.current.then(async () => {
      const stored = await setShareReportsPreference(next);
      if (stored) {
        saved.current = next;
        return;
      }
      addToast({ type: 'error', title: "Couldn't save that. Try again." });
      // Only the last tap puts the switch back. An earlier failure leaves the later tap's value
      // showing, and that tap's own save decides.
      if (latest.current === next) {
        latest.current = saved.current;
        setShareReports(saved.current);
      }
    });
  };

  const isRow = variant === 'row';
  const body = (
    <>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: theme.foreground }]}>{LABEL}</Text>
        <View style={styles.switchSlot}>
          <Toggle checked={shareReports} onToggle={handleToggle} hiddenFromAccessibility />
        </View>
      </View>
      <Text style={[styles.hint, { color: theme.mutedForeground }]}>
        {'Helps us fix problems and see what to improve. Never your name, messages or photos.'}
      </Text>
    </>
  );

  // The whole card or row is the control: one accessible switch, and a tap anywhere on it toggles.
  // Pressed dims it like the other pressable cards (My People, 0.8) and plain rows (Notification
  // settings, 0.7).
  return (
    <Pressable
      onPress={handleToggle}
      accessibilityRole="switch"
      accessibilityState={{ checked: shareReports }}
      accessibilityLabel={LABEL}
      accessibilityHint={HINT}
      style={({ pressed }) => [
        isRow ? styles.rowPlain : styles.cardWrap,
        { opacity: pressed ? (isRow ? 0.7 : 0.8) : 1 },
      ]}
    >
      {isRow ? body : <Card style={styles.card}>{body}</Card>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // iOS's `Switch` is `alignSelf: 'flex-start'` and ignores a parent's `alignItems: 'center'`, so the
  // row is top-aligned and `switchSlot` (the title's line height) centres the switch on the first line.
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  switchSlot: {
    height: 22,
    justifyContent: 'center',
    // Android draws the track and thumb about 4dp inside the switch's box. Pull the box out so the ink
    // ends on the buttons' right edge (About) and 16dp from the card's edge, like the text on the left.
    marginRight: Platform.OS === 'android' ? -4 : 0,
  },
  cardWrap: {
    marginTop: 16,
  },
  card: {
    padding: 16,
    gap: 8,
  },
  // Same column as the buttons above it (About's `ctaButtons`): full width of the padded step, no
  // inset of its own, so the text starts on the buttons' left edge and the switch ends on their right.
  rowPlain: {
    alignSelf: 'center',
    width: '100%',
    marginTop: 20,
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
});
