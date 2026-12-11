// Run with: npx tsx --test src/lib/reaction/__tests__/mediaReaction.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_MEDIA_REACTIONS,
  buildMediaReactionKey,
  getMediaReactionGroups,
  getMediaReactionUserIds,
  hasUserMediaReaction,
  isDisplayableMediaReaction,
  isTrustedMediaUrl,
  toggleMediaReactionMap,
  type MediaReactionChoice,
} from '../mediaReaction';
import type { MediaReactions } from '../../../models/types';

function gif(id: string): MediaReactionChoice {
  return {
    source: 'klipy',
    providerId: id,
    previewUrl: `https://static.klipy.com/ii/abc/${id}-sm.webp`,
    fullUrl: `https://static.klipy.com/ii/abc/${id}-md.webp`,
    width: 498,
    height: 320,
  };
}

function add(map: MediaReactions | undefined, userId: string, id: string, now: number): MediaReactions {
  const result = toggleMediaReactionMap(map, userId, gif(id), now);
  assert.ok(result.ok);
  return result.next;
}

describe('buildMediaReactionKey', () => {
  it('is the source and the provider id', () => {
    assert.equal(buildMediaReactionKey('klipy', '8041071659142944'), 'klipy:8041071659142944');
  });
});

describe('toggleMediaReactionMap', () => {
  it('adds a new GIF with its details and the person', () => {
    const result = toggleMediaReactionMap(undefined, 'alex', gif('1'), 1000);
    assert.ok(result.ok);
    assert.equal(result.added, true);
    assert.deepEqual(result.next['klipy:1'], {
      kind: 'gif',
      source: 'klipy',
      providerId: '1',
      previewUrl: 'https://static.klipy.com/ii/abc/1-sm.webp',
      fullUrl: 'https://static.klipy.com/ii/abc/1-md.webp',
      width: 498,
      height: 320,
      userIds: ['alex'],
      reactedAt: { alex: 1000 },
    });
  });

  it('adds a second person to the same GIF', () => {
    const map = add(add(undefined, 'alex', '1', 1000), 'sam', '1', 2000);
    assert.deepEqual(map['klipy:1'].userIds, ['alex', 'sam']);
    assert.deepEqual(map['klipy:1'].reactedAt, { alex: 1000, sam: 2000 });
  });

  it('removes your reaction when you react with the same GIF again, keeping the others', () => {
    const map = add(add(undefined, 'alex', '1', 1000), 'sam', '1', 2000);
    const result = toggleMediaReactionMap(map, 'alex', gif('1'), 3000);
    assert.ok(result.ok);
    assert.equal(result.added, false);
    assert.deepEqual(result.next['klipy:1'].userIds, ['sam']);
    assert.deepEqual(result.next['klipy:1'].reactedAt, { sam: 2000 });
  });

  it('drops the entry when nobody reacted with it any more', () => {
    const map = add(undefined, 'alex', '1', 1000);
    const result = toggleMediaReactionMap(map, 'alex', gif('1'), 2000);
    assert.ok(result.ok);
    assert.deepEqual(result.next, {});
  });

  it('allows several different GIFs from one person', () => {
    const map = add(add(add(undefined, 'alex', '1', 1), 'alex', '2', 2), 'alex', '3', 3);
    assert.deepEqual(Object.keys(map).sort(), ['klipy:1', 'klipy:2', 'klipy:3']);
    assert.ok(hasUserMediaReaction(map, 'alex'));
  });

  it('never changes the map it was given', () => {
    const before = add(undefined, 'alex', '1', 1000);
    const snapshot = JSON.parse(JSON.stringify(before));
    toggleMediaReactionMap(before, 'sam', gif('1'), 2000);
    toggleMediaReactionMap(before, 'alex', gif('1'), 3000);
    assert.deepEqual(before, snapshot);
  });

  it(`refuses a new GIF once ${MAX_MEDIA_REACTIONS} different ones are there, but still lets people join or leave`, () => {
    let map: MediaReactions = {};
    for (let index = 0; index < MAX_MEDIA_REACTIONS; index++) {
      map = add(map, 'alex', String(index), index);
    }
    const refused = toggleMediaReactionMap(map, 'alex', gif('new'), 99);
    assert.deepEqual(refused, { ok: false, reason: 'limit' });

    const joined = toggleMediaReactionMap(map, 'sam', gif('3'), 99);
    assert.ok(joined.ok);
    assert.deepEqual(joined.next['klipy:3'].userIds, ['alex', 'sam']);

    const left = toggleMediaReactionMap(map, 'alex', gif('3'), 99);
    assert.ok(left.ok);
    assert.equal(Object.keys(left.next).length, MAX_MEDIA_REACTIONS - 1);
    // With a slot free again, a new GIF fits.
    const fits = toggleMediaReactionMap(left.next, 'alex', gif('new'), 100);
    assert.ok(fits.ok);
  });
});

