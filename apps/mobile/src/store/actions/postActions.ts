import { createAsyncThunk, type Dispatch, type UnknownAction } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import type { RootState } from '@/store';
import type {
  Post,
  Reaction,
  Comment,
  MediaItem,
  PostTier,
  NewPostNotification,
  PostReactionNotification,
} from '@/models/types';
import type { MediaFile } from '@/components/PostCreateMediaUploader';
import {
  createPost,
  getPost,
  updatePost,
  joinConversation as firestoreJoinConversation,
  addReactionToPost,
  togglePostMediaReaction as firestoreTogglePostMediaReaction,
  removeReactionFromPostByUserAndEmoji,
  addComment,
  createAppNotification,
  deletePost as firestoreDeletePost,
} from '@/services/firebase/firestore';
import { uploadPostMedia } from '@/services/firebase/storage';
import { deletePostMediaByUrl } from '@/services/firebase/storage';
import { messageDrafts } from '@/lib/drafts';
import { generateId } from '@/utils/generateId';
import {
  addPost,
  updateReactionsOptimistic,
  removeReactionByUserAndEmojiOptimistic,
  revertReactionsOptimistic,
  setPostMediaReactionOptimistic,
  addConversationEnrollee,
  removeConversationEnrollee,
  removePost,
  updatePostFields,
} from '@/store/slices/postsSlice';
import {
  setPostUploadQueued,
  setPostUploadProgress,
  setPostUploadFinalizing,
  setPostUploadWaiting,
  setPostUploadError,
  clearPostUploadProgress,
} from '@/store/slices/uploadsSlice';
import {
  addCommentOptimistic,
  removeCommentOptimistic,
} from '@/store/slices/commentsSlice';
import { POST_UPLOAD_QUEUE_KEY } from '@/models/constants';
import { buildTextPreview } from '@/lib/message/messagePreview.utils';
import { deleteSharedFiles } from '@/lib/share/sharedFileCleanup';
import {
  MEDIA_REACTION_FALLBACK_EMOJI,
  MEDIA_REACTION_LIMIT_MESSAGE,
  buildMediaReactionKey,
  toggleOwnMediaReactions,
  type MediaReactionChoice,
} from '@/lib/reaction/mediaReaction';
import {
  MAX_UPLOAD_RETRIES,
  applyJobFailure,
  decideAfterMarkErrorFailure,
  decideAfterPostCreateFailure,
  decideAfterUploadFailure,
  decideQueuedPostState,
  removeJob,
} from '@/lib/media/uploadQueue';
import { isDemoActive } from './globalActions';
import { track } from '@/lib/analytics/analytics';
import { postMediaType } from '@/lib/analytics/helpers';
import type { EventParams } from '@/lib/analytics/events';
import { userFacing } from '@/lib/errors/friendlyError';
import { rejectWithError } from '@/lib/errors/rejectWithError';
import { REACTION_IN_PROGRESS_MESSAGE } from '@/lib/reaction/reactionInProgress';

// ── Post notification helper ───────────────────────────────────────────────

/**
 * Writes a `new_post` notification document so the Cloud Function fans out
 * FCM pushes to all channel subscribers (excluding the author) and applies
 * per-circle preference filtering server-side.
 * Fire-and-forget — notification failures are non-fatal.
 */
async function sendPostNotification(
  post: Post,
  authorFirstName: string,
  authorLastName: string,
  channelName: string,
  isDaily: boolean,
  hasAttachments: boolean,
): Promise<void> {
  try {
    const notification: NewPostNotification = {
      id: generateId('nano'),
      type: 'new_post',
      actorId: post.authorId,
      target: {
        type: 'channel_tier',
        channelId: post.channelId,
        tier: post.tier ?? 'everyday',
      },
      createdAt: Date.now(),
      postId: post.id,
      channelId: post.channelId,
      channelName,
      isDaily,
      tier: post.tier ?? 'everyday',
      hasAttachments,
      authorFirstName,
      authorLastName,
      postTextPreview: buildTextPreview(post.text, hasAttachments ? 'Includes a photo or video' : null),
    };
    await createAppNotification(notification);
  } catch {
    // Notification delivery is best-effort; do not surface errors to the user
  }
}

// ── Upload a new post with optional media ──────────────────────────────────

