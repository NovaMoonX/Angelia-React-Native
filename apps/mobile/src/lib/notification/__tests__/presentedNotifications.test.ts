import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserInboxItem } from '@/models/types';
import {
  extractPresentedPushData,
  getPushIdentifiersForSurface,
  getPushInboxSurface,
  getReadPushIdentifiers,
  matchesDataFilter,
  parseAndroidTagData,
  pushMatchesInboxItem,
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

const push = (identifier: string, data: Record<string, string> | undefined): PresentedPush => {
  return { identifier, data };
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

describe('getReadPushIdentifiers', () => {
  const presented = [
    push('read', { type: 'new_post', postId: 'p1' }),
    push('unread', { type: 'new_post', postId: 'p2' }),
    push('no-item', { type: 'new_post', postId: 'p3' }),
    push('reminder', { type: 'midday' }),
    push('mixed', { type: 'conversation_message', postId: 'p4' }),
  ];

  it('clears only pushes whose matching items are all read', () => {
    const recent = [
      item({ type: 'new_post', postId: 'p1', readAt: 100 }),
      item({ type: 'new_post', postId: 'p2' }),
      item({ type: 'conversation_message', postId: 'p4', readAt: 100 }),
      item({ type: 'conversation_message', postId: 'p4' }),
    ];
    assert.deepEqual(getReadPushIdentifiers(presented, recent), ['read']);
  });

  it('clears nothing before the inbox has loaded', () => {
    assert.deepEqual(getReadPushIdentifiers(presented, []), []);
  });
});

describe('getPushInboxSurface', () => {
  it('maps types to the screen that lists them', () => {
    assert.equal(getPushInboxSurface({ type: 'post_reaction', postId: 'p1' }, []), 'post_activity');
    assert.equal(getPushInboxSurface({ type: 'connection_request', connectionRequestId: 'c' }, []), 'notifications');
    assert.equal(getPushInboxSurface({ type: 'midday' }, []), null);
  });

  it('takes a private note reply surface from its inbox item', () => {
    const data = { type: 'private_note_reply', postId: 'p1', noteId: 'n1' };
    assert.equal(getPushInboxSurface(data, []), null);
    assert.equal(
      getPushInboxSurface(data, [item({ type: 'private_note_reply', postId: 'p1', noteId: 'n1', surface: 'post_activity' })]),
      'post_activity',
    );
  });
});

describe('getPushIdentifiersForSurface', () => {
  it('returns the pushes listed on that screen', () => {
    const presented = [
      push('a', { type: 'new_post', postId: 'p1' }),
      push('b', { type: 'post_reaction', postId: 'p1' }),
      push('c', { type: 'midday' }),
      push('d', undefined),
    ];
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'notifications', []), ['a']);
    assert.deepEqual(getPushIdentifiersForSurface(presented, 'post_activity', []), ['b']);
  });
});
