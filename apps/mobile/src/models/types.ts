export type AvatarPreset =
  | 'astronaut' | 'moon' | 'star' | 'galaxy' | 'nebula' | 'planet'
  | 'cosmic-cat' | 'dream-cloud' | 'rocket' | 'constellation' | 'comet' | 'twilight'
  | 'aurora' | 'supernova' | 'lunar-moth' | 'satellite' | 'alien' | 'black-hole';

export interface UserStatus {
  emoji: string;
  text: string;
  updatedAt: number;
  expiresAt: number;
}

/**
 * Public profile — readable by any authenticated user.
 * Stored at `usersPublic/{uid}`.
 */
export interface UserPublic {
  id: string;
  firstName: string;
  lastName: string;
  avatar: AvatarPreset;
  /** Firebase Storage download URL for a custom profile photo. When set, takes precedence over `avatar`. */
  avatarUrl: string | null;
  joinedAt: number;
}

/**
 * Private profile — readable by other users (e.g. connected users / channel members).
 * Stored at `usersPrivate/{uid}`.
 */
export interface UserPrivate {
  email: string;
  funFact: string;
  status: UserStatus | null;
}

/**
 * Secret profile — readable only by the user themselves.
 * Stored at `usersSecret/{uid}`.
 */
export type EmojiSkinTone = 'light' | 'medium-light' | 'medium' | 'medium-dark' | 'dark';

export interface UserSecret {
  accountProgress: {
    signUpComplete: boolean;
    emailVerified: boolean;
    dailyChannelCreated: boolean;
    onboardingComplete: boolean;
  };
  customChannelCount: number;
  /** Preferred emoji skin tone for reactions and pickers; `null` = default yellow. Owner-only (usersSecret). */
  emojiSkinTone: EmojiSkinTone | null;
  /**
   * Highest app version whose "What's new" the user has seen or skipped (e.g. "1.0.10").
   * New accounts start at the version they signed up on; `null` = never recorded (existing accounts).
   * Owner-only (usersSecret), so it follows the account across devices.
   */
  lastSeenWhatsNewVersion: string | null;
}

/** One line in a "What's new" release: keep titles short and friendly. */
export interface WhatsNewEntry {
  emoji: string;
  title: string;
  description?: string;
}

/** What shipped in one app version. See `src/constants/whatsNew.ts` for the rules. */
export interface WhatsNewRelease {
  /** Semantic version, matching `APP_VERSION` when it ships (e.g. "1.0.10"). */
  version: string;
  /** Release date, `YYYY-MM-DD`. Used for the 90-day cutoff on the combined modal. */
  date: string;
  /** Whether the "What's new" modal fires for this release. The Account history lists every release. */
  showModal: boolean;
  /** At most 5 entries; bug fixes get at most one combined "Fixes and polish" line. */
  entries: WhatsNewEntry[];
}

/**
 * Merged user type used internally in Redux state.
 * Combines all three Firestore sub-documents into a single in-memory shape.
 */
export interface User extends UserPublic, UserPrivate, UserSecret {}

export type NewUser = Omit<User, 'joinedAt' | 'accountProgress' | 'customChannelCount' | 'status' | 'emojiSkinTone' | 'lastSeenWhatsNewVersion'>;

export interface FcmTokenEntry {
  /** Stable per-device ID stored locally in AsyncStorage. */
  deviceId: string;
  /** FCM registration token. */
  token: string;
  /** Human-friendly device name from expo-device (e.g. "iPhone 15 Pro"). */
  deviceName?: string;
}

export interface NotificationSettings {
  fcmTokens: FcmTokenEntry[];
  dailyPrompt: {
    enabled: boolean;
    /** Hour of day (0–23) in the user's chosen timezone. Default: 12 (noon). */
    hour: number;
    /** Minute (0–59) within the hour. Default: 0. */
    minute: number;
  };
  /**
   * Evening wind-down prompt. Fires 1 hour before the user's active period ends.
   * Defaults to 1 hour before the activeEnd hour (e.g. 21:00 for an 8–22 schedule).
   */
  windDownPrompt: {
    enabled: boolean;
    /** Hour of day (0–23) in the user's chosen timezone. Default: 17. */
    hour: number;
    /** Minute (0–59). Default: 30. */
    minute: number;
  };
  /** Push notification toggles for activity on the user's posts. */
  postActivity: {
    /** Notify when someone reacts to your post. */
    reactionsEnabled: boolean;
    /** Notify when someone sends you a private note on your post. */
    privateNotesEnabled: boolean;
    /** Notify when someone sends a conversation message on your post. */
    conversationMessagesEnabled: boolean;
    /** Notify when someone replies directly to one of your conversation messages. */
    replyMessagesEnabled: boolean;
  };
  /** Per-circle post notification preferences keyed by channelId. */
  postByCircle: Record<string, CirclePostNotificationSettings>;
  /** IANA timezone string, e.g. "America/New_York". Default: device timezone. */
  timeZone: string;
  /**
   * When true, the reminder always fires in the device's current timezone.
   * The stored `timeZone` is kept in sync automatically on each sign-in.
   * Default: true.
   */
  autoDetectTimeZone: boolean;
}

