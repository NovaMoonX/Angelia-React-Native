import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useNavigation, type EventArg, type NavigationAction } from '@react-navigation/native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { Feather } from '@expo/vector-icons';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Carousel } from '@/components/ui/Carousel';
import { ReactionDisplay } from '@/components/ReactionDisplay';
import { ReactionPill } from '@/components/ReactionPill';
import { UserProfileModal } from '@/components/UserProfileModal';
import { VersionLine } from '@/components/VersionLine';
import { MediaGalleryViewer } from '@/components/media/MediaGalleryViewer';
import { toGalleryItems } from '@/lib/media/galleryItems';
import { PrivateNoteModal } from '@/components/PrivateNoteModal';
import { AudioAttachmentPlayer } from '@/components/AudioAttachmentPlayer';
import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { selectPostById, selectPostAuthor, selectPostChannel } from '@/store/slices/postsSlice';
import { selectMessages, setMessages } from '@/store/slices/conversationSlice';
import { selectAllUsersMapById, selectEmojiSkinTone } from '@/store/slices/usersSlice';
import { selectChannelsRevision } from '@/store/slices/channelsSlice';
import { ensurePostLeaveSuggestionsLoaded, selectPostLeaveSuggestionsEntry } from '@/store/slices/postLeaveSuggestionsSlice';
import { usePostComments } from '@/hooks/usePostComments';
import { useClearDraftsWhenPostIsGone } from '@/hooks/useMessageDraft';
import { useDraftScopes } from '@/hooks/useDraftScopes';
import { DraftTag, withDraftLabel } from '@/components/DraftTag';
import { hasAnyPrivateNoteThreadDraft, hasConversationDraft, hasNewPrivateNoteDraft } from '@/lib/drafts';
import { usePrivateNotes } from '@/hooks/usePrivateNotes';
import { usePrivateNoteThreadsForPost } from '@/hooks/usePrivateNoteThreadsForPost';
import { usePrivateNoteUnreadForPost } from '@/hooks/usePrivateNoteUnreadForPost';
import { useSentPrivateNotes } from '@/hooks/useSentPrivateNotes';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useActionModal } from '@/hooks/useActionModal';
import { compareReactionGroupPriority, getSuggestedReactionEmojis, groupReactionsBySkinTone } from '@/lib/reaction/reaction.utils';
import { applySkinTone, emojiMatchKey } from '@/lib/emoji/skinTone';
import { getRelativeTime } from '@/lib/timeUtils';
import { getColorPair } from '@/lib/channel/channel.utils';
import { getPostAuthorName, getPostExpiryInfo, hasUserReactedToPost } from '@/lib/post/post.utils';
import { getUserDisplayName } from '@/lib/user/user.utils';
import {
	POST_TIERS,
	JOIN_CUSTOM_CIRCLE_SUGGESTIONS_SEEN_KEY,
	POST_DETAIL_UNREAD_LEAVE_WARNING_DISABLED_KEY,
} from '@/models/constants';
import { EmojiPicker } from '@/components/EmojiPicker';
import { MediaReactionRow } from '@/components/gif/MediaReactionRow';
import { MediaReactionSheet } from '@/components/gif/MediaReactionSheet';
import { mediaReactionPendingKey, useMediaReactionToggle } from '@/hooks/useMediaReactionToggle';
import { isReactionInProgressRejection } from '@/lib/reaction/reactionInProgress';
import { toMediaReactionChoice, type GifResult } from '@/lib/gif/klipy';
import { useAreFixtureGifsAllowed } from '@/hooks/useResolvedGifs';
import { buildMediaReactionKey, getMediaReactionGroups, type MediaReactionChoice } from '@/lib/reaction/mediaReaction';
import { KEYBOARD_VERTICAL_OFFSET, KEYBOARD_BEHAVIOR } from '@/constants/layout';
import { ScreenHeader } from '@/components/ScreenHeader';
import { updatePostReactions, removePostReactionEmojiForUser, deletePostAction, togglePostMediaReaction } from '@/store/actions/postActions';
import { track } from '@/lib/analytics/analytics';
import { markUserInboxReadForPost, subscribeToMessages } from '@/services/firebase/firestore';
import { dismissNotificationsByData } from '@/services/notifications';
import { CircleJoinSuggestionsModal } from '@/components/CircleJoinSuggestionsModal';
import { sendJoinRequest } from '@/store/actions/inviteActions';
import type { Reaction, MediaItem, Channel } from '@/models/types';

interface ReactionPill {
	key: string;
	emoji: string;
	count: number;
	currentUserReacted: boolean;
	currentUserVariants: string[];
	names: string[];
}

