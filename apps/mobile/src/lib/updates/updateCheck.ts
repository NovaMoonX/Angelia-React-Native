/** Look for an over-the-air update at most this often while the app keeps coming to the foreground. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Whether it is time to look for an update again (see hooks/useCheckForUpdatesOnForeground.ts).
 * `lastCheckAt` is when the last check succeeded, or null if none has yet.
 */
export function shouldCheck(lastCheckAt: number | null, now: number): boolean {
  if (lastCheckAt === null) {
    return true;
  }
  // A clock that moved backwards must not block checks until it catches up.
  if (now < lastCheckAt) {
    return true;
  }
  return now - lastCheckAt >= UPDATE_CHECK_INTERVAL_MS;
}