/** Per-circle push preferences for new posts in that Circle. */
export interface CirclePostNotificationSettings {
  everydayEnabled: boolean;
  worthKnowingEnabled: boolean;
  bigNewsEnabled: boolean;
  withAttachmentsEnabled: boolean;
}
export type UpdateUserProfileData = Pick<UserPublic, 'firstName' | 'lastName' | 'avatar' | 'avatarUrl'> & Pick<UserPrivate, 'funFact'>

/**
 * Partial update shape for notification settings.  The `dailyPrompt` sub-object
 * is itself partial so callers can update individual fields (e.g. just `enabled`)
 * without supplying all three fields every time.
 */
export type NotificationSettingsUpdate =
  Partial<Omit<NotificationSettings, 'fcmTokens' | 'dailyPrompt' | 'windDownPrompt' | 'postActivity' | 'postByCircle'>> & {
    dailyPrompt?: Partial<NotificationSettings['dailyPrompt']>;
    windDownPrompt?: Partial<NotificationSettings['windDownPrompt']>;
    postActivity?: Partial<NotificationSettings['postActivity']>;
    postByCircle?: Record<string, CirclePostNotificationSettings>;
  };

export interface Channel {
  id: string;
  name: string;
  description: string;
  color: string;
  isDaily: boolean | null;
  isPrivate: boolean | null;
  ownerId: string;
  subscribers: string[];
  inviteCode: string | null;
  createdAt: number;
  markedForDeletionAt: number | null;
}

export type NewChannel = Omit<Channel, 'id' | 'isDaily' | 'inviteCode' | 'createdAt' | 'markedForDeletionAt'>;

/** Sanitized circle metadata for public invite links (readable without auth). */
export interface PublicChannelInvitePreview {
  channelId: string;
  inviteCode: string;
  name: string;
  description: string;
  subscriberCount: number;
  ownerId: string;
  markedForDeletionAt: number | null;
}

export interface MediaItem {
  type: 'image' | 'video' | 'audio';
  url: string;
  /** For videos: Firebase Storage download URL of the thumbnail image. */
  thumbnailUrl?: string;
  /** Optional title for audio attachments. */
  title: string | null;
  /** Optional caption for this media item. */
  caption: string | null;
}

export interface Reaction {
  emoji: string;
  userId: string;
  timestamp: number | null;
}

/**
 * One person's reaction with a picture instead of an emoji: a GIF from KLIPY. Stored apart from
 * `reactions` (version 1.0.10 would read an unknown key there as text), under
 * `mediaReactions[userId][mediaReactionKey]`. Only KLIPY's id and slug are kept, never a media URL:
 * KLIPY's rules say its files and URLs are loaded fresh from its API, not stored or copied (the
 * app asks the Items API for the current URLs of the GIFs on screen).
 */
export interface MediaReaction {
  kind: 'gif';
  source: 'klipy';
  /** KLIPY's id for the GIF, as a string; the key is `klipy:<providerId>`. */
  providerId: string;
  /** KLIPY's slug for the GIF: what its Items API looks it up by. */
  slug: string;
  /** Size of the GIF, so a thumbnail keeps its shape before (or without) the image. */
  width: number;
  height: number;
  /** When this person reacted (ms). */
  reactedAt: number;
}

/** One person's media reactions, keyed by `klipy:<providerId>`. */
export type UserMediaReactions = Record<string, MediaReaction>;

/**
 * Media reactions on a post or a conversation message, keyed by user id so Firestore rules can
 * let each person write only their own key.
 */
export type MediaReactions = Record<string, UserMediaReactions>;

