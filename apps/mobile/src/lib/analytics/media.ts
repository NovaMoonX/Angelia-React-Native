/**
 * `media_attached` / `media_refused` for the places people add media (camera, library, recorder, message
 * photos). One call per action; mixed batches send one event per kind. See events.ts for what each answers.
 */
import { track } from './analytics';
import { attachMediaType, countByKind } from './helpers';
import type { EventParams } from './events';

type Surface = EventParams<'media_attached'>['surface'];
type Source = EventParams<'media_attached'>['source'];
type Reason = EventParams<'media_refused'>['reason'];

export function trackMediaAttached(
  surface: Surface,
  source: Source,
  mimeTypes: readonly (string | null | undefined)[],
): void {
  for (const [media_type, count] of countByKind(mimeTypes)) {
    track('media_attached', { surface, source, media_type, count });
  }
}

/** `mimeType` is the refused file's type when known (a skipped file is still a photo, GIF or video). */
export function trackMediaRefused(
  surface: Surface,
  reason: Reason,
  mimeType: string | null | undefined,
  count = 1,
): void {
  track('media_refused', { surface, reason, media_type: attachMediaType(mimeType), count });
}
