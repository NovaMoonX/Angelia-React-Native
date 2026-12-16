import React, { useState } from 'react';
import { Platform, StyleSheet, Text, type ViewStyle } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { cancelAccountDeletion } from '@/services/firebase/firestore';
import { ACCOUNT_DELETION_WINDOW_DAYS } from '@/models/constants';
import type { AccountDeletionRequest } from '@/models/types';
import { formatLongDate } from '@/lib/timeUtils';

/** Shown while the request has only been saved locally; it switches to the normal text once it syncs. */
export const OFFLINE_REQUEST_MESSAGE = "Saved on this phone. We'll send your request when you're back online.";

interface AccountDeletionStatusCardProps {
  uid: string;
  /** A request that is `requested` or `processing` (the caller hides the card otherwise). */
  request: AccountDeletionRequest;
  /** True while the request is only saved on this phone (offline): it says so instead of "requested". */
  pendingSync?: boolean;
  /** Outer spacing, set by the screen that places the card. */
  style?: ViewStyle;
}

/**
 * Where a deletion request stands, with "Cancel request" while it can still be cancelled. The
 * account keeps working until we delete it, so it is a calm notice, but it sits at the top of the
 * Account tab: it is the only way to cancel and it holds a clock. "Cancel request" is its one
 * filled primary and a normal action, not a destructive one.
 */
export function AccountDeletionStatusCard({ uid, request, pendingSync = false, style }: AccountDeletionStatusCardProps) {
  const { theme } = useTheme();
  const { addToast } = useToast();
  const showError = useShowError();
  const [cancelling, setCancelling] = useState(false);

  const isProcessing = request.status === 'processing';
  // Only a request that is still `requested` can be waiting to send; processing is set by us.
  const isSavedOnPhone = pendingSync && !isProcessing;

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await cancelAccountDeletion(uid);
      addToast({ type: 'success', title: 'Request cancelled. Your account stays put.' });
    } catch (err) {
      showError({ action: 'cancel the request', error: err });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Card style={{ ...styles.card, ...style }}>
      <Text style={[styles.title, { color: theme.foreground }]}>
        {isProcessing ? 'Deleting your account' : 'Account deletion requested'}
      </Text>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>
        {isProcessing
          ? "We're deleting your account and everything in it right now."
          : isSavedOnPhone
            ? OFFLINE_REQUEST_MESSAGE
            : `Deletion requested on ${formatLongDate(request.requestedAt)}. We'll email you to confirm first. Then we'll delete your account and everything in it within ${ACCOUNT_DELETION_WINDOW_DAYS}\u00A0days. Until then, Angelia works as usual.`}
      </Text>
      {isProcessing ? null : (
        <Button onPress={handleCancel} loading={cancelling} style={styles.button}>
          Cancel request
        </Button>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    marginTop: 4,
    minHeight: Platform.select({ android: 48, default: 44 }),
  },
});
