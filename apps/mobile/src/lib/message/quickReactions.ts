import { emojiMatchKey } from '../emoji/skinTone';

/** Spoken names for the quick reactions (skin tone and presentation selectors ignored). */
const QUICK_REACTION_NAMES: Record<string, string> = {
  '❤': 'heart',
  '😂': 'laughing',
  '👍': 'thumbs up',
  '👎': 'thumbs down',
  '‼': 'exclamation marks',
  '❓': 'question mark',
  '😮': 'surprised',
  '😢': 'sad',
  '🎉': 'celebration',
};

/** The label a screen reader speaks for a quick-reaction button; unnamed emoji are read as themselves. */
export function getQuickReactionLabel(emoji: string): string {
  const name = QUICK_REACTION_NAMES[emojiMatchKey(emoji)];
  return `React with ${name ?? emoji}`;
}

const MESSAGE_SNIPPET_MAX = 40;

/** A short way to name a message to a screen reader: its text (shortened), or what it holds. */
export function getMessageSnippet(message: { text: string; images?: unknown[] | null }): string {
  const text = message.text.replace(/\s+/g, ' ').trim();
  if (text) {
    if (text.length <= MESSAGE_SNIPPET_MAX) {
      return text;
    }
    // Cut at a word so a screen reader never speaks half of one.
    const cut = text.slice(0, MESSAGE_SNIPPET_MAX - 1);
    const lastSpace = cut.lastIndexOf(' ');
    return `${(lastSpace > MESSAGE_SNIPPET_MAX / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
  }
  const imageCount = message.images?.length ?? 0;
  if (imageCount > 0) {
    return imageCount === 1 ? 'a photo' : `${imageCount} photos`;
  }
  return 'this message';
}

/**
 * The label for a message's own add-reaction button. Every message in a burst has one, so the
 * label names its message: "Add a reaction to: That is more like a postcard…", not the same
 * "Add reaction" over and over.
 */
export function getAddReactionLabel(message: { text: string; images?: unknown[] | null }): string {
  return `Add a reaction to: ${getMessageSnippet(message)}`;
}