// Helper to build a base Post object
function buildPost(params: {
  id: string;
  authorId: string;
  channelId: string;
  text: string;
  status: Post['status'];
  tier: PostTier;
}): Post {
  return {
    id: params.id,
    authorId: params.authorId,
    channelId: params.channelId,
    text: params.text.trim(),
    media: null,
    timestamp: Date.now(),
    lastEditedAt: null,
    reactions: [],
    conversationEnrollees: [],
    markedForDeletionAt: null,
    status: params.status,
    tier: params.tier,
  };
}

function inferPostMediaType(mediaType: string): 'image' | 'video' | 'audio' {
  if (mediaType.startsWith('video/')) {
    return 'video';
  }
  if (mediaType.startsWith('audio/')) {
    return 'audio';
  }
  return 'image';
}

function getFileNameFromUri(uri: string, fallback: string): string {
  try {
    const parsed = new URL(uri);
    const pathname = parsed.pathname;
    const base = pathname.split('/').pop();
    if (base && base.length > 0) {
      return base;
    }
  } catch {
    // Non-URL strings are fine; fallback below
  }
  return fallback;
}

function getStorageObjectPathFromUrl(url: string): string | null {
  try {
    if (url.startsWith('gs://')) {
      const withoutScheme = url.replace(/^gs:\/\//, '');
      const firstSlash = withoutScheme.indexOf('/');
      if (firstSlash >= 0) {
        return withoutScheme.slice(firstSlash + 1);
      }
      return null;
    }

    const parsed = new URL(url);
    const objectSegment = '/o/';
    const objectIndex = parsed.pathname.indexOf(objectSegment);
    if (objectIndex < 0) {
      return null;
    }
    const encodedPath = parsed.pathname.slice(objectIndex + objectSegment.length);
    if (!encodedPath) {
      return null;
    }
    return decodeURIComponent(encodedPath);
  } catch {
    return null;
  }
}

function sameStorageObjectUrl(a: string, b: string): boolean {
  if (a === b) return true;
  const aPath = getStorageObjectPathFromUrl(a);
  const bPath = getStorageObjectPathFromUrl(b);
  return aPath != null && bPath != null && aPath === bPath;
}

interface QueuedPostUploadJob {
  postId: string;
  authorId: string;
  channelId: string;
  tier: PostTier;
  media: MediaFile[];
  channelName: string;
  channelIsDaily: boolean;
  authorFirstName: string;
  authorLastName: string;
  retries: number;
  queuedAt: number;
}

let queueProcessing = false;
const pendingReactionKeys = new Set<string>();

async function readUploadQueue(): Promise<QueuedPostUploadJob[]> {
  try {
    const raw = await AsyncStorage.getItem(POST_UPLOAD_QUEUE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed as QueuedPostUploadJob[];
  } catch {
    return [];
  }
}

/**
 * Where the files of every queued post upload live (the share sweep keeps the ones still waiting).
 * Unlike `readUploadQueue`, this fails closed: a storage error, text that isn't JSON or a stored
 * value that isn't a list throws instead of reading as "no jobs", because the sweep deletes whatever
 * this doesn't list. Only a missing queue means no jobs.
 */
export async function readQueuedUploadMediaUris(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(POST_UPLOAD_QUEUE_KEY);
  if (!raw) {
    return [];
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('The upload queue could not be read');
  }
  return (parsed as QueuedPostUploadJob[]).flatMap((job) => {
    return (job.media ?? []).map((file) => { return file.uri; });
  });
}

async function writeUploadQueue(queue: QueuedPostUploadJob[]): Promise<void> {
  await AsyncStorage.setItem(POST_UPLOAD_QUEUE_KEY, JSON.stringify(queue));
}

async function enqueueUploadJob(job: QueuedPostUploadJob): Promise<void> {
  const queue = await readUploadQueue();
  const deduped = queue.filter((item) => {
    return item.postId !== job.postId;
  });
  deduped.push(job);
  await writeUploadQueue(deduped);
}

async function sendPostReadyNotificationFromQueue(): Promise<void> {
  if (AppState.currentState === 'active') {
    return;
  }
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Angelia',
        body: 'Your post is live! 🎉',
      },
      trigger: null,
    });
  } catch {
    // best-effort
  }
}

async function deleteUploadedMedia(urls: string[]): Promise<void> {
  await Promise.all(
    urls.map(async (url) => {
      try {
        await deletePostMediaByUrl(url);
      } catch {
        // ignore cleanup failures
      }
    }),
  );
}

