// Run with: npx tsx --test src/lib/reaction/__tests__/mediaReaction.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_MEDIA_REACTIONS_PER_USER,
  buildMediaReactionKey,
  findMediaReactionGroup,
  getMediaReactionGroups,
  getMediaReactionSheetAction,
  hasUserMediaReaction,
  isDisplayableMediaReaction,
  isTrustedMediaUrl,
  keepMediaReactionOrder,
  setUserMediaReaction,
  takeFeedMediaReactionGroups,
  toggleOwnMediaReactions,
  type MediaReactionChoice,
} from '../mediaReaction';
import type { MediaReactions } from '../../../models/types';

function gif(id: string): MediaReactionChoice {
  return {
    source: 'klipy',
    providerId: id,
    slug: `slug-${id}`,
    width: 498,
    height: 320,
  };
}

/** Applies a person's toggle to the whole map, the way the app does (own submap only). */
function add(map: MediaReactions | undefined, userId: string, id: string, now: number): MediaReactions {
  const result = toggleOwnMediaReactions(map?.[userId], gif(id), now);
  assert.ok(result.ok);
  return setUserMediaReaction(map, userId, result.key, result.entry);
}

describe('buildMediaReactionKey', () => {
  it('is the source and the provider id', () => {
    assert.equal(buildMediaReactionKey('klipy', '8041071659142944'), 'klipy:8041071659142944');
  });
});

describe('toggleOwnMediaReactions', () => {
  it('adds a new GIF with its details and when', () => {
    const result = toggleOwnMediaReactions(undefined, gif('1'), 1000);
    assert.ok(result.ok);
    assert.equal(result.added, true);
    assert.equal(result.key, 'klipy:1');
    assert.deepEqual(result.next['klipy:1'], {
      kind: 'gif',
      source: 'klipy',
      providerId: '1',
      slug: 'slug-1',
      width: 498,
      height: 320,
      reactedAt: 1000,
    });
    assert.deepEqual(result.entry, result.next['klipy:1']);
  });

  it('stores no media URL', () => {
    const result = toggleOwnMediaReactions(undefined, gif('1'), 1000);
    assert.ok(result.ok);
    assert.deepEqual(Object.keys(result.next['klipy:1']).sort(), ['height', 'kind', 'providerId', 'reactedAt', 'slug', 'source', 'width']);
  });

  it('removes the GIF when you react with it again, keeping your others', () => {
    const map = add(add(undefined, 'alex', '1', 1), 'alex', '2', 2);
    const result = toggleOwnMediaReactions(map.alex, gif('1'), 3);
    assert.ok(result.ok);
    assert.equal(result.added, false);
    assert.equal(result.entry, null);
    assert.deepEqual(Object.keys(result.next), ['klipy:2']);
  });

  it('allows several different GIFs from one person', () => {
    const map = add(add(add(undefined, 'alex', '1', 1), 'alex', '2', 2), 'alex', '3', 3);
    assert.deepEqual(Object.keys(map.alex).sort(), ['klipy:1', 'klipy:2', 'klipy:3']);
    assert.ok(hasUserMediaReaction(map, 'alex'));
  });

  it('never changes the submap it was given', () => {
    const before = add(undefined, 'alex', '1', 1000);
    const snapshot = JSON.parse(JSON.stringify(before));
    toggleOwnMediaReactions(before.alex, gif('1'), 3000);
    toggleOwnMediaReactions(before.alex, gif('2'), 3000);
    assert.deepEqual(before, snapshot);
  });

  it(`refuses an ${MAX_MEDIA_REACTIONS_PER_USER + 1}th GIF, but still lets the person take one back and add another`, () => {
    let map: MediaReactions = {};
    for (let index = 0; index < MAX_MEDIA_REACTIONS_PER_USER; index++) {
      map = add(map, 'alex', String(index), index);
    }
    assert.deepEqual(toggleOwnMediaReactions(map.alex, gif('new'), 99), { ok: false, reason: 'limit' });

    const left = toggleOwnMediaReactions(map.alex, gif('3'), 99);
    assert.ok(left.ok);
    assert.equal(Object.keys(left.next).length, MAX_MEDIA_REACTIONS_PER_USER - 1);
    assert.ok(toggleOwnMediaReactions(left.next, gif('new'), 100).ok);
  });

  it('is not limited by what other people hold (the cap is per person)', () => {
    let map: MediaReactions = {};
    for (let index = 0; index < MAX_MEDIA_REACTIONS_PER_USER; index++) {
      map = add(map, 'alex', String(index), index);
    }
    assert.ok(toggleOwnMediaReactions(map.sam, gif('new'), 99).ok);
  });
});

