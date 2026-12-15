import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { Feather } from '@expo/vector-icons';
import { Card } from '@/components/ui/Card';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useTheme } from '@/hooks/useTheme';
import { useAuthorPostActivity } from '../../hooks/useAuthorPostActivity';
import { getPostExpiryInfo } from '@/lib/post/post.utils';
import { PostCard } from '@/components/PostCard';
import { MediaReactionSheet } from '@/components/gif/MediaReactionSheet';
import { mediaReactionPendingKey, useMediaReactionToggle } from '@/hooks/useMediaReactionToggle';
import { useToast } from '@/hooks/useToast';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { findMediaReactionGroup, type MediaReactionChoice } from '@/lib/reaction/mediaReaction';
import { isReactionInProgressRejection } from '@/lib/reaction/reactionInProgress';
import { togglePostMediaReaction } from '@/store/actions/postActions';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { selectAllChannels } from '@/store/slices/channelsSlice';
import {
  selectCurrentUserUploadingPosts,
  selectCurrentUserUploadProgressMap,
} from '@/store/crossSelectors/activitySelectors';
import { WAITING_FOR_CONNECTION_MESSAGE } from '@/lib/media/uploadErrors';
import { useWaitingUploadIds } from '@/hooks/useWaitingUploadIds';
import type { Post } from '@/models/types';
import { dismissPushesForInboxSurface } from '@/services/notifications';
import { reactionErrorText, REACTION_FAILED_TEXT } from '@/lib/reaction/reactionErrorText';

type SortOrder = 'newest' | 'oldest';