describe('hasUserMediaReaction', () => {
  it('is false for no reactions, no user, or someone else', () => {
    const map = add(undefined, 'alex', '1', 1);
    assert.equal(hasUserMediaReaction(undefined, 'alex'), false);
    assert.equal(hasUserMediaReaction(map, null), false);
    assert.equal(hasUserMediaReaction(map, 'sam'), false);
    assert.equal(hasUserMediaReaction(map, 'alex'), true);
  });
});

describe('isTrustedMediaUrl', () => {
  it('accepts https URLs on KLIPY hosts only', () => {
    assert.equal(isTrustedMediaUrl('https://static.klipy.com/ii/a/b.webp', '1'), true);
    assert.equal(isTrustedMediaUrl('https://static2.klipy.com/ii/a/b.webp', '1'), true);
    assert.equal(isTrustedMediaUrl('https://klipy.com/a.webp', '1'), true);
    assert.equal(isTrustedMediaUrl('http://static.klipy.com/a.webp', '1'), false);
    assert.equal(isTrustedMediaUrl('https://evil.example.com/a.webp', '1'), false);
    assert.equal(isTrustedMediaUrl('https://klipy.com.evil.example/a.webp', '1'), false);
    assert.equal(isTrustedMediaUrl('https://notklipy.com/a.webp', '1'), false);
    assert.equal(isTrustedMediaUrl('https://static.klipy.com@evil.example/a.webp', '1'), false);
    assert.equal(isTrustedMediaUrl(42, '1'), false);
  });

  it('accepts a built-in swatch only for a fixture id', () => {
    assert.equal(isTrustedMediaUrl('data:image/gif;base64,R0lGOD', 'fixture-party'), true);
    assert.equal(isTrustedMediaUrl('data:image/gif;base64,R0lGOD', '123'), false);
    assert.equal(isTrustedMediaUrl('https://static.klipy.com/a.webp', 'fixture-party'), false);
  });
});

describe('getMediaReactionGroups', () => {
  it('orders by people, then who reacted first, then key, and marks yours', () => {
    let map = add(undefined, 'alex', 'b', 5000);
    map = add(map, 'alex', 'a', 6000);
    map = add(map, 'sam', 'c', 1000);
    map = add(map, 'alex', 'c', 7000);
    const groups = getMediaReactionGroups(map, 'sam');
    assert.deepEqual(groups.map((group) => group.key), ['klipy:c', 'klipy:b', 'klipy:a']);
    assert.deepEqual(groups.map((group) => group.count), [2, 1, 1]);
    assert.deepEqual(groups.map((group) => group.currentUserReacted), [true, false, false]);
  });

  it('breaks a full tie by key so every device shows the same order', () => {
    let map = add(undefined, 'alex', 'z', 1000);
    map = add(map, 'alex', 'y', 1000);
    assert.deepEqual(getMediaReactionGroups(map, null).map((group) => group.key), ['klipy:y', 'klipy:z']);
  });

  it('leaves out entries that are not displayable (hand-made or untrusted)', () => {
    const map = add(undefined, 'alex', '1', 1000);
    const hacked = {
      ...map,
      'klipy:2': { ...map['klipy:1'], providerId: '2', previewUrl: 'https://evil.example.com/x.gif' },
      'klipy:3': { ...map['klipy:1'], providerId: '3', userIds: [] },
    } as MediaReactions;
    assert.deepEqual(getMediaReactionGroups(hacked, null).map((group) => group.key), ['klipy:1']);
    assert.deepEqual(getMediaReactionGroups(undefined, null), []);
  });
});

describe('isDisplayableMediaReaction', () => {
  it('rejects anything that is not the shape this version writes', () => {
    assert.equal(isDisplayableMediaReaction(null), false);
    assert.equal(isDisplayableMediaReaction('klipy:1'), false);
    assert.equal(isDisplayableMediaReaction({ kind: 'sticker' }), false);
  });
});

describe('getMediaReactionUserIds', () => {
  it('lists people in the order they reacted', () => {
    let map = add(undefined, 'sam', '1', 3000);
    map = add(map, 'alex', '1', 1000);
    map = add(map, 'kim', '1', 2000);
    assert.deepEqual(getMediaReactionUserIds(map['klipy:1']), ['alex', 'kim', 'sam']);
  });
});
