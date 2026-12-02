import { Platform } from 'react-native';

/**
 * ✋ isn't visually centred in its glyph box on iOS (Apple's palm sits left, leaving room on the
 * right), so round tone buttons shift it right by this fraction of the font size. Android's Noto
 * ✋ is already centred (measured: the iOS nudge put it 2–3dp right of centre there).
 */
export const SKIN_TONE_SAMPLE_OFFSET = Platform.select({ ios: 0.08, default: 0 });
