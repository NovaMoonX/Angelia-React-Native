import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { GifImage } from '@/components/gif/GifImage';
import { RecentSearchesList } from '@/components/gif/RecentSearchesList';
import { useRecentGifSearches } from '@/hooks/useRecentGifSearches';
import { useKlipyLimitedUntil } from '@/hooks/useResolvedGifs';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/store/hooks';
import { GIFS_LIMITED_TITLE } from '@/lib/gif/klipyLimiter';
import { KlipyLimitedError, fetchGifs, getGifProvider, reportGifShared } from '@/lib/gif/klipyClient';
import { isFixtureGif } from '@/lib/gif/klipyFixtures';
import { normalizeRecentSearch } from '@/lib/gif/recentSearches';
import { isGifPlaceholder, type GifListItem, type GifResult, type KlipyListKind } from '@/lib/gif/klipy';

/** Left and right inset of the panel's content, the same as the emoji picker's search box. */
const PANEL_INSET = 16;
const COLUMNS = 3;
const TILE_GAP = 6;
// Every search request counts against KLIPY's hourly limit (100 on the test key, shared by all
// users), so a search starts only after typing pauses, and only from 2 characters.
const SEARCH_DEBOUNCE_MS = 450;
const SEARCH_MIN_CHARS = 2;
const LIMITED_TITLE = GIFS_LIMITED_TITLE;
// A non-breaking space between the last two words keeps "work." from sitting alone on a line.
const LIMITED_BODY = 'Try again in a few minutes. Emoji reactions still\u00A0work.';

type BrowseMode = 'trending' | 'recent';

interface GifPickerPanelProps {
  onSelect: (gif: GifResult) => void;
}

interface ListState {
  items: GifListItem[];
  page: number;
  hasNext: boolean;
  loading: boolean;
  loadingMore: boolean;
  failed: boolean;
}

const EMPTY_LIST: ListState = { items: [], page: 0, hasNext: false, loading: true, loadingMore: false, failed: false };

/**
 * The GIF tab of the reaction picker: a "Search KLIPY" box, Trending and Recents, and a grid of
 * GIFs in the order KLIPY returns them (never reordered or filtered here). Without a KLIPY key it
 * says GIFs aren't set up; the demo and the emulators use a small built-in list. While KLIPY's
 * request limit is on (see `klipyLimiter.ts`) it sends nothing: with nothing loaded it says GIFs are
 * taking a break, and what is already loaded stays usable. Pages load only on scrolling near the end.
 * While the search box is focused and empty, the person's recent searches (kept on this device)
 * replace the grid; a search is kept when it is submitted, picked from this list, or when a GIF is picked from its results.
 */
