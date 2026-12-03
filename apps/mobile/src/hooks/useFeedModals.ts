import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { saveLastSeenWhatsNewVersion } from '@/store/actions/userActions';
import { WHATS_NEW } from '@/constants/whatsNew';
import { getUnseenWhatsNew, resolveLastSeenWhatsNewVersion } from '@/lib/whatsNew/whatsNew.utils';
import { compareVersions } from '@/lib/version/version.utils';
import type { MobileAppConfig, OtaTargetDeviceType } from '@/services/firebase/firestore';
import type { WhatsNewEntry } from '@/models/types';
import {
  APP_VERSION,
  BETA_UPDATE_MODAL_SEEN_KEY,
  LEGACY_BETA_UPDATE_VERSION,
  ONBOARDING_FEED_GUIDE_STATE_KEY,
  APP_MESSAGE_DISMISSED_KEY,
  FEEDBACK_FORM_DISMISSED_URL_KEY,
  APP_UPDATE_PROMPT_DISMISSED_VERSION_KEY,
} from '@/models/constants';

/**
 * Feed modal priority (highest → lowest):
 *   1. onboarding   — must complete first-run guide before anything else
 *   2. whatsNew     — what's new since the last version the account saw (only after onboarding)
 *   3. appVersion   — required app update prompt from Firestore
 *   4. appMessage   — broadcast message from Firestore (info/warning/success/urgent)
 *   5. feedbackForm — feedback request (only when user is on latest version)
 */
export type FeedModalId = 'onboarding' | 'whatsNew' | 'appVersion' | 'appMessage' | 'feedbackForm';

export interface FeedModalsState {
  /** Which modal (if any) should currently be visible. */
  activeModal: FeedModalId | null;
  /** Entries for the `whatsNew` modal: every unseen release combined, newest first. */
  whatsNewEntries: WhatsNewEntry[];
  /** The latest mobile config from Firestore, for use in modal components. */
  mobileConfig: MobileAppConfig | null;
  /** Current device app version string (e.g. "1.2.3"). */
  deviceVersion: string;
  /** Required version for this platform from Firestore. Null when not yet loaded or unset. */
  targetVersion: string | null;
  closeOnboarding: () => Promise<void>;
  closeWhatsNew: () => Promise<void>;
  closeAppVersion: () => Promise<void>;
  closeAppMessage: () => Promise<void>;
  closeFeedbackForm: () => Promise<void>;
}

const CURRENT_PLATFORM: 'ios' | 'android' = Platform.OS === 'ios' ? 'ios' : 'android';

function matchesTargetDevice(targetDeviceType: OtaTargetDeviceType): boolean {
  if (targetDeviceType === 'all') {
    return true;
  }
  return targetDeviceType === CURRENT_PLATFORM;
}

function isWithinVersionRange(
  currentVersion: string,
  minAppVersion: string | null,
  maxAppVersion: string | null,
): boolean {
  if (minAppVersion && compareVersions(currentVersion, minAppVersion) < 0) {
    return false;
  }
  if (maxAppVersion && compareVersions(currentVersion, maxAppVersion) > 0) {
    return false;
  }
  return true;
}