describe('setUserMediaReaction', () => {
  it('sets and removes one key for one person, leaving everyone else alone', () => {
    let map = add(undefined, 'alex', '1', 1000);
    map = add(map, 'sam', '1', 2000);
    const before = JSON.parse(JSON.stringify(map));

    const removed = setUserMediaReaction(map, 'alex', 'klipy:1', null);
    assert.deepEqual(removed, { sam: map.sam });
    assert.deepEqual(map, before);

    const restored = setUserMediaReaction(removed, 'alex', 'klipy:1', map.alex['klipy:1']);
    assert.deepEqual(restored, map);
  });

  it('rolling back one key keeps another key set meanwhile', () => {
    // Two quick toggles on different GIFs; the first fails and only its key is put back.
    const first = toggleOwnMediaReactions(undefined, gif('1'), 1);
    assert.ok(first.ok);
    let map = setUserMediaReaction(undefined, 'alex', first.key, first.entry);
    const second = toggleOwnMediaReactions(map.alex, gif('2'), 2);
    assert.ok(second.ok);
    map = setUserMediaReaction(map, 'alex', second.key, second.entry);
    map = setUserMediaReaction(map, 'alex', first.key, null);
    assert.deepEqual(Object.keys(map.alex), ['klipy:2']);
  });
});

describe('hasUserMediaReaction', () => {
  it('is false for no reactions, no user, or someone else', () => {
    const map = add(undefined, 'alex', '1', 1);
    assert.equal(hasUserMediaReaction(undefined, 'alex'), false);
    assert.equal(hasUserMediaReaction(map, null), false);
    assert.equal(hasUserMediaReaction(map, 'sam'), false);
    assert.equal(hasUserMediaReaction(map, 'alex'), true);
    assert.equal(hasUserMediaReaction({ alex: {} }, 'alex'), false);
  });
});

describe('isTrustedMediaUrl', () => {
  it('accepts https URLs on KLIPY hosts only', () => {
    assert.equal(isTrustedMediaUrl('https://static.klipy.com/ii/a/b.webp'), true);
    assert.equal(isTrustedMediaUrl('https://static2.klipy.com/ii/a/b.webp'), true);
    assert.equal(isTrustedMediaUrl('https://klipy.com/a.webp'), true);
    assert.equal(isTrustedMediaUrl('http://static.klipy.com/a.webp'), false);
    assert.equal(isTrustedMediaUrl('https://evil.example.com/a.webp'), false);
    assert.equal(isTrustedMediaUrl('https://klipy.com.evil.example/a.webp'), false);
    assert.equal(isTrustedMediaUrl('https://notklipy.com/a.webp'), false);
    assert.equal(isTrustedMediaUrl('https://static.klipy.com@evil.example/a.webp'), false);
    assert.equal(isTrustedMediaUrl(42), false);
  });

  it('has no data-URL branch for the built-in swatches (those never come through a URL check)', () => {
    assert.equal(isTrustedMediaUrl('data:image/gif;base64,R0lGOD'), false);
  });
});

