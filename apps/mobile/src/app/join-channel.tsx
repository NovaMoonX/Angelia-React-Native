import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { AngeliaLogo } from '@/components/AngeliaLogo';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CodeInput, type CodeInputHandle } from '@/components/ui/CodeInput';
import { Textarea } from '@/components/ui/Textarea';
import { CircleInviteErrorModal } from '@/components/invite/CircleInviteErrorModal';
import { ErrorDetailsLink } from '@/components/errors/ErrorDetailsLink';
import { reportError } from '@/lib/errors/reportError';
import { useTheme } from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useAppSelector, useAppDispatch } from '@/store/hooks';
import {
  getPublicChannelInvitePreview,
  getPublicUserProfile,
} from '@/services/firebase/firestore';
import { setPendingInviteChannel, clearPendingInvite } from '@/store/slices/pendingInviteSlice';
import { sendJoinRequest } from '@/store/actions/inviteActions';
import { makeSelectMostRecentOutgoingRequestForChannel } from '@/store/crossSelectors/inviteSelectors';
import { getColorPair } from '@/lib/channel/channel.utils';
import { channelFromPublicInvitePreview } from '@/lib/channel/channelInvite.utils';
import type { PublicChannelInvitePreview, User } from '@/models/types';
import { KEYBOARD_VERTICAL_OFFSET, KEYBOARD_BEHAVIOR } from '@/constants/layout';

type Step = 'enter-code' | 'confirm-channel';

