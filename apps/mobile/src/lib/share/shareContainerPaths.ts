// Pure selection logic for the launch sweep (shareContainerSweep.ts), kept free of native modules so it can be tested.

/** Files this old that nothing refers to are leftovers (a crash, a force-quit, an error screen closed in a way nothing saw). */
export const SHARE_FILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** A file or folder found in the share container. `modifiedAtMs` is null when it couldn't be read. */
export interface ShareContainerEntry {
  name: string;
  uri: string;
  isDirectory: boolean;
  modifiedAtMs: number | null;
}

/** The share container's folder (with a trailing slash) a URI lives in, or null for any other URI. */
export function shareContainerDirOf(uri: string): string | null {
  const match = /^(.*\/Containers\/Shared\/AppGroup\/[^/]+\/)/.exec(uri);
  return match ? match[1] : null;
}

/** A file name as it would appear in a URI or on disk, so the two can be compared. */
function nameVariants(name: string): string[] {
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // keep the raw name
  }
  return decoded === name ? [name] : [name, decoded];
}

/**
 * Which files in the share container the launch sweep may delete: plain files (not folders such as
 * `Library`, which holds the app group's preferences, and not hidden files such as the container's
 * own metadata) that are older than `maxAgeMs`, whose age is known, and that no pending share
 * session or queued post still refers to (`referencedUris`).
 */
export function selectStaleShareFiles(
  entries: ShareContainerEntry[],
  options: { nowMs: number; referencedUris: string[]; maxAgeMs?: number },
): ShareContainerEntry[] {
  const maxAgeMs = options.maxAgeMs ?? SHARE_FILE_MAX_AGE_MS;
  const referencedNames = new Set(
    options.referencedUris.flatMap((uri) => {
      const base = uri.split('?')[0].split('/').pop() ?? '';
      return base ? nameVariants(base) : [];
    }),
  );
  return entries.filter((entry) => {
    if (entry.isDirectory || entry.name.startsWith('.')) return false;
    if (entry.modifiedAtMs == null) return false;
    if (options.nowMs - entry.modifiedAtMs <= maxAgeMs) return false;
    return !nameVariants(entry.name).some((name) => { return referencedNames.has(name); });
  });
}

/**
 * What the launch sweep may delete from `entries`. The references are read first and a failed read
 * throws, so the caller deletes nothing: with no list of what is still in use, every file would look
 * unused. (An empty list from a read that worked is fine.)
 */
export async function staleFilesToDelete(
  entries: ShareContainerEntry[],
  options: { nowMs: number; getReferencedUris: () => Promise<string[]>; maxAgeMs?: number },
): Promise<ShareContainerEntry[]> {
  const referencedUris = await options.getReferencedUris();
  return selectStaleShareFiles(entries, { nowMs: options.nowMs, referencedUris, maxAgeMs: options.maxAgeMs });
}
