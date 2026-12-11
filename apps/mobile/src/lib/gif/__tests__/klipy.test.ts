// Run with: npx tsx --test src/lib/gif/__tests__/klipy.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  klipySlugMatches,
  KLIPY_CONTENT_FILTER,
  KLIPY_ITEMS_BATCH_SIZE,
  buildKlipyItemsUrl,
  buildKlipyListUrl,
  buildKlipyShareUrl,
  isGifPlaceholder,
  mapKlipyItem,
  mapKlipyResponse,
  regionFromLocale,
  toMediaReactionChoice,
} from '../klipy';
import { FIXTURE_GIFS, getFixtureGifBySlug, searchFixtureGifs } from '../klipyFixtures';
import { isDisplayableMediaReaction } from '../../reaction/mediaReaction';

function files(prefix: string, width: number, height: number) {
  return {
    webp: { url: `https://static.klipy.com/ii/${prefix}.webp`, width, height, size: 1 },
    gif: { url: `https://static.klipy.com/ii/${prefix}.gif`, width, height, size: 1 },
  };
}

// The shape of the example response in KLIPY's GIF Search docs.
function klipyItem(id: number | string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    slug: `slug-${id}`,
    title: `GIF ${id}`,
    type: 'gif',
    file: {
      hd: files(`${id}-hd`, 498, 498),
      md: files(`${id}-md`, 498, 498),
      sm: files(`${id}-sm`, 220, 220),
      xs: files(`${id}-xs`, 90, 90),
    },
    tags: [],
    blur_preview: 'data:image/jpeg;base64,xx',
    ...overrides,
  };
}

describe('mapKlipyItem', () => {
  it('takes the small WebP for thumbnails and the medium one for full view', () => {
    const gif = mapKlipyItem(klipyItem(8041071659142944));
    assert.deepEqual(gif, {
      source: 'klipy',
      providerId: '8041071659142944',
      slug: 'slug-8041071659142944',
      title: 'GIF 8041071659142944',
      previewUrl: 'https://static.klipy.com/ii/8041071659142944-sm.webp',
      fullUrl: 'https://static.klipy.com/ii/8041071659142944-md.webp',
      width: 498,
      height: 498,
    });
  });

  it('is null for an ad or any non-GIF item', () => {
    assert.equal(mapKlipyItem(klipyItem(1, { type: 'ad' })), null);
  });

  it('is null for an item without a WebP rendition, an id, a slug, or a trusted host', () => {
    assert.equal(mapKlipyItem(klipyItem(1, { slug: undefined })), null);
    assert.equal(mapKlipyItem(klipyItem(1, { slug: '' })), null);
    assert.equal(mapKlipyItem(klipyItem(1, { file: { sm: { gif: files('x', 1, 1).gif } } })), null);
    assert.equal(mapKlipyItem(klipyItem(undefined as unknown as number)), null);
    const elsewhere = klipyItem(1);
    elsewhere.file.sm.webp.url = 'https://evil.example.com/a.webp';
    assert.equal(mapKlipyItem(elsewhere), null);
    assert.equal(mapKlipyItem(null), null);
  });

  it('falls back to another size when one is missing', () => {
    const item = klipyItem(1);
    delete (item.file as Record<string, unknown>).sm;
    const gif = mapKlipyItem(item);
    assert.equal(gif?.previewUrl, 'https://static.klipy.com/ii/1-xs.webp');
  });

  it('gives a reaction the app will display, with no media URL in it', () => {
    const gif = mapKlipyItem(klipyItem(7));
    assert.ok(gif);
    const choice = toMediaReactionChoice(gif);
    assert.deepEqual(Object.keys(choice).sort(), ['height', 'providerId', 'slug', 'source', 'width']);
    assert.ok(isDisplayableMediaReaction({ ...choice, kind: 'gif', reactedAt: 1 }));
  });
});

describe('mapKlipyResponse', () => {
  it('keeps KLIPY\'s order and reports paging', () => {
    const page = mapKlipyResponse({
      result: true,
      data: {
        data: [klipyItem(3), klipyItem(1), klipyItem(2)],
        current_page: 2,
        per_page: 24,
        has_next: true,
      },
    });
    assert.ok(page);
    assert.deepEqual(page.results.map((gif) => (isGifPlaceholder(gif) ? null : gif.providerId)), ['3', '1', '2']);
    assert.equal(page.page, 2);
    assert.equal(page.hasNext, true);
  });

  it('keeps an ad (or any item it cannot show) in its place as a placeholder, and logs it', () => {
    const logged: string[] = [];
    const page = mapKlipyResponse({
      result: true,
      data: { data: [klipyItem(1), klipyItem(2, { type: 'ad' }), klipyItem(3)], current_page: 1, has_next: false },
    }, (message) => { logged.push(message); });
    assert.equal(page?.results.length, 3);
    assert.deepEqual(page?.results.map((item) => isGifPlaceholder(item)), [false, true, false]);
    assert.equal(page?.hasNext, false);
    assert.equal(logged.length, 1);
    assert.match(logged[0], /ad/);
  });

  it('does not reorder, drop or filter anything when every item is fine', () => {
    const page = mapKlipyResponse({
      result: true,
      data: { data: [klipyItem(5), klipyItem(4)], current_page: 1, has_next: false },
    }, () => assert.fail('nothing should be logged'));
    assert.deepEqual(page?.results.map((item) => (isGifPlaceholder(item) ? null : item.providerId)), ['5', '4']);
  });

  it('is null for an error or an unexpected body', () => {
    assert.equal(mapKlipyResponse({ result: false }), null);
    assert.equal(mapKlipyResponse({ result: true, data: {} }), null);
    assert.equal(mapKlipyResponse(null), null);
    assert.equal(mapKlipyResponse('nope'), null);
  });
});