/**
 * The end of a job that ran out of attempts: mark its post `error` and clean up. Returns when the
 * job should leave the queue. The mark can fail; the job is then kept for a later try only when
 * that could still work (offline, or a few more tries), never because the post is gone, and a
 * kept job goes to the back of the queue (see `runUploadQueue`), so it can't hold up the rest.
 */
async function giveUpOnQueuedUpload(
  job: QueuedPostUploadJob,
  dispatch: Dispatch<UnknownAction>,
  uploadedUrls: string[],
): Promise<void> {
  try {
    await updatePost(job.postId, { status: 'error' });
  } catch (markError) {
    if (decideAfterMarkErrorFailure(markError, job.retries) !== 'drop') {
      throw markError;
    }
    // The post is gone, or marking it keeps failing: let the job go. If it is gone there is
    // nothing left to tell anyone about, so its upload entry goes too.
    dispatch(clearPostUploadProgress({ postId: job.postId }));
    dispatch(removePost({ postId: job.postId }));
    await deleteUploadedMedia(uploadedUrls);
    return;
  }
  // The upload entry stays (with its error) so the app can tell the person why.
  dispatch(updatePostFields({ postId: job.postId, data: { status: 'error' } }));
  await deleteUploadedMedia(uploadedUrls);
}

async function processSingleQueuedUpload(job: QueuedPostUploadJob, dispatch: Dispatch<UnknownAction>): Promise<void> {
  const uploadedUrls: string[] = [];
  try {
    // A job whose post was deleted (or never existed) has nothing to upload to. Dropping it here
    // also clears its local state; nothing has been uploaded yet, so there are no files to remove.
    if (decideQueuedPostState(await getPost(job.postId)) === 'drop') {
      dispatch(clearPostUploadProgress({ postId: job.postId }));
      dispatch(removePost({ postId: job.postId }));
      return;
    }

    // Already given up on (marking the post failed last time): go straight to finishing that.
    if (job.retries >= MAX_UPLOAD_RETRIES) {
      throw new Error('Upload failed');
    }

    dispatch(setPostUploadQueued({ postId: job.postId }));
    // Start the stall clock: the Storage SDK can sit offline without sending anything or throwing,
    // and only an 'uploading' entry is checked for a stall (shown as "Waiting for a connection").
    dispatch(setPostUploadProgress({ postId: job.postId, progress: 0 }));

    const totalUploadSteps = job.media.reduce((count, mediaItem) => {
      const hasThumbnailStep = mediaItem.type.startsWith('video/') && Boolean(mediaItem.thumbnailUri);
      return count + (hasThumbnailStep ? 2 : 1);
    }, 0);
    let completedUploadSteps = 0;

    const readyMedia: MediaItem[] = [];
    for (let i = 0; i < job.media.length; i++) {
      const file = job.media[i];
      const url = await uploadPostMedia(job.postId, file.uri, file.name, file.type, (fileProgress) => {
        const overall = (completedUploadSteps + fileProgress) / totalUploadSteps;
        dispatch(setPostUploadProgress({ postId: job.postId, progress: overall }));
      });
      completedUploadSteps += 1;
      dispatch(setPostUploadProgress({ postId: job.postId, progress: completedUploadSteps / totalUploadSteps }));
      uploadedUrls.push(url);

      let thumbnailUrl: string | undefined;
      if (file.type.startsWith('video/') && file.thumbnailUri) {
        const thumbName = `${file.name.replace(/\.[^.]+$/, '')}_thumb.jpg`;
        thumbnailUrl = await uploadPostMedia(job.postId, file.thumbnailUri, thumbName, 'image/jpeg', (thumbProgress) => {
          const overall = (completedUploadSteps + thumbProgress) / totalUploadSteps;
          dispatch(setPostUploadProgress({ postId: job.postId, progress: overall }));
        });
        completedUploadSteps += 1;
        dispatch(setPostUploadProgress({ postId: job.postId, progress: completedUploadSteps / totalUploadSteps }));
        uploadedUrls.push(thumbnailUrl);
      }

      readyMedia.push({
        url,
        type: file.type.startsWith('image')
          ? 'image'
          : file.type.startsWith('audio')
            ? 'audio'
            : 'video',
        title: file.title ?? null,
        caption: file.caption ?? null,
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
      });
    }

    dispatch(setPostUploadFinalizing({ postId: job.postId }));

    await updatePost(job.postId, {
      media: readyMedia,
      status: 'ready',
    });
    dispatch(updatePostFields({ postId: job.postId, data: { media: readyMedia, status: 'ready' } }));

    const postForNotification: Post = {
      id: job.postId,
      authorId: job.authorId,
      channelId: job.channelId,
      text: '',
      media: readyMedia,
      timestamp: Date.now(),
      lastEditedAt: null,
      reactions: [],
      conversationEnrollees: [],
      markedForDeletionAt: null,
      status: 'ready',
      tier: job.tier,
    };

    await sendPostNotification(
      postForNotification,
      job.authorFirstName,
      job.authorLastName,
      job.channelName,
      job.channelIsDaily,
      true,
    );

    dispatch(clearPostUploadProgress({ postId: job.postId }));
    track('post_upload_completed', {
      media_type: postMediaType(job.media.map((file) => file.type)),
      media_count: job.media.length,
      duration_ms: Date.now() - job.queuedAt,
      retries: job.retries,
    });
    await sendPostReadyNotificationFromQueue();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed';

    // Being clearly offline isn't the post's fault: keep the job and try again when they're back
    // (app foreground, the 30 s retry while the app is open, launch and the background task),
    // without using up a retry. Timeouts and unknown errors do spend one, so a stuck job can't
    // keep the posts behind it waiting forever (the queue also moves a failed job to the back).
    const action = decideAfterUploadFailure(error, job.retries);
    track('post_upload_failed', {
      media_type: postMediaType(job.media.map((file) => file.type)),
      attempt: job.retries + 1,
      will_retry: action !== 'give-up',
    });
    dispatch(
      action === 'wait'
        ? setPostUploadWaiting({ postId: job.postId })
        : setPostUploadError({ postId: job.postId, errorMessage: message }),
    );
    if (action !== 'give-up') {
      throw error;
    }
    await giveUpOnQueuedUpload(job, dispatch, uploadedUrls);
  }
}

