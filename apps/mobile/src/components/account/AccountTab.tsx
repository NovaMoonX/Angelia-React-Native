import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Separator } from '@/components/ui/Separator';
import { Textarea } from '@/components/ui/Textarea';
import { NowStatusModal } from '@/components/NowStatusModal';
import { WhatsNewHistoryModal } from '@/components/account/WhatsNewHistoryModal';
import { AppVersionFooter } from '@/components/account/AppVersionFooter';
import { AccountDeletionStatusCard } from '@/components/account/AccountDeletionStatusCard';
import { useAccountDeletionRequest } from '@/hooks/useAccountDeletionRequest';
import { useAuth } from '@/hooks/useAuth';
import { useCanSeeDebugDetails } from '@/hooks/useCanSeeDebugDetails';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { exitDemoMode } from '@/store/actions/demoActions';
import { saveProfile, saveStatus, clearStatus, uploadAndSaveAvatar, saveEmojiSkinTone } from '@/store/actions/userActions';
import { completeTask } from '@/store/actions/taskActions';
import { APP_VERSION, AVATAR_PRESETS, BETA_FEEDBACK_FORM_URL } from '@/models/constants';
import type { AvatarPreset, EmojiSkinTone, UserStatus } from '@/models/types';
import { SKIN_TONE_OPTIONS, SKIN_TONE_SAMPLE_EMOJI, applySkinTone } from '@/lib/emoji/skinTone';
import { SKIN_TONE_SAMPLE_OFFSET } from '@/components/skinToneSample';
import { formatExactExpiry } from '@/lib/timeUtils';
import { ShareReportsSwitch } from '@/components/ShareReportsSwitch';
import { openPrivacyPolicy } from '@/lib/privacyPolicy';

interface AccountTabProps {
  /** Called when a new deletion request appears (none or cancelled, then requested), so the screen can scroll its new status card into view. */
  onDeletionRequested?: () => void;
}

