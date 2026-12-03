import { Platform } from 'react-native';

/** Vertical offset used with KeyboardAvoidingView to account for header height. */
export const KEYBOARD_VERTICAL_OFFSET = Platform.OS === 'ios' ? 90 : 0;

/** KeyboardAvoidingView behavior per platform. */
export const KEYBOARD_BEHAVIOR: 'padding' | 'height' | 'position' | undefined =
  Platform.OS === 'ios' ? 'padding' : undefined;

/**
 * One composer look for conversations and private-note threads: change it here, not per screen.
 * The send button matches the input's height (and the 44pt tap minimum); the photo button is
 * exactly its 22pt icon wide so the icon sits on the bar's inset like the send circle opposite.
 */
export const COMPOSER = {
  barInset: 16,
  rowGap: 8,
  buttonSize: 44,
  imageButtonWidth: 22,
  inputMinHeight: 44,
  inputRadius: 12,
  inputFontSize: 15,
  inputLineHeight: 20,
  inputPaddingHorizontal: 14,
  inputPaddingVertical: 10,
} as const;

