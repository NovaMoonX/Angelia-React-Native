import AsyncStorage from '@react-native-async-storage/async-storage';
import { GIF_RECENT_SEARCHES_KEY } from '@/models/constants';
import { parseRecentSearches } from '@/lib/gif/recentSearches';

/**
 * A person's recent GIF searches, kept in AsyncStorage on this device only. Nothing here throws:
 * a list that can't be read reads as empty, and a save or clear that fails is ignored.
 */
export async function loadRecentGifSearches(userId: string): Promise<string[]> {
  try {
    return parseRecentSearches(await AsyncStorage.getItem(GIF_RECENT_SEARCHES_KEY(userId)));
  } catch {
    return [];
  }
}

export async function saveRecentGifSearches(userId: string, searches: readonly string[]): Promise<void> {
  try {
    if (searches.length === 0) {
      await AsyncStorage.removeItem(GIF_RECENT_SEARCHES_KEY(userId));
    } else {
      await AsyncStorage.setItem(GIF_RECENT_SEARCHES_KEY(userId), JSON.stringify(searches));
    }
  } catch {
    // The list still works for this session; it just isn't kept.
  }
}

/** Sign-out: the account's recent searches leave the device with it, as its message drafts do. */
export async function clearRecentGifSearches(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(GIF_RECENT_SEARCHES_KEY(userId));
  } catch {
    // Nothing to do: there is no one to tell.
  }
}