export default function PostActivityScreen() {
  const router = useRouter();
  const { scope } = useLocalSearchParams<{ scope?: string }>();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { summaries, unreadDetailsByPostId } = useAuthorPostActivity();
  const channels = useAppSelector(selectAllChannels);
  const uploadingPosts = useAppSelector(selectCurrentUserUploadingPosts);
  const uploadProgressMap = useAppSelector(selectCurrentUserUploadProgressMap);
  const waitingUploadIds = useWaitingUploadIds();
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const visibleInboxItems = useAppSelector((state) => state.userInbox.items);
  const [selectedCircleId, setSelectedCircleId] = useState<string>('all');
  const [activityScope, setActivityScope] = useState<'all' | 'unread' | 'uploading' | 'expiring'>(
    scope === 'unread' ? 'unread' : scope === 'uploading' ? 'uploading' : 'all',
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [refreshing, setRefreshing] = useState(false);
  const dispatch = useAppDispatch();
  const { addToast } = useToast();
  const fixtureGifsAllowed = useAreFixtureGifsAllowed();
  // The GIF reaction whose sheet is open (a tap on a GIF chip on a card), as post id and `mediaReactions` key.
  const [mediaPreview, setMediaPreview] = useState<{ postId: string; key: string } | null>(null);
  const { run: runMediaReactionToggle, isPending: isMediaReactionPending } = useMediaReactionToggle();

  // Reactions, messages and private notes on your posts are listed here, so their pushes
  // no longer need to sit in the system tray too.
  useFocusEffect(
    useCallback(() => {
      void dismissPushesForInboxSurface('post_activity', visibleInboxItems);
      return undefined;
    }, [visibleInboxItems]),
  );

  const handleBackPress = useCallback(() => {
    router.dismissTo('/(protected)/feed');
  }, [router]);

  const filteredByCircle = useMemo(() => {
    if (selectedCircleId === 'all') return summaries;
    return summaries.filter((summary) => {
      return summary.post.channelId === selectedCircleId;
    });
  }, [selectedCircleId, summaries]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshing(false);
  }, []);

  const circles = useMemo(() => {
    if (!currentUser) return [];

    return channels
      .filter((channel) => {
        return channel.ownerId === currentUser.id;
      })
      .map((channel) => {
        if (channel.isDaily === true) {
          return {
            id: channel.id,
            label: 'Daily Circle',
            isDaily: true,
          };
        }

        return {
          id: channel.id,
          label: channel.name,
          isDaily: false,
        };
      })
      .sort((a, b) => {
        if (a.isDaily && !b.isDaily) return -1;
        if (!a.isDaily && b.isDaily) return 1;
        return a.label.localeCompare(b.label);
      });
  }, [channels, currentUser]);

  const unreadPostIdSet = useMemo(() => {
    return new Set(Object.keys(unreadDetailsByPostId));
  }, [unreadDetailsByPostId]);

  const channelById = useMemo(() => {
    return new Map(channels.map((channel) => {
      return [channel.id, channel] as const;
    }));
  }, [channels]);

  const expiringCount = useMemo(() => {
    return filteredByCircle.filter((summary) => {
      const channel = channelById.get(summary.post.channelId);
      if (!channel) return false;
      return getPostExpiryInfo(summary.post.timestamp, channel.isDaily === true) != null;
    }).length;
  }, [channelById, filteredByCircle]);

  const filtered = useMemo(() => {
    let result = filteredByCircle;

    if (activityScope === 'unread') {
      result = result.filter((summary) => {
        return unreadPostIdSet.has(summary.post.id);
      });
    }

    if (activityScope === 'expiring') {
      result = result.filter((summary) => {
        const channel = channelById.get(summary.post.channelId);
        if (!channel) return false;
        return getPostExpiryInfo(summary.post.timestamp, channel.isDaily === true) != null;
      });
    }

    const sorted = [...result].sort((a, b) => {
      if (activityScope === 'expiring') {
        const channelA = channelById.get(a.post.channelId);
        const channelB = channelById.get(b.post.channelId);
        const daysLeftA = channelA
          ? getPostExpiryInfo(a.post.timestamp, channelA.isDaily === true)?.daysLeft ?? 999
          : 999;
        const daysLeftB = channelB
          ? getPostExpiryInfo(b.post.timestamp, channelB.isDaily === true)?.daysLeft ?? 999
          : 999;
        if (daysLeftA !== daysLeftB) {
          return daysLeftA - daysLeftB;
        }
      }

      const aTimestamp = a.post.timestamp;
      const bTimestamp = b.post.timestamp;

      if (sortOrder === 'newest') {
        return bTimestamp - aTimestamp;
      }
      return aTimestamp - bTimestamp;
    });

    return sorted;
  }, [activityScope, channelById, filteredByCircle, unreadPostIdSet, sortOrder]);

  const filteredUploadingPosts = useMemo(() => {
    let result = uploadingPosts;

    if (selectedCircleId !== 'all') {
      result = result.filter((post) => {
        return post.channelId === selectedCircleId;
      });
    }

    const sorted = [...result].sort((a, b) => {
      if (sortOrder === 'newest') {
        return b.timestamp - a.timestamp;
      }
      return a.timestamp - b.timestamp;
    });

    return sorted;
  }, [uploadingPosts, selectedCircleId, sortOrder]);

  const openMediaReaction = useCallback((postId: string, key: string) => {
    setMediaPreview({ postId, key });
  }, []);
  const closeMediaReaction = useCallback(() => setMediaPreview(null), []);

  // The open GIF reaction, read from the live post so the sheet stays current (it closes if the
  // GIF's last reaction goes away).
  const previewedMediaReaction = useMemo(() => {
    if (!mediaPreview) return null;
    const post = summaries.find((summary) => summary.post.id === mediaPreview.postId)?.post;
    const group = post
      ? findMediaReactionGroup(post.mediaReactions, currentUser?.id ?? null, mediaPreview.key, fixtureGifsAllowed)
      : null;
    return post && group ? { post, group } : null;
  }, [currentUser?.id, fixtureGifsAllowed, mediaPreview, summaries]);

  // "React with this GIF" / "Remove my reaction" in the sheet: the same optimistic toggle as the feed and post detail.
  const toggleMediaReaction = useCallback((postId: string, gif: MediaReactionChoice) => {
    return runMediaReactionToggle(mediaReactionPendingKey(postId, gif), async () => {
      try {
        await dispatch(togglePostMediaReaction({ postId, gif })).unwrap();
      } catch (err) {
        if (isReactionInProgressRejection(err)) return;
        addToast({ type: 'error', title: reactionErrorText(err, REACTION_FAILED_TEXT) });
      }
    });
  }, [addToast, dispatch, runMediaReactionToggle]);

  const renderSummaryCard = useCallback(({ item }: { item: (typeof filtered)[number] }) => {
    const detail = unreadDetailsByPostId[item.post.id];
    const shouldShowNewActivityLabel = detail != null && (
      detail.hasNewReactions || detail.hasNewPrivateNotes || detail.hasNewMessages
    );
    const newActivityTypes: string[] = [];
    if (detail?.hasNewReactions) newActivityTypes.push('reactions');
    if (detail?.hasNewPrivateNotes) newActivityTypes.push('private notes');
    if (detail?.hasNewMessages) newActivityTypes.push('messages');

    return (
      <View>
        <PostCard
          post={item.post}
          onNavigate={() => {
            router.push({
              pathname: '/(protected)/post/[id]',
              params: { id: item.post.id, from: 'post-activity' },
            });
          }}
          onOpenMediaReaction={openMediaReaction}
        />
        {shouldShowNewActivityLabel ? (
          <Text style={[styles.newActivityText, { color: theme.primary }]}>
            {`New ${newActivityTypes.join(' + ')} — tap to look`}
          </Text>
        ) : null}
      </View>
    );
  }, [openMediaReaction, router, theme.primary, unreadDetailsByPostId]);

  const renderUploadingCard = useCallback(({ item }: { item: Post }) => {
    const progress = Math.round((uploadProgressMap[item.id] ?? 0) * 100);
    const waiting = waitingUploadIds.includes(item.id);
    return (
      <View>
        <PostCard
          post={item}
          onNavigate={() => {
            router.push({
              pathname: '/(protected)/post/[id]',
              params: { id: item.id, from: 'post-activity' },
            });
          }}
          onOpenMediaReaction={openMediaReaction}
        />
        {/* Muted text: the amber primary is about 3.2:1 on white. Starts on the card's left edge. */}
        <View style={styles.uploadStatusRow}>
          <Feather
            name={waiting ? 'clock' : 'upload-cloud'}
            size={14}
            color={theme.mutedForeground}
            style={styles.uploadStatusIcon}
          />
          <Text style={[styles.uploadStatusText, { color: theme.mutedForeground }]}>
            {waiting ? WAITING_FOR_CONNECTION_MESSAGE : `Uploading now... ${progress}% complete.`}
          </Text>
        </View>
      </View>
    );
  }, [openMediaReaction, router, theme.mutedForeground, uploadProgressMap, waitingUploadIds]);

  const listHeader = (
    <View style={styles.filterSection}>
      <Text style={[styles.filterLabel, { color: theme.mutedForeground }]}>Filter by Circle</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        <Pressable
          onPress={() => setSelectedCircleId('all')}
          style={[
            styles.filterChip,
            {
              borderColor: selectedCircleId === 'all' ? theme.primary : theme.border,
              backgroundColor: selectedCircleId === 'all' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: selectedCircleId === 'all' ? theme.primary : theme.foreground },
            ]}
          >
            All Circles
          </Text>
        </Pressable>

        {circles.map((circle) => {
          const active = selectedCircleId === circle.id;
          return (
            <Pressable
              key={circle.id}
              onPress={() => setSelectedCircleId(circle.id)}
              style={[
                styles.filterChip,
                {
                  borderColor: active ? theme.primary : theme.border,
                  backgroundColor: active ? `${theme.primary}18` : theme.card,
                },
              ]}
            >
              <Text style={[styles.filterChipText, { color: active ? theme.primary : theme.foreground }]}> 
                {circle.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text style={[styles.filterLabel, { color: theme.mutedForeground }]}>Show</Text>
      <View style={styles.scopeRow}>
        <Pressable
          onPress={() => {
            setActivityScope('all');
          }}
          style={[
            styles.filterChip,
            {
              borderColor: activityScope === 'all' ? theme.primary : theme.border,
              backgroundColor: activityScope === 'all' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: activityScope === 'all' ? theme.primary : theme.foreground },
            ]}
          >
            All Activity
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setActivityScope('unread');
          }}
          style={[
            styles.filterChip,
            styles.filterChipRow,
            {
              borderColor: activityScope === 'unread' ? theme.primary : theme.border,
              backgroundColor: activityScope === 'unread' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: activityScope === 'unread' ? theme.primary : theme.foreground },
            ]}
          >
            Unread Only ({unreadPostIdSet.size})
          </Text>
          {unreadPostIdSet.size > 0 && activityScope !== 'unread' && (
            <View style={[styles.unreadDot, { backgroundColor: theme.primary }]} />
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            setActivityScope('uploading');
          }}
          style={[
            styles.filterChip,
            {
              borderColor: activityScope === 'uploading' ? theme.primary : theme.border,
              backgroundColor: activityScope === 'uploading' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: activityScope === 'uploading' ? theme.primary : theme.foreground },
            ]}
          >
            Uploading ({uploadingPosts.length})
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setActivityScope('expiring');
          }}
          style={[
            styles.filterChip,
            {
              borderColor: activityScope === 'expiring' ? theme.primary : theme.border,
              backgroundColor: activityScope === 'expiring' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: activityScope === 'expiring' ? theme.primary : theme.foreground },
            ]}
          >
            {`Expiring soon (${expiringCount})`}
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.filterLabel, { color: theme.mutedForeground }]}>Sort by</Text>
      <View style={styles.scopeRow}>
        <Pressable
          onPress={() => setSortOrder('newest')}
          style={[
            styles.filterChip,
            {
              borderColor: sortOrder === 'newest' ? theme.primary : theme.border,
              backgroundColor: sortOrder === 'newest' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: sortOrder === 'newest' ? theme.primary : theme.foreground },
            ]}
          >
            Newest
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setSortOrder('oldest')}
          style={[
            styles.filterChip,
            {
              borderColor: sortOrder === 'oldest' ? theme.primary : theme.border,
              backgroundColor: sortOrder === 'oldest' ? `${theme.primary}18` : theme.card,
            },
          ]}
        >
          <Text
            style={[
              styles.filterChipText,
              { color: sortOrder === 'oldest' ? theme.primary : theme.foreground },
            ]}
          >
            Oldest
          </Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title='Your Post Activity' onBack={handleBackPress} />
      {activityScope === 'uploading' ? (
        <FlashList
          style={{ flex: 1, backgroundColor: theme.background }}
          data={filteredUploadingPosts}
          keyExtractor={(item) => {
            return item.id;
          }}
          renderItem={renderUploadingCard}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyEmoji}>📬</Text>
              <Text style={[styles.emptyTitle, { color: theme.foreground }]}>No posts here yet</Text>
              <Text style={[styles.emptyBody, { color: theme.mutedForeground }]}>No uploads in progress right now.</Text>
            </Card>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: 12,
              paddingBottom: insets.bottom + 36,
            },
          ]}
        />
      ) : (
        <FlashList
          style={{ flex: 1, backgroundColor: theme.background }}
          data={filtered}
          keyExtractor={(item) => {
            return item.post.id;
          }}
          renderItem={renderSummaryCard}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <Card style={styles.emptyCard}>
              <Text style={styles.emptyEmoji}>📬</Text>
              <Text style={[styles.emptyTitle, { color: theme.foreground }]}>No posts here yet</Text>
              <Text style={[styles.emptyBody, { color: theme.mutedForeground }]}> 
                {activityScope === 'unread'
                  ? 'You are all caught up in this Circle.'
                  : activityScope === 'expiring'
                    ? 'No posts expiring soon in this Circle.'
                    : 'Your activity shows up here once you share in this Circle.'}
              </Text>
            </Card>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: 12,
              paddingBottom: insets.bottom + 36,
            },
          ]}
        />
      )}
      <MediaReactionSheet
        visible={previewedMediaReaction != null}
        group={previewedMediaReaction?.group ?? null}
        currentUserId={currentUser?.id ?? null}
        ownReactions={currentUser?.id ? previewedMediaReaction?.post.mediaReactions?.[currentUser.id] : undefined}
        onClose={closeMediaReaction}
        pending={previewedMediaReaction != null
          && isMediaReactionPending(mediaReactionPendingKey(previewedMediaReaction.post.id, previewedMediaReaction.group.key))}
        onToggle={() => {
          if (previewedMediaReaction) {
            void toggleMediaReaction(previewedMediaReaction.post.id, previewedMediaReaction.group.reaction);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    gap: 10,
  },
  filterSection: {
    gap: 8,
    marginBottom: 6,
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  filterRow: {
    gap: 8,
    paddingRight: 8,
  },
  scopeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  emptyCard: {
    marginTop: 8,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyEmoji: {
    fontSize: 34,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyBody: {
    fontSize: 14,
    textAlign: 'center',
  },
  newActivityText: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: -4,
    marginBottom: 8,
    marginLeft: 4,
  },
  uploadStatusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: -4,
    marginBottom: 8,
  },
  uploadStatusIcon: {
    // Centres the 14pt icon on the first 18pt line of the text.
    marginTop: 2,
  },
  uploadStatusText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
});