export interface Comment {
  id: string;
  authorId: string;
  text: string;
  timestamp: number;
}

export type PostStatus = 'uploading' | 'ready' | 'error';

export type PostTier = 'everyday' | 'worth-knowing' | 'big-news';

export interface Post {
  id: string;
  authorId: string;
  channelId: string;
  text: string;
  media: MediaItem[] | null;
  timestamp: number;
  lastEditedAt: number | null;
  reactions: Reaction[];
  /** GIF reactions; absent until someone reacts with one (posts made before them don't have it). */
  mediaReactions?: MediaReactions;
  conversationEnrollees: string[];
  markedForDeletionAt: number | null;
  status: PostStatus;
  tier?: PostTier;
}

export interface ChannelJoinRequest {
  id: string;
  channelId: string;
  channelOwnerId: string;
  requesterId: string;
  message: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt: number | null;
}

/**
 * A request from a Circle host to a connected user asking them to join a
 * custom Circle.
 * Stored in `circleInviteRequests/{requestId}`.
 */
export interface CircleInviteRequest {
  id: string;
  channelId: string;
  channelOwnerId: string;
  inviterId: string;
  inviteeId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt: number | null;
}

export interface Message {
  id: string;
  authorId: string;
  text: string;
  timestamp: number;
  parentId: string | null;
  /** Top-level thread anchor; null for root messages. */
  rootId?: string | null;
  /** Original top-level comment when replying at depth 2. */
  grandparentId?: string | null;
  reactions: Record<string, string[]>;
  /** GIF reactions on a conversation message (not private-note messages); absent until someone reacts with one. */
  mediaReactions?: MediaReactions;
  /** System messages (e.g. "joined with 🎉") have no real author interaction. */
  isSystem?: boolean;
  /**
   * Photos (or GIFs) attached to the message, in order; absent or empty for text-only messages.
   * Stored under the post's Storage folder so they're deleted with the post. `text` may be empty
   * when there are images.
   */
  images?: MessageImage[];
}

/** A photo or GIF attached to a conversation or private-note thread message. */
export interface MessageImage {
  /** Firebase Storage download URL (a local file URI only while an optimistic message is sending). */
  url: string;
  /**
   * Storage path, used to delete the file with the message:
   * - conversation: `posts/{postId}/messages/{uploaderId}/{fileName}`
   * - private-note thread: `posts/{postId}/privateNotes/{noteId}/{uploaderId}/{fileName}`
   */
  storagePath: string;
  width: number;
  height: number;
  /** e.g. `image/jpeg`, `image/gif`. */
  mimeType: string;
}

/** A picked image waiting to be sent with a message (local file, not uploaded yet). */
export interface PendingMessageImage {
  uri: string;
  width: number;
  height: number;
  mimeType: string;
  fileName: string | null;
}

export interface ChannelColorOption {
  name: string;
  value: string;
  textColor: string;
}

// ── Connections ────────────────────────────────────────────────────────────

/**
 * Represents a single connection between the owning user and another user.
 * Stored in `connections/{userId}/people/{connectedUserId}`.
 */
export interface Connection {
  /** The connected user's ID. */
  userId: string;
  /** Epoch ms when the connection was established. */
  connectedAt: number;
}

/**
 * A connection request sent from one user to another.
 * Stored in `connectionRequests/{requestId}`.
 */
export interface ConnectionRequest {
  id: string;
  /** The user who initiated the request (clicked the host's share link). */
  fromId: string;
  /** The user whose link was shared (the host). */
  toId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt: number | null;
  /** Optional message from the requester so the host knows who they are. */
  note: string | null;
}

// ── App Notifications (Firestore-triggered FCM) ────────────────────────────

export type AppNotificationType =
  | 'join_channel_request'
  | 'join_channel_accepted'
  | 'custom_circle_invite'
  | 'connection_request'
  | 'connection_accepted'
  | 'post_reaction' // Someone reacted to your post
  | 'conversation_message' // Someone messaged on your post conversation
  | 'new_post'        // For post tier subscriptions
  | 'comment_reply'   // Someone replied directly to your conversation message
  | 'private_note'    // A Circle member sent the post Host a private note
  | 'private_note_reply'; // Host or note author replied in a private note thread

/**
 * Describes where a notification should be delivered.
 *
 * - `user`         — a single specific user (e.g. a join request to the channel owner)
 * - `channel_tier` — all subscribers of a post tier in a channel (e.g. a new post)
 * - `thread`       — all participants of a conversation thread (e.g. a reply)
 */
