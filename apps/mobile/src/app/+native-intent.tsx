/**
 * Runs on every link that opens the app, before the router acts on it.
 *
 * On iOS the share extension opens the app with `angelia://dataUrl=angeliaShareKey` to hand over
 * what was shared. That is not a screen, so it goes to a placeholder route that dismisses itself;
 * the files themselves are picked up by ShareIntentHandler.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.includes('dataUrl=')) {
    return '/share-intent';
  }
  return path;
}