export default function JoinChannelScreen() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { theme } = useTheme();
  const { firebaseUser } = useAuth();
  const { addToast } = useToast();
  const showError = useShowError();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ code?: string; autoLookup?: string; fromOnboarding?: string }>();

  const currentUser = useAppSelector((state) => state.users.currentUser);
  const isDemo = useAppSelector((state) => state.demo.isActive);

  const fromOnboarding = params.fromOnboarding === '1';

  const [step, setStep] = useState<Step>('enter-code');
  const [code, setCode] = useState(params.code?.toUpperCase() || '');
  const [preview, setPreview] = useState<PublicChannelInvitePreview | null>(null);
  const [hostUser, setHostUser] = useState<User | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupReportId, setLookupReportId] = useState<string | null>(null);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [message, setMessage] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const codeInputRef = useRef<CodeInputHandle>(null);

  const isAuthenticated = !!firebaseUser || isDemo;
  const viewerUserId = currentUser?.id ?? firebaseUser?.uid ?? null;
  const channel = preview ? channelFromPublicInvitePreview(preview) : null;

  // Memoize the selector instance so it re-creates only when the channel changes
  const selectMostRecentRequest = useMemo(
    () => makeSelectMostRecentOutgoingRequestForChannel(preview?.channelId ?? ''),
    [preview?.channelId],
  );
  const mostRecentRequest = useAppSelector(selectMostRecentRequest);

  const handleLookup = useCallback(async (lookupCode?: string) => {
    const trimmed = (lookupCode ?? code).trim().toUpperCase();
    if (trimmed.length < 8) {
      setLookupError('Please enter the full 8-character code.');
      return;
    }
    setLookupError('');
    setLookupLoading(true);
    try {
      const found = await getPublicChannelInvitePreview(trimmed);
      if (!found) {
        setLookupError('No circle found with this code. Double-check and try again.');
        setLookupReportId(null);
        setShowErrorModal(true);
        setLookupLoading(false);
        return;
      }
      setPreview(found);
      const host = await getPublicUserProfile(found.ownerId);
      setHostUser(host);
      setStep('confirm-channel');
    } catch (err) {
      const shown = reportError({ action: 'look up that Circle', error: err, context: { codeLength: trimmed.length } });
      // A lookup that failed (offline, refused) is not "Circle not found": show the friendly line inline.
      setLookupError(shown.text);
      setLookupReportId(shown.reportId);
    } finally {
      setLookupLoading(false);
    }
  }, [code]);

  // Auto-lookup when returning from QR scanner with a pre-filled code.
  // Uses the params value directly (not code state) to avoid stale closure.
  useEffect(() => {
    const initialCode = params.code?.toUpperCase() ?? '';
    if (params.autoLookup !== '1' || initialCode.length !== 8) return;

    setLookupLoading(true);
    getPublicChannelInvitePreview(initialCode)
      .then((found) => {
        if (!found) {
          setLookupError('No circle found with this code. Double-check and try again.');
          setLookupReportId(null);
          setShowErrorModal(true);
          return;
        }
        setPreview(found);
        return getPublicUserProfile(found.ownerId).then((host) => {
          setHostUser(host);
          setStep('confirm-channel');
        });
      })
      .catch((err) => {
        const shown = reportError({ action: 'look up that Circle', error: err, context: { codeLength: initialCode.length } });
        setLookupError(shown.text);
        setLookupReportId(shown.reportId);
      })
      .finally(() => setLookupLoading(false));
    // params values captured at mount; this effect is intentionally mount-only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleJoinRequest = useCallback(async () => {
    if (!channel || !preview) return;

    // If user is not authenticated, store pending invite and redirect to auth
    if (!isAuthenticated) {
      dispatch(setPendingInviteChannel(channel));
      router.push({
        pathname: '/auth',
        params: { redirect: '/(protected)/feed' },
      });
      return;
    }

    if (!currentUser) return;
    if (channel.ownerId === currentUser.id) {
      addToast({ type: 'error', title: 'You are the Host of this Circle already.' });
      return;
    }

    setJoinLoading(true);
    try {
      await dispatch(
        sendJoinRequest({
          channelId: preview.channelId,
          inviteCode: preview.inviteCode,
          channelOwnerId: preview.ownerId,
          message: message.trim(),
          via: 'code',
        }),
      ).unwrap();
      dispatch(clearPendingInvite());
      addToast({ type: 'success', title: 'Join request sent!' });
      router.replace('/(protected)/feed');
    } catch (err) {
      showError({ action: 'send your join request', error: err, context: { channelId: preview.channelId } });
    } finally {
      setJoinLoading(false);
    }
  }, [channel, isAuthenticated, currentUser, dispatch, message, addToast, showError, router, preview]);

  const handleBack = useCallback(() => {
    if (step === 'confirm-channel') {
      setStep('enter-code');
      setPreview(null);
      setHostUser(null);
      return;
    }
    if (fromOnboarding) return; // no back when arriving from sign-up flow
    router.back();
  }, [step, router, fromOnboarding]);

  const isSubscribed = viewerUserId ? channel?.subscribers.includes(viewerUserId) || false : false;
  const isOwnCircle = preview?.ownerId === viewerUserId;
  // Ignore a stale 'accepted' request — if the user was previously accepted but is no
  // longer subscribed (e.g. removed from the circle), allow them to request to join again.
  const existingRequest =
    mostRecentRequest?.status === 'accepted' && !isSubscribed
      ? undefined
      : mostRecentRequest;

  const colors = channel
    ? getColorPair(channel)
    : { backgroundColor: '#6366F1', textColor: '#FFF' };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={KEYBOARD_BEHAVIOR}
      keyboardVerticalOffset={KEYBOARD_VERTICAL_OFFSET}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background }}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header — hide back button when arriving from sign-up onboarding */}
        {!fromOnboarding && (
          <Pressable onPress={handleBack} style={styles.backRow}>
            <Feather name="arrow-left" size={20} color={theme.primary} />
            <Text style={[styles.backText, { color: theme.primary }]}>
              Back
            </Text>
          </Pressable>
        )}

        {step === 'enter-code' && (
          <View style={styles.enterCodeContainer}>
            <View style={styles.logoRow}>
              <AngeliaLogo size={48} />
            </View>

            <Text style={[styles.heading, { color: theme.foreground }]}>
              Accept an Invite
            </Text>
            <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
              Enter your 8-character invite code or scan a QR code to join a Circle — or scan someone's connection QR to connect directly with them.
            </Text>

            {/* QR scan button */}
            <Pressable
              style={[styles.scanQrButton, { borderColor: theme.border, backgroundColor: theme.secondary }]}
              onPress={() => router.push('/scan-qr')}
            >
              <Feather name="maximize" size={22} color={theme.secondaryForeground} />
              <View>
                <Text style={[styles.scanQrText, { color: theme.secondaryForeground }]}>
                  Scan QR Code
                </Text>
                <Text style={[styles.scanQrSubtext, { color: theme.mutedForeground }]}>
                  Works for Circles and connections
                </Text>
              </View>
            </Pressable>

            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
              <Text style={[styles.dividerLabel, { color: theme.mutedForeground }]}>or enter a Circle invite code</Text>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
            </View>

            <View style={styles.codeSection}>
              <CodeInput
                ref={codeInputRef}
                length={8}
                value={code}
                onChange={(val) => {
                  setCode(val);
                  setLookupError('');
                }}
                onComplete={(completed) => handleLookup(completed)}
                autoFocus
              />
              {lookupError ? (
                <Text style={styles.errorText}>{lookupError}</Text>
              ) : null}
              {lookupError ? (
                <ErrorDetailsLink reportId={lookupReportId} />
              ) : null}
            </View>

            <Button
              onPress={() => handleLookup()}
              loading={lookupLoading}
              disabled={lookupLoading || code.length < 8}
              size="lg"
              style={styles.findButton}
            >
              Find Circle
            </Button>

            {code.length > 0 && (
              <Button
                variant="tertiary"
                size="sm"
                onPress={() => {
                  setCode('');
                  setLookupError('');
                  codeInputRef.current?.focus();
                }}
              >
                Clear
              </Button>
            )}

            {fromOnboarding && (
              <Button
                variant="tertiary"
                onPress={() => router.replace('/verify-email')}
                style={{ marginTop: 8 }}
              >
                Nevermind, I'll do this later
              </Button>
            )}
          </View>
        )}

        {step === 'confirm-channel' && channel && (
          <View style={styles.confirmContainer}>
            <Text style={[styles.heading, { color: theme.foreground }]}>
              Does this look right?
            </Text>

            <Card style={styles.channelCard}>
              <View style={styles.channelInfo}>
                <Badge
                  style={{
                    // Badge defaults to alignSelf: 'flex-start' (right in a row); this card's
                    // column is centred, so centre the name with the rest.
                    alignSelf: 'center',
                    backgroundColor: colors.backgroundColor,
                    borderColor: colors.backgroundColor,
                  }}
                  textStyle={{
                    color: colors.textColor,
                    fontSize: 16,
                    fontWeight: '600',
                    textAlign: 'center',
                  }}
                >
                  {channel.name}
                </Badge>
                {channel.description ? (
                  <Text style={[styles.description, { color: theme.mutedForeground }]}>
                    {channel.description}
                  </Text>
                ) : null}
                {hostUser ? (
                  <View style={styles.hostRow}>
                    <Avatar user={hostUser} size="sm" showStatus={false} />
                    <Text style={[styles.hostText, { color: theme.mutedForeground }]}>
                      Hosted by {hostUser.firstName} {hostUser.lastName}
                    </Text>
                  </View>
                ) : null}
                <Text style={[styles.meta, { color: theme.mutedForeground }]}>
                  {preview?.subscriberCount ?? 0} member
                  {(preview?.subscriberCount ?? 0) !== 1 ? 's' : ''}
                </Text>
              </View>
            </Card>

            {isAuthenticated && isSubscribed ? (
              <View style={styles.statusSection}>
                <Feather name="check-circle" size={20} color={theme.success} />
                <Text style={[styles.statusText, { color: theme.success }]}>
                  You're already a member of this circle!
                </Text>
              </View>
            ) : isAuthenticated && isOwnCircle ? (
              <View style={styles.statusSection}>
                <Feather name="user-check" size={20} color={theme.primary} />
                <Text style={[styles.statusText, { color: theme.primary }]}> 
                  You're the Host of this Circle, so you can't send a join request to yourself.
                </Text>
              </View>
            ) : isAuthenticated && existingRequest ? (
              <View style={styles.statusSection}>
                <Feather
                  name={existingRequest.status === 'accepted' ? 'check-circle' : 'clock'}
                  size={20}
                  color={existingRequest.status === 'accepted' ? theme.success : theme.warning}
                />
                <Text
                  style={[
                    styles.statusText,
                    {
                      color:
                        existingRequest.status === 'accepted'
                          ? theme.success
                          : existingRequest.status === 'declined'
                            ? theme.destructive
                            : theme.warning,
                    },
                  ]}
                >
                  {existingRequest.status === 'pending'
                    ? 'Your join request is pending approval.'
                    : existingRequest.status === 'accepted'
                      ? 'Your request was accepted!'
                      : 'Your join request was declined.'}
                </Text>
              </View>
            ) : (
              <View style={styles.joinSection}>
                {isAuthenticated && (
                  <View style={styles.messageField}>
                    <Text style={[styles.label, { color: theme.foreground }]}>
                      Introduce yourself (optional)
                    </Text>
                    <Textarea
                      value={message}
                      onChangeText={setMessage}
                      placeholder="Hi! I'd love to join…"
                      maxLength={300}
                      rows={3}
                    />
                  </View>
                )}

                <Button
                  onPress={handleJoinRequest}
                  loading={joinLoading}
                  size="lg"
                  style={styles.joinButton}
                >
                  {isAuthenticated ? 'Request to Join' : 'Sign in to Join'}
                </Button>

                {!isAuthenticated && (
                  <Text style={[styles.hint, { color: theme.mutedForeground }]}>
                    You'll create an account or sign in, then be added to this circle.
                  </Text>
                )}
              </View>
            )}

            <Button
              variant="tertiary"
              onPress={() => {
                setStep('enter-code');
                setPreview(null);
                setHostUser(null);
              }}
              style={{ marginTop: 8 }}
            >
              Try a different code
            </Button>

            {fromOnboarding && (
              <Button
                variant="tertiary"
                onPress={() => router.replace('/verify-email')}
                style={{ marginTop: 4 }}
              >
                Nevermind, I'll do this later
              </Button>
            )}
          </View>
        )}
      </ScrollView>
      <CircleInviteErrorModal
        isOpen={showErrorModal}
        onClose={() => setShowErrorModal(false)}
        onGoToFeed={() => {
          if (isAuthenticated) {
            router.replace('/(protected)/feed');
          } else {
            router.replace('/auth');
          }
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 24,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 20,
  },
  backText: {
    fontSize: 15,
    fontWeight: '600',
  },
  logoRow: {
    alignItems: 'center',
    marginBottom: 12,
  },
  enterCodeContainer: {
    alignItems: 'center',
    gap: 12,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 12,
  },
  scanQrButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
  },
  scanQrText: {
    fontSize: 15,
    fontWeight: '600',
  },
  scanQrSubtext: {
    fontSize: 12,
    marginTop: 1,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 8,
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerLabel: {
    fontSize: 12,
  },
  codeSection: {
    width: '100%',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    textAlign: 'center',
  },
  findButton: {
    width: '100%',
  },
  confirmContainer: {
    gap: 16,
    alignItems: 'center',
  },
  channelCard: {
    width: '100%',
    padding: 20,
  },
  channelInfo: {
    alignItems: 'center',
    gap: 8,
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  meta: {
    fontSize: 13,
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hostText: {
    fontSize: 13,
  },
  statusSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  joinSection: {
    width: '100%',
    gap: 12,
  },
  messageField: {
    gap: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
  },
  joinButton: {
    width: '100%',
  },
  hint: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