// While a job is waiting (offline or a failed attempt with retries left) and the app is open,
// look at the queue again every 30 s. No native network-state module is installed, so this
// stands in for "on reconnect". It stops by itself when the queue is empty or the app leaves
// the foreground (the foreground listener starts it again).
const QUEUE_RETRY_INTERVAL_MS = 30_000;
let queueRetryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleQueueRetry(dispatch: Dispatch<UnknownAction>): void {
  if (queueRetryTimer) {
    return;
  }
  queueRetryTimer = setTimeout(() => {
    queueRetryTimer = null;
    if (AppState.currentState === 'active') {
      void runUploadQueue(dispatch);
    }
  }, QUEUE_RETRY_INTERVAL_MS);
}

async function runUploadQueue(dispatch: Dispatch<UnknownAction>): Promise<void> {
  if (queueProcessing) {
    return;
  }
  queueProcessing = true;
  let jobWaiting = false;
  // Each job gets one attempt per run, so a failing job can't spin the loop; the retry timer
  // (and the next foreground, launch or background task) gives it its next one.
  const attempted = new Set<string>();
  try {
    while (true) {
      const queue = await readUploadQueue();
      const next = queue.find((job) => {
        return !attempted.has(job.postId);
      });
      if (!next) {
        break;
      }
      attempted.add(next.postId);

      try {
        await processSingleQueuedUpload(next, dispatch);
        // Read again: a post queued while this one uploaded must not be written over.
        await writeUploadQueue(removeJob(await readUploadQueue(), next.postId));
        // Photos and videos shared into Angelia on iOS sit in the app's share container until the post
        // has them; the job is done with them now. Only files in that container are ever deleted.
        void deleteSharedFiles(next.media.map((file) => { return file.uri; }));
      } catch (error) {
        // A failing job spends a retry and goes to the back so the jobs behind it still run.
        // Offline, nothing would upload: stop and wait (no retry is spent).
        const failure = applyJobFailure(await readUploadQueue(), next.postId, error);
        await writeUploadQueue(failure.queue);
        jobWaiting = true;
        if (failure.stop) {
          break;
        }
      }
    }
  } finally {
    queueProcessing = false;
    if (jobWaiting) {
      scheduleQueueRetry(dispatch);
    }
  }
}

/**
 * The post document of an already queued upload was refused for real (not just offline, where the
 * write is kept and sent later). Nothing can upload to it: take the job out of the queue and show
 * the post as failed, the same end as any other upload that gave up.
 */
