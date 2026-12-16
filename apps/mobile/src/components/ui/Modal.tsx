import React from 'react';
import {
  Modal as RNModal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModalKeyboardView, useModalSheetPadding } from '@/components/ModalKeyboardView';
import { useTheme } from '@/hooks/useTheme';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /**
   * For a sheet whose body can run short above a pinned footer (large text on a small phone): shows the
   * scroll indicator and a hairline over the footer, so people can tell there's more and text never
   * slides under the footer unmarked.
   */
  scrollHint?: boolean;
}

export function Modal({ isOpen, onClose, title, children, footer, scrollHint = false }: ModalProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const sheetBottomPadding = useModalSheetPadding(insets.bottom + 16);

  return (
    <RNModal
      visible={isOpen}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <ModalKeyboardView style={styles.keyboardView}>
        <Pressable style={styles.backdrop} onPress={onClose}>
          <View
            style={[styles.content, { backgroundColor: theme.card }]}
            onStartShouldSetResponder={() => true}
          >
            <View style={[styles.header, { borderBottomColor: theme.border }]}>
              <Text style={[styles.title, { color: theme.foreground }]}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={8}>
                <Text style={[styles.closeButton, { color: theme.mutedForeground }]}>✕</Text>
              </Pressable>
            </View>
            <ScrollView
              style={styles.body}
              contentContainerStyle={[
                styles.bodyContent,
                !footer && { paddingBottom: sheetBottomPadding },
              ]}
              showsVerticalScrollIndicator={scrollHint}
            >
              {children}
            </ScrollView>
            {footer ? (
              <View
                style={[
                  styles.footer,
                  { paddingBottom: sheetBottomPadding },
                  scrollHint && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: 12 },
                ]}
              >
                {footer}
              </View>
            ) : null}
          </View>
        </Pressable>
      </ModalKeyboardView>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  keyboardView: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  content: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '85%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  closeButton: {
    fontSize: 20,
    fontWeight: '600',
  },
  body: {
    flexShrink: 1,
  },
  bodyContent: {
    padding: 16,
  },
  footer: {
    padding: 16,
    paddingTop: 8,
  },
});