export default function PostDetailScreen() {
	const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
	const dispatch = useAppDispatch();
	const router = useRouter();
	const navigation = useNavigation();
	const { theme } = useTheme();
	const { addToast } = useToast();
	const showError = useShowError();
	const { confirm } = useActionModal();
	const insets = useSafeAreaInsets();
	const post = useAppSelector((state) => selectPostById(state, id || ''));
	// Drafts for a post that is gone (including the private-note box below) go with it.
	useClearDraftsWhenPostIsGone(id);
	const author = useAppSelector((state) => selectPostAuthor(state, post?.authorId || ''));
	const galleryItems = useMemo(() => toGalleryItems(post?.media ?? []), [post?.media]);
	const channel = useAppSelector((state) => selectPostChannel(state, post?.channelId || ''));
	const currentUser = useAppSelector((state) => state.users.currentUser);
	const isDemo = useAppSelector((state) => state.demo.isActive);
	const channelRevision = useAppSelector(selectChannelsRevision);
	const conversationMessages = useAppSelector((state) => selectMessages(state, id || ''));
	const usersMap = useAppSelector(selectAllUsersMapById);
	const emojiSkinTone = useAppSelector(selectEmojiSkinTone);
	const outgoingJoinRequests = useAppSelector((state) => state.invites.outgoing);
	const { comments: postComments } = usePostComments({ postId: id });
	const currentUserId = currentUser?.id ?? '';
	const draftScopes = useDraftScopes();
	const { width: windowWidth, fontScale } = useWindowDimensions();

	// Determine host role before hook calls (hooks must be unconditional)
	const isHost = currentUser?.id === post?.authorId;
	const { notes: privateNotes } = usePrivateNotes({
		postId: isHost ? id : null,
		hostId: isHost ? post?.authorId : null,
	});
	const { sentNotes } = useSentPrivateNotes({ postId: isHost ? null : id });
	const relevantPrivateNotes = isHost ? privateNotes : sentNotes;
	const relevantNoteIds = useMemo(() => {
		return relevantPrivateNotes.map((note) => note.id);
	}, [relevantPrivateNotes]);

	usePrivateNoteThreadsForPost({ postId: id, noteIds: relevantNoteIds });

	const {
		hasUnreadNotes: hasUnreadPrivateNotes,
		hasUnreadReplies: hasUnreadPrivateNoteReplies,
		hasUnreadActivity: hasUnreadPrivateNoteActivity,
	} = usePrivateNoteUnreadForPost({
		postId: id,
		notes: relevantPrivateNotes,
		currentUserId,
		isHost,
	});

	const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
	// The tab the full picker opens on: the pill's GIF button opens it on GIFs.
	const [emojiPickerTab, setEmojiPickerTab] = useState<'emoji' | 'gif'>('emoji');
	// The `mediaReactions` key of the GIF reaction whose full-size preview is open.
	const [mediaPreviewKey, setMediaPreviewKey] = useState<string | null>(null);
	const { run: runMediaReactionToggle, isPending: isMediaReactionPending } = useMediaReactionToggle();
	const fixtureGifsAllowed = useAreFixtureGifsAllowed();
	const [activeCarouselIndex, setActiveCarouselIndex] = useState(0);
	const [profileModalOpen, setProfileModalOpen] = useState(false);
	const [viewerIndex, setViewerIndex] = useState<number | null>(null);
	const [unlockEmoji, setUnlockEmoji] = useState<string | null>(null);
	const [noteModalVisible, setNoteModalVisible] = useState(false);
	const [seenCircleSuggestionIds, setSeenCircleSuggestionIds] = useState<string[]>([]);
	const [circleSuggestionsVisible, setCircleSuggestionsVisible] = useState(false);
	const [requestingChannelId, setRequestingChannelId] = useState<string | null>(null);
	const isRoutingAwayRef = useRef(false);
	// Tracks whether there are new conversation messages the user hasn't seen
	const inboxItems = useAppSelector((state) => state.userInbox.items);
	const inboxItemsRef = useRef(inboxItems);
	useEffect(() => {
		inboxItemsRef.current = inboxItems;
	}, [inboxItems]);

	const hasUnreadConversation = useMemo(() => {
		if (!id) return false;
		return inboxItems.some((item) => {
			return item.readAt === null
				&& item.surface === 'post_activity'
				&& item.type === 'conversation_message'
				&& 'postId' in item
				&& item.postId === id;
		});
	}, [id, inboxItems]);
	const [showUnreadLeaveModal, setShowUnreadLeaveModal] = useState(false);
	const [disableUnreadLeaveWarning, setDisableUnreadLeaveWarning] = useState(false);
	const suggestionsEntry = useAppSelector((state) => {
		return selectPostLeaveSuggestionsEntry(state, currentUser?.id ?? '', author?.id ?? '');
	});
	const suggestionsStatus = suggestionsEntry?.status ?? 'idle';
	const suggestionChannels = suggestionsEntry?.channels ?? [];

	const unreadItems = [
		hasUnreadPrivateNoteActivity ? 'new private note activity' : null,
		hasUnreadConversation ? 'new messages' : null,
	].filter((item): item is string => {
		return item != null;
	});
	const hasUnreadAuthorActivity = unreadItems.length > 0;
	const unreadItemsCopy = unreadItems.join(' and ');
	const shouldWarnBeforeLeaving = isHost && !disableUnreadLeaveWarning && hasUnreadAuthorActivity;
	const shouldReturnToPostActivity = from === 'post-activity';
	const shouldReturnToNotifications = from === 'notifications';

	// Used by the header back button — does NOT set isRoutingAwayRef so beforeRemove can intercept.
	const handleHeaderBack = useCallback(() => {
		if (shouldReturnToPostActivity) {
			router.back();
			return;
		}
		if (shouldReturnToNotifications) {
			router.dismissTo('/(protected)/notifications');
			return;
		}
		router.dismissTo('/(protected)/feed');
	}, [router, shouldReturnToNotifications, shouldReturnToPostActivity]);

	// Called after the user has finished interacting with a blocking modal (suggestions, unread warning).
	// Sets the ref so beforeRemove lets it through without intercepting again.
	const goToExitDestination = useCallback(() => {
		isRoutingAwayRef.current = true;
		handleHeaderBack();
	}, [handleHeaderBack]);

	useEffect(() => {
		if (!id || isDemo) return;
		const unsub = subscribeToMessages(id, (msgs) => {
			dispatch(setMessages({ postId: id, messages: msgs }));
		});
		return unsub;
	}, [id, dispatch, isDemo]);

	// Reactions are only marked seen after visiting post detail (not from the post-activity card).
	// Mark on focus so activity clears even if the app is closed from this screen.
	// Private notes and conversation unread state are owned by their detail screens.
	useFocusEffect(
		useCallback(() => {
			if (!currentUser?.id || !id) {
				return undefined;
			}

			void markUserInboxReadForPost(
				currentUser.id,
				inboxItemsRef.current,
				id,
				['post_reaction', 'new_post'],
			).catch(() => {});
			void dismissNotificationsByData({ type: 'new_post', postId: id }).catch(() => {});
			void dismissNotificationsByData({ type: 'post_reaction', postId: id }).catch(() => {});

			return undefined;
		}, [currentUser?.id, id]),
	);

	useEffect(() => {
		if (!currentUser?.id) {
			setDisableUnreadLeaveWarning(false);
			setSeenCircleSuggestionIds([]);
			return;
		}
		AsyncStorage.getItem(POST_DETAIL_UNREAD_LEAVE_WARNING_DISABLED_KEY(currentUser.id))
			.then((val) => {
				setDisableUnreadLeaveWarning(val === 'true');
			})
			.catch(() => {
				setDisableUnreadLeaveWarning(false);
			});
	}, [currentUser?.id]);

	useEffect(() => {
		if (!currentUser?.id) {
			setSeenCircleSuggestionIds([]);
			return;
		}
		const seenKey = JOIN_CUSTOM_CIRCLE_SUGGESTIONS_SEEN_KEY(currentUser.id);
		AsyncStorage.getItem(seenKey)
			.then((raw) => {
				if (!raw) {
					setSeenCircleSuggestionIds([]);
					return;
				}
				try {
					const parsed = JSON.parse(raw) as unknown;
					if (!Array.isArray(parsed)) {
						setSeenCircleSuggestionIds([]);
						return;
					}
					setSeenCircleSuggestionIds(parsed.filter((v): v is string => { return typeof v === 'string'; }));
				} catch {
					setSeenCircleSuggestionIds([]);
				}
			})
			.catch(() => {
				setSeenCircleSuggestionIds([]);
			});
	}, [currentUser?.id]);

	const handleCarouselIndexChange = (index: number) => {
		setActiveCarouselIndex(index);
	};

	// Group reactions by emoji (skin tones combined, like Slack), sorted by count, oldest reaction,
	// then emoji strength.
	const reactionGroups = useMemo(() => {
		if (!post || !currentUser) return [] as ReactionPill[];
		return groupReactionsBySkinTone(post.reactions, currentUser.id, emojiSkinTone)
			.sort((a, b) => {
				return compareReactionGroupPriority(a, b);
			})
			.map((group): ReactionPill => {
				const currentUserReacted = group.currentUserVariants.length > 0;
				const names = group.userIds
					.filter((userId) => userId !== currentUser.id)
					.map((userId) => getUserDisplayName(usersMap[userId], currentUser.id, userId, 'first-last-initial'));
				if (currentUserReacted) {
					names.unshift('You');
				}
				return {
					key: group.key,
					emoji: group.emoji,
					count: group.count,
					currentUserReacted,
					currentUserVariants: group.currentUserVariants,
					names,
				};
			});
	}, [post, currentUser, usersMap, emojiSkinTone]);

	const suggestedReactionEmojis = useMemo(() => {
		if (!post || !currentUser) {
			return [];
		}
		return getSuggestedReactionEmojis({
			reactions: post.reactions,
			currentUserId: currentUser.id,
			max: 12,
			skinTone: emojiSkinTone,
		});
	}, [post, currentUser, emojiSkinTone]);

	const circleSuggestions = useMemo(() => {
		const seenIdSet = new Set(seenCircleSuggestionIds);
		return suggestionChannels
			.filter((circle) => {
				if (seenIdSet.has(circle.id)) {
					return false;
				}
				return true;
			})
			.map((circle) => {
				const isRequested = outgoingJoinRequests.some((request) => {
					return request.channelId === circle.id && request.status === 'pending';
				});
				return {
					channel: circle,
					isRequested,
				};
			});
	}, [outgoingJoinRequests, seenCircleSuggestionIds, suggestionChannels]);

	// All useCallback/useEffect hooks must be before the early return — Rules of Hooks

	const handleDeletePost = useCallback(async () => {
		const ok = await confirm({
			title: 'Delete post?',
			message: 'This will permanently delete your post and cannot be undone.',
			destructive: true,
		});
		if (!ok) return;

		try {
			await dispatch(deletePostAction({ postId: post?.id ?? '' })).unwrap();
			addToast({ type: 'success', title: 'Post deleted' });
			goToExitDestination();
		} catch (err) {
			showError({ action: 'delete your post', error: err, context: { postId: post?.id ?? null } });
		}
	}, [post?.id, dispatch, addToast, showError, confirm, goToExitDestination]);

	const markCircleSuggestionsSeen = useCallback(async (channelIds: string[]) => {
		if (!currentUser || channelIds.length === 0) return;
		const seenKey = JOIN_CUSTOM_CIRCLE_SUGGESTIONS_SEEN_KEY(currentUser.id);
		const existingSeen = seenCircleSuggestionIds;
		const mergedSeen = Array.from(new Set([...existingSeen, ...channelIds]));
		setSeenCircleSuggestionIds(mergedSeen);
		await AsyncStorage.setItem(seenKey, JSON.stringify(mergedSeen)).catch(() => {});
	}, [currentUser, seenCircleSuggestionIds]);

	useEffect(() => {
		if (!id || isDemo || !currentUser || !author || !channel || !post) return;
		if (currentUser.id === author.id) return;
		if (channel.isDaily !== true) return;
		if (!hasUserReactedToPost(post, currentUser.id)) return;
		void dispatch(
			ensurePostLeaveSuggestionsLoaded({
				viewerId: currentUser.id,
				authorId: author.id,
				sourceRevision: channelRevision,
			}),
		);
	}, [author, channel, channelRevision, currentUser, dispatch, id, isDemo, post]);

	useEffect(() => {
		const unsubscribe = navigation.addListener('beforeRemove', (event: EventArg<'beforeRemove', true, { action: NavigationAction }>) => {
			// Let programmatic navigations (post-modal) pass through
			if (isRoutingAwayRef.current) return;

			// Block while unread-leave warning is visible, or trigger it
			if (shouldWarnBeforeLeaving && !showUnreadLeaveModal) {
				event.preventDefault();
				setShowUnreadLeaveModal(true);
				return;
			}
			if (showUnreadLeaveModal) { event.preventDefault(); return; }

			// Block while suggestions modal is open
			if (circleSuggestionsVisible) { event.preventDefault(); return; }

			// Show suggestions modal if ready
			if (suggestionsStatus === 'success' && circleSuggestions.length > 0) {
				event.preventDefault();
				setCircleSuggestionsVisible(true);
				return;
			}
			// Nothing to block — let navigation proceed
		});

		return unsubscribe;
	}, [
		circleSuggestions.length,
		circleSuggestionsVisible,
		navigation,
		suggestionsStatus,
		shouldWarnBeforeLeaving,
		showUnreadLeaveModal,
	]);

	const closeUnreadLeaveModal = useCallback(() => {
		setShowUnreadLeaveModal(false);
	}, []);

	const leavePostAnyway = useCallback(() => {
		setShowUnreadLeaveModal(false);
		goToExitDestination();
	}, [goToExitDestination]);

	const disableWarningAndLeave = useCallback(async () => {
		if (currentUser?.id) {
			await AsyncStorage.setItem(
				POST_DETAIL_UNREAD_LEAVE_WARNING_DISABLED_KEY(currentUser.id),
				'true',
			).catch(() => {});
			setDisableUnreadLeaveWarning(true);
		}
		leavePostAnyway();
	}, [currentUser?.id, leavePostAnyway]);

	const handleRequestJoinFromSuggestion = useCallback(
		async (suggestedChannel: Channel) => {
			if (!currentUser) return;
			setRequestingChannelId(suggestedChannel.id);
			try {
				await dispatch(
					sendJoinRequest({
						channelId: suggestedChannel.id,
						inviteCode: suggestedChannel.inviteCode ?? '',
						channelOwnerId: suggestedChannel.ownerId,
						message: '',
						via: 'post_suggestion',
					}),
				).unwrap();
				await markCircleSuggestionsSeen([suggestedChannel.id]);
				addToast({ type: 'success', title: 'Join request sent!' });
			} catch (err) {
				showError({ action: 'send your join request', error: err, context: { channelId: suggestedChannel.id } });
			} finally {
				setRequestingChannelId(null);
			}
		},
		[addToast, showError, currentUser, dispatch, markCircleSuggestionsSeen],
	);

	const handleNotInterested = useCallback(
		async (channelId: string) => {
			await markCircleSuggestionsSeen([channelId]);
		},
		[markCircleSuggestionsSeen],
	);

	const closeSuggestionModalAndLeave = useCallback(async () => {
		const remainingIds = circleSuggestions.map((item) => { return item.channel.id; });
		await markCircleSuggestionsSeen(remainingIds);
		setCircleSuggestionsVisible(false);
		goToExitDestination();
	}, [circleSuggestions, goToExitDestination, markCircleSuggestionsSeen]);

	const stayOnPage = useCallback(() => {
		setCircleSuggestionsVisible(false);
	}, []);

	// Auto-close and navigate away when all suggestions have been acted upon
	useEffect(() => {
		if (circleSuggestionsVisible && circleSuggestions.length === 0) {
			void closeSuggestionModalAndLeave();
		}
	}, [circleSuggestions.length, circleSuggestionsVisible, closeSuggestionModalAndLeave]);

	if (!post || !currentUser) {
		return (
			<View style={[styles.centered, { backgroundColor: theme.background }]}>
				<Text style={[styles.deletedPostTitle, { color: theme.foreground }]}>This post is not available</Text>
				<Text style={[styles.deletedPostBody, { color: theme.mutedForeground }]}>
					It may have been deleted by the author.
				</Text>
				<Button
					variant='outline'
					onPress={() => {
						goToExitDestination();
					}}
				>
					Back to Feed
				</Button>
				<VersionLine />
			</View>
		);
	}

	const colors = channel ? getColorPair(channel) : { backgroundColor: '#6366F1', textColor: '#FFF' };
	const channelBadgeLabel = channel?.isDaily ? 'Daily' : channel?.name;
	const tierBadgeConfig = post.tier ? POST_TIERS.find((t) => { return t.value === post.tier; }) ?? null : null;
	const showTierBadge = tierBadgeConfig != null && post.tier !== 'everyday';
	const authorName = getPostAuthorName(author, currentUser);
	const hasReacted = hasUserReactedToPost(post, currentUser.id);
	const canAccessConversation = hasReacted || isHost;
	const expiryInfo = channel != null
		? getPostExpiryInfo(post.timestamp, channel.isDaily === true)
		: null;

	// Use conversation messages count, falling back to post comments
	const messageCount = conversationMessages.filter((m) => Boolean(m.isSystem) === false).length || postComments.length;
	const showHostPrivateNotesAction = isHost && privateNotes.length > 0;
	const unreadHighlightBorderColor = '#D4A017';
	const privateNoteHighlightActive = hasUnreadPrivateNoteActivity;
	const hostPrivateNotesBorderColor = privateNoteHighlightActive
		? unreadHighlightBorderColor
		: theme.border;
	const hostPrivateNotesTextColor = privateNoteHighlightActive
		? unreadHighlightBorderColor
		: theme.mutedForeground;

	// Entries that lead to a composer holding an unsent message get a "Draft" tag.
	const hasConversationDraftTag = canAccessConversation && hasConversationDraft(draftScopes, post.id);
	const hasNewNoteDraftTag = hasNewPrivateNoteDraft(draftScopes, post.id);
	const hasNoteThreadDraftTag = hasAnyPrivateNoteThreadDraft(draftScopes, post.id);
	// A tagged pill's label barely fits beside its icon and the tag on narrow phones (iPhone SE, 375pt; about 4pt
	// spare on 390-393pt phones) or with larger text, so there the icon steps aside (an unread dot moves next to the
	// label instead).
	const tightPills = windowWidth < 400 || fontScale > 1;
	const conversationPillLabel =
		canAccessConversation && messageCount > 0
			? `${messageCount} message${messageCount !== 1 ? 's' : ''}`
			: 'Conversation';

	const visitorSentNotesLabel = (() => {
		const base = `Your ${sentNotes.length} note${sentNotes.length !== 1 ? 's' : ''}`;
		if (hasUnreadPrivateNoteReplies) {
			return `${base} · New reply`;
		}
		return base;
	})();

	const handleReaction = async (emoji: string, source: 'quick' | 'picker' | 'joined') => {
		// Prevent adding the same reaction twice
		const alreadyReactedWithEmoji = post.reactions.some((r) => r.userId === currentUser.id && r.emoji === emoji);
		if (alreadyReactedWithEmoji) return;
		// Skin tones of one emoji are one reaction: picking 👍🏿 replaces your 👍🏾.
		const key = emojiMatchKey(emoji);
		const otherTones = Array.from(new Set(
			post.reactions
				.filter((r) => r.userId === currentUser.id && emojiMatchKey(r.emoji) === key)
				.map((r) => r.emoji),
		));
		for (const variant of otherTones) {
			await handleRemoveSingleEmojiReaction(variant);
		}
		const newReaction: Reaction = { emoji, userId: currentUser.id, timestamp: Date.now() };

		try {
			await dispatch(updatePostReactions({ postId: post.id, newReaction })).unwrap();
			track('reaction_added', { target: 'post', kind: 'emoji', source });
		} catch (err) {
			showError({ action: 'add your reaction', error: err, context: { postId: post.id } });
		}
	};

	// "React with this GIF" / "Remove my reaction" in a GIF's sheet (a tap on the chip opens the sheet), or a GIF picked in the picker.
	const handleToggleMediaReaction = (gif: MediaReactionChoice, source: 'picker' | 'joined' = 'joined') => {
		return runMediaReactionToggle(mediaReactionPendingKey(post.id, gif), async () => {
			try {
				const result = await dispatch(togglePostMediaReaction({ postId: post.id, gif })).unwrap();
				if (result.added) track('reaction_added', { target: 'post', kind: 'gif', source });
			} catch (err) {
				if (isReactionInProgressRejection(err)) return;
				showError({ action: 'update your reaction', error: err, context: { postId: post.id } });
			}
		});
	};

	// A GIF picked in the picker's GIF tab; picking one you already used keeps it.
	const handleSelectGif = (gif: GifResult) => {
		setEmojiPickerVisible(false);
		const key = buildMediaReactionKey(gif.source, gif.providerId);
		if (post.mediaReactions?.[currentUser.id]?.[key]) return;
		void handleToggleMediaReaction(toMediaReactionChoice(gif), 'picker');
	};

	const mediaReactionGroups = getMediaReactionGroups(post.mediaReactions, currentUser.id, fixtureGifsAllowed);
	const previewedMediaReaction = mediaPreviewKey
		? mediaReactionGroups.find((group) => group.key === mediaPreviewKey) ?? null
		: null;

	const handleReactionGroupPress = async (group: ReactionPill) => {
		void Haptics.selectionAsync().catch(() => {});
		if (group.currentUserReacted) {
			for (const variant of group.currentUserVariants) {
				await handleRemoveSingleEmojiReaction(variant);
			}
			return;
		}
		// Joining someone's 👍🏿 adds 👍 in your own tone.
		await handleReaction(applySkinTone(group.emoji, emojiSkinTone), 'joined');
	};

	const handleRemoveSingleEmojiReaction = async (emoji: string) => {
		try {
			await dispatch(removePostReactionEmojiForUser({ postId: post.id, userId: currentUser.id, emoji })).unwrap();
		} catch (err) {
			showError({ action: 'remove your reaction', error: err, context: { postId: post.id } });
		}
	};

	return (
		<View style={{ flex: 1 }}>
			<ScreenHeader
			title="Post"
			onBack={handleHeaderBack}
			rightAction={
				isHost ? (
					<View style={styles.headerActions}>
						<Pressable
							onPress={() => {
								router.push({ pathname: '/(protected)/post/new', params: { editPostId: post.id } });
							}}
							hitSlop={8}
							style={styles.headerActionButton}
						>
							<Feather name='edit-3' size={20} color={theme.foreground} />
						</Pressable>
						<Pressable onPress={handleDeletePost} hitSlop={8} style={styles.headerActionButton}>
							<Feather name='trash-2' size={20} color='#EF4444' />
						</Pressable>
					</View>
				) : undefined
			}
		/>
			<KeyboardAvoidingView
				style={{ flex: 1 }}
				behavior={KEYBOARD_BEHAVIOR}
				keyboardVerticalOffset={KEYBOARD_VERTICAL_OFFSET}
			>
			<ScrollView
				style={{ flex: 1, backgroundColor: theme.background }}
				contentContainerStyle={[
					styles.content,
					{
						paddingTop: 0,
						paddingBottom: insets.bottom + 160,
					},
				]}
				keyboardShouldPersistTaps='handled'
			>
				{showTierBadge && tierBadgeConfig && (
					<View style={[styles.priorityBanner, { backgroundColor: tierBadgeConfig.badgeBg }]}> 
						<Text style={styles.priorityBannerEmoji}>{tierBadgeConfig.emoji}</Text>
						<Text style={[styles.priorityBannerText, { color: tierBadgeConfig.badgeText }]}> 
							{tierBadgeConfig.label}
						</Text>
					</View>
				)}

				{/* Post Header */}
				<View style={styles.header}>
					<Pressable
						onPress={
							author && currentUser && author.id !== currentUser.id ? () => setProfileModalOpen(true) : undefined
						}
					>
						<Avatar
							user={author}
							size='md'
						/>
					</Pressable>
					<View style={styles.headerText}>
						<Text style={[styles.authorName, { color: theme.foreground }]}>{authorName}</Text>
						<View style={styles.headerMeta}>
							<Text style={[styles.timestamp, { color: theme.mutedForeground }]}>
								{getRelativeTime(post.timestamp)}
							</Text>
							{isHost && post.lastEditedAt != null && (
								<Text style={[styles.editedTimestamp, { color: theme.mutedForeground }]}>
									{`Last edited: ${new Date(post.lastEditedAt).toLocaleString()}`}
								</Text>
							)}
							{expiryInfo != null && (
								<Text style={styles.expiryBadge}>
									{expiryInfo.daysLeft === 0 ? '⏳ Going away today' : `⏳ ${expiryInfo.daysLeft}d left`}
								</Text>
							)}
						</View>
					</View>
					<View style={styles.badgesColumn}>
						{channel && (
							<Badge
								style={{
									backgroundColor: colors.backgroundColor,
									borderColor: colors.backgroundColor,
								}}
								textStyle={{ color: colors.textColor }}
							>
								{channelBadgeLabel}
							</Badge>
						)}
					</View>
				</View>

				{/* Post Content */}
				{post.text ? <Text selectable={true} style={[styles.postText, { color: theme.foreground }]}>{post.text}</Text> : null}

				{/* Media */}
				{post.media && post.media.length > 0 ? (
					post.media.length === 1 ? (
						<MediaCard
							item={post.media[0]}
							style={styles.singleMedia}
							isActive
							onOpen={() => setViewerIndex(0)}
						/>
					) : (
						<Carousel style={{ borderRadius: 12 }} onIndexChange={handleCarouselIndexChange}>
							{post.media.map((item, index) => (
								<MediaCard
									key={`media-${index}`}
									item={item}
									style={styles.carouselMedia}
									isActive={index === activeCarouselIndex}
									onOpen={() => setViewerIndex(index)}
								/>
							))}
						</Carousel>
					)
				) : null}

				{/* Reactions — inline Slack-like layout */}
				<View style={styles.reactionsSection}>
					{reactionGroups.length > 0 ? (
						<View style={styles.reactionGroups}>
							{reactionGroups.map((group) => (
								<ReactionDisplay
									key={group.key}
									emoji={group.emoji}
									count={group.count}
									names={group.names}
									currentUserReacted={group.currentUserReacted}
									onClick={() => {
										void handleReactionGroupPress(group);
									}}
								/>
							))}
						</View>
					) : mediaReactionGroups.length === 0 ? (
						<View style={styles.emptyReactionsContainer}>
							<Text style={[styles.emptyReactionsText, { color: theme.mutedForeground }]}>
								{isHost
									? 'No reactions just yet!'
									: 'No reactions yet — be the first to react! 🎉'}
							</Text>
						</View>
					) : null}
					<MediaReactionRow
						reactions={post.mediaReactions}
						currentUserId={currentUser.id}
						onOpen={setMediaPreviewKey}
						style={styles.mediaReactionRow}
					/>
				</View>

				{/* Visitor: sent notes badge — navigates to sender notes screen */}
				{!isHost && sentNotes.length > 0 && (
					<Pressable
						style={[
							styles.sentNotesBadge,
							{
								backgroundColor: theme.card,
								borderColor: privateNoteHighlightActive
									? unreadHighlightBorderColor
									: theme.border,
							},
						]}
						accessibilityLabel={withDraftLabel(visitorSentNotesLabel, hasNoteThreadDraftTag)}
						onPress={() =>
							router.push({
								pathname: '/(protected)/private-notes-sender/[postId]',
								params: { postId: post.id },
							})
						}
					>
						<View style={styles.secondaryActionIconWrap}>
							<Feather
								name='mail'
								size={16}
								color={privateNoteHighlightActive ? unreadHighlightBorderColor : theme.mutedForeground}
							/>
							{hasUnreadPrivateNoteActivity && (
								<View style={[styles.unreadDot, { backgroundColor: '#EF4444' }]} />
							)}
						</View>
						<View style={styles.sentNotesLabelRow}>
							<Text
								style={[
									styles.sentNotesBadgeText,
									{
										color: privateNoteHighlightActive
											? unreadHighlightBorderColor
											: theme.mutedForeground,
									},
								]}
							>
								{visitorSentNotesLabel}
							</Text>
							{hasNoteThreadDraftTag ? <DraftTag /> : null}
						</View>
						<Feather
							name='chevron-right'
							size={14}
							color={privateNoteHighlightActive ? unreadHighlightBorderColor : theme.mutedForeground}
						/>
					</Pressable>
				)}
			</ScrollView>

			{/* Bottom bar — emoji pill + discreet actions */}
			<View style={styles.bottomBarContainer}>
				<ReactionPill
					emojis={suggestedReactionEmojis}
					onSelect={(emoji) => {
						void handleReaction(emoji, 'quick');
					}}
					onOpenGifPicker={() => {
						setEmojiPickerTab('gif');
						setEmojiPickerVisible(true);
					}}
					openGifPickerLabel='Add a GIF reaction'
					onOpenPicker={() => {
						setEmojiPickerTab('emoji');
						setEmojiPickerVisible(true);
					}}
					highlighted={hasReacted}
				/>

				<View style={styles.secondaryActionsRow}>
					{!isHost && (
						<Pressable
							style={[
								styles.secondaryAction,
								hasNewNoteDraftTag && styles.secondaryActionWithDraft,
								{ backgroundColor: theme.card, borderColor: theme.border },
							]}
							accessibilityLabel={withDraftLabel('Private Note', hasNewNoteDraftTag)}
							onPress={() => setNoteModalVisible(true)}
						>
							<View style={styles.secondaryActionContent}>
								{tightPills && hasNewNoteDraftTag ? null : <Feather name='mail' size={15} color={theme.mutedForeground} />}
								<View style={styles.secondaryActionLabelRow}>
									<Text
										style={[styles.secondaryActionText, styles.secondaryActionLabel, { color: theme.mutedForeground }]}
										numberOfLines={1}
									>
										Private Note
									</Text>
									{hasNewNoteDraftTag ? <DraftTag dotAtLargeText /> : null}
								</View>
							</View>
						</Pressable>
					)}

					{showHostPrivateNotesAction && (
						<Pressable
							style={[
								styles.secondaryAction,
								hasNoteThreadDraftTag && styles.secondaryActionWithDraft,
								{ backgroundColor: theme.card, borderColor: hostPrivateNotesBorderColor },
							]}
							accessibilityLabel={withDraftLabel(`Private Notes (${privateNotes.length})`, hasNoteThreadDraftTag)}
							onPress={() =>
								router.push({
									pathname: '/(protected)/private-notes-host/[postId]',
									params: { postId: post.id },
								})
							}
						>
							<View style={styles.secondaryActionContent}>
								{tightPills && hasNoteThreadDraftTag ? (
									hasUnreadPrivateNoteActivity && <View style={[styles.inlineUnreadDot, { backgroundColor: '#EF4444' }]} />
								) : (
									<View style={styles.secondaryActionIconWrap}>
										<Feather name='mail' size={15} color={hostPrivateNotesTextColor} />
										{hasUnreadPrivateNoteActivity && (
											<View style={[styles.unreadDot, { backgroundColor: '#EF4444' }]} />
										)}
									</View>
								)}
								<View style={styles.secondaryActionLabelRow}>
									<Text
										style={[styles.secondaryActionText, styles.secondaryActionLabel, { color: hostPrivateNotesTextColor }]}
										numberOfLines={1}
									>
										{/* Beside the tag the count fits only on the widest phones (Pro Max/Plus, 428pt+, normal text); the
										    mockup on a 402pt phone read "Private Not… Draft". Elsewhere it's dropped while tagged. */}
										{hasNoteThreadDraftTag && !(windowWidth >= 428 && fontScale <= 1) ? 'Private Notes' : `Private Notes (${privateNotes.length})`}
									</Text>
									{hasNoteThreadDraftTag ? <DraftTag dotAtLargeText /> : null}
								</View>
							</View>
						</Pressable>
					)}

					<Pressable
						style={[
							styles.secondaryAction,
							hasConversationDraftTag && styles.secondaryActionWithDraft,
							{
								backgroundColor: theme.card,
								borderColor: theme.border,
								opacity: canAccessConversation ? 1 : 0.55,
							},
						]}
						accessibilityLabel={withDraftLabel(conversationPillLabel, hasConversationDraftTag)}
						onPress={
							canAccessConversation
								? () =>
										router.push({
											pathname: '/(protected)/conversation',
											params: { postId: post.id },
										})
								: undefined
						}
						disabled={!canAccessConversation}
					>
						<View style={styles.secondaryActionContent}>
							{tightPills && hasConversationDraftTag ? (
								hasUnreadConversation && <View style={[styles.inlineUnreadDot, { backgroundColor: '#EF4444' }]} />
							) : (
								<View style={styles.secondaryActionIconWrap}>
									<Feather
										name={canAccessConversation ? 'message-circle' : 'lock'}
										size={15}
										color={theme.mutedForeground}
									/>
									{canAccessConversation && hasUnreadConversation && (
										<View style={[styles.unreadDot, { backgroundColor: '#EF4444' }]} />
									)}
								</View>
							)}
							<View style={styles.secondaryActionLabelRow}>
								<Text
									style={[styles.secondaryActionText, styles.secondaryActionLabel, { color: theme.mutedForeground }]}
									numberOfLines={1}
								>
									{conversationPillLabel}
								</Text>
								{hasConversationDraftTag ? <DraftTag dotAtLargeText /> : null}
							</View>
						</View>
					</Pressable>

	
				</View>
			</View>

			<CircleJoinSuggestionsModal
				isOpen={circleSuggestionsVisible}
				authorName={author?.firstName ?? 'their'}
				items={circleSuggestions}
				requestingChannelId={requestingChannelId}
				onRequestJoin={handleRequestJoinFromSuggestion}
				onNotInterested={handleNotInterested}
				onLeavePage={closeSuggestionModalAndLeave}
				onStayHere={stayOnPage}
			/>

			<EmojiPicker
				visible={emojiPickerVisible}
				onSelect={(emoji) => {
					handleReaction(emoji, 'picker');
					setEmojiPickerVisible(false);
				}}
				onSelectGif={handleSelectGif}
				initialTab={emojiPickerTab}
				onClose={() => setEmojiPickerVisible(false)}
			/>

			<MediaReactionSheet
				visible={previewedMediaReaction != null}
				group={previewedMediaReaction}
				currentUserId={currentUser.id}
				ownReactions={post.mediaReactions?.[currentUser.id]}
				onClose={() => setMediaPreviewKey(null)}
				pending={previewedMediaReaction != null && isMediaReactionPending(mediaReactionPendingKey(post.id, previewedMediaReaction.key))}
				onToggle={() => {
					if (previewedMediaReaction) void handleToggleMediaReaction(previewedMediaReaction.reaction);
				}}
			/>

			{!isHost && post.authorId && (
				<PrivateNoteModal
					visible={noteModalVisible}
					onClose={() => setNoteModalVisible(false)}
					postId={post.id}
					postAuthorId={post.authorId}
					authorFirstName={author?.firstName}
				/>
			)}

			<UserProfileModal visible={profileModalOpen} onClose={() => setProfileModalOpen(false)} user={author} />

			<Modal
				visible={showUnreadLeaveModal}
				transparent
				animationType='fade'
				onRequestClose={closeUnreadLeaveModal}
			>
				<View style={styles.unreadLeaveModalOverlay}>
					<Pressable style={StyleSheet.absoluteFill} onPress={closeUnreadLeaveModal} />
					<View style={[styles.unreadLeaveModalCard, { backgroundColor: theme.card, borderColor: theme.border }]}> 
						<Text style={[styles.unreadLeaveModalTitle, { color: theme.foreground }]}>Before you leave…</Text>
						<Text style={[styles.unreadLeaveModalBody, { color: theme.mutedForeground }]}> 
							You still have {unreadItemsCopy} marked with the red indicator dot on this post.
						</Text>
						<Text style={[styles.unreadLeaveModalBody, { color: theme.mutedForeground }]}> 
							Stay here to review them now, or exit this post anyway.
						</Text>
						<View style={styles.unreadLeaveModalActions}>
							<Button variant='outline' onPress={closeUnreadLeaveModal}>Look at now</Button>
							<Button variant='secondary' onPress={leavePostAnyway}>Exit Post Anyway</Button>
							<Pressable style={styles.unreadLeaveDontShowWrap} onPress={() => { void disableWarningAndLeave(); }} hitSlop={8}>
								<Text style={[styles.unreadLeaveDontShowText, { color: theme.mutedForeground }]}>Don't show this again</Text>
							</Pressable>
						</View>
					</View>
				</View>
			</Modal>

			{/* Solid background behind system nav buttons */}
			{insets.bottom > 0 && (
				<View
					style={{
						height: insets.bottom,
						backgroundColor: theme.background,
					}}
				/>
			)}

			{/* Full-screen media viewer */}
			{viewerIndex !== null && galleryItems.length > 0 && (
				<MediaGalleryViewer
					items={galleryItems}
					initialIndex={viewerIndex}
					visible
					onClose={() => setViewerIndex(null)}
				/>
			)}
		</KeyboardAvoidingView>
		</View>
	);
}