async function handleQueuedPostCreateFailure(
  postId: string,
  error: unknown,
  dispatch: Dispatch<UnknownAction>,
): Promise<void> {
  if (decideAfterPostCreateFailure(error) === 'ignore') {
    return;
  }
  try {
    const queue = await readUploadQueue();
    // The job is going away for good, so the iOS share container copies it held go with it
    // (only files in that container are ever deleted).
    const job = queue.find((item) => { return item.postId === postId; });
    if (job) {
      void deleteSharedFiles(job.media.map((file) => { return file.uri; }));
    }
    await writeUploadQueue(removeJob(queue, postId));
  } catch {
    // the job finds no post to upload to and is dropped on its next run
  }
  dispatch(
    setPostUploadError({
      postId,
      errorMessage: error instanceof Error ? error.message : 'Failed to create post',
    }),
  );
  dispatch(updatePostFields({ postId, data: { status: 'error' } }));
}

/** Where a post was made, as the analytics catalogue lists it. */
type PostOrigin = EventParams<'post_created'>['origin'];

export const uploadPost = createAsyncThunk(
  'posts/uploadPost',
  async (
    {
      channelId,
      text,
      media,
      tier = 'everyday',
      origin = 'composer',
    }: { channelId: string; text: string; media: MediaFile[]; tier?: PostTier; origin?: PostOrigin },
    { rejectWithValue, getState, dispatch },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;

    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    // Look up channel from state so we can pass authoritative isDaily / name
    // to the big-news notification without relying on ID string-matching.
    const allChannels = [
      ...state.channels.items,
      ...state.channels.connectionChannels,
    ];
    const channel = allChannels.find((c) => c.id === channelId);
    const channelIsDaily = channel?.isDaily ?? false;
    const channelName = channel?.name ?? '';

    const postId = generateId('nano');
    const hasMedia = media.length > 0;

    // In demo mode, just add the post to local state
    if (isDemoActive(getState)) {
      const demoPost = buildPost({ id: postId, authorId: user.id, channelId, text, status: 'ready', tier });
      dispatch(addPost(demoPost));
      return demoPost;
    }

    try {
      // 1. Create post with status 'uploading' (or 'ready' if no media).
      const uploadingPost = buildPost({
        id: postId,
        authorId: user.id,
        channelId,
        text,
        status: hasMedia ? 'uploading' : 'ready',
        tier,
      });

      dispatch(addPost(uploadingPost));
      if (hasMedia) {
        // Offline, Firestore keeps this write and only settles the promise once the server has it,
        // which could be minutes. The upload queue must not wait for that: start the write, queue
        // the job now, and handle a real refusal (rules) when it comes.
        void createPost(uploadingPost).catch((createError) => {
          return handleQueuedPostCreateFailure(postId, createError, dispatch);
        });
      } else {
        await createPost(uploadingPost);
      }
      track('post_created', {
        media_type: postMediaType(media.map((file) => file.type)),
        media_count: media.length,
        tier,
        circle_kind: channelIsDaily
          ? 'daily'
          : state.channels.connectionChannels.some((c) => c.id === channelId)
            ? 'connection'
            : 'custom',
        origin,
        has_text: text.trim().length > 0,
      });

      if (!hasMedia) {
        void sendPostNotification(
          uploadingPost,
          user.firstName,
          user.lastName,
          channelName,
          channelIsDaily,
          false,
        );
        return uploadingPost;
      }

      // 2. Queue media upload and return immediately.
      //    The queue processor handles upload/retries/progress in the background.
      const queuedJob: QueuedPostUploadJob = {
        postId,
        authorId: user.id,
        channelId,
        tier,
        media,
        channelName,
        channelIsDaily,
        authorFirstName: user.firstName,
        authorLastName: user.lastName,
        retries: 0,
        queuedAt: Date.now(),
      };

      await enqueueUploadJob(queuedJob);
      dispatch(setPostUploadQueued({ postId }));
      void runUploadQueue(dispatch);

      return uploadingPost;
    } catch (err) {
      try {
        await updatePost(postId, { status: 'error' });
      } catch {
        // Ignore error if we fail to update post status
      }
      return rejectWithError(err, 'Failed to create post', rejectWithValue);
    }
  },
);

export const resumeQueuedPostUploads = createAsyncThunk(
  'posts/resumeQueuedPostUploads',
  async (_, { dispatch }) => {
    await runUploadQueue(dispatch);
    return true;
  },
);

