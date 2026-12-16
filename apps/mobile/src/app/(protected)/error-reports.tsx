import React, { useState, useSyncExternalStore } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/ScreenHeader';
import { DebugReportSheet } from '@/components/errors/DebugReportSheet';
import { useCanSeeDebugDetails } from '@/hooks/useCanSeeDebugDetails';
import { useTheme } from '@/hooks/useTheme';
import type { ErrorReport } from '@/lib/errors/errorReport';
import { getErrorReports, subscribeToErrorReports } from '@/lib/errors/errorReportStore';

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

/**
 * Debug users only (Account → Error reports): every error shown since the app opened, newest first, so
 * a failure seen on another screen can still be opened and copied. Kept in memory, not on the phone.
 */
export default function ErrorReportsScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const canSee = useCanSeeDebugDetails();
  const reports = useSyncExternalStore(subscribeToErrorReports, getErrorReports);
  const [openId, setOpenId] = useState<string | null>(null);

  const renderItem = ({ item }: { item: ErrorReport }) => {
    return (
      <Pressable
        onPress={() => {
          setOpenId(item.id);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${item.shown.title}, ${formatTime(item.at)}`}
        accessibilityHint="Opens the full report to copy"
        style={({ pressed }) => [styles.row, { borderBottomColor: theme.border, opacity: pressed ? 0.6 : 1 }]}
      >
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: theme.foreground }]} numberOfLines={2}>
            {item.shown.title}
          </Text>
          <Text style={[styles.rowDetail, { color: theme.mutedForeground }]} numberOfLines={2}>
            {formatTime(item.at)} · {item.error.code ?? 'no code'}
          </Text>
        </View>
        <Feather name="chevron-right" size={16} color={theme.mutedForeground} style={styles.chevron} />
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ScreenHeader title="Error reports" />
      {!canSee ? (
        <Text style={[styles.empty, { color: theme.mutedForeground }]}>Error reports are for debug users.</Text>
      ) : (
        <FlatList
          data={reports as ErrorReport[]}
          keyExtractor={(item) => {
            return item.id;
          }}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ListHeaderComponent={
            <Text style={[styles.lead, { color: theme.mutedForeground }]}>
              Errors since the app opened, newest first. Tap one to see its report.
            </Text>
          }
          ListEmptyComponent={
            <Text style={[styles.empty, { color: theme.mutedForeground }]}>
              Nothing has gone wrong since the app opened. 🎉
            </Text>
          }
        />
      )}
      <DebugReportSheet
        reportId={openId}
        onClose={() => {
          setOpenId(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  lead: {
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: Platform.select({ android: 56, default: 52 }),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // The glyph has built-in padding: pull it out so its ink ends on the same right edge as the text above.
  chevron: {
    marginRight: -4,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  rowDetail: {
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  empty: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    paddingHorizontal: 32,
    paddingTop: 32,
  },
});
