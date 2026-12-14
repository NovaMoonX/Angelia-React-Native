import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { PRIVACY_POLICY_URL } from '@/models/constants';

/**
 * Opens the privacy policy in the in-app browser. If that fails the link is copied instead, so
 * people can still reach it. Returns what happened so the caller can say so in a toast.
 */
export async function openPrivacyPolicy(): Promise<'opened' | 'copied' | 'failed'> {
  try {
    await WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL);
    return 'opened';
  } catch {
    try {
      await Clipboard.setStringAsync(PRIVACY_POLICY_URL);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
}