export function GifPickerPanel({ onSelect }: GifPickerPanelProps) {
  const { theme } = useTheme();
  const isDemo = useAppSelector((state) => state.demo.isActive);
  const uid = useAppSelector((state) => state.users.currentUser?.id) ?? null;
  const provider = getGifProvider(isDemo);
  const limited = useKlipyLimitedUntil() !== null && provider === 'klipy';

  const [search, setSearch] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [mode, setMode] = useState<BrowseMode>('trending');
  const [list, setList] = useState<ListState>(EMPTY_LIST);
  const [gridWidth, setGridWidth] = useState(0);
  const [gridHeight, setGridHeight] = useState(0);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<TextInput>(null);
  // Demo mode keeps nothing on the device: its recent searches last only while the picker is open.
  const recentSearches = useRecentGifSearches(isDemo ? null : uid);
  // Bumped on every new list so a slow answer to an old search can't replace a newer one.
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef(list);
  listRef.current = list;
  const wasLimitedRef = useRef(false);

  useEffect(() => {
    const handle = setTimeout(() => {
      const trimmed = search.trim();
      setActiveQuery(trimmed.length >= SEARCH_MIN_CHARS ? trimmed : '');
    }, SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(handle); };
  }, [search]);

  // Android's back key hides the keyboard without blurring the box: treat a hidden keyboard as the
  // box losing focus, so the recent searches list never stays up behind it.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      searchInputRef.current?.blur();
      setSearchFocused(false);
    });
    return () => { subscription.remove(); };
  }, []);

  // While KLIPY's limit is on the box can't be used, so it holds no focus.
  useEffect(() => {
    if (limited) {
      searchInputRef.current?.blur();
      setSearchFocused(false);
    }
  }, [limited]);

  const kind: KlipyListKind = activeQuery ? 'search' : mode;

  const load = useCallback(async (page: number) => {
    if (provider === 'unavailable') {
      return;
    }
    if (!uid && provider === 'klipy') {
      setList({ ...EMPTY_LIST, loading: false, failed: true });
      return;
    }
    const requestId = page === 1 ? ++requestRef.current : requestRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setList((prev) => (page === 1
      ? { ...EMPTY_LIST }
      : { ...prev, loadingMore: true, failed: false }));
    try {
      const result = await fetchGifs({ provider, kind, uid: uid ?? '', query: activeQuery, page, signal: controller.signal });
      if (requestId !== requestRef.current) {
        return;
      }
      setList((prev) => ({
        items: page === 1 ? result.results : [...prev.items, ...result.results],
        page: result.page,
        hasNext: result.hasNext && result.results.length > 0,
        loading: false,
        loadingMore: false,
        failed: false,
      }));
    } catch (error) {
      if (requestId !== requestRef.current || controller.signal.aborted) {
        return;
      }
      if (error instanceof KlipyLimitedError) {
        // Not an error to show: the panel says GIFs are taking a break (and keeps what it has).
        setList((prev) => ({ ...prev, loading: false, loadingMore: false }));
        return;
      }
      setList((prev) => ({ ...prev, loading: false, loadingMore: false, failed: true }));
    }
  }, [activeQuery, kind, provider, uid]);

  useEffect(() => {
    void load(1);
    return () => { abortRef.current?.abort(); };
  }, [load]);

  // When the limit ends, try again if nothing is showing.
  useEffect(() => {
    if (wasLimitedRef.current && !limited && (listRef.current.items.length === 0 || listRef.current.failed)) {
      void load(1);
    }
    wasLimitedRef.current = limited;
  }, [limited, load]);

  const handleEndReached = useCallback(() => {
    if (limited || list.loading || list.loadingMore || list.failed || !list.hasNext) {
      return;
    }
    void load(list.page + 1);
  }, [limited, list, load]);

  const recordSearch = recentSearches.record;
  const handlePick = useCallback((gif: GifResult) => {
    void reportGifShared(provider, uid ?? '', gif, activeQuery);
    // A GIF picked from a search's results makes that search worth keeping.
    if (activeQuery) recordSearch(activeQuery);
    onSelect(gif);
  }, [activeQuery, onSelect, provider, recordSearch, uid]);

  // The keyboard's search key: search now (without waiting for typing to pause) and keep the search.
  const handleSubmitSearch = () => {
    const query = normalizeRecentSearch(search);
    if (!query) return;
    setActiveQuery(query);
    recentSearches.record(query);
  };

  const handlePickRecentSearch = (query: string) => {
    setSearch(query);
    setActiveQuery(query);
    // Running a search again moves it to the top.
    recentSearches.record(query);
    // The person wants its results: they get the whole sheet.
    Keyboard.dismiss();
  };

  if (provider === 'unavailable') {
    return (
      <View style={styles.stateWrap}>
        <Feather name="image" size={28} color={theme.mutedForeground} />
        <Text style={[styles.stateTitle, { color: theme.foreground }]}>GIFs aren't set up yet</Text>
        <Text style={[styles.stateBody, { color: theme.mutedForeground }]}>
          Emoji reactions still work. GIF reactions will show up here once they're switched on.
        </Text>
      </View>
    );
  }

  const tileSize = gridWidth > 0 ? Math.floor((gridWidth - TILE_GAP * (COLUMNS - 1)) / COLUMNS) : 0;
  const searching = activeQuery.length > 0;
  const showRecentSearches = searchFocused && !limited && search.length === 0 && recentSearches.searches.length > 0;

  // An item the app can't show (an ad, or one without a usable file) keeps its place as an empty,
  // non-tappable cell: KLIPY's results are never removed or reordered.
  const renderItem = ({ item }: { item: GifListItem }) => isGifPlaceholder(item) ? (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.tile, { width: tileSize, height: tileSize, backgroundColor: theme.muted }]}
    />
  ) : (
    <Pressable
      onPress={() => { handlePick(item); }}
      accessibilityRole="button"
      accessibilityLabel={item.title ? `GIF: ${item.title}` : 'GIF'}
      accessibilityHint="Reacts with this GIF"
      style={[styles.tile, { width: tileSize, height: tileSize, backgroundColor: theme.muted }]}
    >
      <GifImage uri={item.previewUrl} style={StyleSheet.absoluteFill} />
      {isFixtureGif(item.providerId) ? (
        <View style={styles.fixtureLabelWrap} pointerEvents="none">
          <Text style={styles.fixtureLabel} numberOfLines={2}>{item.title}</Text>
        </View>
      ) : null}
    </Pressable>
  );

  const showLimited = limited && list.items.length === 0;
  const emptyText = list.failed
    ? null
    : searching
      ? 'No GIFs found. Try another word.'
      : mode === 'recent'
        ? 'GIFs you react with show up here.'
        : 'No GIFs right now. Try a search.';

  return (
    <View style={styles.panel}>
      {/* With nothing loaded the panel is one message (below): no search field or chips that lead nowhere. */}
      {showLimited ? null : (
        <>
          <View style={styles.searchContainer}>
            <View style={[styles.searchInputWrapper, { backgroundColor: theme.background, borderColor: theme.border }]}>
              <TextInput
                ref={searchInputRef}
                value={search}
                onChangeText={setSearch}
                placeholder="Search KLIPY"
                placeholderTextColor={theme.mutedForeground}
                editable={!limited}
                style={[styles.searchInput, { color: theme.foreground }]}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                onSubmitEditing={handleSubmitSearch}
                onFocus={() => { setSearchFocused(true); }}
                onBlur={() => { setSearchFocused(false); }}
                accessibilityLabel="Search KLIPY"
              />
              {search.length > 0 ? (
                <Pressable
                  onPress={() => { setSearch(''); setActiveQuery(''); }}
                  hitSlop={8}
                  accessibilityLabel="Clear search"
                  style={styles.clearSearchButton}
                >
                  <Text style={[styles.clearSearchText, { color: theme.mutedForeground }]}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {searching ? null : (
            <View style={styles.modeRow}>
              {(['trending', 'recent'] as const).map((option) => {
                const selected = mode === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => { setMode(option); }}
                    disabled={limited}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: limited }}
                    hitSlop={6}
                    style={[
                      styles.modeChip,
                      limited ? styles.modeChipDisabled : null,
                      {
                        borderColor: selected ? theme.primary : theme.border,
                        backgroundColor: selected ? `${theme.primary}20` : theme.background,
                      },
                    ]}
                  >
                    <Text style={[styles.modeChipText, { color: selected ? theme.primary : theme.foreground }]}>
                      {option === 'trending' ? 'Trending' : 'Recents'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      )}

      {limited && !showLimited ? (
        <Text style={[styles.limitedNote, { color: theme.mutedForeground }]}>
          {LIMITED_TITLE}. More GIFs will load in a few minutes.
        </Text>
      ) : null}

      <View
        style={styles.gridArea}
        onLayout={(event) => {
          setGridWidth(event.nativeEvent.layout.width - PANEL_INSET * 2);
          setGridHeight(event.nativeEvent.layout.height);
        }}
      >
        {showRecentSearches ? (
          <RecentSearchesList
            searches={recentSearches.searches}
            availableHeight={gridHeight}
            onPick={handlePickRecentSearch}
            onRemove={recentSearches.remove}
          />
        ) : showLimited ? (
          <View style={styles.stateWrap}>
            <Feather name="clock" size={28} color={theme.mutedForeground} />
            <Text style={[styles.stateTitle, { color: theme.foreground }]}>{LIMITED_TITLE}</Text>
            <Text style={[styles.stateBody, { color: theme.mutedForeground }]}>{LIMITED_BODY}</Text>
          </View>
        ) : list.loading ? (
          <View style={[styles.skeletonGrid, { paddingHorizontal: PANEL_INSET }]}>
            {tileSize > 0
              ? Array.from({ length: COLUMNS * 3 }, (_, index) => (
                <View key={index} style={[styles.tile, { width: tileSize, height: tileSize, backgroundColor: theme.muted }]} />
              ))
              : null}
          </View>
        ) : list.failed && list.items.length === 0 ? (
          <View style={styles.stateWrap}>
            <Text style={[styles.stateTitle, { color: theme.foreground }]}>Couldn't load GIFs</Text>
            <Text style={[styles.stateBody, { color: theme.mutedForeground }]}>
              Check your connection and try again.
            </Text>
            <Pressable
              onPress={() => { void load(1); }}
              accessibilityRole="button"
              style={[styles.retryButton, { borderColor: theme.border }]}
            >
              <Text style={[styles.retryText, { color: theme.foreground }]}>Try again</Text>
            </Pressable>
          </View>
        ) : list.items.length === 0 ? (
          <View style={styles.stateWrap}>
            <Text style={[styles.stateBody, { color: theme.mutedForeground }]}>{emptyText}</Text>
          </View>
        ) : (
          <FlatList
            data={list.items}
            renderItem={renderItem}
            keyExtractor={(item, index) => `${isGifPlaceholder(item) ? 'placeholder' : item.providerId}-${index}`}
            numColumns={COLUMNS}
            columnWrapperStyle={styles.columnWrapper}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            onEndReached={handleEndReached}
            onEndReachedThreshold={0.6}
            ListFooterComponent={list.loadingMore ? <ActivityIndicator color={theme.mutedForeground} style={styles.footerSpinner} /> : null}
          />
        )}
      </View>

      <Text style={[styles.attribution, { color: theme.mutedForeground }]}>
        {provider === 'klipy' ? 'Powered by KLIPY' : 'Sample GIFs for testing'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
  },
  searchContainer: {
    paddingHorizontal: PANEL_INSET,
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
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: PANEL_INSET,
    paddingTop: 8,
    paddingBottom: 4,
  },
  modeChip: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeChipDisabled: {
    opacity: 0.5,
  },
  modeChipText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  limitedNote: {
    fontSize: 13,
    lineHeight: 18,
    paddingHorizontal: PANEL_INSET,
    paddingTop: 8,
  },
  gridArea: {
    flex: 1,
    marginTop: 8,
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: TILE_GAP,
  },
  listContent: {
    paddingHorizontal: PANEL_INSET,
    paddingBottom: 8,
    gap: TILE_GAP,
  },
  columnWrapper: {
    gap: TILE_GAP,
  },
  tile: {
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixtureLabelWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  fixtureLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  footerSpinner: {
    paddingVertical: 12,
  },
  stateWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 24,
    gap: 8,
  },
  stateTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    textAlign: 'center',
  },
  stateBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 4,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
  },
  attribution: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
});
