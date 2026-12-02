import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyNewPosts,
  firstVisitTimestamp,
  isUnseenNewPost,
  nextLastSeenTimestamp,
  viewableIndexRange,
  type NewPostLike,
} from '../newPosts';

const ME = 'me';
const post = (id: string, timestamp: number, over: Partial<NewPostLike> = {}): NewPostLike => ({
  id,
  authorId: 'other',
  timestamp,
  status: 'ready',
  ...over,
});
const ctx = (lastSeenTimestamp: number, seen: string[] = []) => ({
  currentUserId: ME,
  lastSeenTimestamp,
  seenIds: new Set(seen),
});

describe('isUnseenNewPost', () => {
  it('needs ready, someone else, newer than stored, not seen', () => {
    assert.equal(isUnseenNewPost(post('a', 200), ctx(100)), true);
    assert.equal(isUnseenNewPost(post('a', 100), ctx(100)), false);
    assert.equal(isUnseenNewPost(post('a', 200, { authorId: ME }), ctx(100)), false);
    assert.equal(isUnseenNewPost(post('a', 200, { status: 'uploading' }), ctx(100)), false);
    assert.equal(isUnseenNewPost(post('a', 200), ctx(100, ['a'])), false);
  });
});

describe('classifyNewPosts', () => {
  // newest first: index 0 is the newest
  const list = [post('p0', 500), post('p1', 400), post('p2', 300), post('p3', 200), post('p4', 50)];

  it('puts unseen posts above the first viewable index above and below the last below', () => {
    const { above, below } = classifyNewPosts(list, ctx(100), { firstIndex: 2, lastIndex: 2 });
    assert.deepEqual(above.map((p) => p.id), ['p0', 'p1']);
    assert.deepEqual(below.map((p) => p.id), ['p3']);
  });

  it('never counts a post inside the viewable range', () => {
    const { above, below } = classifyNewPosts(list, ctx(100), { firstIndex: 0, lastIndex: 3 });
    assert.deepEqual(above, []);
    assert.deepEqual(below, []);
  });

  it('skips seen posts, own posts and old posts', () => {
    const mixed = [post('a', 500, { authorId: ME }), post('b', 400), post('c', 300), post('d', 20)];
    const { above, below } = classifyNewPosts(mixed, ctx(100, ['c']), { firstIndex: 3, lastIndex: 3 });
    assert.deepEqual(above.map((p) => p.id), ['b']);
    assert.deepEqual(below, []);
  });

  it('counts only posts in the list it is given (filtered-out posts are neither)', () => {
    const filtered = [list[1], list[3]];
    const { above, below } = classifyNewPosts(filtered, ctx(100), { firstIndex: 0, lastIndex: 0 });
    assert.deepEqual(above, []);
    assert.deepEqual(below.map((p) => p.id), ['p3']);
  });

  it('works for oldest-first order (new posts are below)', () => {
    const oldestFirst = [...list].reverse();
    const { above, below } = classifyNewPosts(oldestFirst, ctx(100), { firstIndex: 0, lastIndex: 1 });
    assert.deepEqual(above, []);
    assert.deepEqual(below.map((p) => p.id), ['p2', 'p1', 'p0']);
  });

  it('gives no pills without a range or on a first visit', () => {
    assert.deepEqual(classifyNewPosts(list, ctx(100), null), { above: [], below: [] });
    assert.deepEqual(classifyNewPosts(list, ctx(0), { firstIndex: 2, lastIndex: 2 }), { above: [], below: [] });
  });
});

describe('nextLastSeenTimestamp', () => {
  const list = [post('p0', 500), post('p1', 400), post('p2', 50)];

  it('advances to the newest once every newer post has been seen', () => {
    assert.equal(nextLastSeenTimestamp(list, ctx(100, ['p0', 'p1'])), 500);
  });

  it('waits while any newer post is unseen', () => {
    assert.equal(nextLastSeenTimestamp(list, ctx(100, ['p0'])), null);
  });

  it('has nothing to advance to when nothing is newer, and ignores first visits', () => {
    assert.equal(nextLastSeenTimestamp(list, ctx(900)), null);
    assert.equal(nextLastSeenTimestamp(list, ctx(0, ['p0', 'p1'])), null);
  });

  it('ignores own posts', () => {
    const own = [post('a', 700, { authorId: ME }), post('b', 400)];
    assert.equal(nextLastSeenTimestamp(own, ctx(100, ['b'])), 400);
  });
});

describe('firstVisitTimestamp / viewableIndexRange', () => {
  it('uses the newest ready post, or null with none', () => {
    assert.equal(firstVisitTimestamp([post('a', 5), post('b', 9), post('c', 99, { status: 'uploading' })]), 9);
    assert.equal(firstVisitTimestamp([]), null);
  });

  it('reads min and max viewable index', () => {
    assert.deepEqual(viewableIndexRange([4, 2, 3]), { firstIndex: 2, lastIndex: 4 });
    assert.equal(viewableIndexRange([]), null);
  });
});
