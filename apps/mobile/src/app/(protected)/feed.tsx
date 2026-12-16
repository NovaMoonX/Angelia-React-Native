import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
	Animated,
	AppState,
	NativeSyntheticEvent,
	NativeScrollEvent,
	Platform,
	Pressable,
	RefreshControl,
	StyleSheet,
	Text,
	type ViewToken,
	View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { BellIcon } from '@/components/BellIcon';
import { PostActivityIcon } from '@/components/PostActivityIcon';
import { PostCard } from '@/components/PostCard';
import { ReactionPill } from '@/components/ReactionPill';
import { SkeletonPostCard } from '@/components/SkeletonPostCard';
import { isStatusActive } from '@/components/NowStatusBadge';
import { NowStatusModal } from '@/components/NowStatusModal';
import { OnboardingWelcomeModal } from '@/components/OnboardingWelcomeModal';
import { WhatsNewModal } from '@/components/WhatsNewModal';
import { AppVersionUpdateModal } from '@/components/AppVersionUpdateModal';
import { AppMessageModal } from '@/components/AppMessageModal';
import { FeedbackFormModal } from '@/components/FeedbackFormModal';
import { FeedChannelFilterModal, type ChannelFilterState } from '@/components/FeedChannelFilterModal';
import { EmojiPicker } from '@/components/EmojiPicker';
import { NewPostsPill } from '@/components/NewPostsPill';
import { hasUserReactedToPost, isPostExpiringSoon } from '@/lib/post/post.utils';
import { getSuggestedReactionEmojis } from '@/lib/reaction/reaction.utils';
import { buildMediaReactionKey, findMediaReactionGroup, type MediaReactionChoice } from '@/lib/reaction/mediaReaction';
import { MediaReactionSheet } from '@/components/gif/MediaReactionSheet';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { toMediaReactionChoice, type GifResult } from '@/lib/gif/klipy';
import { formatTimeRemaining } from '@/lib/timeUtils';
import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { updatePostReactions, togglePostMediaReaction } from '@/store/actions/postActions';
import { track } from '@/lib/analytics/analytics';
import { saveStatus, clearStatus } from '@/store/actions/userActions';
import { completeTask } from '@/store/actions/taskActions';
import {
	selectCurrentUserUploadingPosts,
	selectCurrentUserUploadAggregateProgress,
	selectHasAnyPendingActivity,
} from '@/store/crossSelectors/activitySelectors';
import { WAITING_FOR_CONNECTION_BANNER } from '@/lib/media/uploadErrors';
import { useWaitingUploadIds } from '@/hooks/useWaitingUploadIds';
import { selectAllChannels } from '@/store/slices/channelsSlice';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useAutoCompleteTasks } from '@/hooks/useAutoCompleteTasks';
import { useAuthorPostActivity } from '../../hooks/useAuthorPostActivity';
import { useFeedReactionHint } from '@/hooks/useFeedReactionHint';
import { mediaReactionPendingKey, useMediaReactionToggle } from '@/hooks/useMediaReactionToggle';
import { isReactionInProgressRejection } from '@/lib/reaction/reactionInProgress';
import { useFeedModals } from '@/hooks/useFeedModals';
import { useNewPostsPills } from '@/hooks/useNewPostsPills';

import {
	BETA_FEEDBACK_FORM_URL,
	NOTIFICATION_SETTINGS_NOTICE_ACCENT,
	NOTIFICATION_SETTINGS_NOTICE_BADGE_SEEN_KEY,
	NOTIFICATION_SETTINGS_NOTICE_SEEN_KEY,
	NOTIFICATION_SETTINGS_NOTICE_VERSION,
	POST_TIERS,
} from '@/models/constants';
import { selectEmojiSkinTone } from '@/store/slices/usersSlice';
import type { Post, PostTier, Reaction, UserStatus } from '@/models/types';

const INITIAL_PAGE = 10;
const LOAD_MORE = 3;
const FILTERING_INDICATOR_DURATION = 400;
// Gap between the header (or the top of the list) and a post a new-posts pill scrolls to.
const NEW_POST_SCROLL_GAP = 8;
// The "new posts below" pill floats above the bottom controls: the scroll-to-top button's top
// edge sits at insets.bottom + 130 (40pt button at +90), the help button's at +116, the FAB's at
// +80 and Beta Feedback's at +64. 140 leaves 10pt over the tallest and centres clear of all four.
const NEW_POSTS_BELOW_BOTTOM_OFFSET = 140;

