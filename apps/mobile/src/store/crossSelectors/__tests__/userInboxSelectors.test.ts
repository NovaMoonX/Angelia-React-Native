import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RootState } from '@/store';
import type { UserInboxItem } from '@/models/types';
import {
  selectInboxBadgeReady,
  selectUnreadInboxBadgeCount,
} from '../userInboxSelectors';

const item = (id: string, readAt: number | null): UserInboxItem => {
  return {
    id,
    type: 'new_post',
    surface: 'notifications',
    actorId: 'a',
    postId: 'p',
    createdAt: 1,
    readAt,
  } as unknown as UserInboxItem;
};

const makeState = (overrides: {
  items?: UserInboxItem[];
  inboxLoaded?: boolean;
  recentItems?: UserInboxItem[] | null;
  postsLoaded?: boolean;
  channelCount?: number;
}): RootState => {
  return {
    userInbox: {
      items: overrides.items ?? [],
      loaded: overrides.inboxLoaded ?? true,
      recentItems: overrides.recentItems === undefined ? [] : overrides.recentItems,
    },
    posts: { loaded: overrides.postsLoaded ?? true },
    channels: { items: new Array(overrides.channelCount ?? 1).fill({}) },
  } as unknown as RootState;
};

describe('selectUnreadInboxBadgeCount', () => {
  it('counts the unread items the app shows', () => {
    const state = makeState({ items: [item('1', null), item('2', null), item('3', 5)] });
    assert.equal(selectUnreadInboxBadgeCount(state), 2);
  });

  it('is memoised on the items array', () => {
    const items = [item('1', null)];
    const first = selectUnreadInboxBadgeCount(makeState({ items }));
    const second = selectUnreadInboxBadgeCount(makeState({ items }));
    assert.equal(first, second);
  });
});

describe('selectInboxBadgeReady', () => {
  it('is ready once the inbox, posts and circles have loaded', () => {
    assert.equal(selectInboxBadgeReady(makeState({})), true);
  });

  it('waits for a successful inbox snapshot (a failed listener leaves recentItems null)', () => {
    assert.equal(selectInboxBadgeReady(makeState({ recentItems: null })), false);
  });

  it('waits for the filtered items to be computed', () => {
    assert.equal(selectInboxBadgeReady(makeState({ inboxLoaded: false })), false);
  });

  it('waits for posts and circles', () => {
    assert.equal(selectInboxBadgeReady(makeState({ postsLoaded: false })), false);
    assert.equal(selectInboxBadgeReady(makeState({ channelCount: 0 })), false);
  });
});
