import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { recentSearchesViewportHeight } from '@/lib/gif/recentSearches';

/** Left and right inset of the GIF picker's content: rows and heading start where the search box does. */
const INSET = 16;
// What the list measures until it has laid out once (a row is at least this tall).
const DEFAULT_HEADER_HEIGHT = 28;
const DEFAULT_ROW_HEIGHT = 44;

interface RecentSearchesListProps {
  searches: readonly string[];
  /** Height of the space the list sits in, so a list that doesn't fit can end on a part row. */
  availableHeight: number;
  onPick: (search: string) => void;
  onRemove: (search: string) => void;
}

/**
 * "Recent searches" in the GIF picker's grid area, shown while the search box is focused and
 * empty. A row runs that search; its ✕ removes just that one. When the list is taller than the
 * space it scrolls, and it is cut half way down a row so a part row shows that there is more.
 */
export function RecentSearchesList({ searches, availableHeight, onPick, onRemove }: RecentSearchesListProps) {
  const { theme } = useTheme();
  const scrollRef = useRef<ScrollView>(null);
  const [headerHeight, setHeaderHeight] = useState(DEFAULT_HEADER_HEIGHT);
  const [rowHeight, setRowHeight] = useState(DEFAULT_ROW_HEIGHT);

  const viewportHeight = recentSearchesViewportHeight(searches.length, availableHeight, headerHeight, rowHeight);
  const scrolls = availableHeight > 0 && headerHeight + searches.length * rowHeight > availableHeight;

  // iOS hides the scroll indicator until a touch: show it once when the list opens.
  useEffect(() => {
    if (scrolls) scrollRef.current?.flashScrollIndicators();
  }, [scrolls]);

  return (
    <ScrollView
      ref={scrollRef}
      style={{ height: viewportHeight, flexGrow: 0 }}
      // A tap on the heading or the space around the rows never closes the keyboard (which would swap this list for the grid).
      keyboardShouldPersistTaps="always"
      persistentScrollbar
    >
      <View
        style={styles.header}
        pointerEvents="none"
        onLayout={(event) => { setHeaderHeight(event.nativeEvent.layout.height); }}
      >
        <Text style={[styles.headerText, { color: theme.mutedForeground }]} accessibilityRole="header">
          Recent searches
        </Text>
      </View>
      {searches.map((search, index) => (
        <View
          key={search}
          style={styles.row}
          onLayout={index === 0 ? (event) => { setRowHeight(event.nativeEvent.layout.height); } : undefined}
        >
          <Pressable
            onPress={() => { onPick(search); }}
            accessibilityRole="button"
            accessibilityLabel={search}
            accessibilityHint="Searches GIFs for this"
            style={styles.rowMain}
          >
            <View style={styles.rowIcon}>
              <Feather name="clock" size={16} color={theme.mutedForeground} />
            </View>
            <Text style={[styles.rowText, { color: theme.foreground }]} numberOfLines={1}>{search}</Text>
          </Pressable>
          <Pressable
            onPress={() => { onRemove(search); }}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${search}`}
            style={styles.rowRemove}
          >
            <Feather name="x" size={16} color={theme.mutedForeground} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: DEFAULT_HEADER_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: INSET,
  },
  headerText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: DEFAULT_ROW_HEIGHT,
    paddingHorizontal: INSET,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: DEFAULT_ROW_HEIGHT,
  },
  rowIcon: {
    width: 28,
    // Feather's clock is drawn about 1pt in from its box: its ink starts on the panel's left edge.
    marginLeft: -1,
  },
  rowText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  rowRemove: {
    width: DEFAULT_ROW_HEIGHT,
    height: DEFAULT_ROW_HEIGHT,
    alignItems: 'flex-end',
    justifyContent: 'center',
    // Feather's x is drawn 4pt in from its box: pull the box out so the ink ends on the panel's right edge.
    marginRight: -4,
  },
});
