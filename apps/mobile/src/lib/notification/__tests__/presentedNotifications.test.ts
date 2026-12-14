import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserInboxItem } from '@/models/types';
import {
  extractPresentedPushData,
  getPushInboxItemId,
  getPushIdentifiersForSurface,
  getReadPushIdentifiers,
  matchesDataFilter,
  parseAndroidTagData,
  pushMatchesInboxItem,
  toEpochMillis,
  type PresentedPush,
} from '../presentedNotifications';

const item = (fields: Record<string, unknown>): UserInboxItem => {
  return {
    id: `item-${String(fields.type)}-${String(fields.postId ?? fields.connectionRequestId ?? '')}`,
    surface: 'notifications',
    actorId: 'actor',
    createdAt: 1,
    readAt: null,
    ...fields,
  } as unknown as UserInboxItem;
};

/** Epoch ms the pushes in these tests arrived; items read at or after it count as read. */
const PUSHED_AT = 1_700_000_000_000;

const push = (
  identifier: string,
  data: Record<string, string> | undefined,
  date: number | undefined = PUSHED_AT,
): PresentedPush => {
  return { identifier, data, date };
};

/** What expo-notifications reports for a tag-carrying Android push the FCM SDK posted. */
const androidIdentifier = (tag: string): string => {
  return `expo-notifications://foreign_notifications?tag=${encodeURIComponent(tag)}&id=0`;
};

describe('parseAndroidTagData', () => {
  it('reads the ids out of the server tag', () => {
    const identifier = androidIdentifier('angelia:type=private_note_reply&postId=p1&noteId=n%201&n=abc');
    assert.deepEqual(parseAndroidTagData(identifier), {
      type: 'private_note_reply',
      postId: 'p1',
      noteId: 'n 1',
      n: 'abc',
    });
  });

  it('ignores FCM default tags, local notifications and malformed input', () => {
    assert.equal(parseAndroidTagData(androidIdentifier('FCM-Notification:12345')), undefined);
    assert.equal(parseAndroidTagData('daily-prompt'), undefined);
    assert.equal(parseAndroidTagData('expo-notifications://foreign_notifications?id=3'), undefined);
    assert.equal(parseAndroidTagData('expo-notifications://foreign_notifications?tag=%E0%A4%A&id=3'), undefined);
  });
});

describe('extractPresentedPushData', () => {
  it('uses content.data when it has a type (Android, app-posted)', () => {
    const data = extractPresentedPushData({
      request: { identifier: 'x', content: { data: { type: 'new_post', postId: 'p1' } }, trigger: null },
    });
    assert.deepEqual(data, { type: 'new_post', postId: 'p1' });
  });

  it('falls back to the iOS push trigger payload (FCM keys at the top level)', () => {
    const data = extractPresentedPushData({
      request: {
        identifier: 'ios-id',
        content: { data: null },
        trigger: { type: 'push', payload: { aps: { badge: 2 }, type: 'conversation_message', postId: 'p2', 'gcm.message_id': 'm' } },
      },
    });
    assert.equal(data?.type, 'conversation_message');
    assert.equal(data?.postId, 'p2');
  });

  it('falls back to the Android tag when the extras carry no type', () => {
    const data = extractPresentedPushData({
      request: {
        identifier: androidIdentifier('angelia:type=connection_request&connectionRequestId=c1&n=z'),
        content: { data: { 'android.title': 'Hi' } },
        trigger: null,
      },
    });
    assert.equal(data?.type, 'connection_request');
    assert.equal(data?.connectionRequestId, 'c1');
  });

  it('keeps the data of a local reminder', () => {
    const data = extractPresentedPushData({
      request: { identifier: 'daily-prompt', content: { data: { type: 'midday', promptIndex: '2' } }, trigger: null },
    });
    assert.deepEqual(data, { type: 'midday', promptIndex: '2' });
  });
});