export function AccountTab({ onDeletionRequested }: AccountTabProps) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { signOut, exitDemo } = useAuth();
  const { addToast } = useToast();
  const showError = useShowError();
  const canSeeDebugDetails = useCanSeeDebugDetails();
  const { theme } = useTheme();

  const isDemo = useAppSelector((state) => state.demo.isActive);
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const tasks = useAppSelector((state) => state.tasks.items);
  const mobileAppConfig = useAppSelector((state) => state.appConfig.mobileAppConfig);

  const [editingProfile, setEditingProfile] = useState(false);
  const [editFirstName, setEditFirstName] = useState(currentUser?.firstName || '');
  const [editLastName, setEditLastName] = useState(currentUser?.lastName || '');
  const [editFunFact, setEditFunFact] = useState(currentUser?.funFact || '');
  const [editAvatar, setEditAvatar] = useState<AvatarPreset>(currentUser?.avatar || 'moon');
  const [editAvatarUri, setEditAvatarUri] = useState<string | null>(currentUser?.avatarUrl ?? null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  const feedbackFormUrl = mobileAppConfig?.feedbackForm.url ?? BETA_FEEDBACK_FORM_URL;
  const { request: deletionRequest, loaded: deletionLoaded, pendingSync: deletionPendingSync } = useAccountDeletionRequest(isDemo ? null : currentUser?.id ?? null);
  const hasActiveDeletionRequest = deletionRequest?.status === 'requested' || deletionRequest?.status === 'processing';

  // The request is sent from the Delete screen, so Account is still scrolled where it was left and the new card would be cut off.
  const deletionStatus = deletionRequest?.status ?? null;
  const previousDeletionStatus = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!deletionLoaded) return;
    const previous = previousDeletionStatus.current;
    previousDeletionStatus.current = deletionStatus;
    // `undefined` is the first answer: a request that was already there on arrival needs no scroll.
    if (previous === undefined) return;
    if (deletionStatus === 'requested' && (previous === null || previous === 'cancelled')) onDeletionRequested?.();
  }, [deletionLoaded, deletionStatus, onDeletionRequested]);

  if (!currentUser) return null;

  const handlePickAvatarPhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      addToast({ type: 'warning', title: 'Photo library access is needed to upload an avatar.' });
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]) return;

    try {
      // Resize to a 400×400 square for a compact avatar
      const compressed = await manipulateAsync(
        result.assets[0].uri,
        [{ resize: { width: 400, height: 400 } }],
        { compress: 0.85, format: SaveFormat.JPEG },
      );
      setEditAvatarUri(compressed.uri);
    } catch {
      setEditAvatarUri(result.assets[0].uri);
    }
  };

  const handleSaveProfile = async () => {
    try {
      // If user removed the photo (editAvatarUri is null), clear the stored URL.
      // If unchanged (editAvatarUri === currentUser.avatarUrl), keep the remote URL.
      // If a new local URI was picked, the upload block below replaces it.
      let resolvedAvatarUrl: string | null = editAvatarUri || null;

      // Upload new photo if one was selected during this edit session
      if (editAvatarUri && editAvatarUri !== currentUser.avatarUrl) {
        setUploadingAvatar(true);
        try {
          resolvedAvatarUrl = await dispatch(uploadAndSaveAvatar(editAvatarUri)).unwrap();
        } finally {
          setUploadingAvatar(false);
        }
      }

      const hadFunFact = !!currentUser.funFact?.trim();
      const newFunFact = editFunFact.trim();

      await dispatch(
        saveProfile({
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          funFact: newFunFact,
          avatar: editAvatar,
          avatarUrl: resolvedAvatarUrl || null,
        })
      ).unwrap();
      addToast({ type: 'success', title: 'Profile updated!' });
      setEditingProfile(false);

      // Auto-complete the set_fun_fact task the first time the user sets a fun fact.
      if (!hadFunFact && newFunFact) {
        const setFunFactTaskId = tasks.find((t) => t.type === 'set_fun_fact')?.id ?? null;
        if (setFunFactTaskId) {
          dispatch(completeTask(setFunFactTaskId));
          setTimeout(() => {
            addToast({ type: 'success', title: "Fun fact added! 🎉 People will love knowing this about you." });
          }, 5000);
        }
      }
    } catch (err) {
      showError({ action: 'update your profile', error: err });
    }
  };

  const handleSignOut = async () => {
    try {
      if (isDemo) {
        await exitDemo();
        dispatch(exitDemoMode());
        router.replace('/');
      } else {
        await signOut();
        router.replace('/');
      }
    } catch (err) {
      showError({ action: 'sign you out', error: err });
    }
  };

  const handleSaveStatus = async (status: UserStatus) => {
    const setStatusTaskId = tasks.find((t) => t.type === 'set_status')?.id ?? null;
    try {
      await dispatch(saveStatus(status)).unwrap();
      addToast({ type: 'success', title: 'Status updated!' });
      setStatusModalOpen(false);

      if (setStatusTaskId) {
        dispatch(completeTask(setStatusTaskId));
        setTimeout(() => {
          addToast({ type: 'success', title: "You set your first status! 🎉 Your people can see it." });
        }, 5000);
      }
    } catch (err) {
      showError({ action: 'set your status', error: err });
    }
  };

  const handleClearStatus = async () => {
    try {
      await dispatch(clearStatus()).unwrap();
      addToast({ type: 'success', title: 'Status cleared' });
      setStatusModalOpen(false);
    } catch (err) {
      showError({ action: 'clear your status', error: err });
    }
  };

  const handleOpenBetaFeedbackForm = async () => {
    try {
      await WebBrowser.openBrowserAsync(feedbackFormUrl);
    } catch {
      try {
        await Clipboard.setStringAsync(feedbackFormUrl);
        addToast({ type: 'success', title: 'Could not open link, so we copied it for you.' });
      } catch {
        addToast({ type: 'error', title: 'Could not open or copy the feedback link right now.' });
      }
    }
  };

  const handleOpenPrivacyPolicy = async () => {
    const result = await openPrivacyPolicy();
    if (result === 'copied') {
      addToast({ type: 'success', title: 'Could not open link, so we copied it for you.' });
    } else if (result === 'failed') {
      addToast({ type: 'error', title: 'Could not open or copy the privacy policy link right now.' });
    }
  };

  const handleChooseSkinTone = async (tone: EmojiSkinTone | null) => {
    try {
      await dispatch(saveEmojiSkinTone(tone)).unwrap();
    } catch (err) {
      showError({ action: 'save your skin tone', error: err });
    }
  };

  const handleOpenQuickGuide = () => {
    router.push({ pathname: '/about', params: { from: 'account' } });
  };

  return (
    <>
      {/* First thing on the tab: it is the only way to cancel and it holds the 14-day clock. Not in demo mode: a demo isn't a real account. */}
      {isDemo || !hasActiveDeletionRequest || !deletionRequest ? null : (
        <AccountDeletionStatusCard uid={currentUser.id} request={deletionRequest} pendingSync={deletionPendingSync} style={styles.deletionStatusCard} />
      )}

      <Card style={styles.profileCard}>
        <View style={styles.profileHeader}>
          <View style={styles.avatarWrapper}>
            <Avatar user={currentUser} size="xl" showStatus={false} />
            <Pressable
              onPress={() => router.push('/(protected)/share-connection')}
              style={[styles.qrButton, { backgroundColor: theme.card, borderColor: theme.accent }]}
              hitSlop={4}
              accessibilityLabel="Share connection link"
              accessibilityRole="button"
            >
              <MaterialCommunityIcons name="qrcode" size={14} color={theme.accent} />
            </Pressable>
          </View>
          <Text style={[styles.profileName, { color: theme.foreground }]}>
            {currentUser.firstName} {currentUser.lastName}
          </Text>
          <Text style={[styles.profileEmail, { color: theme.mutedForeground }]}>
            {currentUser.email}
          </Text>
          {currentUser.funFact ? (
            <Text style={[styles.profileFunFact, { color: theme.mutedForeground }]}>
              💡 {currentUser.funFact}
            </Text>
          ) : null}
        </View>

        {/* Set / Edit Status */}
        <Pressable
          onPress={() => setStatusModalOpen(true)}
          style={[styles.statusButton, { borderColor: theme.border }]}
        >
          <Text style={[styles.statusButtonText, { color: theme.foreground }]}>
            {currentUser.status && Date.now() < currentUser.status.expiresAt
              ? `${currentUser.status.emoji} ${currentUser.status.text}`
              : 'Set a status'}
          </Text>
        </Pressable>
        {currentUser.status && Date.now() < currentUser.status.expiresAt ? (
          <Text style={[styles.statusExpiry, { color: theme.mutedForeground }]}>
            {formatExactExpiry(currentUser.status.expiresAt)}
          </Text>
        ) : null}

        {editingProfile ? (
          <View style={styles.editForm}>
            <View style={styles.field}>
              <Label>First Name</Label>
              <Input value={editFirstName} onChangeText={setEditFirstName} />
            </View>
            <View style={styles.field}>
              <Label>Last Name</Label>
              <Input value={editLastName} onChangeText={setEditLastName} />
            </View>
            <View style={styles.field}>
              <Label>Fun Fact</Label>
              <Textarea value={editFunFact} onChangeText={setEditFunFact} maxLength={200} />
            </View>
            <View style={styles.field}>
              <Label>Profile Photo</Label>
              <View style={styles.photoRow}>
                <Avatar preset={editAvatar} uri={editAvatarUri} size="lg" />
                <View style={styles.photoActions}>
                  <Button variant="outline" onPress={handlePickAvatarPhoto}>
                    {editAvatarUri ? 'Change Photo' : 'Upload Photo'}
                  </Button>
                  {editAvatarUri ? (
                    <Button
                      variant="tertiary"
                      onPress={() => setEditAvatarUri(null)}
                    >
                      Remove Photo
                    </Button>
                  ) : null}
                </View>
              </View>
            </View>
            {!editAvatarUri && (
              <View style={styles.field}>
                <Label>Avatar</Label>
                <View style={styles.avatarGrid}>
                  {AVATAR_PRESETS.map((preset) => (
                    <Pressable
                      key={preset}
                      onPress={() => setEditAvatar(preset)}
                      style={[
                        styles.avatarOption,
                        editAvatar === preset && {
                          borderColor: theme.primary,
                        },
                      ]}
                    >
                      <Avatar preset={preset} size="sm" />
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            <View style={styles.editActions}>
              <Button variant="tertiary" onPress={() => setEditingProfile(false)}>
                Cancel
              </Button>
              <Button onPress={handleSaveProfile} disabled={uploadingAvatar}>
                {uploadingAvatar ? (
                  <ActivityIndicator size="small" color={theme.primaryForeground} />
                ) : (
                  'Save'
                )}
              </Button>
            </View>
          </View>
        ) : (
          <Button
            variant="outline"
            onPress={() => setEditingProfile(true)}
            style={{ marginTop: 12 }}
          >
            Edit Profile
          </Button>
        )}
      </Card>

      <Card style={styles.skinToneCard}>
        <Text style={[styles.skinToneTitle, { color: theme.foreground }]}>Emoji skin tone</Text>
        <Text style={[styles.skinToneHint, { color: theme.mutedForeground }]}>
          Used for your reactions and in every emoji picker. Long-press an emoji while reacting to pick a different tone just that once.
        </Text>
        <View style={styles.skinToneOptions}>
          {SKIN_TONE_OPTIONS.map((option) => {
            const selected = (currentUser.emojiSkinTone ?? null) === option.tone;
            return (
              <Pressable
                key={option.label}
                onPress={() => { void handleChooseSkinTone(option.tone); }}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${option.label} skin tone`}
                style={[
                  styles.skinToneOption,
                  {
                    borderColor: selected ? theme.primary : theme.border,
                    backgroundColor: selected ? `${theme.primary}18` : 'transparent',
                  },
                ]}
              >
                <Text style={styles.skinToneEmoji}>{applySkinTone(SKIN_TONE_SAMPLE_EMOJI, option.tone)}</Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <ShareReportsSwitch />

      <Separator style={{ marginVertical: 16 }} />
      <View style={styles.bottomSection}>
        <Button
          variant="outline"
          textStyle={{ flex: 1 }}
          style={styles.bottomButton}
          accessibilityLabel="How Angelia works"
          onPress={handleOpenQuickGuide}
        >
          <View style={styles.helpButtonContent}>
            <MaterialCommunityIcons name="help-circle-outline" size={16} color={theme.primary} />
            <Text style={[styles.helpButtonText, { color: theme.primary }]}>How Angelia works</Text>
          </View>
        </Button>
        {!isDemo && (
          <Button
            variant="outline"
            textStyle={{ flex: 1 }}
            style={styles.bottomButton}
            accessibilityLabel="Share beta feedback"
            onPress={handleOpenBetaFeedbackForm}
          >
            <View style={styles.helpButtonContent}>
              <MaterialCommunityIcons name="message-text-outline" size={16} color={theme.primary} />
              <Text style={[styles.helpButtonText, { color: theme.primary }]}>Share Beta Feedback</Text>
            </View>
          </Button>
        )}
        {/* Neutral outline, so "leave" reads apart from the orange actions above; red is kept for deleting the account. */}
        <Button
          variant="outline"
          textStyle={{ flex: 1, color: theme.foreground }}
          style={{ ...styles.bottomButton, borderColor: theme.border }}
          onPress={handleSignOut}
        >
          Sign Out
        </Button>
      </View>

      {/* Light rows rather than more full buttons: opened rarely. */}
      <Pressable
        onPress={() => { void handleOpenPrivacyPolicy(); }}
        accessibilityRole="link"
        accessibilityLabel="Privacy policy"
        style={({ pressed }) => [styles.footerRow, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text style={[styles.footerRowText, { color: theme.mutedForeground }]}>Privacy policy</Text>
        <Feather name="chevron-right" size={14} color={theme.mutedForeground} />
      </Pressable>
      {/* Debug users only: the errors shown since the app opened, each with its copyable report. */}
      {canSeeDebugDetails ? (
        <Pressable
          onPress={() => {
            router.push('/(protected)/error-reports');
          }}
          accessibilityRole="button"
          accessibilityLabel="Error reports"
          style={({ pressed }) => [styles.footerRow, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.footerRowText, { color: theme.mutedForeground }]}>Error reports</Text>
          <Feather name="chevron-right" size={14} color={theme.mutedForeground} />
        </Pressable>
      ) : null}
      {/* The version sits just below What's new (AppVersionFooter), handy for beta feedback. */}
      <Pressable
        onPress={() => setWhatsNewOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="What's new"
        style={({ pressed }) => [styles.footerRow, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text style={[styles.footerRowText, { color: theme.mutedForeground }]}>What's new</Text>
        <Feather name="chevron-right" size={14} color={theme.mutedForeground} />
      </Pressable>
      {/* Starts where the What's new row ends, so its long-press area never sits on that row's tap area. */}
      <AppVersionFooter style={{ marginTop: 0, paddingTop: 0 }} />

      {/* Not in demo mode: a demo isn't a real account. Once requested, the row gives way to the status card at the top. */}
      {isDemo || hasActiveDeletionRequest ? null : (
        <Pressable
          onPress={() => router.push('/(protected)/delete-account')}
          accessibilityRole="button"
          accessibilityLabel="Delete account"
          style={({ pressed }) => [styles.footerRow, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.footerRowText, { color: theme.destructive }]}>Delete account</Text>
          <Feather name="chevron-right" size={14} color={theme.destructive} />
        </Pressable>
      )}

      <WhatsNewHistoryModal visible={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />

      <NowStatusModal
        visible={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        onSave={handleSaveStatus}
        onClear={handleClearStatus}
        currentStatus={currentUser.status}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // 44pt (iOS) / 48dp (Android) tap height for the stacked Account buttons (they rendered 39pt).
  bottomButton: {
    minHeight: Platform.select({ android: 48, default: 44 }),
  },
  footerRow: {
    minHeight: Platform.select({ android: 48, default: 44 }),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  footerRowText: {
    fontSize: 13,
    lineHeight: 18,
  },
  skinToneCard: {
    marginTop: 16,
    padding: 16,
    gap: 8,
  },
  skinToneTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  skinToneHint: {
    fontSize: 13,
    lineHeight: 18,
  },
  skinToneOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  skinToneOption: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skinToneEmoji: {
    fontSize: 24,
    transform: [{ translateX: 24 * SKIN_TONE_SAMPLE_OFFSET }],
  },
  deletionStatusCard: {
    marginBottom: 16,
  },
  profileCard: {
    padding: 20,
    alignItems: 'center',
  },
  profileHeader: {
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 4,
  },
  avatarWrapper: {
    position: 'relative',
  },
  qrButton: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: {
    fontSize: 20,
    fontWeight: '700',
    marginTop: 12,
  },
  profileEmail: {
    fontSize: 14,
  },
  profileFunFact: {
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 4,
    alignSelf: 'stretch',
    textAlign: 'center',
  },
  statusButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 10,
    alignSelf: 'center',
  },
  statusButtonText: {
    fontSize: 13,
    fontWeight: '500',
  },
  statusExpiry: {
    fontSize: 11,
    marginTop: 4,
    textAlign: 'center',
  },
  editForm: {
    width: '100%',
    marginTop: 16,
    gap: 12,
  },
  field: {
    gap: 6,
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  photoActions: {
    flex: 1,
    gap: 8,
  },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  avatarOption: {
    borderRadius: 20,
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  bottomSection: {
    gap: 8,
  },
  helpButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  helpButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