export default function FeedScreen() {
	const router = useRouter();
	const { theme } = useTheme();
	const insets = useSafeAreaInsets();
	const dispatch = useAppDispatch();
	const { addToast } = useToast();
	const showError = useShowError();

	const posts = useAppSelector((state) => state.posts.items);
	const postsLoaded = useAppSelector((state) => state.posts.loaded);
	const channels = useAppSelector(selectAllChannels);
	const currentUser = useAppSelector((state) => state.users.currentUser);
	const emojiSkinTone = useAppSelector(selectEmojiSkinTone);
	const isDemo = useAppSelector((state) => state.demo.isActive);
	const hasPendingActivity = useAppSelector(selectHasAnyPendingActivity);
	const uploadingPosts = useAppSelector(selectCurrentUserUploadingPosts);
	const uploadAggregateProgress = useAppSelector(selectCurrentUserUploadAggregateProgress);
	const waitingUploadCount = useWaitingUploadIds().length;
	const pendingTasks = useAppSelector((state) => state.tasks.items);
	const { hasUnread: hasUnreadPostActivity, unreadPostIds } = useAuthorPostActivity();

	useFocusEffect(
		useCallback(() => {
			let timeoutId: ReturnType<typeof setTimeout> | null = null;
			let idleCallbackId: number | null = null;
			const runRefresh = () => {};
			if (typeof globalThis.requestIdleCallback === 'function') {
				idleCallbackId = globalThis.requestIdleCallback(() => {
					runRefresh();
				});
			} else {
				timeoutId = setTimeout(() => {
					runRefresh();
				}, 0);
			}

			void Promise.all([
				AsyncStorage.getItem(
					NOTIFICATION_SETTINGS_NOTICE_SEEN_KEY(NOTIFICATION_SETTINGS_NOTICE_VERSION),
				),
				AsyncStorage.getItem(
					NOTIFICATION_SETTINGS_NOTICE_BADGE_SEEN_KEY(NOTIFICATION_SETTINGS_NOTICE_VERSION),
				),
			])
				.then(([noticeSeenValue, badgeSeenValue]) => {
					const noticeUnseen = noticeSeenValue !== 'true';
					const badgeUnseen = badgeSeenValue !== 'true';
					setHasNotificationSettingsNotice(noticeUnseen && badgeUnseen);
					return null;
				})
				.catch(() => {
					setHasNotificationSettingsNotice(true);
					return null;
				});
			return () => {
				if (idleCallbackId != null && typeof globalThis.cancelIdleCallback === 'function') {
					globalThis.cancelIdleCallback(idleCallbackId);
				}
				if (timeoutId != null) {
					clearTimeout(timeoutId);
				}
			};
		}, [posts.length, postsLoaded]),
	);

	// Auto-complete tasks when their conditions are already met on load.
	// Returns true while auto-completion is in progress to suppress banner flicker.
	const isAutoCompletingTasks = useAutoCompleteTasks();

	// Centralized feed modal priority system.
	const { activeModal, whatsNewEntries, mobileConfig, deviceVersion, targetVersion, closeOnboarding, closeWhatsNew, closeAppVersion, closeAppMessage, closeFeedbackForm } = useFeedModals();
	const {
		showFeedReactionHint,
		dismissFeedReactionHint,
		markFeedReactionHintUsed,
		rememberFeedReactionHintUsed,
		hideFeedReactionHint,
	} = useFeedReactionHint(currentUser?.id);
	const { run: runMediaReactionToggle, isPending: isMediaReactionPending } = useMediaReactionToggle();

	const [channelFilter, setChannelFilter] = useState<ChannelFilterState>({ mode: 'all', specificIds: [] });
	const [channelFilterOpen, setChannelFilterOpen] = useState(false);
	const [priorityFilter, setPriorityFilter] = useState<PostTier[]>([]);
	const [expiringSoonMenuFilter, setExpiringSoonMenuFilter] = useState(false);
	const [expiringUnreactedQuickFilter, setExpiringUnreactedQuickFilter] = useState(false);
	const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
	const [displayCount, setDisplayCount] = useState(INITIAL_PAGE);
	const [fabExpanded, setFabExpanded] = useState(false);
	const [statusModalOpen, setStatusModalOpen] = useState(false);
	const [isFiltering, setIsFiltering] = useState(false);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [reactionPickerVisible, setReactionPickerVisible] = useState(false);
	const [reactionTargetPostId, setReactionTargetPostId] = useState<string | null>(null);
	// The tab the full picker opens on: the pill's GIF button opens it on GIFs.
	const [reactionPickerTab, setReactionPickerTab] = useState<'emoji' | 'gif'>('emoji');
	const [activeReactionPillPostId, setActiveReactionPeelPostId] = useState<string | null>(null);
	// The GIF reaction whose sheet is open (a tap or long-press on a card's GIF chip): the post and its `mediaReactions` key.
	const [feedMediaPreview, setFeedMediaPreview] = useState<{ postId: string; key: string } | null>(null);
	const fixtureGifsAllowed = useAreFixtureGifsAllowed();
	const [hasNotificationSettingsNotice, setHasNotificationSettingsNotice] = useState(false);
	const didRunColdLaunchInitRef = useRef(false);
	const didRunFilterEffectRef = useRef(false);

	const reactionPickerOpenRef = useRef(false);
	const flatListRef = useRef<FlashListRef<Post>>(null);

	// Opening the app — a cold start, or coming back from the background — always starts at the
	// top of the feed. Posts arrive one circle at a time while it loads, and FlashList keeps the
	// visible post anchored when newer posts land above it, so one scroll isn't enough: hold the
	// list at the top while posts keep arriving, until the person first touches it.
	// Moving between screens within a session keeps the scroll position.
	const pinToTopRef = useRef(true);
	useEffect(() => {
		let wasBackgrounded = false;
		const subscription = AppState.addEventListener('change', (nextState) => {
			if (nextState === 'background') {
				wasBackgrounded = true;
				return;
			}
			if (nextState === 'active' && wasBackgrounded) {
				wasBackgrounded = false;
				pinToTopRef.current = true;
				flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
			}
		});
		return () => {
			subscription.remove();
		};
	}, []);

	// Animated dots for filtering indicator
	const filteringOpacity = useRef(new Animated.Value(0)).current;
	const dot1Scale = useRef(new Animated.Value(1)).current;
	const dot2Scale = useRef(new Animated.Value(1)).current;
	const dot3Scale = useRef(new Animated.Value(1)).current;
	const dotLoopRef = useRef<Animated.CompositeAnimation | null>(null);

	// Animated header (slides up on scroll-down, back on scroll-up)
	const [headerHeight, setHeaderHeight] = useState(0);
	const headerTranslateY = useRef(new Animated.Value(0)).current;

	// Computed animated styles for filtering dots to avoid inline style warnings
	const dot1AnimatedStyle = useMemo(() => ({ transform: [{ scale: dot1Scale }] }), []);
	const dot2AnimatedStyle = useMemo(() => ({ transform: [{ scale: dot2Scale }] }), []);
	const dot3AnimatedStyle = useMemo(() => ({ transform: [{ scale: dot3Scale }] }), []);

	const prevScrollY = useRef(0);
	const didPrimeScrollRef = useRef(false);
	const isUserScrollingRef = useRef(false);
	const headerVisible = useRef(true);
	const headerAnimation = useRef<Animated.CompositeAnimation | null>(null);
	const [scrolledPast, setScrolledPast] = useState(false);

	const channelFilterLabel = useMemo(() => {
		const expiringPrefix = expiringSoonMenuFilter ? '⏳ ' : '';
		if (channelFilter.mode === 'all') {
			return expiringSoonMenuFilter ? '⏳ Expiring soon' : 'All Circles';
		}
		const count = channelFilter.specificIds.length;
		if (count === 0) {
			return expiringSoonMenuFilter ? '⏳ Expiring soon' : 'All Circles';
		}
		if (count === 1) {
			const ch = channels.find((c) => c.id === channelFilter.specificIds[0]);
			return `${expiringPrefix}${ch?.name ?? '1 Circle'}`;
		}
		return `${expiringPrefix}${count} Circles`;
	}, [channelFilter, channels, expiringSoonMenuFilter]);

	// Feed always excludes the current user's circles. "All" means all circles from other people.
	const allowedChannelIds = useMemo((): Set<string> => {
		const otherChannelIds = new Set(
			channels
				.filter((channel) => {
					return channel.ownerId !== currentUser?.id;
				})
				.map((channel) => {
					return channel.id;
				}),
		);

		if (channelFilter.mode === 'all' || channelFilter.specificIds.length === 0) {
			return otherChannelIds;
		}

		return new Set(
			channelFilter.specificIds.filter((id) => {
				return otherChannelIds.has(id);
			}),
		);
	}, [channelFilter.mode, channelFilter.specificIds, channels, currentUser?.id]);

	const togglePriorityFilter = useCallback((tier: PostTier) => {
		setPriorityFilter((prev) => {
			if (prev.includes(tier)) {
				return prev.filter((t) => t !== tier);
			}
			return [...prev, tier];
		});
	}, []);

	const matchesPriorityFilter = useCallback(
		(p: Post) => {
			if (priorityFilter.length === 0) return true;
			return priorityFilter.includes(p.tier ?? 'everyday');
		},
		[priorityFilter],
	);

	const channelById = useMemo(() => {
		return new Map(channels.map((channel) => {
			return [channel.id, channel] as const;
		}));
	}, [channels]);

	const isPostExpiringInFeed = useCallback((post: Post) => {
		const channel = channelById.get(post.channelId);
		if (!channel) return false;
		return isPostExpiringSoon(post.timestamp, channel.isDaily === true);
	}, [channelById]);

	const scopedFeedPosts = useMemo(() => {
		return posts.filter((p) => {
			if (p.status !== 'ready') return false;
			if (currentUser && p.authorId === currentUser.id) return false;
			if (!allowedChannelIds.has(p.channelId)) return false;
			if (!matchesPriorityFilter(p)) return false;
			if (expiringSoonMenuFilter && !isPostExpiringInFeed(p)) return false;
			if (expiringUnreactedQuickFilter) {
				if (!currentUser) return false;
				if (!isPostExpiringInFeed(p)) return false;
				if (hasUserReactedToPost(p, currentUser.id)) return false;
			}
			return true;
		});
	}, [
		allowedChannelIds,
		currentUser,
		expiringSoonMenuFilter,
		expiringUnreactedQuickFilter,
		isPostExpiringInFeed,
		matchesPriorityFilter,
		posts,
	]);

	const expiringUnreactedCount = useMemo(() => {
		if (!currentUser) return 0;
		return posts.filter((p) => {
			if (p.status !== 'ready') return false;
			if (p.authorId === currentUser.id) return false;
			if (!allowedChannelIds.has(p.channelId)) return false;
			if (!matchesPriorityFilter(p)) return false;
			if (!isPostExpiringInFeed(p)) return false;
			return !hasUserReactedToPost(p, currentUser.id);
		}).length;
	}, [allowedChannelIds, currentUser, isPostExpiringInFeed, matchesPriorityFilter, posts]);

	const sortedFeedPosts = useMemo(() => {
		return [...scopedFeedPosts].sort((a, b) => {
			return sortOrder === 'newest' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp;
		});
	}, [scopedFeedPosts, sortOrder]);
	const filteredPosts = useMemo(() => {
		return sortedFeedPosts.slice(0, displayCount);
	}, [displayCount, sortedFeedPosts]);

	// The two new-posts pills (above / below what is on screen). They count the whole sorted feed,
	// not just the loaded page, so "N new ↓" is the real total. A post is seen the moment it is
	// viewable, so while the feed is pinned to the top the posts that load in on screen count as
	// seen as they appear.
	const isFeedFiltered =
		channelFilter.mode !== 'all' || priorityFilter.length > 0 || expiringSoonMenuFilter || expiringUnreactedQuickFilter;
	const newPostPills = useNewPostsPills(sortedFeedPosts, { canAdvanceLastSeen: !isFeedFiltered });
	const { onViewableChange, markSeen } = newPostPills;
	const viewabilityConfigCallbackPairs = useMemo(
		() => [
			{
				// Half of a post on screen counts as seen. viewAreaCoveragePercentThreshold at a low value
				// over-reported (posts below the fold came back viewable at launch and were marked seen).
				viewabilityConfig: { itemVisiblePercentThreshold: 50, minimumViewTime: 250 },
				onViewableItemsChanged: ({ viewableItems }: { viewableItems: ViewToken[] }) => {
					onViewableChange(viewableItems);
				},
			},
			{
				// A post taller than two screens never shows half of itself; it counts as seen once it
				// fills most of the screen.
				viewabilityConfig: { viewAreaCoveragePercentThreshold: 90, minimumViewTime: 250 },
				onViewableItemsChanged: ({ viewableItems }: { viewableItems: ViewToken[] }) => {
					markSeen(viewableItems);
				},
			},
		],
		[markSeen, onViewableChange],
	);

	// FlashList only reports viewability when the set of visible indices changes. A post landing at
	// index 0 while the list autoscrolls to show it leaves the same indices visible, so ask for a
	// fresh report whenever the list changes or the pills could point at a post that is on screen.
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			flatListRef.current?.recomputeViewableItems();
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [filteredPosts]);

	// While pinned (see pinToTopRef), keep the list at the top as more posts load in.
	useEffect(() => {
		if (!pinToTopRef.current || filteredPosts.length === 0) {
			return undefined;
		}
		const frame = requestAnimationFrame(() => {
			flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [filteredPosts]);

	const hasMore = useMemo(() => {
		return displayCount < scopedFeedPosts.length;
	}, [displayCount, scopedFeedPosts.length]);

	const loadMore = useCallback(() => {
		if (hasMore) {
			setDisplayCount((prev) => prev + LOAD_MORE);
		}
	}, [hasMore]);

	const handleRefresh = useCallback(async () => {
		setIsRefreshing(true);
		flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
		setDisplayCount(INITIAL_PAGE);
		setIsRefreshing(false);
	}, []);

	const openFeedReactionPill = useCallback((postId: string) => {
		setActiveReactionPeelPostId((prev) => {
			if (prev === postId) {
				return null;
			}
			return postId;
		});
	}, []);

	const openFeedReactionPicker = useCallback((postId: string, tab: 'emoji' | 'gif' = 'emoji') => {
		reactionPickerOpenRef.current = true;
		setReactionTargetPostId(postId);
		setReactionPickerTab(tab);
		setReactionPickerVisible(true);

		const targetIndex = filteredPosts.findIndex((post) => {
			return post.id === postId;
		});
		if (targetIndex >= 0) {
			flatListRef.current?.scrollToIndex({
				index: targetIndex,
				animated: true,
				viewPosition: 0,
			});
		}
	}, [filteredPosts]);

	const closeFeedReactionPicker = useCallback(() => {
		reactionPickerOpenRef.current = false;
		setReactionPickerVisible(false);
		setReactionTargetPostId(null);
	}, []);

	const submitFeedReaction = useCallback(async (postId: string, emoji: string, source: 'quick' | 'picker') => {
		const userId = currentUser?.id ?? null;
		if (!userId) return;

		const targetPost = posts.find((post) => {
			return post.id === postId;
		});
		if (!targetPost) {
			addToast({ type: 'error', title: 'That post is no longer available.' });
			return;
		}

		const alreadyReactedWithEmoji = targetPost.reactions.some((reaction) => {
			return reaction.userId === userId && reaction.emoji === emoji;
		});
		if (alreadyReactedWithEmoji) return;

		const newReaction: Reaction = {
			emoji,
			userId,
			timestamp: Date.now(),
		};

		try {
			await dispatch(updatePostReactions({ postId, newReaction })).unwrap();
			track('reaction_added', { target: 'post', kind: 'emoji', source });
			if (showFeedReactionHint) {
				await markFeedReactionHintUsed();
			}
		} catch (err) {
			showError({ action: 'add your reaction', error: err, context: { postId } });
		}
	}, [
		addToast,
		currentUser?.id,
		dispatch,
		markFeedReactionHintUsed,
		posts,
		showFeedReactionHint,
	]);

	const handleFeedReactionSelectFromPill = useCallback(async (postId: string, emoji: string) => {
		setActiveReactionPeelPostId(null);
		await submitFeedReaction(postId, emoji, 'quick');
	}, [submitFeedReaction]);

	const handleFeedReactionSelect = useCallback(async (emoji: string) => {
		const targetPostId = reactionTargetPostId;
		if (!targetPostId) {
			closeFeedReactionPicker();
			return;
		}
		closeFeedReactionPicker();
		await submitFeedReaction(targetPostId, emoji, 'picker');
	}, [
		closeFeedReactionPicker,
		reactionTargetPostId,
		submitFeedReaction,
	]);

	// A GIF picked in the picker's GIF tab: reacts to the post with it (one you already used stays).
	const handleFeedGifSelect = useCallback(async (gif: GifResult) => {
		const targetPostId = reactionTargetPostId;
		const userId = currentUser?.id ?? null;
		closeFeedReactionPicker();
		if (!targetPostId || !userId) return;

		const targetPost = posts.find((post) => post.id === targetPostId);
		if (!targetPost) {
			addToast({ type: 'error', title: 'That post is no longer available.' });
			return;
		}
		const key = buildMediaReactionKey(gif.source, gif.providerId);
		if (targetPost.mediaReactions?.[userId]?.[key]) return;

		const choice = toMediaReactionChoice(gif);
		await runMediaReactionToggle(mediaReactionPendingKey(targetPostId, choice), async () => {
			try {
				const result = await dispatch(togglePostMediaReaction({ postId: targetPostId, gif: choice })).unwrap();
				if (result.added) track('reaction_added', { target: 'post', kind: 'gif', source: 'picker' });
				if (showFeedReactionHint) {
					await markFeedReactionHintUsed();
				}
			} catch (err) {
				if (isReactionInProgressRejection(err)) return;
				showError({ action: 'add your reaction', error: err, context: { postId: targetPostId } });
			}
		});
	}, [
		addToast,
		closeFeedReactionPicker,
		currentUser?.id,
		dispatch,
		markFeedReactionHintUsed,
		posts,
		reactionTargetPostId,
		runMediaReactionToggle,
		showError,
		showFeedReactionHint,
	]);

	const openFeedMediaReaction = useCallback((postId: string, key: string) => {
		setActiveReactionPeelPostId(null);
		setFeedMediaPreview({ postId, key });
	}, []);

	const closeFeedMediaReaction = useCallback(() => {
		setFeedMediaPreview(null);
	}, []);

	// The open GIF reaction, read from the live post so the sheet stays current (it closes if the
	// post or the GIF's last reaction goes away).
	const previewedFeedMediaReaction = useMemo(() => {
		if (!feedMediaPreview) return null;
		const post = posts.find((item) => item.id === feedMediaPreview.postId);
		const group = post
			? findMediaReactionGroup(post.mediaReactions, currentUser?.id ?? null, feedMediaPreview.key, fixtureGifsAllowed)
			: null;
		return post && group ? { post, group } : null;
	}, [currentUser?.id, feedMediaPreview, fixtureGifsAllowed, posts]);

	// "React with this GIF" / "Remove my reaction" in a feed GIF's sheet: the same optimistic toggle
	// (and rollback) as post detail. Hitting the 10-GIF limit says so instead.
	// Adding marks the "Quick tip" card used. That is saved at once (so closing the app right after
	// doesn't bring the card back), but hiding it would pull the list up by the card's height under
	// the person while the sheet closes. So it is hidden when the feed loses focus (below), when
	// nobody is looking at the list.
	const feedHintUsedPendingRef = useRef(false);
	useFocusEffect(
		useCallback(() => {
			return () => {
				if (feedHintUsedPendingRef.current) {
					feedHintUsedPendingRef.current = false;
					hideFeedReactionHint();
				}
			};
		}, [hideFeedReactionHint]),
	);

	// A second press of the same GIF while its write is in flight is ignored, and the sheet's button
	// shows it is working meanwhile (`useMediaReactionToggle`).
	const toggleFeedMediaReaction = useCallback((postId: string, gif: MediaReactionChoice) => {
		return runMediaReactionToggle(mediaReactionPendingKey(postId, gif), async () => {
			try {
				const result = await dispatch(togglePostMediaReaction({ postId, gif })).unwrap();
				if (result.added) track('reaction_added', { target: 'post', kind: 'gif', source: 'joined' });
				if (result.added && showFeedReactionHint) {
					feedHintUsedPendingRef.current = true;
					void rememberFeedReactionHintUsed();
				}
			} catch (err) {
				if (isReactionInProgressRejection(err)) return;
				showError({ action: 'update your reaction', error: err, context: { postId } });
			}
		});
	}, [dispatch, rememberFeedReactionHintUsed, runMediaReactionToggle, showError, showFeedReactionHint]);

	const isChannelFiltered = channelFilter.mode === 'specific' && channelFilter.specificIds.length > 0;
	const isFilterTriggerActive = isChannelFiltered || expiringSoonMenuFilter;

	const hasActiveFilters = isChannelFiltered || priorityFilter.length > 0 || expiringSoonMenuFilter || expiringUnreactedQuickFilter;
	const uploadingCount = uploadingPosts.length;
	const uploadPercentLabel = Math.round(uploadAggregateProgress * 100);
	// Every upload is waiting for a connection: say so instead of showing a stuck percentage.
	const allUploadsWaiting = uploadingCount > 0 && waitingUploadCount === uploadingCount;

	const clearFilters = useCallback(() => {
		setChannelFilter({ mode: 'all', specificIds: [] });
		setPriorityFilter([]);
		setExpiringSoonMenuFilter(false);
		setExpiringUnreactedQuickFilter(false);
	}, []);

	const handleApplyFilter = useCallback((filter: ChannelFilterState, expiringSoonOnly: boolean) => {
		setChannelFilter(filter);
		setExpiringSoonMenuFilter(expiringSoonOnly);
	}, []);

	const toggleExpiringUnreactedQuickFilter = useCallback(() => {
		setExpiringUnreactedQuickFilter((prev) => {
			return !prev;
		});
	}, []);

	useEffect(() => {
		if (expiringUnreactedCount === 0 && expiringUnreactedQuickFilter) {
			setExpiringUnreactedQuickFilter(false);
		}
	}, [expiringUnreactedCount, expiringUnreactedQuickFilter]);

	// When filters or sort order change: scroll to top, reset page, show filtering indicator
	useEffect(() => {
		if (!didRunFilterEffectRef.current) {
			didRunFilterEffectRef.current = true;
			return;
		}
		setDisplayCount(INITIAL_PAGE);
		setIsFiltering(true);
		flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
		const timer = setTimeout(() => setIsFiltering(false), FILTERING_INDICATOR_DURATION);
		return () => clearTimeout(timer);
	}, [channelFilter, priorityFilter, expiringSoonMenuFilter, expiringUnreactedQuickFilter, sortOrder]);

	useEffect(() => {
		if (!activeReactionPillPostId) return;
		const stillVisible = filteredPosts.some((post) => {
			return post.id === activeReactionPillPostId;
		});
		if (!stillVisible) {
			setActiveReactionPeelPostId(null);
		}
	}, [activeReactionPillPostId, filteredPosts]);

	// Animated bouncing dots for filter loading indicator
	useEffect(() => {
		if (isFiltering) {
			// Stop any existing animation before starting a new one
			dotLoopRef.current?.stop();
			Animated.timing(filteringOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
			const bounceDot = (scale: Animated.Value, delay: number): Animated.CompositeAnimation =>
				Animated.loop(
					Animated.sequence([
						Animated.delay(delay),
						Animated.timing(scale, { toValue: 1.5, duration: 220, useNativeDriver: true }),
						Animated.timing(scale, { toValue: 1.0, duration: 220, useNativeDriver: true }),
						Animated.delay(Math.max(0, 560 - delay)),
					]),
				);
			dotLoopRef.current = Animated.parallel([
				bounceDot(dot1Scale, 0),
				bounceDot(dot2Scale, 160),
				bounceDot(dot3Scale, 320),
			]);
			dotLoopRef.current.start();
		} else {
			Animated.timing(filteringOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start();
			dotLoopRef.current?.stop();
			dot1Scale.setValue(1);
			dot2Scale.setValue(1);
			dot3Scale.setValue(1);
		}
	}, [isFiltering]); // eslint-disable-line react-hooks/exhaustive-deps

	const scrollToTop = () => {
		flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
	};

	const animateHeader = useCallback(
		(toValue: number, duration: number) => {
			headerAnimation.current?.stop();
			headerAnimation.current = Animated.timing(headerTranslateY, {
				toValue,
				duration,
				useNativeDriver: true,
			});
			headerAnimation.current.start();
		},
		[headerTranslateY],
	);

	// Tapping a pill scrolls to the nearest unseen post on its side; the post is marked seen as it
	// appears (viewability), and the pill counts down. The top of the list scrolls to offset 0.
	const handleNewPostsAbovePress = useCallback(() => {
		const target = newPostPills.above[newPostPills.above.length - 1];
		if (!target) return;
		const index = sortedFeedPosts.findIndex((post) => post.id === target.id);
		if (index < 0) return;
		if (index === 0) {
			flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
			return;
		}
		// Scrolling up reveals the header, so land the post under it.
		if (!headerVisible.current) {
			headerVisible.current = true;
			animateHeader(0, 200);
		}
		flatListRef.current?.scrollToIndex({
			index,
			animated: true,
			viewPosition: 0,
			viewOffset: -(headerHeight + NEW_POST_SCROLL_GAP),
		});
	}, [animateHeader, headerHeight, newPostPills.above, sortedFeedPosts]);

	const handleNewPostsBelowPress = useCallback(() => {
		const target = newPostPills.below[0];
		if (!target) return;
		const index = sortedFeedPosts.findIndex((post) => post.id === target.id);
		if (index < 0) return;
		const scroll = () => {
			flatListRef.current?.scrollToIndex({
				index,
				animated: true,
				viewPosition: 0,
				viewOffset: -((headerVisible.current ? headerHeight : 0) + NEW_POST_SCROLL_GAP),
			});
		};
		if (index >= displayCount) {
			// Not loaded yet: load through it (plus a little after), then scroll once it's laid out.
			setDisplayCount(index + 3);
			requestAnimationFrame(() => requestAnimationFrame(scroll));
			return;
		}
		scroll();
	}, [displayCount, headerHeight, newPostPills.below, sortedFeedPosts]);

	const onScroll = useCallback(
		(event: NativeSyntheticEvent<NativeScrollEvent>) => {
			const currentY = event.nativeEvent.contentOffset.y;

			if (!didPrimeScrollRef.current) {
				didPrimeScrollRef.current = true;
				prevScrollY.current = currentY;
				setScrolledPast(currentY > 100);
				return;
			}

			const delta = currentY - prevScrollY.current;
			const threshold = headerHeight;

			if (isUserScrollingRef.current && Math.abs(delta) > 4 && activeReactionPillPostId && !reactionPickerOpenRef.current) {
				setActiveReactionPeelPostId(null);
			}

			// At the very top the header always shows, however the list got there (a finger, the
			// new-posts pill, or opening the app).
			if (currentY <= 0 && !headerVisible.current) {
				headerVisible.current = true;
				animateHeader(0, 150);
			} else if (isUserScrollingRef.current) {
				if (delta > 5 && currentY > threshold && headerVisible.current) {
					headerVisible.current = false;
					animateHeader(-threshold, 200);
				} else if (delta < -5 && !headerVisible.current) {
					headerVisible.current = true;
					animateHeader(0, 200);
				}
			}

			setScrolledPast(currentY > 100);
			prevScrollY.current = currentY;
		},
		[activeReactionPillPostId, animateHeader, headerHeight],
	);

	const handleSaveStatus = useCallback(
		async (status: UserStatus) => {
			// Capture the set_status task ID before dispatching so the closure
			// always has the correct value even if the component re-renders.
			const setStatusTaskId = pendingTasks.find((t) => t.type === 'set_status')?.id ?? null;
			try {
				await dispatch(saveStatus(status)).unwrap();
				addToast({ type: 'success', title: 'Status updated!' });
				setStatusModalOpen(false);

				// Auto-complete the set_status task (if it still exists) and show a
				// congratulatory toast after the action toast has faded away (~4.3s lifecycle).
				if (setStatusTaskId) {
					dispatch(completeTask(setStatusTaskId));
					setTimeout(() => {
						addToast({ type: 'success', title: 'You set your first status! 🎉 Your people can see it.' });
					}, 5000);
				}
			} catch (err) {
				showError({ action: 'set your status', error: err });
			}
		},
		[dispatch, addToast, showError, pendingTasks],
	);

	const handleClearStatus = useCallback(async () => {
		try {
			await dispatch(clearStatus()).unwrap();
			addToast({ type: 'success', title: 'Status cleared' });
			setStatusModalOpen(false);
		} catch (err) {
			showError({ action: 'clear your status', error: err });
		}
	}, [dispatch, addToast, showError]);

	const handleOpenBetaFeedbackForm = useCallback(async () => {
		const url = mobileConfig?.feedbackForm?.url ?? BETA_FEEDBACK_FORM_URL;
		try {
			await WebBrowser.openBrowserAsync('https://docs.google.com/forms/d/e/1FAIpQLSdlCsEhqR3jTusrzqYil7n_rGGn-prtgLOn_tBiJBEhUUGa4A/viewform?usp=dialog');
		} catch {
			try {
				await Clipboard.setStringAsync(url);
				addToast({ type: 'success', title: 'Could not open link, so we copied it for you.' });
			} catch {
				addToast({ type: 'error', title: 'Could not open or copy the feedback link right now.' });
			}
		}
	}, [mobileConfig, addToast]);

	const renderPost = useCallback(
		({ item }: { item: Post }) => {
			const suggestedReactionEmojis = getSuggestedReactionEmojis({
				reactions: item.reactions,
				currentUserId: currentUser?.id ?? null,
				max: 10,
				skinTone: emojiSkinTone,
			});

			return (
				<PostCard
					post={item}
					onNavigate={() => {
						setActiveReactionPeelPostId(null);
						router.push(`/(protected)/post/${item.id}`);
					}}
					onLongPress={() => openFeedReactionPill(item.id)}
					onOpenMediaReaction={openFeedMediaReaction}
					reactionPill={
						activeReactionPillPostId === item.id ? (
							<ReactionPill
								emojis={suggestedReactionEmojis}
								onSelect={(emoji) => {
									void handleFeedReactionSelectFromPill(item.id, emoji);
								}}
								onOpenGifPicker={() => openFeedReactionPicker(item.id, 'gif')}
								openGifPickerLabel='Add a GIF reaction'
								onOpenPicker={() => openFeedReactionPicker(item.id)}
								size='compact'
								highlighted
								style={styles.inlineReactionPeel}
							/>
						) : null
					}
				/>
			);
		},
		[
			activeReactionPillPostId,
			currentUser?.id,
			handleFeedReactionSelectFromPill,
			openFeedMediaReaction,
			openFeedReactionPill,
			openFeedReactionPicker,
			router,
			emojiSkinTone,
		],
	);

	// In demo mode the DemoModeBanner already consumes the top safe-area inset,
	// so the feed header only needs a small breathing-room top padding.
	const headerPaddingTop = isDemo ? 12 : insets.top + 12;

	return (
		<View style={[styles.container, { backgroundColor: theme.background }]}>
			{/* Initial loading state — show skeletons while posts haven't arrived yet */}
			{!postsLoaded ? (
				<View style={[styles.skeletonList, { paddingTop: headerHeight, paddingBottom: insets.bottom + 150 }]}>
					<SkeletonPostCard />
					<SkeletonPostCard />
					<SkeletonPostCard />
				</View>
			) : (
				/* Post List — fills the full container; paddingTop reserves space for the absolute header */
				<FlashList
					ref={flatListRef}
					data={filteredPosts}
					keyExtractor={(item) => item.id}
					renderItem={renderPost}
					viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
					onScroll={onScroll}
					onTouchStart={() => {
						pinToTopRef.current = false;
					}}
					// When someone is already at the top, show posts that arrive above instead of
					// keeping the old first post in place and hiding the new ones above the fold.
					maintainVisibleContentPosition={{ autoscrollToTopThreshold: 48 }}
					onScrollBeginDrag={() => {
						isUserScrollingRef.current = true;
					}}
					onMomentumScrollBegin={() => {
						isUserScrollingRef.current = true;
					}}
					onScrollEndDrag={(event) => {
						const velocityY = event.nativeEvent.velocity?.y ?? 0;
						if (Math.abs(velocityY) < 0.1) {
							isUserScrollingRef.current = false;
						}
					}}
					onMomentumScrollEnd={() => {
						isUserScrollingRef.current = false;
					}}
					scrollEventThrottle={16}
					contentContainerStyle={[
						styles.listContent,
						{ paddingTop: headerHeight + 12, paddingBottom: insets.bottom + 150 },
					]}
					showsVerticalScrollIndicator={false}
					onEndReached={loadMore}
					onEndReachedThreshold={0.3}
					refreshControl={
						<RefreshControl
							refreshing={isRefreshing}
							onRefresh={handleRefresh}
							tintColor={theme.primary}
							colors={[theme.primary]}
						/>
					}
					ListHeaderComponent={
						showFeedReactionHint ? (
							<View style={[styles.feedReactionHintCard, { borderColor: theme.border, backgroundColor: theme.card }]}>
								<View style={styles.feedReactionHintTextWrap}>
									<Text style={[styles.feedReactionHintTitle, { color: theme.foreground }]}>Quick tip ✨</Text>
									<Text style={[styles.feedReactionHintBody, { color: theme.mutedForeground }]}>
										Long-press any post to react right from your feed. Go ahead — give it a try!
									</Text>
								</View>
								<Pressable onPress={() => { void dismissFeedReactionHint(); }} hitSlop={8}>
									<Feather name='x' size={18} color={theme.mutedForeground} />
								</Pressable>
							</View>
						) : null
					}
					ListEmptyComponent={
						hasActiveFilters ? (
							<View style={styles.emptyState}>
								<Text style={styles.emptyEmoji}>🔍</Text>
								<Text style={[styles.emptyText, { color: theme.mutedForeground }]}>No posts match your filters.</Text>
								<Button variant='tertiary' size='sm' onPress={clearFilters} style={styles.clearFiltersButton}>
									Clear Filters
								</Button>
							</View>
						) : (
							<View style={styles.emptyState}>
								<Text style={styles.emptyEmoji}>📭</Text>
								<Text style={[styles.emptyText, { color: theme.mutedForeground }]}>
									No posts yet. Create your first post!
								</Text>
							</View>
						)
					}
					ListFooterComponent={hasMore ? <SkeletonPostCard /> : null}
				/>
			)}

			{/* Animated filtering dots — just below the sticky header */}
			<Animated.View
				style={[styles.filteringBanner, { top: headerHeight - 2, opacity: filteringOpacity }]}
				pointerEvents='none'
			>
				<Animated.View style={[styles.filteringDot, { backgroundColor: theme.primary }, dot1AnimatedStyle]} />
				<Animated.View style={[styles.filteringDot, { backgroundColor: theme.primary }, dot2AnimatedStyle]} />
				<Animated.View style={[styles.filteringDot, { backgroundColor: theme.primary }, dot3AnimatedStyle]} />
			</Animated.View>

			{/* New-posts pills — always rendered; each shows only while its side has unseen posts */}
			<NewPostsPill
				direction='above'
				posts={newPostPills.above}
				offset={headerHeight + 10}
				// Follows the header as it slides away, ending just under the status bar.
				followY={headerTranslateY.interpolate({
					inputRange: [-Math.max(headerHeight, 1), 0],
					outputRange: [insets.top - headerHeight, 0],
					extrapolate: 'clamp',
				})}
				onPress={handleNewPostsAbovePress}
			/>
			<NewPostsPill
				direction='below'
				posts={newPostPills.below}
				offset={insets.bottom + NEW_POSTS_BELOW_BOTTOM_OFFSET}
				hidden={fabExpanded}
				onPress={handleNewPostsBelowPress}
			/>

			{/* Animated header — absolute so it slides up without affecting FlashList layout */}
			<Animated.View
				style={[
					styles.headerContainer,
					{
						backgroundColor: theme.background,
						transform: [{ translateY: headerTranslateY }],
					},
				]}
				onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
			>
				{/* Header Bar */}
				<View style={[styles.headerBar, { paddingTop: headerPaddingTop }]}>
					<View style={[styles.headerSide, styles.headerSideLeft]}>
						<Pressable onPress={() => router.push('/(protected)/account')}>
							<Avatar user={currentUser} size='sm' />
						</Pressable>
						<Pressable onPress={() => router.push({ pathname: '/(protected)/post-activity', params: hasUnreadPostActivity ? { scope: 'unread' } : {} })} style={styles.headerIconBtn}>
							<PostActivityIcon hasNotification={hasUnreadPostActivity} />
						</Pressable>
					</View>
					<View style={styles.headerCenter}>
						<Text style={[styles.headerTitle, { color: theme.foreground }]}>Angelia</Text>
					</View>
					<View style={[styles.headerSide, styles.headerSideRight]}>
						<Pressable onPress={() => router.push('/(protected)/my-people')} style={styles.headerIconBtn}>
							<Feather name='users' size={22} color={theme.foreground} />
						</Pressable>
						<Pressable onPress={() => router.push('/(protected)/notifications')}>
							<BellIcon
								hasNotification={hasPendingActivity}
								hasReleaseNotice={hasNotificationSettingsNotice}
								releaseNoticeColor={NOTIFICATION_SETTINGS_NOTICE_ACCENT}
							/>
						</Pressable>
					</View>
				</View>

				{uploadingCount > 0 && (
					<Pressable
						onPress={() => router.push({ pathname: '/(protected)/post-activity', params: { scope: 'uploading' } })}
						style={[styles.uploadingBanner, { backgroundColor: theme.secondary, borderColor: theme.border }]}
					>
						<Feather name='upload-cloud' size={14} color={theme.secondaryForeground} />
						<Text style={[styles.uploadingBannerText, { color: theme.secondaryForeground }]} numberOfLines={1}>
							{allUploadsWaiting
								? WAITING_FOR_CONNECTION_BANNER
								: uploadingCount === 1
									? `Uploading 1 post... ${uploadPercentLabel}%`
									: `Uploading ${uploadingCount} posts... ${uploadPercentLabel}%`}
						</Text>
						<Feather name='chevron-right' size={14} color={theme.secondaryForeground} />
						{!allUploadsWaiting && (
							<View style={[styles.uploadingProgressTrack, { backgroundColor: `${theme.secondaryForeground}33` }]}>
								<View
									style={[
										styles.uploadingProgressFill,
										{
											backgroundColor: theme.secondaryForeground,
											width: `${uploadPercentLabel}%`,
										},
									]}
								/>
							</View>
						)}
					</Pressable>
				)}

				{/* Filters */}
				<View style={styles.filterRow}>
					<Pressable
						onPress={() => setChannelFilterOpen(true)}
						style={[
							styles.channelFilterButton,
							{
								borderColor: isFilterTriggerActive ? theme.primary : theme.border,
								backgroundColor: isFilterTriggerActive ? `${theme.primary}12` : theme.background,
							},
						]}
					>
						<Text
							style={[styles.channelFilterText, { color: isFilterTriggerActive ? theme.primary : theme.foreground }]}
							numberOfLines={1}
						>
							{channelFilterLabel}
						</Text>
						<Feather name='sliders' size={15} color={isFilterTriggerActive ? theme.primary : theme.mutedForeground} />
					</Pressable>
					<Pressable
						onPress={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
						style={[styles.sortButton, { borderColor: theme.border }]}
					>
						<Feather name={sortOrder === 'newest' ? 'arrow-down' : 'arrow-up'} size={16} color={theme.foreground} />
					</Pressable>
				</View>

				{/* Status quick filters */}
				<View style={styles.priorityFilterRow}>
					<View style={styles.priorityFilterPills}>
						{POST_TIERS.map((opt) => {
							const isActive = priorityFilter.includes(opt.value);
							return (
								<Pressable
									key={opt.value}
									onPress={() => togglePriorityFilter(opt.value)}
									style={[
										styles.priorityFilterPill,
										{
											backgroundColor: isActive
												? opt.badgeBg === 'transparent'
													? theme.primary
													: opt.badgeBg
												: theme.muted,
											borderColor: isActive
												? opt.badgeBg === 'transparent'
													? theme.primary
													: opt.badgeBg
												: theme.border,
										},
									]}
								>
									<Text style={styles.priorityFilterEmoji}>{opt.emoji}</Text>
									<Text
										style={[
											styles.priorityFilterPillText,
											{
												color: isActive
													? opt.badgeText === 'transparent'
														? theme.primaryForeground
														: opt.badgeText
													: theme.mutedForeground,
											},
										]}
									>
										{opt.label}
									</Text>
								</Pressable>
							);
						})}
					</View>
				</View>

				{hasUnreadPostActivity ? (
					<View style={styles.postActivityBannerRow}>
						<Pressable
							onPress={() => {
								router.push({
									pathname: '/(protected)/post-activity',
									params: { scope: 'unread' },
								});
							}}
							style={[styles.postActivityBanner, { backgroundColor: theme.primary }]}
						>
							<Feather name='bell' size={16} color={theme.primaryForeground} />
							<Text style={[styles.postActivityBannerText, { color: theme.primaryForeground }]}>
								{unreadPostIds.length === 1
									? 'New activity on 1 of your posts'
									: `New activity on ${unreadPostIds.length} of your posts`}
							</Text>
							<Feather name='chevron-right' size={16} color={theme.primaryForeground} />
						</Pressable>
					</View>
				) : null}

				{expiringUnreactedCount > 0 ? (
					<View style={styles.expiringFilterRow}>
						<Pressable
							onPress={toggleExpiringUnreactedQuickFilter}
							style={[
								styles.expiringFilterButton,
								{
									backgroundColor: expiringUnreactedQuickFilter ? '#FDE68A' : '#FEF3C7',
									borderColor: '#F59E0B',
								},
							]}
						>
							<Feather name='clock' size={16} color='#B45309' />
							<Text style={styles.expiringFilterText}>
								{expiringUnreactedQuickFilter
									? 'Showing soon-to-expire posts you have not reacted to ⏳'
									: `Post expiring soon — give them a look 👀`}
							</Text>
							<View style={styles.expiringFilterCount}>
								<Text style={styles.expiringFilterCountText}>{expiringUnreactedCount}</Text>
							</View>
						</Pressable>
					</View>
				) : null}

				{/* Task banner — lives inside the header so `headerHeight` includes it,
            preventing overlap with both the skeleton list and the filtering dots.
            Hidden while auto-completing tasks to prevent flicker when the count changes. */}
				{pendingTasks.length > 0 && !isAutoCompletingTasks && (
					<Pressable
						onPress={() => router.push('/(protected)/tasks')}
						style={[styles.tasksBanner, { backgroundColor: theme.tertiary }]}
					>
						<Feather name='check-square' size={16} color={theme.tertiaryForeground} />
						<Text style={[styles.tasksBannerText, { color: theme.tertiaryForeground }]}>
							{pendingTasks.length} task{pendingTasks.length !== 1 ? 's' : ''} to do — tap to see
						</Text>
						<Feather name='chevron-right' size={16} color={theme.tertiaryForeground} />
					</Pressable>
				)}
			</Animated.View>

			{/* Channel filter modal */}
			<FeedChannelFilterModal
				isOpen={channelFilterOpen}
				onClose={() => setChannelFilterOpen(false)}
				value={channelFilter}
				expiringSoonOnly={expiringSoonMenuFilter}
				onApply={handleApplyFilter}
				channels={channels}
				currentUserId={currentUser?.id}
			/>

			{/* Dim overlay when FAB expanded */}
			{fabExpanded && <Pressable style={styles.overlay} onPress={() => setFabExpanded(false)} />}

			{/* Expanded FAB actions */}
			{fabExpanded && (
				<View style={[styles.fabMenu, { bottom: insets.bottom + 92 }]}>
					{/* Set Status */}
					{(() => {
						const statusActive = isStatusActive(currentUser?.status);
						return (
							<Pressable
								style={[
									styles.fabMenuItem,
									statusActive
										? {
												backgroundColor: theme.background,
												borderWidth: 1.5,
												borderColor: theme.primary,
											}
										: { backgroundColor: theme.secondary },
								]}
								onPress={() => {
									setFabExpanded(false);
									setStatusModalOpen(true);
								}}
							>
								{statusActive ? (
									<Text style={styles.fabStatusEmoji}>{currentUser?.status?.emoji}</Text>
								) : (
									<Feather name='smile' size={18} color={theme.secondaryForeground} />
								)}
								<Text
									style={[
										styles.fabMenuLabel,
										{
											color: statusActive ? theme.foreground : theme.secondaryForeground,
										},
									]}
								>
									{statusActive ? formatTimeRemaining(currentUser?.status?.expiresAt ?? 0) : 'Status'}
								</Text>
							</Pressable>
						);
					})()}

					{/* Media (camera / gallery) */}
					<Pressable
						style={[styles.fabMenuItem, { backgroundColor: theme.secondary }]}
						onPress={() => {
							setFabExpanded(false);
							router.push('/(protected)/camera');
						}}
					>
						<Feather name='camera' size={18} color={theme.secondaryForeground} />
						<Text style={[styles.fabMenuLabel, { color: theme.secondaryForeground }]}>Camera</Text>
					</Pressable>

					{/* Compose (text post) */}
					<Pressable
						style={[styles.fabMenuItemPrimary, { backgroundColor: theme.primary }]}
						onPress={() => {
							setFabExpanded(false);
							router.push('/(protected)/post/new');
						}}
					>
						<Feather name='edit-2' size={18} color={theme.primaryForeground} />
						<Text style={[styles.fabMenuLabelPrimary, { color: theme.primaryForeground }]}>Compose</Text>
					</Pressable>
				</View>
			)}

			{/* Primary FAB — "+" */}
			<Pressable
				style={[
					styles.fab,
					{
						backgroundColor: fabExpanded ? theme.foreground : theme.primary,
						bottom: insets.bottom + 24,
					},
				]}
				onPress={() => setFabExpanded((prev) => !prev)}
			>
				<Feather
					name={fabExpanded ? 'x' : 'plus'}
					size={24}
					color={fabExpanded ? theme.background : theme.primaryForeground}
				/>
			</Pressable>

			{/* Beta feedback shortcut */}
			{!fabExpanded && (
				<Pressable
					style={[
						styles.quickGuideButton,
						{
							backgroundColor: theme.card,
							borderColor: theme.border,
							bottom: insets.bottom + 76,
						},
					]}
					onPress={() => router.push({ pathname: '/about', params: { from: 'feed' } })}
					accessibilityRole='button'
					accessibilityLabel='How Angelia works'
				>
					<Feather name='help-circle' size={16} color={theme.primary} />
				</Pressable>
			)}

			{/* Beta feedback shortcut */}
			{!fabExpanded && !isDemo && (
				<Pressable
					style={[
						styles.betaFeedbackButton,
						{
							backgroundColor: theme.card,
							borderColor: theme.border,
							bottom: insets.bottom + 24,
						},
					]}
					onPress={handleOpenBetaFeedbackForm}
					accessibilityRole='button'
					accessibilityLabel='Open beta feedback form'
				>
					<Feather name='message-square' size={16} color={theme.primary} />
					<Text style={[styles.betaFeedbackButtonText, { color: theme.foreground }]}>Beta Feedback</Text>
				</Pressable>
			)}

			{/* Scroll to Top FAB — only when feed has posts and user has scrolled past first post */}
			{!fabExpanded && scrolledPast && filteredPosts.length > 0 && (
				<Pressable
					style={[styles.scrollTopFab, { backgroundColor: theme.secondary, bottom: insets.bottom + 90 }]}
					onPress={scrollToTop}
				>
					<Feather name='arrow-up' size={18} color={theme.secondaryForeground} />
				</Pressable>
			)}

			{/* Solid background behind system nav buttons */}
			{insets.bottom > 0 && (
				<View
					style={[
						styles.bottomBar,
						{
							height: insets.bottom,
							backgroundColor: theme.background,
						},
					]}
				/>
			)}

			{/* Status modal */}
			<NowStatusModal
				visible={statusModalOpen}
				onClose={() => setStatusModalOpen(false)}
				onSave={handleSaveStatus}
				onClear={handleClearStatus}
				currentStatus={currentUser?.status}
			/>

			<OnboardingWelcomeModal
				visible={activeModal === 'onboarding'}
				onClose={closeOnboarding}
			/>
			<WhatsNewModal
				visible={activeModal === 'whatsNew'}
				entries={whatsNewEntries}
				onClose={closeWhatsNew}
			/>
			<AppVersionUpdateModal
				visible={activeModal === 'appVersion'}
				onClose={closeAppVersion}
				mobileConfig={mobileConfig}
				deviceVersion={deviceVersion}
				targetVersion={targetVersion}
			/>
			<AppMessageModal
				visible={activeModal === 'appMessage'}
				onClose={closeAppMessage}
				config={mobileConfig?.broadcastMessage ?? null}
			/>
			<FeedbackFormModal
				visible={activeModal === 'feedbackForm'}
				onClose={closeFeedbackForm}
				config={mobileConfig?.feedbackForm ?? null}
			/>
			<EmojiPicker
				visible={reactionPickerVisible}
				onSelect={handleFeedReactionSelect}
				onSelectGif={handleFeedGifSelect}
				initialTab={reactionPickerTab}
				onClose={closeFeedReactionPicker}
				variant='compact'
			/>
			<MediaReactionSheet
				visible={previewedFeedMediaReaction != null}
				group={previewedFeedMediaReaction?.group ?? null}
				currentUserId={currentUser?.id ?? null}
				ownReactions={currentUser?.id ? previewedFeedMediaReaction?.post.mediaReactions?.[currentUser.id] : undefined}
				onClose={closeFeedMediaReaction}
				pending={previewedFeedMediaReaction != null
					&& isMediaReactionPending(mediaReactionPendingKey(previewedFeedMediaReaction.post.id, previewedFeedMediaReaction.group.key))}
				onToggle={() => {
					if (previewedFeedMediaReaction) {
						void toggleFeedMediaReaction(previewedFeedMediaReaction.post.id, previewedFeedMediaReaction.group.reaction);
					}
				}}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	headerContainer: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		zIndex: 10,
	},
	headerBar: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingBottom: 10,
	},
	headerSide: {
		width: 88,
	},
	headerSideLeft: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	headerSideRight: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		justifyContent: 'flex-end',
	},
	headerIconBtn: {
		padding: 2,
	},
	headerCenter: {
		flex: 1,
		alignItems: 'center',
		gap: 2,
	},
	headerTitle: {
		fontSize: 20,
		fontWeight: '700',
		textAlign: 'center',
	},
	filterRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingBottom: 12,
		gap: 8,
	},
	channelFilterButton: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		borderWidth: 1,
		borderRadius: 8,
		paddingHorizontal: 12,
		paddingVertical: 10,
		gap: 6,
	},
	channelFilterText: {
		fontSize: 14,
		flex: 1,
	},
	sortButton: {
		width: 40,
		height: 40,
		borderRadius: 8,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	priorityFilterRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingBottom: 10,
	},
	priorityFilterPills: {
		flexDirection: 'row',
		gap: 6,
		flex: 1,
	},
	priorityFilterPill: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 14,
		borderWidth: 1,
		gap: 3,
		flex: 1,
		justifyContent: 'center',
	},
	priorityFilterEmoji: {
		fontSize: 11,
	},
	priorityFilterPillText: {
		fontSize: 11,
		fontWeight: '500',
	},
	postActivityBannerRow: {
		paddingHorizontal: 16,
		paddingBottom: 10,
	},
	postActivityBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: 10,
		paddingHorizontal: 14,
		paddingVertical: 10,
		gap: 8,
	},
	postActivityBannerText: {
		flex: 1,
		fontSize: 13,
		fontWeight: '600',
	},
	expiringFilterRow: {
		paddingHorizontal: 16,
		paddingBottom: 10,
	},
	expiringFilterButton: {
		flexDirection: 'row',
		alignItems: 'center',
		borderWidth: 1.5,
		borderRadius: 10,
		paddingHorizontal: 14,
		paddingVertical: 10,
		gap: 8,
	},
	expiringFilterText: {
		flex: 1,
		fontSize: 13,
		fontWeight: '600',
		color: '#78350F',
	},
	expiringFilterCount: {
		minWidth: 24,
		height: 24,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 7,
		backgroundColor: '#D97706',
	},
	expiringFilterCountText: {
		fontSize: 12,
		fontWeight: '700',
		color: '#FFFBEB',
	},
	listContent: {
		paddingHorizontal: 16,
	},
	feedReactionHintCard: {
		flexDirection: 'row',
		gap: 10,
		alignItems: 'flex-start',
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
		marginBottom: 10,
	},
	feedReactionHintTextWrap: {
		flex: 1,
	},
	feedReactionHintTitle: {
		fontSize: 14,
		fontWeight: '700',
		marginBottom: 2,
	},
	feedReactionHintBody: {
		fontSize: 12,
		lineHeight: 18,
	},
	emptyState: {
		alignItems: 'center',
		paddingTop: 60,
		gap: 12,
	},
	emptyEmoji: {
		fontSize: 48,
	},
	emptyTitle: {
		fontSize: 17,
		fontWeight: '600',
		textAlign: 'center',
	},
	emptyText: {
		fontSize: 15,
		textAlign: 'center',
	},
	overlay: {
		...StyleSheet.absoluteFillObject,
		backgroundColor: 'rgba(0,0,0,0.45)',
		zIndex: 10,
	},
	fabMenu: {
		position: 'absolute',
		right: 20,
		alignItems: 'flex-end',
		gap: 12,
		zIndex: 20,
	},
	fabMenuItem: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 10,
		paddingHorizontal: 16,
		borderRadius: 24,
		gap: 8,
		elevation: 4,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.2,
		shadowRadius: 3,
	},
	fabMenuLabel: {
		fontSize: 14,
		fontWeight: '600',
	},
	fabStatusEmoji: {
		fontSize: 18,
		lineHeight: 22,
	},
	fabMenuItemPrimary: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 12,
		paddingHorizontal: 20,
		borderRadius: 28,
		gap: 8,
		elevation: 6,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.25,
		shadowRadius: 4,
	},
	fabMenuLabelPrimary: {
		fontSize: 15,
		fontWeight: '700',
	},
	fab: {
		position: 'absolute',
		right: 20,
		width: 56,
		height: 56,
		borderRadius: 28,
		alignItems: 'center',
		justifyContent: 'center',
		elevation: 6,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.25,
		shadowRadius: 4,
		zIndex: 20,
	},
	betaFeedbackButton: {
		position: 'absolute',
		left: 20,
		flexDirection: 'row',
		alignItems: 'center',
		borderWidth: 1,
		borderRadius: 20,
		paddingHorizontal: 12,
		paddingVertical: 10,
		gap: 6,
		elevation: 3,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.14,
		shadowRadius: 2,
		zIndex: 20,
	},
	quickGuideButton: {
		position: 'absolute',
		left: 20,
		width: 40,
		height: 40,
		borderRadius: 20,
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 1,
		elevation: 3,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.14,
		shadowRadius: 2,
		zIndex: 20,
	},
	betaFeedbackButtonText: {
		fontSize: 13,
		fontWeight: '600',
	},
	scrollTopFab: {
		position: 'absolute',
		right: 20,
		width: 40,
		height: 40,
		borderRadius: 20,
		alignItems: 'center',
		justifyContent: 'center',
		elevation: 4,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.2,
		shadowRadius: 3,
	},
	bottomBar: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
	},
	skeletonList: {
		paddingHorizontal: 16,
	},
	filteringBanner: {
		position: 'absolute',
		left: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 8,
		gap: 8,
		zIndex: 9,
	},
	filteringDot: {
		width: 7,
		height: 7,
		borderRadius: 3.5,
	},
	inlineReactionPeel: {
		marginTop: 8,
	},
	clearFiltersButton: {
		marginTop: 4,
	},
	tasksBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 10,
		gap: 8,
		marginHorizontal: 16,
		marginBottom: 12,
	},
	tasksBannerText: {
		flex: 1,
		fontSize: 13,
		fontWeight: '600',
	},
	uploadingBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 12,
		paddingVertical: 6,
		marginHorizontal: 16,
		marginBottom: 10,
		borderRadius: 10,
		borderWidth: 1,
	},
	uploadingBannerText: {
		flex: 1,
		fontSize: 12,
		fontWeight: '600',
	},
	uploadingProgressTrack: {
		position: 'absolute',
		left: 12,
		right: 12,
		bottom: 3,
		height: 2,
		borderRadius: 999,
		overflow: 'hidden',
	},
	uploadingProgressFill: {
		height: '100%',
		borderRadius: 999,
	},
});
