import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/Modal';
import { Separator } from '@/components/ui/Separator';
import { WhatsNewEntryRow } from '@/components/WhatsNewModal';
import { WHATS_NEW } from '@/constants/whatsNew';
import { useTheme } from '@/hooks/useTheme';
import { formatWhatsNewDate } from '@/lib/whatsNew/whatsNew.utils';

interface WhatsNewHistoryModalProps {
  visible: boolean;
  onClose: () => void;
}

/** Every release in `WHATS_NEW`, newest first (including ones that never showed the modal). */
export function WhatsNewHistoryModal({ visible, onClose }: WhatsNewHistoryModalProps) {
  const { theme } = useTheme();

  return (
    <Modal isOpen={visible} onClose={onClose} title="What's new 🌟">
      {WHATS_NEW.map((release, index) => {
        return (
          <View key={release.version}>
            {index > 0 ? <Separator style={styles.separator} /> : null}
            <View style={styles.releaseHeader}>
              <Text style={[styles.version, { color: theme.foreground }]}>Version {release.version}</Text>
              <Text style={[styles.date, { color: theme.mutedForeground }]}>{formatWhatsNewDate(release.date)}</Text>
            </View>
            <View style={styles.entries}>
              {release.entries.map((entry) => {
                return <WhatsNewEntryRow key={entry.title} entry={entry} />;
              })}
            </View>
          </View>
        );
      })}
    </Modal>
  );
}

const styles = StyleSheet.create({
  separator: {
    marginVertical: 16,
  },
  // The version and the date share one line height so they sit on one baseline.
  releaseHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  version: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  date: {
    fontSize: 13,
    lineHeight: 22,
  },
  entries: {
    marginTop: 4,
    gap: 4,
  },
});