describe('matchesDataFilter', () => {
  it('needs every filter key to match', () => {
    const data = { type: 'new_post', postId: 'p1' };
    assert.equal(matchesDataFilter(data, { type: 'new_post', postId: 'p1' }), true);
    assert.equal(matchesDataFilter(data, { type: 'new_post', postId: 'p2' }), false);
    assert.equal(matchesDataFilter(undefined, { type: 'new_post' }), false);
  });
});

describe('pushMatchesInboxItem', () => {
  it('matches on type and the identifying ids', () => {
    assert.equal(pushMatchesInboxItem({ type: 'new_post', postId: 'p1' }, item({ type: 'new_post', postId: 'p1' })), true);
    assert.equal(pushMatchesInboxItem({ type: 'new_post', postId: 'p1' }, item({ type: 'new_post', postId: 'p2' })), false);
    assert.equal(pushMatchesInboxItem({ type: 'post_reaction', postId: 'p1' }, item({ type: 'new_post', postId: 'p1' })), false);
  });

  it('needs the note id for a private note reply', () => {
    const reply = item({ type: 'private_note_reply', postId: 'p1', noteId: 'n1' });
    assert.equal(pushMatchesInboxItem({ type: 'private_note_reply', postId: 'p1', noteId: 'n1' }, reply), true);
    assert.equal(pushMatchesInboxItem({ type: 'private_note_reply', postId: 'p1', noteId: 'n2' }, reply), false);
    assert.equal(pushMatchesInboxItem({ type: 'private_note_reply', postId: 'p1' }, reply), false);
  });

  it('matches requests by their request id', () => {
    assert.equal(
      pushMatchesInboxItem(
        { type: 'join_channel_request', joinRequestId: 'j1' },
        item({ type: 'join_channel_request', joinRequestId: 'j1' }),
      ),
      true,
    );
    assert.equal(
      pushMatchesInboxItem(
        { type: 'custom_circle_invite', requestId: 'r1' },
        item({ type: 'custom_circle_invite', requestId: 'r2' }),
      ),
      false,
    );
  });

  it('never matches an unknown type or a push without data', () => {
    assert.equal(pushMatchesInboxItem({ type: 'midday' }, item({ type: 'new_post', postId: 'p1' })), false);
    assert.equal(pushMatchesInboxItem(undefined, item({ type: 'new_post', postId: 'p1' })), false);
  });
});

describe('toEpochMillis', () => {
  it('keeps milliseconds and converts seconds', () => {
    assert.equal(toEpochMillis(1_700_000_000_000), 1_700_000_000_000);
    assert.equal(toEpochMillis(1_700_000_000), 1_700_000_000_000);
    assert.equal(toEpochMillis(1_700_000_000.5), 1_700_000_000_500);
  });

  it('is null for a missing or nonsense date', () => {
    assert.equal(toEpochMillis(undefined), null);
    assert.equal(toEpochMillis(0), null);
    assert.equal(toEpochMillis(Number.NaN), null);
  });
});

describe('getPushInboxItemId', () => {
  it('uses n, or the per-post id for a post_reaction, and is null without either', () => {
    assert.equal(getPushInboxItemId({ type: 'new_post', postId: 'p1', n: 'abc' }), 'abc');
    assert.equal(getPushInboxItemId({ type: 'post_reaction', postId: 'p1', n: 'abc' }), 'p1_post_reaction');
    assert.equal(getPushInboxItemId({ type: 'new_post', postId: 'p1' }), null);
    assert.equal(getPushInboxItemId({ type: 'new_post', postId: 'p1', n: 'abc', inboxItemId: 'xyz' }), 'xyz');
    assert.equal(
      getPushInboxItemId({ type: 'post_reaction', postId: 'p1', n: 'abc', inboxItemId: 'p1_post_reaction' }),
      'p1_post_reaction',
    );
    assert.equal(getPushInboxItemId(undefined), null);
  });
});