const styles = StyleSheet.create({
	content: {
		paddingHorizontal: 20,
		paddingBottom: 20,
	},
	centered: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
		paddingHorizontal: 20,
		gap: 10,
	},
	deletedPostTitle: {
		fontSize: 18,
		fontWeight: '700',
		textAlign: 'center',
	},
	deletedPostBody: {
		fontSize: 14,
		textAlign: 'center',
		lineHeight: 20,
		marginBottom: 4,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 12,
		marginBottom: 16,
	},
	headerText: {
		flex: 1,
		marginLeft: 12,
	},
	headerMeta: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		flexWrap: 'wrap',
	},
	headerActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 20,
	},
	headerActionButton: {
		paddingHorizontal: 2,
	},
	priorityBanner: {
		marginTop: 0,
		marginHorizontal: -20,
		marginBottom: 12,
		paddingVertical: 6,
		paddingHorizontal: 20,
		borderRadius: 0,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
	},
	priorityBannerEmoji: {
		fontSize: 13,
	},
	priorityBannerText: {
		fontSize: 12,
		fontWeight: '600',
		letterSpacing: 0.2,
		textAlign: 'center',
	},
	badgesColumn: {
		alignItems: 'flex-end',
		gap: 6,
	},
	authorName: {
		fontSize: 16,
		fontWeight: '600',
	},
	timestamp: {
		fontSize: 13,
	},
	editedTimestamp: {
		fontSize: 12,
		fontWeight: '500',
	},
	expiryBadge: {
		fontSize: 12,
		color: '#92400E',
		fontWeight: '500',
	},
	postText: {
		fontSize: 15,
		lineHeight: 22,
		marginBottom: 16,
	},
	singleMedia: {
		width: '100%',
		height: 250,
		borderRadius: 12,
		overflow: 'hidden',
		marginBottom: 16,
	},
	carouselMedia: {
		width: '100%',
		height: 250,
		overflow: 'hidden',
	},
	audioContainer: {
		position: 'relative',
		backgroundColor: '#0F172A',
		alignItems: 'center',
		justifyContent: 'flex-start',
		paddingTop: 14,
		paddingBottom: 8,
	},
	audioPlayerWrap: {
		width: '94%',
	},
	videoContainer: {
		backgroundColor: '#1a1a1a',
	},
	videoPlaceholder: {
		...StyleSheet.absoluteFillObject,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(0,0,0,0.45)',
		gap: 6,
	},
	videoPlaceholderOverlay: {
		backgroundColor: 'rgba(0,0,0,0.35)',
	},
	watchVideoText: {
		color: '#FFF',
		fontSize: 14,
		fontWeight: '700',
		letterSpacing: 0.5,
	},
	captionBadge: {
		position: 'absolute',
		bottom: 6,
		right: 6,
		backgroundColor: 'rgba(0,0,0,0.6)',
		borderRadius: 10,
		width: 22,
		height: 22,
		alignItems: 'center',
		justifyContent: 'center',
	},
	reactionsSection: {
		marginTop: 16,
	},
	reactionGroups: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	// The GIF reactions sit under the emoji chips with the same 8pt gap.
	mediaReactionRow: {
		gap: 8,
		paddingTop: 8,
	},
	bottomBarContainer: {
		marginHorizontal: 12,
		marginBottom: 6,
	},
	emptyReactionsContainer: {
		paddingVertical: 32,
		paddingHorizontal: 16,
		alignItems: 'center',
	},
	emptyReactionsText: {
		fontSize: 15,
		textAlign: 'center',
		lineHeight: 22,
	},
	privateNotesBadge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		marginTop: 20,
		borderWidth: 1,
		borderRadius: 12,
		paddingVertical: 12,
		paddingHorizontal: 14,
	},
	privateNotesBadgeLeft: {
		position: 'relative',
	},
	// The unread dot beside a tagged pill's label when its icon steps aside (narrow phones).
	inlineUnreadDot: {
		width: 8,
		height: 8,
		borderRadius: 4,
	},
	unreadDot: {
		position: 'absolute',
		top: -3,
		right: -3,
		width: 8,
		height: 8,
		borderRadius: 4,
	},
	privateNotesBadgeText: {
		flex: 1,
		fontSize: 14,
		fontWeight: '500',
	},
	// ── Visitor: sent notes badge (in scroll area) ───────────────────────────────
	sentNotesBadge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		marginTop: 20,
		borderWidth: 1,
		borderRadius: 12,
		paddingVertical: 12,
		paddingHorizontal: 14,
	},
	sentNotesLabelRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	sentNotesBadgeText: {
		flexShrink: 1,
		fontSize: 14,
		fontWeight: '500',
	},
	secondaryActionsRow: {
		flexDirection: 'row',
		gap: 8,
		marginTop: 8,
	},
	secondaryAction: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 1,
		borderRadius: 999,
		paddingVertical: 11,
		paddingHorizontal: 12,
	},
	// A pill showing the "Draft" tag gives up 4pt of side padding per side so its label still fits.
	secondaryActionWithDraft: {
		paddingHorizontal: 8,
	},
	secondaryActionContent: {
		flexShrink: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
	},
	unreadLeaveModalOverlay: {
		...StyleSheet.absoluteFillObject,
		justifyContent: 'center',
		paddingHorizontal: 20,
		backgroundColor: 'rgba(0,0,0,0.45)',
	},
	unreadLeaveModalCard: {
		borderWidth: 1,
		borderRadius: 16,
		paddingHorizontal: 16,
		paddingVertical: 14,
		gap: 8,
	},
	unreadLeaveModalTitle: {
		fontSize: 18,
		fontWeight: '700',
	},
	unreadLeaveModalBody: {
		fontSize: 14,
		lineHeight: 20,
	},
	unreadLeaveModalActions: {
		marginTop: 4,
		gap: 8,
	},
	unreadLeaveDontShowWrap: {
		marginTop: 10,
	},
	unreadLeaveDontShowText: {
		textAlign: 'center',
		fontSize: 13,
		fontWeight: '500',
		textDecorationLine: 'underline',
	},
	secondaryActionIconWrap: {
		position: 'relative',
		width: 18,
		alignItems: 'center',
	},
	secondaryActionText: {
		fontSize: 14,
		fontWeight: '500',
	},
	// A label (and the "Draft" tag after it) shrinks with an ellipsis before it can push the pill wider.
	secondaryActionLabelRow: {
		flexShrink: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	secondaryActionLabel: {
		flexShrink: 1,
	},
});