// ── Join conversation ──────────────────────────────────────────────────────

export const joinConversation = createAsyncThunk(
  'posts/joinConversation',
  async (
    { postId, userId }: { postId: string; userId: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    // Optimistically add user to conversation enrollees
    dispatch(addConversationEnrollee({ postId, userId }));

    if (isDemoActive(getState)) {
      return { postId, userId };
    }
    try {
      await firestoreJoinConversation(postId, userId);
      return { postId, userId };
    } catch (err) {
      dispatch(removeConversationEnrollee({ postId, userId }));
      return rejectWithError(err, rejectWithValue);
    }
  },
);

// ── Add reaction with optimistic update ────────────────────────────────────

export const updatePostReactions = createAsyncThunk(
  'posts/updatePostReactions',
  async (
    { postId, newReaction }: { postId: string; newReaction: Reaction },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    const post = state.posts.items.find((item) => {
      return item.id === postId;
    });

    const reactionKey = `${postId}_${newReaction.userId}_${newReaction.emoji}`;
    if (pendingReactionKeys.has(reactionKey)) {
      return { postId, newReaction };
    }

    const alreadyReactedWithEmoji = post?.reactions.some((reaction) => {
      return reaction.userId === newReaction.userId && reaction.emoji === newReaction.emoji;
    }) ?? false;
    if (alreadyReactedWithEmoji) {
      return { postId, newReaction };
    }

    pendingReactionKeys.add(reactionKey);
    dispatch(updateReactionsOptimistic({ postId, newReaction }));
    if (isDemoActive(getState)) {
      pendingReactionKeys.delete(reactionKey);
      return { postId, newReaction };
    }

    try {
      await addReactionToPost(postId, newReaction);

      if (post && currentUser && post.authorId !== currentUser.id) {
        const notification: PostReactionNotification = {
          id: generateId('nano'),
          type: 'post_reaction',
          actorId: currentUser.id,
          target: { type: 'user', userId: post.authorId },
          createdAt: Date.now(),
          postId,
          reactorFirstName: currentUser.firstName,
          reactorLastName: currentUser.lastName,
          emoji: newReaction.emoji,
          mediaKind: null,
        };
        createAppNotification(notification).catch(() => {});
      }

      return { postId, newReaction };
    } catch (err) {
      dispatch(revertReactionsOptimistic({ postId }));
      return rejectWithError(err, rejectWithValue);
    } finally {
      pendingReactionKeys.delete(reactionKey);
    }
  },
);

const pendingMediaReactionKeys = new Set<string>();

/**
 * Reacts to a post with a GIF, or takes the person's reaction with that GIF back (tap again).
 * A person may react with several GIFs. Writes only their own key of `mediaReactions`; when a GIF is added to
 * someone else's post the Host gets the usual reaction notification with the 🖼️ fallback emoji
 * and `mediaKind: 'gif'`.
 */
export const togglePostMediaReaction = createAsyncThunk(
  'posts/togglePostMediaReaction',
  async (
    { postId, gif }: { postId: string; gif: MediaReactionChoice },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const currentUser = state.users.currentUser;
    const post = state.posts.items.find((item) => item.id === postId);
    if (!currentUser || !post) {
      return rejectWithValue('Post not found');
    }

    const pendingKey = `${postId}:${buildMediaReactionKey(gif.source, gif.providerId)}`;
    if (pendingMediaReactionKeys.has(pendingKey)) {
      return rejectWithValue(REACTION_IN_PROGRESS_MESSAGE);
    }

    const mediaKey = buildMediaReactionKey(gif.source, gif.providerId);
    // Only this one key is put back if the write fails, so a quick toggle on another GIF isn't undone.
    const previousEntry = post.mediaReactions?.[currentUser.id]?.[mediaKey] ?? null;
    const toggled = toggleOwnMediaReactions(post.mediaReactions?.[currentUser.id], gif, Date.now());
    if (!toggled.ok) {
      return rejectWithValue(MEDIA_REACTION_LIMIT_MESSAGE);
    }
    const rollBack = () => {
      dispatch(setPostMediaReactionOptimistic({ postId, userId: currentUser.id, key: mediaKey, entry: previousEntry }));
    };

    pendingMediaReactionKeys.add(pendingKey);
    dispatch(setPostMediaReactionOptimistic({ postId, userId: currentUser.id, key: mediaKey, entry: toggled.entry }));
    if (isDemoActive(getState)) {
      pendingMediaReactionKeys.delete(pendingKey);
      return { postId, added: toggled.added };
    }

    try {
      const result = await firestoreTogglePostMediaReaction(postId, currentUser.id, gif);
      if (!result.ok) {
        rollBack();
        return rejectWithValue(MEDIA_REACTION_LIMIT_MESSAGE);
      }

      if (result.added && post.authorId !== currentUser.id) {
        const notification: PostReactionNotification = {
          id: generateId('nano'),
          type: 'post_reaction',
          actorId: currentUser.id,
          target: { type: 'user', userId: post.authorId },
          createdAt: Date.now(),
          postId,
          reactorFirstName: currentUser.firstName,
          reactorLastName: currentUser.lastName,
          emoji: MEDIA_REACTION_FALLBACK_EMOJI,
          mediaKind: 'gif',
        };
        createAppNotification(notification).catch(() => {});
      }

      return { postId, added: result.added };
    } catch (err) {
      rollBack();
      return rejectWithError(err, 'Failed to update reaction', rejectWithValue);
    } finally {
      pendingMediaReactionKeys.delete(pendingKey);
    }
  },
);

export const removePostReactionEmojiForUser = createAsyncThunk(
  'posts/removePostReactionEmojiForUser',
  async (
    { postId, userId, emoji }: { postId: string; userId: string; emoji: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    dispatch(removeReactionByUserAndEmojiOptimistic({ postId, userId, emoji }));
    if (isDemoActive(getState)) {
      return { postId, userId, emoji };
    }
    try {
      await removeReactionFromPostByUserAndEmoji(postId, userId, emoji);
      return { postId, userId, emoji };
    } catch (err) {
      dispatch(revertReactionsOptimistic({ postId }));
      return rejectWithError(err, rejectWithValue);
    }
  },
);

// ── Add comment with optimistic update ─────────────────────────────────────

export const updatePostComments = createAsyncThunk(
  'posts/updatePostComments',
  async (
    { postId, newComment }: { postId: string; newComment: Comment },
    { getState, dispatch, rejectWithValue },
  ) => {
    dispatch(addCommentOptimistic({ postId, comment: newComment }));
    if (isDemoActive(getState)) {
      return { postId, newComment };
    }
    try {
      await addComment(postId, newComment);
      return { postId, newComment };
    } catch (err) {
      dispatch(removeCommentOptimistic({ postId, commentId: newComment.id }));
      return rejectWithError(err, rejectWithValue);
    }
  },
);

// ── Delete a post ──────────────────────────────────────────────────────────

export const deletePostAction = createAsyncThunk(
  'posts/deletePost',
  async (
    { postId }: { postId: string },
    { getState, dispatch, rejectWithValue },
  ) => {
    if (isDemoActive(getState)) {
      dispatch(removePost({ postId }));
      return postId;
    }
    
    try {
      await firestoreDeletePost(postId);
      dispatch(removePost({ postId }));
      // Its drafts on this device (conversation, note threads, the note sheet) go with it.
      const userId = (getState() as RootState).users.currentUser?.id;
      if (userId) void messageDrafts.clearForPost(userId, postId);
      return postId;
    } catch (err) {
      return rejectWithError(err, rejectWithValue);
    }
  },
);

export const editPostContent = createAsyncThunk(
  'posts/editPostContent',
  async (
    {
      postId,
      channelId,
      text,
      media,
      tier = 'everyday',
    }: {
      postId: string;
      channelId: string;
      text: string;
      media: MediaFile[];
      tier?: PostTier;
    },
    { getState, dispatch, rejectWithValue },
  ) => {
    const state = getState() as RootState;
    const user = state.users.currentUser;

    if (!user) {
      return rejectWithValue('User not authenticated');
    }

    const existingPost = state.posts.items.find((item) => {
      return item.id === postId;
    });

    if (!existingPost) {
      return rejectWithValue('Post not found');
    }

    if (existingPost.authorId !== user.id) {
      return rejectWithValue(userFacing('Only the person who posted this can edit it.'));
    }

    const channelChanged = existingPost.channelId !== channelId;
    const allChannels = [
      ...state.channels.items,
      ...state.channels.connectionChannels,
    ];
    const destinationChannel = allChannels.find((c) => c.id === channelId);
    const destinationIsDaily = destinationChannel?.isDaily ?? false;
    const destinationChannelName = destinationChannel?.name ?? '';

    const uploadedNewMediaUrls: string[] = [];

    try {
      // 1) Upload newly-added media first.
      const preparedMedia = await Promise.all(
        media.map(async (item, index) => {
          const isExisting = Boolean(item.existingUrl);
          if (isExisting) {
            const existingUrl = item.existingUrl ?? '';
            const previous = (existingPost.media ?? []).find((m) => {
              return sameStorageObjectUrl(m.url, existingUrl);
            });
            const nextTitle = item.title === undefined ? (previous?.title ?? null) : item.title;
            const nextCaption = item.caption === undefined ? (previous?.caption ?? null) : item.caption;
            return {
              // Reuse the canonical URL from Firestore when we can, so edit
              // round-trips don't persist a malformed/transcoded URL.
              url: previous?.url ?? existingUrl,
              type: inferPostMediaType(item.type),
              title: nextTitle,
              caption: nextCaption,
              ...(previous?.thumbnailUrl ? { thumbnailUrl: previous.thumbnailUrl } : {}),
            };
          }

          const fileName = item.name || getFileNameFromUri(item.uri, `media-${Date.now()}-${index}`);
          const uploadedUrl = await uploadPostMedia(postId, item.uri, fileName, item.type);
          uploadedNewMediaUrls.push(uploadedUrl);

          let thumbnailUrl: string | null = null;
          if (item.type.startsWith('video/') && item.thumbnailUri) {
            const thumbName = `${fileName.replace(/\.[^.]+$/, '')}_thumb.jpg`;
            thumbnailUrl = await uploadPostMedia(postId, item.thumbnailUri, thumbName, 'image/jpeg');
            uploadedNewMediaUrls.push(thumbnailUrl);
          }

          return {
            url: uploadedUrl,
            type: inferPostMediaType(item.type),
            title: item.title ?? null,
            caption: item.caption ?? null,
            ...(thumbnailUrl ? { thumbnailUrl } : {}),
          };
        }),
      );

      // 2) Determine removed media now; delete from storage only after post save succeeds.
      const existingMedia = existingPost.media ?? [];
      const removedItems = existingMedia.filter((item) => {
        return !preparedMedia.some((preparedItem) => {
          return sameStorageObjectUrl(preparedItem.url, item.url);
        });
      });

      const editTimestamp = Date.now();
      const updatePayload: Partial<Post> = {
        channelId,
        text: text.trim(),
        media: preparedMedia,
        tier,
        lastEditedAt: editTimestamp,
        ...(channelChanged ? { timestamp: editTimestamp } : {}),
      };

      if (isDemoActive(getState)) {
        dispatch(updatePostFields({ postId, data: updatePayload }));
        return { postId, updated: updatePayload };
      }

      await updatePost(postId, updatePayload);
      if (channelChanged) {
        const republishedPost: Post = {
          ...existingPost,
          ...updatePayload,
          id: postId,
          authorId: existingPost.authorId,
          channelId,
          text: text.trim(),
          media: preparedMedia,
          reactions: existingPost.reactions,
          conversationEnrollees: existingPost.conversationEnrollees,
          markedForDeletionAt: existingPost.markedForDeletionAt,
          status: existingPost.status,
          tier,
          timestamp: editTimestamp,
          lastEditedAt: editTimestamp,
        };
        void sendPostNotification(
          republishedPost,
          user.firstName,
          user.lastName,
          destinationChannelName,
          destinationIsDaily,
          preparedMedia.length > 0,
        );
      }

      // 3) Best-effort storage cleanup for media removed by the edit.
      await Promise.all(
        removedItems.flatMap((removed) => {
          const urlsToDelete = [removed.url, ...(removed.thumbnailUrl ? [removed.thumbnailUrl] : [])];
          return urlsToDelete.map(async (url) => {
            try {
              await deletePostMediaByUrl(url);
            } catch {
              // Ignore cleanup failures after the post document has been saved.
            }
          });
        }),
      );

      return { postId, updated: updatePayload };
    } catch (err) {
      // Best-effort cleanup for newly uploaded files when edit fails.
      await Promise.all(
        uploadedNewMediaUrls.map(async (url) => {
          try {
            await deletePostMediaByUrl(url);
          } catch {
            // Ignore cleanup failures
          }
        }),
      );

      return rejectWithError(err, 'Failed to edit post', rejectWithValue);
    }
  },
);