describe('getMediaReactionGroups', () => {
  it('groups per GIF, counts the people, and marks yours', () => {
    let map = add(undefined, 'alex', 'b', 5000);
    map = add(map, 'alex', 'a', 6000);
    map = add(map, 'sam', 'c', 1000);
    map = add(map, 'alex', 'c', 7000);
    const groups = getMediaReactionGroups(map, 'sam');
    assert.deepEqual(groups.map((group) => group.key), ['klipy:c', 'klipy:b', 'klipy:a']);
    assert.deepEqual(groups.map((group) => group.count), [2, 1, 1]);
    assert.deepEqual(groups.map((group) => group.currentUserReacted), [true, false, false]);
    assert.deepEqual(groups[0].userIds, ['sam', 'alex']);
    assert.equal(groups[0].reaction.reactedAt, 1000);
  });

  it('breaks a full tie by key so every device shows the same order', () => {
    let map = add(undefined, 'alex', 'z', 1000);
    map = add(map, 'alex', 'y', 1000);
    assert.deepEqual(getMediaReactionGroups(map, null).map((group) => group.key), ['klipy:y', 'klipy:z']);
  });

  it('leaves out entries that are not displayable (hand-made, untrusted, or under another GIF\'s key)', () => {
    const map = add(undefined, 'alex', '1', 1000);
    const good = map.alex['klipy:1'];
    const hacked = {
      alex: {
        ...map.alex,
        'klipy:2': { ...good, providerId: '2', slug: 'a,b' },
        'klipy:3': { ...good, providerId: '9' },
        'klipy:4': 'not an entry',
        'klipy:5': { ...good, providerId: '5', slug: 'x/../y?z=1' },
      },
      sam: 'not a map',
    } as unknown as MediaReactions;
    assert.deepEqual(getMediaReactionGroups(hacked, null).map((group) => group.key), ['klipy:1']);
    assert.deepEqual(getMediaReactionGroups(undefined, null), []);
  });

  it('shows built-in swatches only when fixtures are allowed (demo, emulators, dev), never in production', () => {
    const swatch = {
      kind: 'gif', source: 'klipy', providerId: 'fixture-party', slug: 'fixture-party',
      width: 1, height: 1, reactedAt: 1,
    };
    const map = { alex: { 'klipy:fixture-party': swatch } } as unknown as MediaReactions;
    assert.equal(getMediaReactionGroups(map, null).length, 0);
    assert.equal(getMediaReactionGroups(map, null, true).length, 1);
  });
});

describe('keepMediaReactionOrder', () => {
  it('starts from the count-based order, then keeps it when counts change', () => {
    let map = add(undefined, 'alex', 'a', 1000);
    map = add(map, 'alex', 'b', 2000);
    map = add(map, 'sam', 'b', 3000);
    map = add(map, 'alex', 'c', 4000);
    const first = keepMediaReactionOrder(getMediaReactionGroups(map, 'alex'), []);
    assert.deepEqual(first.groups.map((group) => group.key), ['klipy:b', 'klipy:a', 'klipy:c']);
    // c gains two people and would sort first, but stays third.
    map = add(map, 'sam', 'c', 5000);
    map = add(map, 'robin', 'c', 6000);
    assert.equal(getMediaReactionGroups(map, 'alex')[0].key, 'klipy:c');
    const second = keepMediaReactionOrder(getMediaReactionGroups(map, 'alex'), first.order);
    assert.deepEqual(second.groups.map((group) => group.key), ['klipy:b', 'klipy:a', 'klipy:c']);
    assert.deepEqual(second.groups.map((group) => group.count), [2, 1, 3]);
  });

  it('puts a new GIF at the end, and a GIF taken back then re-added returns to its slot', () => {
    let map = add(undefined, 'alex', 'a', 1000);
    map = add(map, 'sam', 'a', 1500);
    map = add(map, 'alex', 'b', 2000);
    const first = keepMediaReactionOrder(getMediaReactionGroups(map, 'alex'), []);
    map = add(map, 'sam', 'c', 3000);
    map = add(map, 'robin', 'c', 3500);
    const withNew = keepMediaReactionOrder(getMediaReactionGroups(map, 'alex'), first.order);
    assert.deepEqual(withNew.groups.map((group) => group.key), ['klipy:a', 'klipy:b', 'klipy:c']);
    // Both people who reacted with a take it back: it has no group until someone adds it again.
    const withoutA: MediaReactions = {
      ...map,
      alex: { 'klipy:b': map.alex['klipy:b'] },
      sam: { 'klipy:c': map.sam['klipy:c'] },
    };
    const gone = keepMediaReactionOrder(getMediaReactionGroups(withoutA, 'alex'), withNew.order);
    assert.deepEqual(gone.groups.map((group) => group.key), ['klipy:b', 'klipy:c']);
    const back = keepMediaReactionOrder(getMediaReactionGroups(map, 'alex'), gone.order);
    assert.deepEqual(back.groups.map((group) => group.key), ['klipy:a', 'klipy:b', 'klipy:c']);
  });
});

