import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Animated,
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { useToast } from '@/hooks/useToast';
import { useTheme } from '@/hooks/useTheme';
import { uploadPost, editPostContent } from '@/store/actions/postActions';
import { saveStatus } from '@/store/actions/userActions';
import { completeTask } from '@/store/actions/taskActions';
import { dismissDailyPromptNotifications } from '@/services/notifications';
import { POST_CREATE_DRAFT_KEY } from '@/models/constants';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import { useActionModal } from '@/hooks/useActionModal';
import { describeUploadFailure, type UploadFailure } from '@/lib/media/uploadErrors';
import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { VersionLine } from '@/components/VersionLine';
import { ErrorDetailsLink } from '@/components/errors/ErrorDetailsLink';
import { reportError } from '@/lib/errors/reportError';
import type { PostTier, UserStatus } from '@/models/types';

// How long to wait before revealing the upload UI (prevents flash on quick uploads)
const REVEAL_DELAY_MS = 600;
// Maximum time to show the uploading screen before sending to background
const MAX_UPLOAD_DISPLAY_MS = 30000;
// How long to show the background message before navigating to feed
const BACKGROUND_MESSAGE_DURATION_MS = 1500;
// Minimum time to show the success screen so users always see the confirmation
const MIN_SUCCESS_DISPLAY_MS = 1500;

type UploadPhase =
  | 'pending'   // < REVEAL_DELAY_MS – nothing visible
  | 'uploading' // animated loading state
  | 'success'   // quick success flash
  | 'error'     // something went wrong
  | 'background'; // taking too long, sent to background