export type NotificationTarget =
  | { type: 'user'; userId: string }
  | { type: 'channel_tier'; channelId: string; tier: PostTier }
  | { type: 'thread'; threadId: string };

interface BaseAppNotification {
  id: string;
  type: AppNotificationType;
  /** The user who triggered the notification (e.g. the requester or the owner). */
  actorId: string;
  /** Where the notification should be delivered. */
  target: NotificationTarget;
  createdAt: number;
}

/** Written when a user requests to join a channel — targets the channel owner. */
export interface JoinChannelRequestNotification extends BaseAppNotification {
  type: 'join_channel_request';
  requesterId: string;
  requesterFirstName: string;
  requesterLastName: string;
  channelId: string;
  channelName: string;
  joinRequestId: string;
}

/** Written when the owner accepts a join request — targets the requester. */
export interface JoinChannelAcceptedNotification extends BaseAppNotification {
  type: 'join_channel_accepted';
  channelId: string;
  channelName: string;
  joinRequestId: string;
}

/** Written when a Host invites a connected user to join one of their custom Circles. */
export interface CustomCircleInviteNotification extends BaseAppNotification {
  type: 'custom_circle_invite';
  requestId: string;
  inviterId: string;
  inviterFirstName: string;
  inviterLastName: string;
  channelId: string;
  channelName: string;
  inviteCode: string;
}

/** Written when a user sends a connection request — targets the host. */
export interface ConnectionRequestNotification extends BaseAppNotification {
  type: 'connection_request';
  fromId: string;
  fromFirstName: string;
  fromLastName: string;
  connectionRequestId: string;
}

/** Written when the host accepts a connection request — targets the requester. */
export interface ConnectionAcceptedNotification extends BaseAppNotification {
  type: 'connection_accepted';
  toFirstName: string;
  toLastName: string;
  connectionRequestId: string;
}



/** Written when someone reacts to a Host's post — targets the post Host. */
export interface PostReactionNotification extends BaseAppNotification {
  type: 'post_reaction';
  /** The ID of the post that received the reaction. */
  postId: string;
  /** First name of the member who reacted. */
  reactorFirstName: string;
  /** Last name of the member who reacted. */
  reactorLastName: string;
  /**
   * The emoji that was added as a reaction. For a GIF reaction it is the fallback '🖼️', so
   * versions without GIF reactions still read it.
   */
  emoji: string;
  /** 'gif' when the reaction is a GIF (the push says "reacted with a GIF"); null for an emoji. */
  mediaKind: 'gif' | null;
}

/** Written when someone sends a message in a post conversation — targets the Host. */
export interface ConversationMessageNotification extends BaseAppNotification {
  type: 'conversation_message';
  /** The ID of the post whose conversation got a new message. */
  postId: string;
  /** First name of the message sender. */
  senderFirstName: string;
  /** Last name of the message sender. */
  senderLastName: string;
  /** Truncated message text used for push preview. */
  messagePreview: string;
}

/** Written when someone replies directly to your conversation message. */
export interface CommentReplyNotification extends BaseAppNotification {
  type: 'comment_reply';
  /** The ID of the post whose conversation has the reply. */
  postId: string;
  /** The ID of the parent message that was replied to. */
  parentMessageId: string;
  /**
   * The ID of the reply itself, so a tap opens the conversation scrolled to it. Null on
   * notifications written before this field existed (they open the conversation at the bottom).
   */
  messageId: string | null;
  /** First name of the reply sender. */
  senderFirstName: string;
  /** Last name of the reply sender. */
  senderLastName: string;
  /** Truncated reply text used for push preview. */
  messagePreview: string;
}

/** Written when a new post is created in a Circle — targets circle members by tier. */
export interface NewPostNotification extends BaseAppNotification {
  type: 'new_post';
  postId: string;
  channelId: string;
  channelName: string;
  isDaily: boolean;
  tier: PostTier;
  hasAttachments: boolean;
  authorFirstName: string;
  authorLastName: string;
  /** Truncated post text used for inbox and push preview. */
  postTextPreview: string | null;
}

/** Written when a Circle member sends the post Host a private note — targets the host. */
export interface PrivateNoteNotification extends BaseAppNotification {
  type: 'private_note';
  /** The ID of the post the note is about. Used for deep-linking to the private-notes screen. */
  postId: string;
  /** First name of the note author (Circle member). */
  authorFirstName: string;
  /** Last name of the note author. */
  authorLastName: string;
}