describe('findMediaReactionGroup', () => {
  it('finds a group by key, or nothing', () => {
    const map = add(undefined, 'alex', '1', 1000);
    assert.equal(findMediaReactionGroup(map, 'alex', 'klipy:1')?.count, 1);
    assert.equal(findMediaReactionGroup(map, 'alex', 'klipy:2'), null);
  });
});

describe('isDisplayableMediaReaction', () => {
  it('rejects anything that is not the shape this version writes', () => {
    assert.equal(isDisplayableMediaReaction(null), false);
    assert.equal(isDisplayableMediaReaction('klipy:1'), false);
    assert.equal(isDisplayableMediaReaction({ kind: 'sticker' }), false);
  });
});

describe('getMediaReactionSheetAction', () => {
  it('offers to remove yours when you reacted with this GIF', () => {
    let map = add(undefined, 'alex', '1', 1000);
    map = add(map, 'sam', '1', 2000);
    const group = findMediaReactionGroup(map, 'alex', 'klipy:1');
    assert.ok(group);
    assert.equal(getMediaReactionSheetAction(group, map.alex, 'alex'), 'remove');
  });

  it('offers to add yours when you have not reacted with it and have room', () => {
    let map = add(undefined, 'sam', '1', 1000);
    map = add(map, 'alex', '2', 2000);
    const group = findMediaReactionGroup(map, 'alex', 'klipy:1');
    assert.ok(group);
    assert.equal(getMediaReactionSheetAction(group, map.alex, 'alex'), 'add');
    // Someone who has no GIF reactions at all here has room too.
    const forRobin = findMediaReactionGroup(map, 'robin', 'klipy:1');
    assert.ok(forRobin);
    assert.equal(getMediaReactionSheetAction(forRobin, undefined, 'robin'), 'add');
  });

  it('shows the limit instead of adding when you already hold the most GIFs', () => {
    let map = add(undefined, 'sam', 'theirs', 500);
    for (let i = 0; i < MAX_MEDIA_REACTIONS_PER_USER; i += 1) {
      map = add(map, 'alex', `mine-${i}`, 1000 + i);
    }
    const theirs = findMediaReactionGroup(map, 'alex', 'klipy:theirs');
    assert.ok(theirs);
    assert.equal(getMediaReactionSheetAction(theirs, map.alex, 'alex'), 'limit');
    // At the limit you can still take back one of your own.
    const mine = findMediaReactionGroup(map, 'alex', 'klipy:mine-0');
    assert.ok(mine);
    assert.equal(getMediaReactionSheetAction(mine, map.alex, 'alex'), 'remove');
  });

  it('allows adding with one fewer than the limit', () => {
    let map = add(undefined, 'sam', 'theirs', 500);
    for (let i = 0; i < MAX_MEDIA_REACTIONS_PER_USER - 1; i += 1) {
      map = add(map, 'alex', `mine-${i}`, 1000 + i);
    }
    const theirs = findMediaReactionGroup(map, 'alex', 'klipy:theirs');
    assert.ok(theirs);
    assert.equal(getMediaReactionSheetAction(theirs, map.alex, 'alex'), 'add');
  });

  it('offers nothing when nobody is signed in', () => {
    const map = add(undefined, 'sam', '1', 1000);
    const group = findMediaReactionGroup(map, null, 'klipy:1');
    assert.ok(group);
    assert.equal(getMediaReactionSheetAction(group, undefined, null), 'none');
  });

  it('reads your own submap even if the group was built for someone else', () => {
    const map = add(undefined, 'alex', '1', 1000);
    const group = findMediaReactionGroup(map, 'sam', 'klipy:1');
    assert.ok(group);
    assert.equal(group.currentUserReacted, false);
    assert.equal(getMediaReactionSheetAction(group, map.alex, 'alex'), 'remove');
  });
});

