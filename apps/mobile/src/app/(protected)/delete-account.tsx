import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AccountDeletionStatusCard } from '@/components/account/AccountDeletionStatusCard';
import { Button } from '@/components/ui/Button';
import { useAccountDeletionRequest } from '@/hooks/useAccountDeletionRequest';
import { useActionModal } from '@/hooks/useActionModal';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useAppSelector } from '@/store/hooks';
import { requestAccountDeletion } from '@/services/firebase/firestore';
import { ACCOUNT_DELETION_WINDOW_DAYS, APP_VERSION } from '@/models/constants';

/** What deleting an account removes, in plain words. Keep in step with scripts/accountDeletion.ts. */
const WHAT_GETS_DELETED = [
  'Your profile: name, photo, fun fact and email',
  'Your posts, with their photos, videos and audio',
  "Your messages, private notes and reactions, in your posts and in everyone else's",
  'Your connections and your Circle memberships',
  'Your Daily Circle and any Circle you host, with everything members posted in them. Members will see those Circles disappear.',
];

/**
 * Explains what deleting an account does, then sends a deletion request after a destructive
 * confirm. The request is a status we keep (`accountDeletionRequests/{uid}`); we do the deleting
 * within ACCOUNT_DELETION_WINDOW_DAYS, and the account works as usual until then.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { addToast } = useToast();
  const showError = useShowError();
  const { confirm } = useActionModal();
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const { request, loaded, pendingSync } = useAccountDeletionRequest(isDemo ? null : currentUser?.id ?? null);
  const [submitting, setSubmitting] = useState(false);

  const hasActiveRequest = request?.status === 'requested' || request?.status === 'processing';

  const handleRequestDeletion = async () => {
    if (!currentUser) return;
    const ok = await confirm({
      title: 'Request account deletion?',
      message: `We'll email you to confirm before anything is deleted. Then we'll delete your account and everything in it within ${ACCOUNT_DELETION_WINDOW_DAYS}\u00A0days. You can cancel until then.`,
      confirmText: 'Request deletion',
      destructive: true,
    });
    if (!ok) return;

    setSubmitting(true);
    // The write resolves only when the server confirms it. Offline that can take until the phone
    // reconnects, so after a few seconds we treat it as saved on the phone (Firestore keeps and
    // sends it) and say so, instead of leaving the button spinning.
    const write = requestAccountDeletion(currentUser.id, {
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: APP_VERSION,
    });
    const QUEUED = Symbol('queued');
    try {
      const outcome = await Promise.race([
        write,
        new Promise<typeof QUEUED>((resolve) => setTimeout(() => resolve(QUEUED), 3000)),
      ]);
      if (outcome === QUEUED) {
        write.catch((err) => {
          showError({ action: 'send your deletion request', error: err });
        });
        addToast({ type: 'success', title: "Saved on this phone. We'll send your request when you're back online." });
      } else {
        addToast({ type: 'success', title: 'Request sent. You can cancel it anytime from Account.' });
      }
      router.back();
    } catch (err) {
      showError({ action: 'send your deletion request', error: err });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <ScreenHeader title="Delete account" />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      >
        <Text style={[styles.lead, { color: theme.foreground }]}>
          We're sorry to see you go. Here's what happens when your account is deleted.
        </Text>

        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>What gets deleted</Text>
        <View style={styles.list}>
          {WHAT_GETS_DELETED.map((line) => {
            return (
              <View key={line} style={styles.listRow}>
                <Text style={[styles.bullet, { color: theme.mutedForeground }]}>•</Text>
                <Text style={[styles.listText, { color: theme.foreground }]}>{line}</Text>
              </View>
            );
          })}
        </View>

        <Text style={[styles.sectionTitle, { color: theme.foreground }]}>How it works</Text>
        <Text style={[styles.body, { color: theme.mutedForeground }]}>
          {`We delete your account and everything in it within ${ACCOUNT_DELETION_WINDOW_DAYS}\u00A0days of your request. We'll email you to confirm before anything is deleted. Until then Angelia works as usual, and you can cancel the request from Account. Once we've started deleting, it can't be undone.`}
        </Text>

        {/* Until the request's status loads, the button shows its loading state rather than nothing. */}
        {loaded && hasActiveRequest && request && currentUser ? (
          <AccountDeletionStatusCard uid={currentUser.id} request={request} pendingSync={pendingSync} style={styles.statusCard} />
        ) : (
          <Button
            variant="destructive"
            size="lg"
            onPress={handleRequestDeletion}
            loading={submitting || !loaded}
            style={styles.requestButton}
          >
            Request account deletion
          </Button>
        )}
      </ScrollView>
    </View>
  );
}

// Every Text here shares a lineHeight per size so the bullet sits on its line's first baseline.
const styles = StyleSheet.create({
  statusCard: {
    marginTop: 16,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 12,
  },
  lead: {
    fontSize: 16,
    lineHeight: 22,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    marginTop: 8,
  },
  list: {
    gap: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bullet: {
    width: 16,
    fontSize: 14,
    lineHeight: 20,
  },
  listText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  requestButton: {
    marginTop: 12,
    minHeight: 48,
  },
});
