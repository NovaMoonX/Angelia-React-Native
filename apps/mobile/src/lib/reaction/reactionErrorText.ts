/**
 * The words a reaction failure shows. A thunk rejects with either a sentence written for people (the
 * GIF limit) or a library message such as "[firestore/unknown] UNAVAILABLE"; only the first is shown
 * as is. Anything that looks like a code gets the fallback. (The app-wide error mapping in the friendly
 * errors PR replaces this once it lands.)
 */
export function reactionErrorText(err: unknown, fallback: string): string {
  if (typeof err !== 'string') return fallback;
  const text = err.trim();
  if (!text || /^\[[a-z]+\/[a-z0-9-]+\]/i.test(text) || /^[a-z]+\/[a-z0-9-]+/i.test(text) || /^[A-Z_]+$/.test(text)) {
    return fallback;
  }
  return text;
}

export const REACTION_FAILED_TEXT = "Couldn't update your reaction. Check your connection and try again.";