describe('takeFeedMediaReactionGroups', () => {
  const g = (key: string, currentUserReacted = false) => ({ key, currentUserReacted });
  const keys = (groups: { key: string }[]) => groups.map((group) => group.key);
  const ownAt = (times: Record<string, number>) => Object.fromEntries(
    Object.entries(times).map(([key, reactedAt]) => [key, { kind: 'gif', source: 'klipy', providerId: key, slug: key, width: 1, height: 1, reactedAt } as const]),
  );

  it('keeps the first ones in order and counts the rest', () => {
    const result = takeFeedMediaReactionGroups(['a', 'b', 'c', 'd', 'e'].map((key) => g(key)), 3);
    assert.deepEqual(keys(result.shown), ['a', 'b', 'c']);
    assert.equal(result.hiddenCount, 2);
  });

  it('shows all when they fit', () => {
    assert.deepEqual(keys(takeFeedMediaReactionGroups([g('a'), g('b')], 3).shown), ['a', 'b']);
    assert.equal(takeFeedMediaReactionGroups([g('a'), g('b')], 3).hiddenCount, 0);
    assert.deepEqual(takeFeedMediaReactionGroups([], 3), { shown: [], hiddenCount: 0 });
  });

  it('treats a bad max as none', () => {
    assert.deepEqual(takeFeedMediaReactionGroups([g('a')], -1), { shown: [], hiddenCount: 1 });
  });

  it('leaves the cut alone when the viewer\'s own GIF is already inside it', () => {
    const result = takeFeedMediaReactionGroups([g('a'), g('b', true), g('c'), g('d')], 3);
    assert.deepEqual(keys(result.shown), ['a', 'b', 'c']);
    assert.equal(result.hiddenCount, 1);
  });

  it('shows the viewer\'s own GIF from beyond the cap in place of the last other one', () => {
    const result = takeFeedMediaReactionGroups([g('a'), g('b'), g('c'), g('d'), g('e', true)], 3);
    assert.deepEqual(keys(result.shown), ['a', 'b', 'e']);
    assert.equal(result.hiddenCount, 2);
  });

  it('never drops an own GIF that is inside the cap to make room', () => {
    const result = takeFeedMediaReactionGroups([g('a'), g('b', true), g('c', true), g('d'), g('e', true)], 3);
    assert.deepEqual(keys(result.shown), ['b', 'c', 'e']);
    assert.equal(result.hiddenCount, 2);
  });

  it('swaps in several own GIFs for the last others, keeping the rest in order', () => {
    const result = takeFeedMediaReactionGroups([g('a'), g('b', true), g('c'), g('d'), g('e', true), g('f', true)], 4);
    assert.deepEqual(keys(result.shown), ['a', 'b', 'e', 'f']);
    assert.equal(result.hiddenCount, 2);
  });

  it('fills the slots with the most recent own GIFs when there are more than fit', () => {
    const groups = [g('a', true), g('b', true), g('c', true), g('d', true)];
    const result = takeFeedMediaReactionGroups(groups, 2, ownAt({ a: 10, b: 40, c: 30, d: 20 }));
    assert.deepEqual(keys(result.shown), ['b', 'c']);
    assert.equal(result.hiddenCount, 2);
  });

  it('shows exactly the own GIFs when they fill the slots', () => {
    const result = takeFeedMediaReactionGroups([g('a'), g('b', true), g('c', true)], 2, ownAt({ b: 1, c: 2 }));
    assert.deepEqual(keys(result.shown), ['b', 'c']);
    assert.equal(result.hiddenCount, 1);
  });

  it('keeps display order among own GIFs with no recorded time', () => {
    const result = takeFeedMediaReactionGroups([g('a', true), g('b', true), g('c', true)], 2);
    assert.deepEqual(keys(result.shown), ['a', 'b']);
  });
});