/** Written when someone replies in a private note thread — targets the other participant. */
export interface PrivateNoteReplyNotification extends BaseAppNotification {
  type: 'private_note_reply';
  postId: string;
  noteId: string;
  senderFirstName: string;
  senderLastName: string;
  messagePreview: string;
}

export type AppNotification =
  | JoinChannelRequestNotification
  | JoinChannelAcceptedNotification
  | CustomCircleInviteNotification
  | ConnectionRequestNotification
  | ConnectionAcceptedNotification
  | NewPostNotification
  | PostReactionNotification
  | ConversationMessageNotification
  | CommentReplyNotification
  | PrivateNoteNotification
  | PrivateNoteReplyNotification;

// ── User Inbox (persistent in-app activity / notifications) ─────────────────

export type UserInboxSurface = 'post_activity' | 'notifications';

interface BaseUserInboxItem {
  id: string;
  surface: UserInboxSurface;
  actorId: string;
  createdAt: number;
  readAt: number | null;
}

export interface JoinChannelRequestInboxItem extends BaseUserInboxItem {
  type: 'join_channel_request';
  surface: 'notifications';
  requesterId: string;
  requesterFirstName: string;
  requesterLastName: string;
  channelId: string;
  channelName: string;
  joinRequestId: string;
}

export interface JoinChannelAcceptedInboxItem extends BaseUserInboxItem {
  type: 'join_channel_accepted';
  surface: 'notifications';
  channelId: string;
  channelName: string;
  joinRequestId: string;
}

export interface CustomCircleInviteInboxItem extends BaseUserInboxItem {
  type: 'custom_circle_invite';
  surface: 'notifications';
  requestId: string;
  inviterId: string;
  inviterFirstName: string;
  inviterLastName: string;
  channelId: string;
  channelName: string;
  inviteCode: string;
}

export interface ConnectionRequestInboxItem extends BaseUserInboxItem {
  type: 'connection_request';
  surface: 'notifications';
  fromId: string;
  fromFirstName: string;
  fromLastName: string;
  connectionRequestId: string;
}

export interface ConnectionAcceptedInboxItem extends BaseUserInboxItem {
  type: 'connection_accepted';
  surface: 'notifications';
  toFirstName: string;
  toLastName: string;
  connectionRequestId: string;
}

export interface PostReactionInboxItem extends BaseUserInboxItem {
  type: 'post_reaction';
  surface: 'post_activity';
  postId: string;
  reactorFirstName: string;
  reactorLastName: string;
  emoji: string;
  /** 'gif' when the reaction is a GIF; null for an emoji (older items don't have it). */
  mediaKind: 'gif' | null;
}

export interface ConversationMessageInboxItem extends BaseUserInboxItem {
  type: 'conversation_message';
  surface: 'post_activity';
  postId: string;
  senderFirstName: string;
  senderLastName: string;
  messagePreview: string;
}

export interface CommentReplyInboxItem extends BaseUserInboxItem {
  type: 'comment_reply';
  surface: 'notifications';
  postId: string;
  parentMessageId: string;
  /** The reply itself (see CommentReplyNotification.messageId); null on older items. */
  messageId: string | null;
  senderFirstName: string;
  senderLastName: string;
  messagePreview: string;
}

export interface NewPostInboxItem extends BaseUserInboxItem {
  type: 'new_post';
  surface: 'notifications';
  postId: string;
  channelId: string;
  channelName: string;
  isDaily: boolean;
  tier: PostTier;
  hasAttachments: boolean;
  authorFirstName: string;
  authorLastName: string;
  postTextPreview: string | null;
}

export interface PrivateNoteInboxItem extends BaseUserInboxItem {
  type: 'private_note';
  surface: 'post_activity';
  postId: string;
  authorFirstName: string;
  authorLastName: string;
}

export interface PrivateNoteReplyPostActivityInboxItem extends BaseUserInboxItem {
  type: 'private_note_reply';
  surface: 'post_activity';
  postId: string;
  noteId: string;
  senderFirstName: string;
  senderLastName: string;
  messagePreview: string;
}

export interface PrivateNoteReplyNotificationsInboxItem extends BaseUserInboxItem {
  type: 'private_note_reply';
  surface: 'notifications';
  postId: string;
  noteId: string;
  senderFirstName: string;
  senderLastName: string;
  messagePreview: string;
}