// ── MediaCard ────────────────────────────────────────────────────────────────

function MediaCard({ item, style, isActive = true, onOpen }: { item: MediaItem; style: object; isActive?: boolean; onOpen: () => void }) {
	if (item.type === 'audio') {
		return (
			<Pressable style={[style, styles.audioContainer]} onPress={onOpen}>
				<View style={styles.audioPlayerWrap}>
					<AudioAttachmentPlayer uri={item.url} title={item.title} isActive={isActive} variant='full' />
				</View>
				{!!item.caption && (
					<View style={styles.captionBadge}>
						<Feather name='file-text' size={10} color='#FFF' />
					</View>
				)}
			</Pressable>
		);
	}

	if (item.type === 'video') {
		return (
			<Pressable style={[style, styles.videoContainer]} onPress={onOpen}>
				{item.thumbnailUrl ? (
					<Image source={{ uri: item.thumbnailUrl }} style={StyleSheet.absoluteFill} contentFit='cover' />
				) : null}
				<View style={[styles.videoPlaceholder, item.thumbnailUrl && styles.videoPlaceholderOverlay]}>
					<Feather name='play-circle' size={48} color='#FFF' />
					{!item.thumbnailUrl && <Text style={styles.watchVideoText}>Watch Video</Text>}
				</View>
				{!!item.caption && (
					<View style={styles.captionBadge}>
						<Feather name='file-text' size={10} color='#FFF' />
					</View>
				)}
			</Pressable>
		);
	}

	return (
		<Pressable onPress={onOpen} style={{ position: 'relative' }}>
			<Image source={{ uri: item.url }} style={style} contentFit='cover' />
			{!!item.caption && (
				<View style={styles.captionBadge}>
					<Feather name='file-text' size={10} color='#FFF' />
				</View>
			)}
		</Pressable>
	);
}
