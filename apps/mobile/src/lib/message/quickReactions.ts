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
