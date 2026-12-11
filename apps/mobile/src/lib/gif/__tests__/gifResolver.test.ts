// Run with: npx tsx --test src/lib/gif/__tests__/gifResolver.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  RESOLVE_RETRY_AFTER_MS,
  clearResolvedGifs,
  getResolvedGif,
  resolveGifSlugs,
} from '../gifResolver';
import type { GifResult } from '../klipy';

function gif(slug: string): GifResult {
  return {
    source: 'klipy',
    providerId: `id-${slug}`,
    slug,
    title: slug,
    previewUrl: `https://static.klipy.com/${slug}-sm.webp`,
    fullUrl: `https://static.klipy.com/${slug}-md.webp`,
    width: 10,
    height: 10,
  };
}

describe('resolveGifSlugs', () => {
  beforeEach(() => { clearResolvedGifs(); });

  it('asks once for all unknown slugs and remembers the answers for the session', async () => {
    const calls: string[][] = [];
    const fetcher = async (slugs: string[]) => { calls.push(slugs); return slugs.map(gif); };
    await resolveGifSlugs(['a', 'b', 'a'], fetcher);
    assert.deepEqual(calls, [['a', 'b']]);
    assert.equal((getResolvedGif('a') as GifResult).previewUrl, 'https://static.klipy.com/a-sm.webp');

    await resolveGifSlugs(['a', 'b'], fetcher);
    assert.equal(calls.length, 1);
    await resolveGifSlugs(['a', 'c'], fetcher);
    assert.deepEqual(calls[1], ['c']);
  });

  it('marks a slug KLIPY no longer returns as missing', async () => {
    await resolveGifSlugs(['a', 'gone'], async () => [gif('a')]);
    assert.equal(getResolvedGif('gone'), 'missing');
    assert.ok(getResolvedGif('a') && getResolvedGif('a') !== 'missing');
  });

  it('remembers nothing when the request fails, and retries after a while', async () => {
    let attempts = 0;
    const flaky = async (slugs: string[]) => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('offline');
      }
      return slugs.map(gif);
    };
    await resolveGifSlugs(['a'], flaky, 1000);
    assert.equal(getResolvedGif('a'), undefined);
    await resolveGifSlugs(['a'], flaky, 1000 + RESOLVE_RETRY_AFTER_MS - 1);
    assert.equal(attempts, 1);
    await resolveGifSlugs(['a'], flaky, 1000 + RESOLVE_RETRY_AFTER_MS);
    assert.equal(attempts, 2);
    assert.ok(getResolvedGif('a') && getResolvedGif('a') !== 'missing');
  });
});
