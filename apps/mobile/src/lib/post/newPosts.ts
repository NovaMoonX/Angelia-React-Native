/**
 * Pure rules for the feed's two "new posts" pills (above / below). No React Native imports so the
 * rules run under `npx tsx --test`.
 *
 * A post is **unseen** when it is ready, written by someone else, newer than the stored last-seen
 * timestamp, and has not been on screen this session. Its direction comes from its index in the
 * list the person is looking at (the filtered feed) compared with the viewable range.
 */

export interface NewPostLike {
  id: string;
  authorId: string;
  timestamp: number;
  status: string;
}

/** Indices (into the list being classified) of the first and last viewable items. */
export interface ViewableIndexRange {
  firstIndex: number;
  lastIndex: number;
}

export interface NewPostsContext {
  currentUserId: string;
  /** Stored last-seen timestamp. 0 means a first-ever visit (never classify against it). */
  lastSeenTimestamp: number;
  /** Ids of posts that have been on screen this session. */
  seenIds: ReadonlySet<string>;
}

/** Ready, by someone else, and newer than the stored timestamp, before looking at what was seen. */
function isNewerCandidate(post: NewPostLike, ctx: NewPostsContext): boolean {
  return (
    post.status === 'ready' &&
    post.authorId !== ctx.currentUserId &&
    post.timestamp > ctx.lastSeenTimestamp
  );
}

export function isUnseenNewPost(post: NewPostLike, ctx: NewPostsContext): boolean {
  return isNewerCandidate(post, ctx) && !ctx.seenIds.has(post.id);
}

/**
 * Splits the unseen posts in `listPosts` (in list order) into those above and below the viewable
 * range. A post inside the range is on screen, so it is in neither. `above` is in list order, so
 * its last element is the nearest to the viewport; `below[0]` is the nearest below.
 * No range (nothing measured yet) or a first visit means no pills.
 */
export function classifyNewPosts<T extends NewPostLike>(
  listPosts: readonly T[],
  ctx: NewPostsContext,
  range: ViewableIndexRange | null,
): { above: T[]; below: T[] } {
  const above: T[] = [];
  const below: T[] = [];
  if (range === null || ctx.lastSeenTimestamp <= 0) {
    return { above, below };
  }
  listPosts.forEach((post, index) => {
    if (!isUnseenNewPost(post, ctx)) return;
    if (index < range.firstIndex) above.push(post);
    else if (index > range.lastIndex) below.push(post);
  });
  return { above, below };
}

/**
 * The timestamp to store once every post in `listPosts` that is newer than the stored one has
 * been seen: the newest of them. Returns null when there is nothing to advance to or something is
 * still unseen. Posts hidden by the active filter are not in `listPosts`, so they neither block
 * nor are counted.
 */
export function nextLastSeenTimestamp(
  listPosts: readonly NewPostLike[],
  ctx: NewPostsContext,
): number | null {
  if (ctx.lastSeenTimestamp <= 0) return null;
  const candidates = listPosts.filter((post) => isNewerCandidate(post, ctx));
  if (candidates.length === 0) return null;
  if (candidates.some((post) => !ctx.seenIds.has(post.id))) return null;
  return Math.max(...candidates.map((post) => post.timestamp));
}

/**
 * First-ever visit (nothing stored): every existing post counts as seen so a fresh install gets
 * no pills. Returns the timestamp to store, or null when there are no ready posts yet.
 */
export function firstVisitTimestamp(posts: readonly NewPostLike[]): number | null {
  const ready = posts.filter((post) => post.status === 'ready');
  if (ready.length === 0) return null;
  return Math.max(...ready.map((post) => post.timestamp));
}

/** Min and max index among the viewable items, or null when none are viewable. */
export function viewableIndexRange(indices: readonly number[]): ViewableIndexRange | null {
  if (indices.length === 0) return null;
  return { firstIndex: Math.min(...indices), lastIndex: Math.max(...indices) };
}