describe('buildKlipyListUrl', () => {
  it('builds a trending request with the strict content filter, WebP only, and the hashed customer id', () => {
    const url = new URL(buildKlipyListUrl({ apiKey: 'KEY', kind: 'trending', customerId: 'abc123', locale: 'us' }));
    assert.equal(url.origin, 'https://api.klipy.com');
    assert.equal(url.pathname, '/api/v1/KEY/gifs/trending');
    assert.equal(url.searchParams.get('customer_id'), 'abc123');
    assert.equal(url.searchParams.get('content_filter'), KLIPY_CONTENT_FILTER);
    assert.equal(KLIPY_CONTENT_FILTER, 'high');
    assert.equal(url.searchParams.get('format_filter'), 'webp');
    assert.equal(url.searchParams.get('locale'), 'us');
    assert.equal(url.searchParams.get('page'), '1');
  });

  it('builds a search request with the trimmed, encoded query and the page', () => {
    const url = new URL(buildKlipyListUrl({ apiKey: 'KEY', kind: 'search', customerId: 'abc', query: '  good job & more ', page: 3 }));
    assert.equal(url.pathname, '/api/v1/KEY/gifs/search');
    assert.equal(url.searchParams.get('q'), 'good job & more');
    assert.equal(url.searchParams.get('page'), '3');
    assert.equal(url.searchParams.get('content_filter'), 'high');
    assert.equal(url.searchParams.has('locale'), false);
  });

  it('builds the per-person recents request with the customer id in the path', () => {
    const url = new URL(buildKlipyListUrl({ apiKey: 'KEY', kind: 'recent', customerId: 'abc123' }));
    assert.equal(url.pathname, '/api/v1/KEY/gifs/recent/abc123');
    assert.equal(url.searchParams.has('q'), false);
  });

  it('builds the Items API request from slugs, comma-separated', () => {
    const url = new URL(buildKlipyItemsUrl('KEY', ['hello-hi-662', 'other_1']));
    assert.equal(url.origin, 'https://api.klipy.com');
    assert.equal(url.pathname, '/api/v1/KEY/gifs/items');
    assert.equal(url.searchParams.get('slugs'), 'hello-hi-662,other_1');
    assert.ok(KLIPY_ITEMS_BATCH_SIZE > 0);
  });

  it('builds the share-trigger URL from the slug', () => {
    assert.equal(buildKlipyShareUrl('KEY', 'hello-hi-662'), 'https://api.klipy.com/api/v1/KEY/gifs/share/hello-hi-662');
  });
});

describe('regionFromLocale', () => {
  it('reads the country from a locale tag, lowercase', () => {
    assert.equal(regionFromLocale('en-US'), 'us');
    assert.equal(regionFromLocale('pt_BR'), 'br');
    assert.equal(regionFromLocale('zh-Hans-CN'), 'cn');
    assert.equal(regionFromLocale('en'), null);
    assert.equal(regionFromLocale(null), null);
  });
});

describe('built-in fixtures', () => {
  it('are displayable reactions (with fixtures allowed) with distinct ids', () => {
    const ids = new Set(FIXTURE_GIFS.map((gif) => gif.providerId));
    assert.equal(ids.size, FIXTURE_GIFS.length);
    FIXTURE_GIFS.forEach((gif) => {
      const reaction = { ...toMediaReactionChoice(gif), kind: 'gif', reactedAt: 1 };
      assert.ok(isDisplayableMediaReaction(reaction, undefined, true), gif.providerId);
      assert.equal(isDisplayableMediaReaction(reaction, undefined, false), false, gif.providerId);
      assert.equal(getFixtureGifBySlug(gif.slug)?.providerId, gif.providerId);
    });
  });

  it('search matches titles and keeps the fixed order', () => {
    assert.deepEqual(searchFixtureGifs('').map((gif) => gif.title), FIXTURE_GIFS.map((gif) => gif.title));
    assert.deepEqual(searchFixtureGifs(' PARTY ').map((gif) => gif.providerId), ['fixture-party']);
    assert.deepEqual(searchFixtureGifs('zzz'), []);
  });
});

describe('klipySlugMatches', () => {
  it('matches the Items API base slug to a search slug with a suffix, and nothing else', () => {
    assert.equal(klipySlugMatches('persona-hana-2--kKkpLfPiC', 'persona-hana-2'), true);
    assert.equal(klipySlugMatches('persona-hana-2', 'persona-hana-2'), true);
    assert.equal(klipySlugMatches('persona-hana-2', 'persona-hana-2--kKkpLfPiC'), true);
    assert.equal(klipySlugMatches('persona-hana-20--x', 'persona-hana-2'), false);
    assert.equal(klipySlugMatches('', 'persona-hana-2'), false);
  });
});
