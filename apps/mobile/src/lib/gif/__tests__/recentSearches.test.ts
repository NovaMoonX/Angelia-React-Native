// Run with: npx tsx --test src/lib/gif/__tests__/recentSearches.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  RECENT_SEARCHES_MAX_SHOWN,
  RECENT_SEARCHES_MAX_STORED,
  addRecentSearch,
  normalizeRecentSearch,
  parseRecentSearches,
  recentSearchesViewportHeight,
  removeRecentSearch,
  shownRecentSearches,
} from '../recentSearches';

describe('normalizeRecentSearch', () => {
  it('trims, and drops anything under 2 characters', () => {
    assert.equal(normalizeRecentSearch('  cat  '), 'cat');
    assert.equal(normalizeRecentSearch('a'), null);
    assert.equal(normalizeRecentSearch('  a  '), null);
    assert.equal(normalizeRecentSearch(''), null);
    assert.equal(normalizeRecentSearch('ok'), 'ok');
  });
});

describe('addRecentSearch', () => {
  it('puts the newest first', () => {
    assert.deepEqual(addRecentSearch(['dog'], 'cat'), ['cat', 'dog']);
  });

  it('moves a repeated search to the top, ignoring case and surrounding spaces', () => {
    assert.deepEqual(addRecentSearch(['cat', 'dog', 'owl'], '  DOG '), ['DOG', 'cat', 'owl']);
  });

  it('ignores searches under 2 characters', () => {
    const list = ['cat'];
    assert.deepEqual(addRecentSearch(list, 'a'), ['cat']);
    assert.deepEqual(addRecentSearch(list, '   '), ['cat']);
  });

  it('keeps at most 10, dropping the oldest', () => {
    let list: string[] = [];
    for (let i = 1; i <= 12; i += 1) list = addRecentSearch(list, `term ${i}`);
    assert.equal(list.length, RECENT_SEARCHES_MAX_STORED);
    assert.equal(list[0], 'term 12');
    assert.equal(list[9], 'term 3');
  });

  it('does not change the list it is given', () => {
    const list = ['cat'];
    addRecentSearch(list, 'dog');
    assert.deepEqual(list, ['cat']);
  });
});

describe('removeRecentSearch', () => {
  it('removes that search only, ignoring case', () => {
    assert.deepEqual(removeRecentSearch(['cat', 'Dog', 'owl'], 'dog'), ['cat', 'owl']);
  });

  it('leaves the list alone when the search is not in it', () => {
    assert.deepEqual(removeRecentSearch(['cat'], 'dog'), ['cat']);
  });
});

describe('shownRecentSearches', () => {
  it('shows the newest 8 of the 10 kept', () => {
    const list = Array.from({ length: 10 }, (_, i) => `term ${i}`);
    const shown = shownRecentSearches(list);
    assert.equal(shown.length, RECENT_SEARCHES_MAX_SHOWN);
    assert.deepEqual(shown, list.slice(0, 8));
  });

  it('shows a short list whole', () => {
    assert.deepEqual(shownRecentSearches(['cat']), ['cat']);
  });
});

describe('parseRecentSearches', () => {
  it('reads nothing, bad JSON and the wrong shape as empty', () => {
    assert.deepEqual(parseRecentSearches(null), []);
    assert.deepEqual(parseRecentSearches(''), []);
    assert.deepEqual(parseRecentSearches('{not json'), []);
    assert.deepEqual(parseRecentSearches('{"a":1}'), []);
    assert.deepEqual(parseRecentSearches('"cat"'), []);
  });

  it('reads a saved list back in order', () => {
    assert.deepEqual(parseRecentSearches(JSON.stringify(['cat', 'dog'])), ['cat', 'dog']);
  });

  it('drops entries that are not usable strings, repeats and extras', () => {
    const raw = JSON.stringify(['cat', 3, null, 'a', ' Cat ', 'dog']);
    assert.deepEqual(parseRecentSearches(raw), ['cat', 'dog']);
    const many = JSON.stringify(Array.from({ length: 15 }, (_, i) => `term ${i}`));
    assert.equal(parseRecentSearches(many).length, RECENT_SEARCHES_MAX_STORED);
    assert.equal(parseRecentSearches(many)[0], 'term 0');
  });
});

describe('recentSearchesViewportHeight', () => {
  const header = 28;
  const row = 44;

  it('is the whole list when it fits', () => {
    assert.equal(recentSearchesViewportHeight(3, 400, header, row), header + 3 * row);
    assert.equal(recentSearchesViewportHeight(5, header + 5 * row, header, row), header + 5 * row);
  });

  it('is the whole list while the height is not measured yet', () => {
    assert.equal(recentSearchesViewportHeight(8, 0, header, row), header + 8 * row);
  });

  it('ends half way down a row when the list does not fit, never past the space', () => {
    for (const available of [150, 180, 200, 230, 250, 300]) {
      const height = recentSearchesViewportHeight(8, available, header, row);
      assert.ok(height <= available, `${height} fits in ${available}`);
      assert.equal((height - header) % row, row / 2);
    }
  });

  it('shows at least one row and a peek', () => {
    assert.equal(recentSearchesViewportHeight(8, 60, header, row), header + row + row / 2);
  });
});
