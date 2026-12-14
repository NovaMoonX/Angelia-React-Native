import React, { useState, useCallback, useEffect, useMemo, memo, useRef } from 'react';
import {
  FlatList,
  Keyboard,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SKIN_TONE_SAMPLE_OFFSET } from '@/components/skinToneSample';
import { GifPickerPanel } from '@/components/gif/GifPickerPanel';
import type { GifResult } from '@/lib/gif/klipy';
import { useTheme } from '@/hooks/useTheme';
import { EMOJI_CATEGORIES, type EmojiCategory } from '@/constants/emojiData';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { selectEmojiSkinTone } from '@/store/slices/usersSlice';
import { saveEmojiSkinTone } from '@/store/actions/userActions';
import {
  SKIN_TONE_OPTIONS,
  SKIN_TONE_SAMPLE_EMOJI,
  applySkinTone,
  emojiMatchKey,
  getSkinTone,
  supportsSkinTone,
} from '@/lib/emoji/skinTone';
import type { EmojiSkinTone } from '@/models/types';

const NUM_COLUMNS = 8;
const EMOJI_CELL_SIZE = 44;
/** Left and right inset of the sheet's content (search box, tabs, grid ink). */
const SHEET_INSET = 16;
const HEADER_HEIGHT = 36;
/** Around the header's ✕ (about 17 x 28): with its 10 of padding sideways this reaches 48 x 48. */
const CLOSE_BUTTON_HIT_SLOP = { top: 10, bottom: 10, left: 4, right: 10 };
// One emoji, optionally skin-toned (U+1F3FB–1F3FF) or a ZWJ sequence of them.
const SINGLE_EMOJI_REGEX = /^(?:\p{Extended_Pictographic}(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\uFE0E)?)*|\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3)$/u;

function isValidSingleEmoji(value: string): boolean {
  return SINGLE_EMOJI_REGEX.test(value.trim());
}

interface EmojiPickerProps {
  visible: boolean;
  onSelect: (emoji: string) => void;
  onClose: () => void;
  variant?: 'default' | 'compact';
  /** When given, the picker has a GIF tab and calls this with the GIF picked (the caller closes the picker). */
  onSelectGif?: (gif: GifResult) => void;
  /** Which tab opens first (the GIF tab only exists with `onSelectGif`). */
  initialTab?: 'emoji' | 'gif';
}

/* ── Individual emoji cell (pure) ───────────────────────────── */
const EmojiCell = memo(function EmojiCell({
  emoji,
  skinTone,
  cellWidth,
  onPress,
  onLongPress,
}: {
  emoji: string;
  skinTone: EmojiSkinTone | null;
  cellWidth: number;
  onPress: (emoji: string) => void;
  onLongPress: (emoji: string) => void;
}) {
  const toned = applySkinTone(emoji, skinTone);
  return (
    <Pressable
      onPress={() => onPress(toned)}
      onLongPress={supportsSkinTone(emoji) ? () => onLongPress(emoji) : undefined}
      style={[styles.emojiCell, { width: cellWidth }]}
    >
      <Text style={styles.emojiCellText}>{toned}</Text>
    </Pressable>
  );
});

/* ── Section item used in the outer list ────────────────────── */
type SectionItem = {
  type: 'header';
  key: string;
  title: string;
} | {
  type: 'row';
  key: string;
  emojis: string[];
};

function buildSections(
  categories: EmojiCategory[],
  search: string,
): SectionItem[] {
  const items: SectionItem[] = [];
  const lowerSearch = search.toLowerCase();
  // Pasting a skin-toned emoji (👍🏾) finds the emoji (👍) whatever tone the user prefers.
  const searchKey = emojiMatchKey(lowerSearch.trim());

  for (const cat of categories) {
    const titleMatch = search
      ? cat.title.toLowerCase().includes(lowerSearch)
      : false;

    const emojis = search
      ? titleMatch
        ? cat.emojis
        : cat.emojis.filter((e) => { return emojiMatchKey(e).includes(searchKey); })
      : cat.emojis;

    if (emojis.length === 0) continue;

    items.push({ type: 'header', key: `h-${cat.key}`, title: cat.title });

    for (let i = 0; i < emojis.length; i += NUM_COLUMNS) {
      items.push({
        type: 'row',
        key: `r-${cat.key}-${i}`,
        emojis: emojis.slice(i, i + NUM_COLUMNS),
      });
    }
  }
  return items;
}