export function useFeedModals(): FeedModalsState {
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const mobileConfig = useAppSelector((state) => state.appConfig.mobileAppConfig);
  const dispatch = useAppDispatch();

  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  // The old per-device "seen" flag for the 1.0.10 modal; read only to migrate (see resolveLastSeenWhatsNewVersion).
  const [legacyBetaUpdateSeen, setLegacyBetaUpdateSeen] = useState(false);
  // Set on dismiss so a failed save (rolled back) doesn't pop the modal again this session.
  const [whatsNewDismissed, setWhatsNewDismissed] = useState(false);
  const [dismissedAppVersion, setDismissedAppVersion] = useState<string | null>(null);
  const [appMessageDismissedId, setAppMessageDismissedId] = useState<string | null>(null);
  const [feedbackFormDismissedUrl, setFeedbackFormDismissedUrl] = useState<string | null>(null);
  const [localStorageLoaded, setLocalStorageLoaded] = useState(false);

  // Load all AsyncStorage state at once on mount / user change.
  useEffect(() => {
    let cancelled = false;

    if (!currentUser || isDemo) {
      setOnboardingDismissed(false);
      setLegacyBetaUpdateSeen(false);
      setWhatsNewDismissed(false);
      setDismissedAppVersion(null);
      setAppMessageDismissedId(null);
      setFeedbackFormDismissedUrl(null);
      setLocalStorageLoaded(false);
      return () => {};
    }

    AsyncStorage.multiGet([
      ONBOARDING_FEED_GUIDE_STATE_KEY(currentUser.id),
      BETA_UPDATE_MODAL_SEEN_KEY(LEGACY_BETA_UPDATE_VERSION),
      APP_UPDATE_PROMPT_DISMISSED_VERSION_KEY(CURRENT_PLATFORM),
      APP_MESSAGE_DISMISSED_KEY,
      FEEDBACK_FORM_DISMISSED_URL_KEY,
    ])
      .then((results) => {
        if (cancelled) return;
        setOnboardingDismissed(results[0][1] === 'dismissed');
        setLegacyBetaUpdateSeen(results[1][1] === 'seen');
        setDismissedAppVersion(results[2][1] ?? null);
        setAppMessageDismissedId(results[3][1] ?? null);
        setFeedbackFormDismissedUrl(results[4][1] ?? null);
        setLocalStorageLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLocalStorageLoaded(true);
      });

    return () => { cancelled = true; };
  }, [currentUser, isDemo]);

  const deviceVersion = APP_VERSION;

  const lastSeenWhatsNewVersion = currentUser?.lastSeenWhatsNewVersion ?? null;
  const unseenWhatsNew = useMemo(() => {
    return getUnseenWhatsNew({
      releases: WHATS_NEW,
      lastSeenVersion: resolveLastSeenWhatsNewVersion(lastSeenWhatsNewVersion, legacyBetaUpdateSeen),
      appVersion: deviceVersion,
      now: Date.now(),
    });
  }, [lastSeenWhatsNewVersion, legacyBetaUpdateSeen, deviceVersion]);

  // Keep the last entries around so the modal doesn't empty out while it slides closed.
  const shownEntriesRef = useRef<WhatsNewEntry[]>([]);
  if (unseenWhatsNew.entries.length > 0) {
    shownEntriesRef.current = unseenWhatsNew.entries;
  }

  const targetVersion = useMemo(() => {
    if (!mobileConfig) return null;
    return CURRENT_PLATFORM === 'ios' ? mobileConfig.iosVersion : mobileConfig.androidVersion;
  }, [mobileConfig]);

  const activeModal = useMemo((): FeedModalId | null => {
    if (!currentUser || isDemo || !localStorageLoaded) return null;

    // 1. Onboarding — blocks everything else.
    if (!onboardingDismissed) {
      return 'onboarding';
    }

    // 2. What's new — unseen releases since the version this account last saw.
    if (!whatsNewDismissed && unseenWhatsNew.entries.length > 0) {
      return 'whatsNew';
    }

    // 3. App version — required update prompt.
    if (targetVersion && dismissedAppVersion !== targetVersion && compareVersions(deviceVersion, targetVersion) < 0) {
      return 'appVersion';
    }

    // 4. Broadcast message.
    const msg = mobileConfig?.broadcastMessage;
    if (
      msg?.active
      && msg.id
      && msg.id !== appMessageDismissedId
      && msg.title
      && msg.body
      && matchesTargetDevice(msg.targetDeviceType)
      && isWithinVersionRange(deviceVersion, msg.minAppVersion, msg.maxAppVersion)
    ) {
      return 'appMessage';
    }

    // 5. Feedback form.
    const form = mobileConfig?.feedbackForm;
    if (
      form?.active
      && form.url
      && form.url !== feedbackFormDismissedUrl
      && matchesTargetDevice(form.targetDeviceType)
      && isWithinVersionRange(deviceVersion, form.minAppVersion, form.maxAppVersion)
    ) {
      return 'feedbackForm';
    }

    return null;
  }, [
    currentUser,
    isDemo,
    localStorageLoaded,
    onboardingDismissed,
    whatsNewDismissed,
    unseenWhatsNew,
    targetVersion,
    dismissedAppVersion,
    deviceVersion,
    mobileConfig,
    appMessageDismissedId,
    feedbackFormDismissedUrl,
  ]);

  const closeOnboarding = useCallback(async () => {
    setOnboardingDismissed(true);
    if (!currentUser) return;
    try {
      await AsyncStorage.setItem(ONBOARDING_FEED_GUIDE_STATE_KEY(currentUser.id), 'dismissed');
    } catch {
      // Best-effort.
    }
  }, [currentUser]);

  const closeWhatsNew = useCallback(async () => {
    setWhatsNewDismissed(true);
    // Saves the installed version on the account (optimistic; rolls back if the write fails).
    await dispatch(saveLastSeenWhatsNewVersion(unseenWhatsNew.markSeenVersion));
  }, [dispatch, unseenWhatsNew.markSeenVersion]);

  const closeAppVersion = useCallback(async () => {
    if (!targetVersion) return;
    setDismissedAppVersion(targetVersion);
    try {
      await AsyncStorage.setItem(APP_UPDATE_PROMPT_DISMISSED_VERSION_KEY(CURRENT_PLATFORM), targetVersion);
    } catch {
      // Best-effort.
    }
  }, [targetVersion]);

  const closeAppMessage = useCallback(async () => {
    const id = mobileConfig?.broadcastMessage?.id ?? null;
    setAppMessageDismissedId(id);
    if (!id) return;
    try {
      await AsyncStorage.setItem(APP_MESSAGE_DISMISSED_KEY, id);
    } catch {
      // Best-effort.
    }
  }, [mobileConfig]);

  const closeFeedbackForm = useCallback(async () => {
    const url = mobileConfig?.feedbackForm?.url ?? null;
    setFeedbackFormDismissedUrl(url);
    if (!url) return;
    try {
      await AsyncStorage.setItem(FEEDBACK_FORM_DISMISSED_URL_KEY, url);
    } catch {
      // Best-effort.
    }
  }, [mobileConfig]);

  return {
    activeModal,
    whatsNewEntries: shownEntriesRef.current,
    mobileConfig,
    deviceVersion,
    targetVersion,
    closeOnboarding,
    closeWhatsNew,
    closeAppVersion,
    closeAppMessage,
    closeFeedbackForm,
  };
}