export interface PostUnreadDetail {
  hasNewReactions: boolean;
  hasNewPrivateNotes: boolean;
  hasNewMessages: boolean;
}

export type UserInboxItem =
  | JoinChannelRequestInboxItem
  | JoinChannelAcceptedInboxItem
  | CustomCircleInviteInboxItem
  | ConnectionRequestInboxItem
  | ConnectionAcceptedInboxItem
  | PostReactionInboxItem
  | ConversationMessageInboxItem
  | CommentReplyInboxItem
  | NewPostInboxItem
  | PrivateNoteInboxItem
  | PrivateNoteReplyPostActivityInboxItem
  | PrivateNoteReplyNotificationsInboxItem;

// ── Tasks ───────────────────────────────────────────────────────────────────

/**
 * All task types surfaced to the user.
 * - `invite_to_circle`: invite someone to a custom Circle they just created.
 * - `set_fun_fact`: prompt user to fill in their profile bio.
 * - `set_status`: prompt user to set their first status.
 * - `create_custom_circle`: prompt user to create their first custom Circle.
 * - `make_first_post`: prompt user to make their first post to their Daily Circle.
 */
export type TaskType =
  | 'invite_to_circle'
  | 'set_fun_fact'
  | 'set_status'
  | 'create_custom_circle'
  | 'make_first_post';

/**
 * A lightweight to-do item owned by a single user.
 * Stored in `tasks/{userId}/items/{taskId}`.
 *
 * `channelId` / `channelName` are only present for `invite_to_circle` tasks.
 */
export interface AppTask {
  id: string;
  userId: string;
  type: TaskType;
  /** Only set for `invite_to_circle`. */
  channelId?: string;
  /** Only set for `invite_to_circle`. */
  channelName?: string;
  createdAt: number;
  /** Non-null once the user marks the task done (or dismisses it). */
  completedAt: number | null;
}

// ── Private Notes ────────────────────────────────────────────────────────────

/**
 * A private note sent by a Circle member to the post Host.
 * Only the Host (post author) can read notes addressed to them.
 * Stored in the top-level `privateNotes` collection.
 */
export interface PrivateNote {
  id: string;
  /** The ID of the post this note is about. */
  postId: string;
  /** The user who wrote the note (visitor / Circle member). */
  authorId: string;
  /** The user who will receive the note (post author / Host). */
  hostId: string;
  text: string;
  timestamp: number;
}

// ── Feedback & Support ──────────────────────────────────────────────────────

export type FeedbackCategory =
  | 'bug'
  | 'feature_request'
  | 'account'
  | 'circles'
  | 'posts'
  | 'notifications'
  | 'other';

export interface FeedbackSubmission {
  id: string;
  userId: string;
  /** Email address of the submitting user. */
  userEmail: string;
  /** Primary category chosen by the user. */
  category: FeedbackCategory;
  /** Optional subcategory string. */
  subcategory: string | null;
  /** Free-form description written by the user. */
  text: string;
  createdAt: number;
}

// ── Account deletion ─────────────────────────────────────────────────────────

/**
 * - `requested`: the person asked for deletion in the app; the account keeps working until it is deleted.
 * - `processing`: we have started deleting it (written by `scripts/accountDeletion.ts`; cannot be cancelled).
 * - `deleted`: everything is gone; the request stays as our record.
 * - `cancelled`: the person changed their mind (they may request again).
 */
export type AccountDeletionStatus = 'requested' | 'processing' | 'deleted' | 'cancelled';

/**
 * A person's request to delete their account. Stored at `accountDeletionRequests/{uid}`.
 * The person creates and cancels it; only the Admin SDK (`scripts/accountDeletion.ts`) moves it to
 * `processing` or `deleted`. Holds no personal details beyond the uid, so it can outlive the account.
 */
export interface AccountDeletionRequest {
  status: AccountDeletionStatus;
  /** Epoch ms of the latest request (set again if someone cancels and requests again). */
  requestedAt: number;
  platform: 'ios' | 'android';
  /** App version the request was made on. */
  appVersion: string;
  /** Epoch ms the person cancelled; null otherwise. */
  cancelledAt: number | null;
  /** Epoch ms we finished (or started) deleting; null until then. Written by the Admin SDK only. */
  processedAt: number | null;
}