/* ── Row renderer (pure) ────────────────────────────────────── */
const EmojiRow = memo(function EmojiRow({
  emojis,
  skinTone,
  cellWidth,
  onPress,
  onLongPress,
}: {
  emojis: string[];
  skinTone: EmojiSkinTone | null;
  cellWidth: number;
  onPress: (emoji: string) => void;
  onLongPress: (emoji: string) => void;
}) {
  return (
    <View style={styles.row}>
      {emojis.map((e) => (
        <EmojiCell key={e} emoji={e} skinTone={skinTone} cellWidth={cellWidth} onPress={onPress} onLongPress={onLongPress} />
      ))}
    </View>
  );
});

/* ── Main component ─────────────────────────────────────────── */
export function EmojiPicker({ visible, onSelect, onClose, variant = 'default', onSelectGif, initialTab = 'emoji' }: EmojiPickerProps) {
  const { theme } = useTheme();
  const [tab, setTab] = useState<'emoji' | 'gif'>(onSelectGif ? initialTab : 'emoji');
  // Each time the picker opens it starts on the tab it was asked for. Set while rendering (not in an
  // effect) so the first frame is already on that tab: no flash of the emoji grid before the GIF tab.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setTab(onSelectGif ? initialTab : 'emoji');
    }
  }
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  // Spread the 8 columns across the sheet so the first and last emoji sit SHEET_INSET from the
  // edges, like the search box above (fixed 44pt cells left the spare width all on the right).
  const gridLayout = useMemo(() => {
    const glyphInk = 26;
    // Solve sidePadding + (cellWidth - glyphInk) / 2 = SHEET_INSET with
    // cellWidth = (windowWidth - 2 * sidePadding) / NUM_COLUMNS.
    const sidePadding = Math.max(
      0,
      ((SHEET_INSET + glyphInk / 2 - windowWidth / (2 * NUM_COLUMNS)) * NUM_COLUMNS) / (NUM_COLUMNS - 1),
    );
    return {
      sidePadding,
      cellWidth: (windowWidth - 2 * sidePadding) / NUM_COLUMNS,
      headerInset: Math.max(0, SHEET_INSET - sidePadding),
    };
  }, [windowWidth]);
  const dispatch = useAppDispatch();
  const skinTone = useAppSelector(selectEmojiSkinTone);
  const [search, setSearch] = useState('');
  const [toneMenuOpen, setToneMenuOpen] = useState(false);
  /** Base emoji whose skin tone variants are showing (long-press on a cell). */
  const [variantBase, setVariantBase] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState(
    EMOJI_CATEGORIES[0].key,
  );
  const flatListRef = useRef<FlatList<SectionItem>>(null);
  const pendingScrollCategoryRef = useRef<string | null>(null);

  // Build sections and pre-compute cumulative offsets for O(1) getItemLayout
  const { sections, offsets, categoryOffsets } = useMemo(() => {
    const items = buildSections(EMOJI_CATEGORIES, search);
    const cumulativeOffsets: number[] = [];
    const catOffsets: Record<string, number> = {};
    let offset = 0;
    for (let i = 0; i < items.length; i++) {
      cumulativeOffsets.push(offset);
      if (items[i].type === 'header') {
        const catKey = items[i].key.slice(2);
        catOffsets[catKey] = offset;
      }
      offset += items[i].type === 'header' ? HEADER_HEIGHT : EMOJI_CELL_SIZE;
    }
    return { sections: items, offsets: cumulativeOffsets, categoryOffsets: catOffsets };
  }, [search]);
  const manualEmojiInput = useMemo(() => {
    return search.trim();
  }, [search]);
  const isManualEmojiValid = useMemo(() => {
    if (manualEmojiInput.length === 0) return false;
    return isValidSingleEmoji(manualEmojiInput);
  }, [manualEmojiInput]);
  // Words ("hand", "food") are a category search, not a pasted emoji: don't flag them as invalid.
  const showManualEntry =
    manualEmojiInput.length > 0 && (isManualEmojiValid || !/[a-z0-9\s]/i.test(manualEmojiInput));
  // A pasted emoji that takes a skin tone can be used as pasted or in the user's own tone.
  const manualToneChoice = useMemo(() => {
    if (!isManualEmojiValid || !supportsSkinTone(manualEmojiInput)) {
      return null;
    }
    const pastedTone = getSkinTone(manualEmojiInput);
    const yours = applySkinTone(manualEmojiInput, skinTone);
    return {
      asPasted: manualEmojiInput,
      yours,
      pastedTone,
      differs: yours !== manualEmojiInput,
    };
  }, [isManualEmojiValid, manualEmojiInput, skinTone]);

  const handleChooseDefaultTone = useCallback((tone: EmojiSkinTone | null) => {
    void dispatch(saveEmojiSkinTone(tone));
    setToneMenuOpen(false);
  }, [dispatch]);

  const handleLongPressEmoji = useCallback((emoji: string) => {
    setVariantBase(emoji);
  }, []);
  // The sheet sits above the keyboard while searching, so results aren't hidden under it.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSubscription = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [visible]);

  const sheetHeight = useMemo(() => {
    const isCompact = variant === 'compact';
    const ratio = isCompact ? 0.55 : 0.75;
    const minHeight = isCompact ? 340 : 360;
    const restingHeight = Math.max(minHeight, Math.floor(windowHeight * ratio));
    if (keyboardHeight === 0) {
      return restingHeight;
    }
    // Leave the status bar and a strip of backdrop (to tap and dismiss) above the sheet.
    const roomAboveKeyboard = windowHeight - keyboardHeight - insets.top - 40;
    return Math.min(restingHeight, roomAboveKeyboard);
  }, [insets.top, keyboardHeight, variant, windowHeight]);

  const handleSelect = useCallback(
    (emoji: string) => {
      onSelect(emoji);
    },
    [onSelect],
  );

  const handleCategoryPress = useCallback(
    (catKey: string) => {
      setActiveCategory(catKey);
      if (search) {
        pendingScrollCategoryRef.current = catKey;
        setSearch('');
      } else {
        const offset = categoryOffsets[catKey];
        if (offset !== undefined) {
          flatListRef.current?.scrollToOffset({ offset, animated: false });
        }
      }
    },
    [categoryOffsets, search],
  );

  // Handle deferred scroll after search is cleared
  React.useEffect(() => {
    const key = pendingScrollCategoryRef.current;
    if (key && !search) {
      pendingScrollCategoryRef.current = null;
      const offset = categoryOffsets[key];
      if (offset !== undefined) {
        requestAnimationFrame(() => {
          flatListRef.current?.scrollToOffset({ offset, animated: false });
        });
      }
    }
  }, [categoryOffsets, search]);

  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({
      length: sections[index]?.type === 'header' ? HEADER_HEIGHT : EMOJI_CELL_SIZE,
      offset: offsets[index] ?? 0,
      index,
    }),
    [sections, offsets],
  );

  const renderItem = useCallback(
    ({ item }: { item: SectionItem }) => {
      if (item.type === 'header') {
        return (
          <Text
            style={[styles.sectionHeader, { color: theme.mutedForeground, paddingHorizontal: gridLayout.headerInset }]}
          >
            {item.title}
          </Text>
        );
      }
      return (
        <EmojiRow
          emojis={item.emojis}
          skinTone={skinTone}
          cellWidth={gridLayout.cellWidth}
          onPress={handleSelect}
          onLongPress={handleLongPressEmoji}
        />
      );
    },
    [gridLayout.cellWidth, handleLongPressEmoji, handleSelect, skinTone, theme.mutedForeground],
  );

  const keyExtractor = useCallback((item: SectionItem) => item.key, []);

  const handleClose = useCallback(() => {
    setSearch('');
    setToneMenuOpen(false);
    setVariantBase(null);
    onClose();
  }, [onClose]);

  const handleClearSearch = useCallback(() => {
    setSearch('');
  }, []);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (search) return;
      const scrollOffset = e.nativeEvent.contentOffset.y;
      // Find the last category whose offset is <= current scroll position
      let newCategory = EMOJI_CATEGORIES[0].key;
      for (const cat of EMOJI_CATEGORIES) {
        const offset = categoryOffsets[cat.key];
        if (offset !== undefined && offset <= scrollOffset + 1) {
          newCategory = cat.key;
        }
      }
      setActiveCategory(newCategory);
    },
    [categoryOffsets, search],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.backdrop}>
          {/* Tap-to-dismiss area at top */}
          <Pressable style={styles.dismissArea} onPress={handleClose} />

          {/* Bottom sheet */}
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.card,
                paddingBottom: keyboardHeight > 0 ? 8 : insets.bottom + 8,
                marginBottom: keyboardHeight,
                height: sheetHeight,
              },
            ]}
          >
            {/* Header */}
            <View
              style={[styles.sheetHeader, { borderBottomColor: theme.border }]}
            >
              <Text style={[styles.sheetTitle, { color: theme.foreground }]}>
                {tab === 'gif' ? 'Pick a GIF' : 'Pick an emoji'}
              </Text>
              {tab === 'emoji' ? (
                <Pressable
                  onPress={() => { setToneMenuOpen((open) => { return !open; }); }}
                  hitSlop={8}
                  accessibilityLabel="Change skin tone"
                  style={[styles.toneButton, { borderColor: toneMenuOpen ? theme.primary : theme.border }]}
                >
                  <Text style={styles.toneButtonEmoji}>{applySkinTone(SKIN_TONE_SAMPLE_EMOJI, skinTone)}</Text>
                </Pressable>
              ) : onSelectGif ? (
                // The GIF tab has no skin tone: an empty box of the button's size keeps the header the same height.
                <View style={styles.toneButtonSpacer} />
              ) : null}
              <Pressable
                onPress={handleClose}
                hitSlop={CLOSE_BUTTON_HIT_SLOP}
                style={styles.closeHit}
              >
                <Text
                  style={[
                    styles.closeButton,
                    { color: theme.mutedForeground },
                  ]}
                >
                  ✕
                </Text>
              </Pressable>
            </View>

            {onSelectGif ? (
              <View style={styles.tabSwitch}>
                {(['emoji', 'gif'] as const).map((option) => {
                  const selected = tab === option;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => { setTab(option); }}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      style={[
                        styles.tabSwitchButton,
                        {
                          borderColor: selected ? theme.primary : theme.border,
                          backgroundColor: selected ? `${theme.primary}20` : theme.background,
                        },
                      ]}
                    >
                      <Text style={[styles.tabSwitchText, { color: selected ? theme.primary : theme.foreground }]}>
                        {option === 'emoji' ? 'Emoji' : 'GIF'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {onSelectGif && tab === 'gif' ? <GifPickerPanel onSelect={onSelectGif} /> : null}

            {/* The emoji grid is only rendered while the emoji tab is showing. */}
            {tab === 'emoji' ? (
            <View style={styles.tabContent}>
            {toneMenuOpen ? (
              <View style={[styles.toneRow, { borderBottomColor: theme.border }]}>
                <Text style={[styles.toneRowLabel, { color: theme.mutedForeground }]}>Your skin tone</Text>
                <View style={styles.toneOptions}>
                  {SKIN_TONE_OPTIONS.map((option) => (
                    <Pressable
                      key={option.label}
                      onPress={() => { handleChooseDefaultTone(option.tone); }}
                      accessibilityLabel={`${option.label} skin tone`}
                      style={[
                        styles.toneOption,
                        {
                          // Unselected options keep a faint ring (as in Account) so dark tones read on dark sheets.
                          borderColor: option.tone === skinTone ? theme.primary : theme.border,
                          backgroundColor: option.tone === skinTone ? `${theme.primary}18` : 'transparent',
                        },
                      ]}
                    >
                      <Text style={styles.toneOptionEmoji}>{applySkinTone(SKIN_TONE_SAMPLE_EMOJI, option.tone)}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Search */}
            <View style={styles.searchContainer}>
              <View
                style={[
                  styles.searchInputWrapper,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                  },
                ]}
              >
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search by emoji or category (e.g. 😊, food)"
                  placeholderTextColor={theme.mutedForeground}
                  style={[styles.searchInput, { color: theme.foreground }]}
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {search.length > 0 && (
                  <Pressable
                    onPress={handleClearSearch}
                    hitSlop={8}
                    style={styles.clearSearchButton}
                  >
                    <Text
                      style={[
                        styles.clearSearchText,
                        { color: theme.mutedForeground },
                      ]}
                    >
                      ✕
                    </Text>
                  </Pressable>
                )}
              </View>
              {/* When the pasted emoji's tone differs from the user's, the two choices below replace this row. */}
              {showManualEntry && !manualToneChoice?.differs && (
                <View
                  style={[
                    styles.customEntryButton,
                    {
                      borderColor: isManualEmojiValid ? theme.border : '#DC2626',
                      backgroundColor: theme.background,
                    },
                  ]}
                >
                  <Text style={styles.customEntryEmoji}>{manualEmojiInput}</Text>
                  <Text
                    style={[
                      styles.customEntryText,
                      { color: isManualEmojiValid ? theme.foreground : '#DC2626' },
                    ]}
                  >
                    {isManualEmojiValid ? 'Use this emoji' : 'That is not a valid emoji yet'}
                  </Text>
                  {isManualEmojiValid ? (
                    <Pressable
                      onPress={() => handleSelect(manualEmojiInput)}
                      style={[styles.customEntryAction, { borderColor: theme.border }]}
                    >
                      <Text style={[styles.customEntryActionText, { color: theme.foreground }]}>Use</Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
              {manualToneChoice?.differs ? (
                <View style={styles.toneChoiceRow}>
                  <Pressable
                    onPress={() => handleSelect(manualToneChoice.asPasted)}
                    style={[styles.toneChoiceButton, { borderColor: theme.border, backgroundColor: theme.background }]}
                  >
                    <Text style={styles.toneChoiceEmoji}>{manualToneChoice.asPasted}</Text>
                    <Text style={[styles.toneChoiceText, { color: theme.foreground }]}>As pasted</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleSelect(manualToneChoice.yours)}
                    style={[styles.toneChoiceButton, { borderColor: theme.border, backgroundColor: theme.background }]}
                  >
                    <Text style={styles.toneChoiceEmoji}>{manualToneChoice.yours}</Text>
                    <Text style={[styles.toneChoiceText, { color: theme.foreground }]}>Your tone</Text>
                  </Pressable>
                </View>
              ) : null}
              {manualToneChoice && manualToneChoice.pastedTone !== skinTone ? (
                <Pressable
                  onPress={() => { handleChooseDefaultTone(manualToneChoice.pastedTone); }}
                  hitSlop={6}
                  style={styles.makeDefaultLink}
                >
                  <Text style={[styles.makeDefaultText, { color: theme.primary }]}>
                    Make {applySkinTone(SKIN_TONE_SAMPLE_EMOJI, manualToneChoice.pastedTone)} my default skin tone
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* Category tabs */}
            <View style={styles.categoryBar}>
              {EMOJI_CATEGORIES.map((cat) => (
                <Pressable
                  key={cat.key}
                  onPress={() => handleCategoryPress(cat.key)}
                  style={[
                    styles.categoryTab,
                    activeCategory === cat.key && {
                      borderBottomColor: theme.primary,
                      borderBottomWidth: 2,
                    },
                  ]}
                >
                  <Text style={styles.categoryIcon}>{cat.icon}</Text>
                </Pressable>
              ))}
            </View>

            {variantBase ? (
              <View style={[styles.variantStrip, { borderColor: theme.border, backgroundColor: theme.background }]}>
                <Text style={[styles.variantLabel, { color: theme.mutedForeground }]}>Pick a tone for {variantBase}</Text>
                <View style={styles.toneOptions}>
                  {SKIN_TONE_OPTIONS.map((option) => {
                    const variant = applySkinTone(variantBase, option.tone);
                    return (
                      <Pressable
                        key={option.label}
                        onPress={() => {
                          setVariantBase(null);
                          handleSelect(variant);
                        }}
                        accessibilityLabel={`${option.label} skin tone`}
                        style={styles.toneOption}
                      >
                        <Text style={styles.variantEmoji}>{variant}</Text>
                      </Pressable>
                    );
                  })}
                  <Pressable onPress={() => { setVariantBase(null); }} hitSlop={8} style={styles.variantClose}>
                    <Text style={[styles.closeButton, { color: theme.mutedForeground }]}>✕</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Emoji grid */}
            <FlatList
              ref={flatListRef}
              data={sections}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              getItemLayout={getItemLayout}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              updateCellsBatchingPeriod={50}
              windowSize={5}
              removeClippedSubviews
              onScrollToIndexFailed={(info) => {
                flatListRef.current?.scrollToOffset({
                  offset: info.averageItemLength * info.index,
                  animated: false,
                });
                setTimeout(() => {
                  if (info.index < sections.length) {
                    flatListRef.current?.scrollToIndex({
                      index: info.index,
                      animated: false,
                    });
                  }
                }, 100);
              }}
              style={styles.list}
              contentContainerStyle={[styles.listContent, { paddingHorizontal: gridLayout.sidePadding }]}
              keyboardShouldPersistTaps="handled"
              onScroll={handleScroll}
              scrollEventThrottle={16}
            />
            </View>
            ) : null}
          </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  dismissArea: {
    flex: 1,
    minHeight: 40,
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  tabSwitch: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: SHEET_INSET,
    paddingTop: 10,
  },
  tabSwitchButton: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSwitchText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  tabContent: {
    flex: 1,
  },
  closeButton: {
    fontSize: 20,
    fontWeight: '600',
  },
  // The glyph stays where it was (the negative margin cancels the padding); the touch area grows
  // to 48 (the 44 on iOS is covered too): padding 10 sideways, hitSlop above and below.
  closeHit: {
    paddingHorizontal: 10,
    marginRight: -10,
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 8,
    fontSize: 14,
  },
  clearSearchButton: {
    padding: 4,
    marginLeft: 4,
  },
  clearSearchText: {
    fontSize: 16,
    fontWeight: '600',
  },
  categoryBar: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  customEntryButton: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customEntryEmoji: {
    fontSize: 22,
  },
  customEntryText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  customEntryAction: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  customEntryActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  toneButton: {
    marginLeft: 'auto',
    marginRight: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneButtonSpacer: {
    marginLeft: 'auto',
    marginRight: 14,
    width: 32,
    height: 32,
  },
  toneButtonEmoji: {
    fontSize: 18,
    transform: [{ translateX: 18 * SKIN_TONE_SAMPLE_OFFSET }],
  },
  toneRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toneRowLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  toneOptions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toneOption: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.5,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneOptionEmoji: {
    fontSize: 24,
    transform: [{ translateX: 24 * SKIN_TONE_SAMPLE_OFFSET }],
  },
  toneChoiceRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  toneChoiceButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  toneChoiceEmoji: {
    fontSize: 22,
  },
  toneChoiceText: {
    fontSize: 14,
    fontWeight: '600',
  },
  makeDefaultLink: {
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  makeDefaultText: {
    fontSize: 13,
    fontWeight: '600',
  },
  variantStrip: {
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  variantEmoji: {
    fontSize: 24,
  },
  variantLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  variantClose: {
    marginLeft: 'auto',
    paddingHorizontal: 4,
  },
  categoryTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  categoryIcon: {
    fontSize: 20,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 8,
    height: HEADER_HEIGHT,
    lineHeight: HEADER_HEIGHT,
  },
  row: {
    flexDirection: 'row',
    height: EMOJI_CELL_SIZE,
  },
  emojiCell: {
    width: EMOJI_CELL_SIZE,
    height: EMOJI_CELL_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emojiCellText: {
    fontSize: 26,
  },
});