export default function PostUploadingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const { addToast } = useToast();
  const { theme } = useTheme();

  // Capture the make_first_post task ID at mount time. Using a ref ensures
  // the value is stable inside the one-shot upload effect.
  const tasks = useAppSelector((state) => state.tasks.items);
  const currentUserId = useAppSelector((state) => state.users.currentUser?.id ?? null);
  const makeFirstPostTaskIdRef = useRef(
    tasks.find((t) => t.type === 'make_first_post')?.id ?? null,
  );

  const params = useLocalSearchParams<{
    mode?: string;
    postId?: string;
    channelId: string;
    text: string;
    mediaJson: string;
    tier: string;
    pendingStatusJson?: string;
    /** '1' when the post was started from the system share sheet. */
    fromShare?: string;
  }>();
  const isEditMode = params.mode === 'edit';
  const isFromShare = params.fromShare === '1';

  const [phase, setPhase] = useState<UploadPhase>('pending');
  const [failure, setFailure] = useState<UploadFailure | null>(null);
  const [failureReportId, setFailureReportId] = useState<string | null>(null);
  const { confirm } = useActionModal();
  const phaseRef = useRef<UploadPhase>('pending');
  const uploadStartedRef = useRef(false);
  // Clears the timers of the attempt in flight (the first run or the latest "Try again").
  const cleanupRef = useRef<(() => void) | undefined>(undefined);

  // Animations
  const opacity = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.85)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const successScale = useRef(new Animated.Value(0)).current;
  const successOpacity = useRef(new Animated.Value(0)).current;

  // Computed animated style to avoid inline animation warnings
  const pulseScaleStyle = useMemo(() => ({ transform: [{ scale: pulseScale }] }), []);

  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, []);

  const setPhaseAndRef = (p: UploadPhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  // Reveal animation (fade + scale in)
  const runReveal = () => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 7, useNativeDriver: true }),
    ]).start();
  };

  // Continuous spin animation for the ring
  useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spinLoop.start();
    return () => spinLoop.stop();
  }, [spin]);

  // Pulse animation for the inner icon
  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.15, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    pulseLoop.start();
    return () => pulseLoop.stop();
  }, [pulseScale]);

  const navigateToFeed = () => {
    // A post started from the share sheet was opened on top of whatever was there (the post being
    // written, or the feed): go back to it rather than replacing it with the feed.
    if (isFromShare && router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(protected)/feed');
  };

  const sendQueuedUploadStartedNotification = async () => {
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Angelia',
          body: 'Upload started in the background. We\'ll notify you when it goes live.',
        },
        trigger: null,
      });
    } catch {
      // Best-effort
    }
  };

  const runSuccessAnimation = (afterMs: number, onDone: () => void) => {
    setPhaseAndRef('success');
    Animated.parallel([
      Animated.spring(successScale, { toValue: 1, friction: 5, useNativeDriver: true }),
      Animated.timing(successOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    setTimeout(onDone, afterMs);
  };

  // Runs the upload (or edit). Returns a cleanup that clears its timers. Called once on mount and
  // again by "Try again", which puts the screen back to its start first.
  const startUpload = () => {
    if (uploadStartedRef.current) return undefined;
    uploadStartedRef.current = true;

    const uploadStartTime = Date.now();

    const media: MediaFile[] = params.mediaJson ? (() => {
      try { return JSON.parse(params.mediaJson) as MediaFile[]; } catch { return []; }
    })() : [];
    const isQueuedUpload = !isEditMode && media.length > 0;

    const pendingStatus: UserStatus | null = params.pendingStatusJson ? (() => {
      try { return JSON.parse(params.pendingStatusJson) as UserStatus; } catch { return null; }
    })() : null;

    const tier = (params.tier || 'everyday') as PostTier;
    // After REVEAL_DELAY_MS, reveal the UI if still uploading
    const revealTimer = setTimeout(() => {
      if (phaseRef.current === 'pending') {
        setPhaseAndRef('uploading');
        runReveal();
      }
    }, REVEAL_DELAY_MS);

    // After MAX_UPLOAD_DISPLAY_MS, bail to feed and continue in background
    const bgTimer = setTimeout(() => {
      if (phaseRef.current === 'uploading' || phaseRef.current === 'pending') {
        setPhaseAndRef('background');
        runReveal();
        setTimeout(() => navigateToFeed(), BACKGROUND_MESSAGE_DURATION_MS);
      }
    }, MAX_UPLOAD_DISPLAY_MS);

    const request = isEditMode
      ? dispatch(editPostContent({
          postId: params.postId ?? '',
          channelId: params.channelId,
          text: params.text || '',
          media,
          tier,
        }))
      : dispatch(uploadPost({
          channelId: params.channelId,
          text: params.text || '',
          media,
          tier,
          origin: isFromShare ? 'share' : 'composer',
        }));

    request
      .unwrap()
      .then(async () => {
        clearTimeout(revealTimer);
        clearTimeout(bgTimer);

        // Dismiss any lingering daily prompt notifications from the tray now
        // that the user has posted.
        dismissDailyPromptNotifications();

        // Save pending status on new-post flow only.
        if (!isEditMode && pendingStatus) {
          try { await dispatch(saveStatus(pendingStatus)).unwrap(); } catch { /* ignore */ }
        }

        // Clear the local post draft only after a successful new-post publish. A post from the share
        // sheet never used the saved draft, so it must not clear it.
        if (!isEditMode && !isFromShare && currentUserId) {
          await AsyncStorage.removeItem(POST_CREATE_DRAFT_KEY(currentUserId)).catch(() => {});
        }

        // Auto-complete the make_first_post task on the first successful post.
        // The congratulatory toast is delayed so it appears after the upload
        // confirmation UI/toast has had time to show and fade (~5 s).
        if (!isEditMode && makeFirstPostTaskIdRef.current) {
          dispatch(completeTask(makeFirstPostTaskIdRef.current));
          makeFirstPostTaskIdRef.current = null; // prevent double-fire
          setTimeout(() => {
            addToast({ type: 'success', title: "You made your first post! 🎉 Your people can see it." });
          }, 5000);
        }

        if (phaseRef.current === 'background') {
          // Already navigated to feed — send notification or toast
          if (appStateRef.current !== 'active') {
            if (isQueuedUpload) {
              sendQueuedUploadStartedNotification();
            }
          } else {
            if (isQueuedUpload) {
              addToast({ type: 'info', title: 'Upload started. We\'ll keep posting in the background.' });
            } else {
              addToast({ type: 'success', title: isEditMode ? 'Post updated! ✨' : "Your post is live! 🎉" });
            }
          }
          return;
        }

        // Calculate remaining time needed to meet minimum display
        const elapsed = Date.now() - uploadStartTime;
        const remaining = Math.max(0, MIN_SUCCESS_DISPLAY_MS - elapsed);

        if (phaseRef.current === 'pending') {
          // Upload completed before the reveal threshold — still show the
          // success screen so users always get confirmation of their post.
          clearTimeout(revealTimer);
          runReveal();
          runSuccessAnimation(Math.max(remaining, MIN_SUCCESS_DISPLAY_MS * 0.75), () => navigateToFeed());
          return;
        }

        // Show success, then navigate
        runSuccessAnimation(Math.max(remaining, MIN_SUCCESS_DISPLAY_MS * 0.75), () => navigateToFeed());
      })
      .catch((err: unknown) => {
        clearTimeout(revealTimer);
        clearTimeout(bgTimer);

        // A shared post keeps its files in the app's share container while the error screen is up:
        // "Try again" uploads them again. They go when the post is discarded (or posted: the upload queue).
        // Plain words, never the raw error text ("[storage/unauthorized] ...").
        const described = describeUploadFailure(err, { isEdit: isEditMode, hasMedia: media.length > 0 });
        // The raw error goes only into the debug report behind "Details" (debug users).
        const { reportId } = reportError({
          action: isEditMode ? 'save your changes' : 'upload your post',
          error: err,
          context: { postId: params.postId ?? null, mediaCount: media.length },
          shown: described.message,
        });

        if (phaseRef.current === 'background') {
          // Already sent to background — can't show error UI, so there is no "Try again" either:
          // the post is gone, and so are the share container copies it held.
          deleteSharedPostFilesRef.current();
          // toast if in-app
          if (appStateRef.current === 'active') {
            addToast({ type: 'error', title: described.message, reportId });
          }
          return;
        }

        setFailure(described);
        setFailureReportId(reportId);
        setPhaseAndRef('error');
        // If error happened before UI was revealed, we still need to show it
        runReveal();
      });

    return () => {
      clearTimeout(revealTimer);
      clearTimeout(bgTimer);
    };
  };

  useEffect(() => {
    cleanupRef.current = startUpload();
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // The share container copies a post from the share sheet still holds (anything else is ignored).
  // Deleted only once the post is given up on; "Try again" needs them.
  const deleteSharedPostFiles = () => {
    if (!isFromShare) return;
    const media: MediaFile[] = (() => {
      try { return JSON.parse(params.mediaJson || '[]') as MediaFile[]; } catch { return []; }
    })();
    void deleteSharedFiles(media.map((file) => { return file.uri; }));
  };

  const deleteSharedPostFilesRef = useRef(deleteSharedPostFiles);
  deleteSharedPostFilesRef.current = deleteSharedPostFiles;

  // Leaving the error screen any way other than Discard or the back button (Android back, a swipe
  // away, the screen being closed): "Try again" is gone with it, so the files go too. After a
  // success the upload queue owns them, so only the error screen cleans up here.
  useEffect(() => {
    return () => {
      if (phaseRef.current === 'error') {
        deleteSharedPostFilesRef.current();
      }
    };
  }, []);

  // Try again: run the same upload from the top, right here.
  const handleTryAgain = () => {
    // End the previous attempt's timers first, so it can't send the person to the feed mid-retry.
    cleanupRef.current?.();
    uploadStartedRef.current = false;
    setFailure(null);
    setFailureReportId(null);
    opacity.setValue(0);
    scale.setValue(0.85);
    setPhaseAndRef('pending');
    cleanupRef.current = startUpload();
  };

  // Discard: drop the draft (after asking) and go to the feed. A post from the share sheet never
  // touched the saved draft, so its discard leaves the draft alone and only drops the shared files.
  const handleDiscard = async () => {
    const ok = await confirm({
      title: isEditMode ? 'Discard your edits?' : 'Discard this post?',
      message: isEditMode
        ? 'Your changes won\'t be saved.'
        : isFromShare ? 'The photos and videos you shared won\'t be saved.' : 'Your draft will be removed.',
      destructive: true,
    });
    if (!ok) return;
    if (!isEditMode && !isFromShare && currentUserId) {
      await AsyncStorage.removeItem(POST_CREATE_DRAFT_KEY(currentUserId)).catch(() => {});
    }
    deleteSharedPostFiles();
    navigateToFeed();
  };

  const spinInterpolate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  if (phase === 'pending') {
    return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  }

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: theme.background,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 24,
          opacity,
          transform: [{ scale }],
        },
      ]}
    >
      {phase === 'uploading' && (
        <View style={styles.center}>
          {/* Spinning ring */}
          <View style={styles.ringWrapper}>
            <Animated.View
              style={[
                styles.ring,
                { borderTopColor: theme.primary, transform: [{ rotate: spinInterpolate }] },
              ]}
            />
            {/* Pulsing emoji inside */}
            <Animated.Text
              style={[styles.centerEmoji, pulseScaleStyle]}
            >
              🚀
            </Animated.Text>
          </View>
          <Text style={[styles.title, { color: theme.foreground }]}>
            {isEditMode ? 'Saving your edits...' : 'Sharing with your crew...'}
          </Text>
          <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
            {isEditMode ? 'Hang tight while we update your post ✨' : 'Hang tight while your post goes up ✨'}
          </Text>
        </View>
      )}

      {phase === 'background' && (
        <View style={styles.center}>
          <Text style={styles.bgEmoji}>⏳</Text>
          <Text style={[styles.title, { color: theme.foreground }]}>
            Taking a bit longer...
          </Text>
          <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
            {isEditMode ? "We'll let you know when your post update finishes." : "We'll let you know when your post is live."}
          </Text>
        </View>
      )}

      {phase === 'success' && (
        <Animated.View
          style={[
            styles.center,
            { opacity: successOpacity, transform: [{ scale: successScale }] },
          ]}
        >
          <Text style={styles.successEmoji}>🎉</Text>
          <Text style={[styles.title, { color: theme.foreground }]}>
            {isEditMode ? 'Post updated!' : 'Upload started!'}
          </Text>
          <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
            {isEditMode ? 'Your latest changes are saved 🙌' : 'You can head back to Feed while we finish uploading 🙌'}
          </Text>
        </Animated.View>
      )}

      {phase === 'error' && (
        <View style={styles.center}>
          <Text style={styles.errorEmoji}>😬</Text>
          <Text style={[styles.title, { color: theme.foreground }]}>
            {isEditMode ? "Hmm, that didn't save" : "Hmm, that didn't post"}
          </Text>
          <Text style={[styles.errorMsg, { color: theme.mutedForeground }]}>
            {failure?.message ?? (isEditMode ? "Couldn't save your changes." : "Couldn't upload your post.")}
          </Text>
          <ErrorDetailsLink reportId={failureReportId} />
          {failure?.canRetry === false ? (
            // A refusal can't be fixed by trying again; the person can go back and change the post
            // (a shared post is gone by then, so it only says "Back").
            <Pressable
              style={[styles.button, { backgroundColor: theme.muted }]}
              onPress={() => {
                // The shared composer was replaced by this screen, so there is no post to go back to.
                deleteSharedPostFiles();
                router.back();
              }}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: theme.foreground }]}>
                {isFromShare ? 'Back' : 'Back to my post'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              style={[styles.button, { backgroundColor: theme.primary }]}
              onPress={handleTryAgain}
              accessibilityRole="button"
            >
              <Text style={[styles.buttonText, { color: theme.primaryForeground }]}>Try again</Text>
            </Pressable>
          )}
          <Pressable
            onPress={handleDiscard}
            hitSlop={12}
            style={styles.discardButton}
            accessibilityRole="button"
          >
            <Text style={[styles.dismissText, { color: theme.mutedForeground }]}>
              Discard
            </Text>
          </Pressable>
        </View>
      )}

      {phase === 'error' && <VersionLine />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    alignItems: 'center',
    paddingHorizontal: 40,
    gap: 12,
  },
  ringWrapper: {
    width: 100,
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  ring: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 4,
    borderColor: 'transparent',
  },
  centerEmoji: {
    fontSize: 44,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  bgEmoji: {
    fontSize: 52,
    marginBottom: 4,
  },
  successEmoji: {
    fontSize: 60,
    marginBottom: 4,
  },
  errorEmoji: {
    fontSize: 52,
    marginBottom: 4,
  },
  errorMsg: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  button: {
    marginTop: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  dismissText: {
    fontSize: 14,
    textDecorationLine: 'underline',
  },
  discardButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
});
