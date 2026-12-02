import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useTheme } from '@/hooks/useTheme';
import type { WhatsNewEntry } from '@/models/types';

// What the modal says lives in `src/constants/whatsNew.ts` (one release per app version) and
// which entries a person sees is decided by `getUnseenWhatsNew`. See
// apps/mobile/docs/release-process.md ("Telling people what changed").

const WHATS_NEW_TITLE = "What's new 🌟";

/** One emoji + title + description line, shared by the modal and the Account history. */
export function WhatsNewEntryRow({ entry }: { entry: WhatsNewEntry }) {
  const { theme } = useTheme();

  return (
    <View style={styles.changeRow}>
      {/* A slot as tall as the title's line, so the emoji centres on the title, not lower. */}
      <View style={styles.changeEmojiSlot}>
        <Text style={styles.changeEmoji}>{entry.emoji}</Text>
      </View>
      <View style={styles.changeText}>
        <Text style={[styles.changeTitle, { color: theme.foreground }]}>
          {entry.title}
        </Text>
        {entry.description ? (
          <Text style={[styles.changeDescription, { color: theme.mutedForeground }]}>
            {entry.description}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface WhatsNewModalProps {
  visible: boolean;
  /** Entries from every unseen release, newest first (already combined and capped). */
  entries: WhatsNewEntry[];
  onClose: () => void;
}

export function WhatsNewModal({ visible, entries, onClose }: WhatsNewModalProps) {
  return (
    <Modal
      isOpen={visible}
      onClose={onClose}
      title={WHATS_NEW_TITLE}
      footer={
        <Button onPress={onClose} style={styles.doneButton}>
          Got it, thanks!
        </Button>
      }
    >
      <ScrollView
        style={styles.changeList}
        contentContainerStyle={styles.changeListContent}
        // At large text sizes the list scrolls; show that it does.
        showsVerticalScrollIndicator
        persistentScrollbar
      >
        {entries.map((entry) => {
          return <WhatsNewEntryRow key={entry.title} entry={entry} />;
        })}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  changeList: {
    maxHeight: 500,
  },
  changeListContent: {
    gap: 12,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  // As tall as the title's first line (21); the emoji's own 32pt line box is centred on it
  // absolutely, so the glyph is neither clipped nor pushed below the title.
  changeEmojiSlot: {
    width: 32,
    height: 21,
    overflow: 'visible',
  },
  changeEmoji: {
    position: 'absolute',
    top: (21 - 32) / 2,
    left: 0,
    right: 0,
    height: 32,
    fontSize: 26,
    lineHeight: 32,
    textAlign: 'center',
  },
  changeText: {
    flex: 1,
    gap: 3,
  },
  changeTitle: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 21,
  },
  changeDescription: {
    fontSize: 13,
    lineHeight: 19,
  },
  doneButton: {
    alignSelf: 'stretch',
  },
});
