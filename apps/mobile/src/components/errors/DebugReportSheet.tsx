import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/Modal';
import { CopyButton } from '@/components/ui/CopyButton';
import { useTheme } from '@/hooks/useTheme';
import { formatErrorReport } from '@/lib/errors/errorReport';
import { getErrorReport } from '@/lib/errors/errorReportStore';

interface DebugReportSheetProps {
  /** The report to show; null keeps the sheet closed. */
  reportId: string | null;
  onClose: () => void;
}

/**
 * The full report behind an error, for debug users: what was being done, the raw error, the app
 * version, the device, the screen and the ids involved, with one "Copy report" button. Uses only the
 * theme (no toast, router or store), so the root crash screen can show it too.
 */
export function DebugReportSheet({ reportId, onClose }: DebugReportSheetProps) {
  const { theme } = useTheme();
  const report = reportId ? getErrorReport(reportId) : null;
  const text = report ? formatErrorReport(report) : '';

  return (
    <Modal
      isOpen={Boolean(report)}
      onClose={onClose}
      title="Error details"
      scrollHint
      footer={
        <CopyButton textToCopy={text} variant="primary" style={styles.copyButton}>
          Copy report
        </CopyButton>
      }
    >
      <Text style={[styles.lead, { color: theme.mutedForeground }]}>
        For tracking it down. Copy it and pass it on.
      </Text>
      <View style={[styles.reportBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <Text selectable style={[styles.reportText, { color: theme.foreground }]}>
          {text}
        </Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lead: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  reportBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  reportText: {
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    fontSize: 12,
    lineHeight: 18,
  },
  copyButton: {
    minHeight: Platform.select({ android: 48, default: 44 }),
  },
});