describe('getReadPushIdentifiers', () => {
  const READ_AFTER = PUSHED_AT + 5000;
  const presented = [
    push('read', { type: 'new_post', postId: 'p1' }),
    push('unread', { type: 'new_post', postId: 'p2' }),
    push('no-item', { type: 'new_post', postId: 'p3' }),
    push('reminder', { type: 'midday' }),
    push('mixed', { type: 'conversation_message', postId: 'p4' }),
  ];

  it('clears only pushes whose matching items are all read', () => {
    const recent = [
      item({ type: 'new_post', postId: 'p1', readAt: READ_AFTER }),
      item({ type: 'new_post', postId: 'p2' }),
      item({ type: 'conversation_message', postId: 'p4', readAt: READ_AFTER }),
      item({ type: 'conversation_message', postId: 'p4' }),
    ];
    assert.deepEqual(getReadPushIdentifiers(presented, recent), ['read']);
  });

  it('clears nothing before the inbox has loaded', () => {
    assert.deepEqual(getReadPushIdentifiers(presented, []), []);
  });

  it('leaves a push that arrived after the item was read (item reused by a new event)', () => {
    // The pre-background snapshot says the reaction item was read at T; a new reaction then
    // reset it to unread server-side and its push arrived after T.
    const stale = [item({ id: 'p1_post_reaction', type: 'post_reaction', postId: 'p1', readAt: PUSHED_AT - 60_000 })];
    const fresh = [push('new-reaction', { type: 'post_reaction', postId: 'p1' })];
    assert.deepEqual(getReadPushIdentifiers(fresh, stale), []);
  });

  it('clears a push that was read after it arrived, and the older one read since', () => {
    const recent = [item({ id: 'p1_post_reaction', type: 'post_reaction', postId: 'p1', readAt: PUSHED_AT + 1 })];
    const older = push('older', { type: 'post_reaction', postId: 'p1' }, PUSHED_AT - 60_000);
    const exact = push('exact', { type: 'post_reaction', postId: 'p1' }, PUSHED_AT + 1);
    assert.deepEqual(getReadPushIdentifiers([older, exact], recent), ['older', 'exact']);
  });

  it('clears a second push on a post when its own item is read elsewhere, despite an earlier read item', () => {
    // First reply read before the second push arrived; the second item read on another device after it.
    const recent = [
      item({ id: 'first', type: 'comment_reply', postId: 'p1', readAt: PUSHED_AT - 60_000 }),
      item({ id: 'second', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
    ];
    const first = push('first-push', { type: 'comment_reply', postId: 'p1', n: 'first' }, PUSHED_AT - 120_000);
    const second = push('second-push', { type: 'comment_reply', postId: 'p1', n: 'second' });
    assert.deepEqual(getReadPushIdentifiers([first, second], recent), ['first-push', 'second-push']);
  });

  it('leaves a push whose own item was read before it arrived, even if another item on the post was read after', () => {
    const recent = [
      item({ id: 'first', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
      item({ id: 'second', type: 'comment_reply', postId: 'p1', readAt: PUSHED_AT - 60_000 }),
    ];
    const second = push('second-push', { type: 'comment_reply', postId: 'p1', n: 'second' });
    assert.deepEqual(getReadPushIdentifiers([second], recent), []);
  });

  it('leaves a push whose own item is still unread or not loaded', () => {
    const recent = [
      item({ id: 'first', type: 'new_post', postId: 'p1', readAt: READ_AFTER }),
      item({ id: 'second', type: 'new_post', postId: 'p1' }),
    ];
    const unread = push('unread', { type: 'new_post', postId: 'p1', n: 'second' });
    const missing = push('missing', { type: 'new_post', postId: 'p1', n: 'gone' });
    assert.deepEqual(getReadPushIdentifiers([unread, missing], recent), []);
  });

  it('matches a post_reaction to its per-post item, whatever the tag n is', () => {
    const recent = [item({ id: 'p1_post_reaction', type: 'post_reaction', postId: 'p1', readAt: READ_AFTER })];
    const reaction = push('r', { type: 'post_reaction', postId: 'p1', n: 'some-notification-id' });
    assert.deepEqual(getReadPushIdentifiers([reaction], recent), ['r']);
    const stale = [item({ id: 'p1_post_reaction', type: 'post_reaction', postId: 'p1', readAt: PUSHED_AT - 1 })];
    assert.deepEqual(getReadPushIdentifiers([reaction], stale), []);
  });

  it('matches an iOS-shaped push by the inboxItemId in its data', () => {
    // iOS: expo-notifications puts the FCM data keys in trigger.payload; there is no Android tag.
    const iosPush = (identifier: string, inboxItemId: string): PresentedPush => {
      return {
        identifier,
        date: PUSHED_AT,
        data: extractPresentedPushData({
          date: PUSHED_AT,
          request: {
            identifier,
            content: {},
            trigger: { payload: { type: 'comment_reply', postId: 'p1', inboxItemId } },
          },
        }),
      };
    };
    const recent = [
      item({ id: 'first', type: 'comment_reply', postId: 'p1', readAt: PUSHED_AT - 60_000 }),
      item({ id: 'second', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
      item({ id: 'third', type: 'comment_reply', postId: 'p1' }),
    ];
    assert.deepEqual(
      getReadPushIdentifiers([iosPush('a', 'second'), iosPush('b', 'third'), iosPush('c', 'first')], recent),
      ['a'],
    );
  });

  it('reads inboxItemId from the Android tag too', () => {
    const data = parseAndroidTagData(
      androidIdentifier('angelia:type=post_reaction&postId=p1&inboxItemId=p1_post_reaction&n=zzz'),
    );
    assert.equal(getPushInboxItemId(data), 'p1_post_reaction');
  });

  it('falls back to every matching item when the push has no n', () => {
    const recent = [
      item({ id: 'first', type: 'comment_reply', postId: 'p1', readAt: PUSHED_AT - 60_000 }),
      item({ id: 'second', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
    ];
    const noN = push('old-payload', { type: 'comment_reply', postId: 'p1' });
    assert.deepEqual(getReadPushIdentifiers([noN], recent), []);
    const allRead = [
      item({ id: 'first', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
      item({ id: 'second', type: 'comment_reply', postId: 'p1', readAt: READ_AFTER }),
    ];
    assert.deepEqual(getReadPushIdentifiers([noN], allRead), ['old-payload']);
  });

  it('reads the push date in seconds as well as milliseconds', () => {
    const recent = [item({ type: 'new_post', postId: 'p1', readAt: PUSHED_AT + 1000 })];
    const inSeconds = push('s', { type: 'new_post', postId: 'p1' }, PUSHED_AT / 1000);
    const laterInSeconds = push('later', { type: 'new_post', postId: 'p1' }, PUSHED_AT / 1000 + 60);
    assert.deepEqual(getReadPushIdentifiers([inSeconds, laterInSeconds], recent), ['s']);
  });

  it('leaves a push whose date is unknown', () => {
    const recent = [item({ type: 'new_post', postId: 'p1', readAt: READ_AFTER })];
    const undated: PresentedPush = { identifier: 'x', data: { type: 'new_post', postId: 'p1' } };
    assert.deepEqual(getReadPushIdentifiers([undated], recent), []);
  });
});

describe('getPushIdentifiersForSurface', () => {
  const presented = [
    push('a', { type: 'new_post', postId: 'p1' }),
    push('b', { type: 'post_reaction', postId: 'p1' }),
    push('c', { type: 'midday' }),
    push('d', undefined),
    push('e', { type: 'new_post', postId: 'p-hidden' }),
    push('f', { type: 'private_note_reply', postId: 'p1', noteId: 'n1' }),
  ];
  const visible = [
    item({ type: 'new_post', postId: 'p1', surface: 'notifications' }),
    item({ type: 'post_reaction', postId: 'p1', surface: 'post_activity' }),
    item({ type: 'private_note_reply', postId: 'p1', noteId: 'n1', surface: 'post_activity' }),
  ];

  it('returns the pushes whose item that screen shows', () => {
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'notifications', visible), ['a']);
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'post_activity', visible), ['b', 'f']);
  });

  it('leaves a push with no visible item (post not loaded, circle left, inbox not loaded)', () => {
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'notifications', []), []);
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'post_activity', []), []);
    assert.ok(!getPushIdentifiersForSurface(presented, 'notifications', visible).includes('e'));
  });
});
