import type { EmojiSkinTone } from '@/models/types';

/**
 * Skin tone support for emoji (Unicode Fitzpatrick modifiers U+1F3FB–U+1F3FF).
 *
 * The set of emoji that accept a tone ("Emoji_Modifier_Base", Unicode 16) is listed explicitly
 * instead of using the `\p{Emoji_Modifier_Base}` regex property, which not every JS engine
 * (Hermes included) is guaranteed to support.
 */

export interface SkinToneOption {
  /** `null` = the default yellow emoji (no modifier). */
  tone: EmojiSkinTone | null;
  label: string;
  modifier: string;
}

export const SKIN_TONE_OPTIONS: SkinToneOption[] = [
  { tone: null, label: 'Default', modifier: '' },
  { tone: 'light', label: 'Light', modifier: '\u{1F3FB}' },
  { tone: 'medium-light', label: 'Medium-light', modifier: '\u{1F3FC}' },
  { tone: 'medium', label: 'Medium', modifier: '\u{1F3FD}' },
  { tone: 'medium-dark', label: 'Medium-dark', modifier: '\u{1F3FE}' },
  { tone: 'dark', label: 'Dark', modifier: '\u{1F3FF}' },
];

/** The emoji used to preview a tone (e.g. in settings and the picker's tone button). */
export const SKIN_TONE_SAMPLE_EMOJI = '✋';

/**
 * ✋ isn't visually centred in its glyph box (the palm sits left, leaving extra room on the
 * right), so round tone buttons shift it right by this fraction of the font size.
 */
export const SKIN_TONE_SAMPLE_OFFSET_RATIO = 0.08;

const MODIFIER_REGEX = /[\u{1F3FB}-\u{1F3FF}]/gu;
const VARIATION_SELECTOR_16 = 0xfe0f;

// Generated from \p{Emoji_Modifier_Base} (Unicode 16.0).
const MODIFIER_BASE_RANGES: Array<[number, number]> = [
  [0x261d, 0x261d], [0x26f9, 0x26f9], [0x270a, 0x270d], [0x1f385, 0x1f385],
  [0x1f3c2, 0x1f3c4], [0x1f3c7, 0x1f3c7], [0x1f3ca, 0x1f3cc], [0x1f442, 0x1f443],
  [0x1f446, 0x1f450], [0x1f466, 0x1f478], [0x1f47c, 0x1f47c], [0x1f481, 0x1f483],
  [0x1f485, 0x1f487], [0x1f48f, 0x1f48f], [0x1f491, 0x1f491], [0x1f4aa, 0x1f4aa],
  [0x1f574, 0x1f575], [0x1f57a, 0x1f57a], [0x1f590, 0x1f590], [0x1f595, 0x1f596],
  [0x1f645, 0x1f647], [0x1f64b, 0x1f64f], [0x1f6a3, 0x1f6a3], [0x1f6b4, 0x1f6b6],
  [0x1f6c0, 0x1f6c0], [0x1f6cc, 0x1f6cc], [0x1f90c, 0x1f90c], [0x1f90f, 0x1f90f],
  [0x1f918, 0x1f91f], [0x1f926, 0x1f926], [0x1f930, 0x1f939], [0x1f93c, 0x1f93e],
  [0x1f977, 0x1f977], [0x1f9b5, 0x1f9b6], [0x1f9b8, 0x1f9b9], [0x1f9bb, 0x1f9bb],
  [0x1f9cd, 0x1f9cf], [0x1f9d1, 0x1f9dd], [0x1fac3, 0x1fac5], [0x1faf0, 0x1faf8],
];

function isModifierBase(codePoint: number): boolean {
  return MODIFIER_BASE_RANGES.some(([start, end]) => {
    return codePoint >= start && codePoint <= end;
  });
}

function modifierForTone(tone: EmojiSkinTone | null): string {
  return SKIN_TONE_OPTIONS.find((option) => { return option.tone === tone; })?.modifier ?? '';
}

/** Removes any skin tone from an emoji (👍🏾 → 👍). */
export function stripSkinTone(emoji: string): string {
  return emoji.replace(MODIFIER_REGEX, '');
}

/** The skin tone an emoji carries, or `null` for the default yellow (or no tone at all). */
export function getSkinTone(emoji: string): EmojiSkinTone | null {
  const match = emoji.match(MODIFIER_REGEX);
  if (!match) {
    return null;
  }
  return SKIN_TONE_OPTIONS.find((option) => { return option.modifier === match[0]; })?.tone ?? null;
}

/**
 * Whether an emoji can take a skin tone. Only emoji with exactly one tone-able person or hand are
 * toned (👍, 🧑‍💻, 🏃‍♀️, 👫): multi-person sequences (🧑‍🤝‍🧑, families) are left as they are, since
 * giving every person the same tone isn't always a valid, rendered sequence.
 */
export function supportsSkinTone(emoji: string): boolean {
  let bases = 0;
  for (const char of stripSkinTone(emoji)) {
    if (isModifierBase(char.codePointAt(0) ?? 0)) {
      bases += 1;
    }
  }
  return bases === 1;
}

/** Gives an emoji a skin tone (`null` = default yellow). Emoji that can't take a tone are returned as-is. */
export function applySkinTone(emoji: string, tone: EmojiSkinTone | null): string {
  const base = stripSkinTone(emoji);
  if (!tone || !supportsSkinTone(base)) {
    return base;
  }
  const modifier = modifierForTone(tone);
  const chars = Array.from(base);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += 1) {
    const codePoint = chars[i].codePointAt(0) ?? 0;
    out.push(chars[i]);
    if (isModifierBase(codePoint)) {
      out.push(modifier);
      // The tone replaces the emoji-presentation selector that may follow the base (✌️ → ✌🏽).
      if (chars[i + 1]?.codePointAt(0) === VARIATION_SELECTOR_16) {
        i += 1;
      }
    }
  }
  return out.join('');
}

/** A comparison key that ignores skin tone and presentation selectors, for search and matching. */
export function emojiMatchKey(emoji: string): string {
  return stripSkinTone(emoji).replace(/️/g, '');
}
