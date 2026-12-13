/**
 * Small pure helpers that turn app values into catalogue values (events.ts), so call sites stay one line
 * and nothing but a listed value can reach an event. No React Native imports (unit-tested).
 */
import { PUSH_TYPES, type EventParams } from './events';

type AttachMediaType = EventParams<'media_attached'>['media_type'];
type PostMediaType = EventParams<'post_created'>['media_type'];

/** One attachment's kind from its mime type. */
export function attachMediaType(mimeType: string | null | undefined): AttachMediaType {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime === 'image/gif') return 'gif';
  if (mime.startsWith('image/')) return 'photo';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'unknown';
}

/** Counts attachments by kind, e.g. [photo, photo, gif] -> [['photo', 2], ['gif', 1]]; one event is sent per kind. */
export function countByKind(mimeTypes: readonly (string | null | undefined)[]): Array<[AttachMediaType, number]> {
  const counts = new Map<AttachMediaType, number>();
  for (const mime of mimeTypes) {
    const kind = attachMediaType(mime);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts.entries()];
}

/** The kind of a whole post's media: one kind, 'mixed' for several, 'none' for text only. */
export function postMediaType(mimeTypes: readonly (string | null | undefined)[]): PostMediaType {
  if (mimeTypes.length === 0) return 'none';
  const kinds = new Set(mimeTypes.map(attachMediaType));
  if (kinds.size > 1) return 'mixed';
  const only = [...kinds][0];
  // An unrecognised type counts as a photo: uploads treat anything not video or audio as an image.
  return only === 'unknown' ? 'photo' : only;
}

/** Why a Firebase Auth call failed, as a catalogue value. Looks only at the error code, never the message. */
export function authFailureReason(err: unknown): EventParams<'auth_failed'>['reason'] {
  const code = typeof err === 'object' && err !== null ? String((err as { code?: unknown }).code ?? '') : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'invalid_email';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'wrong_credentials';
    case 'auth/email-already-in-use':
      return 'email_in_use';
    case 'auth/weak-password':
      return 'weak_password';
    case 'auth/too-many-requests':
      return 'too_many_attempts';
    case 'auth/network-request-failed':
      return 'network';
    default:
      return 'other';
  }
}

/** Which notification was tapped, as a catalogue value. */
export function pushTypeFor(
  identifier: string,
  data: Record<string, string> | undefined,
  dailyPromptId: string,
  windDownId: string,
): EventParams<'push_opened'>['notification_type'] {
  if (identifier === dailyPromptId) return 'daily_prompt';
  if (identifier === windDownId) return 'wind_down';
  const type = data?.type;
  return (PUSH_TYPES as readonly string[]).includes(type ?? '')
    ? (type as EventParams<'push_opened'>['notification_type'])
    : 'other';
}
