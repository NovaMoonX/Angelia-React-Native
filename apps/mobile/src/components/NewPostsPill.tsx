import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { useAppSelector } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import { useTheme } from '@/hooks/useTheme';
import type { Post, User } from '@/models/types';

export type NewPostsPillDirection = 'above' | 'below';

interface NewPostsPillProps {
  /** `above` points up and sits under the header; `below` points down and floats above the bottom. */
  direction: NewPostsPillDirection;
  /** The unseen posts on this pill's side (from `useNewPostsPills`). Empty hides the pill. */
  posts: Post[];
  /** Distance from the top (above) or bottom (below) edge of the screen. */
  offset: number;
  /** Hides the pill without changing its posts (e.g. while the FAB menu is open). */
  hidden?: boolean;
  /**
   * Extra vertical shift to follow something that moves (the up pill follows the feed header as
   * it slides away, so it doesn't float mid-screen over the posts).
   */
  followY?: Animated.AnimatedInterpolation<number> | Animated.Value;
  onPress: () => void;
}

/**
 * Floating pill that tells the person there are new posts from other people they haven't seen,
 * on one side of what is on screen: "N new posts ↑" under the feed header, "N new posts ↓" above
 * the bottom of the list. Visibility is driven entirely by `posts`; the feed renders one of each.
 *
 * – Up to 3 overlapping author avatars + count label + arrow
 * – Fades and slides in from its own edge, out again when its side has nothing unseen
 */
export function NewPostsPill({ direction, posts, offset, hidden = false, followY, onPress }: NewPostsPillProps) {
  const { theme } = useTheme();
  const usersMap = useAppSelector(selectAllUsersMapById);

  const isAbove = direction === 'above';
  const visible = posts.length > 0 && !hidden;

  // Keep the last non-zero count so the label doesn't flip to "0 new posts" while fading out.
  const [displayedCount, setDisplayedCount] = useState(posts.length);
  useEffect(() => {
    if (posts.length > 0) setDisplayedCount(posts.length);
  }, [posts.length]);

  const animValue = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(animValue, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 200,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [visible, animValue]);

  const authors = useMemo<User[]>(() => {
    const seen = new Set<string>();
    const result: User[] = [];
    // The nearest posts first, so the avatars are the people the tap is about to show.
    const ordered = isAbove ? [...posts].reverse() : posts;
    for (const post of ordered) {
      if (!seen.has(post.authorId)) {
        seen.add(post.authorId);
        const user = usersMap[post.authorId];
        if (user) result.push(user);
      }
      if (result.length >= 3) break;
    }
    return result;
  }, [isAbove, posts, usersMap]);

  const noun = displayedCount === 1 ? 'post' : 'posts';

  return (
    <Animated.View
      style={[
        styles.container,
        isAbove ? { top: offset } : { bottom: offset },
        {
          opacity: animValue,
          transform: [
            {
              translateY: animValue.interpolate({
                inputRange: [0, 1],
                outputRange: [isAbove ? -12 : 12, 0],
              }),
            },
            ...(followY ? [{ translateY: followY }] : []),
          ],
        },
      ]}
      pointerEvents={visible ? 'box-none' : 'none'}
    >
      <Pressable
        onPress={onPress}
        style={[
          styles.pill,
          { backgroundColor: theme.foreground },
          // Centre on what's drawn: the arrow glyph carries ~2pt of side bearing and the avatars
          // a 2pt border in the pill's colour, so with avatars the arrow side needs less padding.
          authors.length > 0 ? { paddingRight: 9 } : { paddingLeft: 14 },
        ]}
        accessibilityRole='button'
        accessibilityLabel={`${displayedCount} new ${noun} ${isAbove ? 'above, scroll up' : 'below, scroll down'}`}
      >
        {authors.length > 0 && (
          <View style={styles.avatars}>
            {authors.map((author, idx) => (
              <View
                key={author.id}
                style={[
                  styles.avatarWrapper,
                  {
                    borderColor: theme.foreground,
                    marginLeft: idx === 0 ? 0 : -8,
                  },
                ]}
              >
                <Avatar user={author} size="sm" />
              </View>
            ))}
          </View>
        )}
        <Text style={[styles.text, { color: theme.background }]}>
          {displayedCount} new {noun}
        </Text>
        {/* 16pt: at the text's 13pt the thin arrow read smaller than the label. */}
        <Feather name={isAbove ? 'arrow-up' : 'arrow-down'} size={16} color={theme.background} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 11,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 100,
    gap: 8,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
  },
  avatars: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarWrapper: {
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
  },
  text: {
    fontSize: 13,
    fontWeight: '700',
  },
});
