// Run with: npx tsx --test src/lib/gif/__tests__/gifResolver.test.ts (from apps/mobile)
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  RESOLVE_RETRY_AFTER_MS,
  clearResolvedGifs,
  flushQueuedGifSlugs,
  getResolvedGif,
  getSlugsHeldByLimit,
  queueGifSlugs,
  resolveGifSlugs,
} from '../gifResolver';
import { KLIPY_ITEMS_BATCH_SIZE, type GifResult } from '../klipy';
import { KlipyLimitedError } from '../klipyLimiter';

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

describe('resolveGifSlugs batching', () => {
  beforeEach(() => { clearResolvedGifs(); });

  it('splits into requests of at most the Items API size, in order', async () => {
    const calls: string[][] = [];
    const slugs = Array.from({ length: KLIPY_ITEMS_BATCH_SIZE * 2 + 1 }, (_, index) => `s${index}`);
    await resolveGifSlugs(slugs, async (batch) => { calls.push(batch); return batch.map(gif); });
    assert.deepEqual(calls.map((batch) => batch.length), [KLIPY_ITEMS_BATCH_SIZE, KLIPY_ITEMS_BATCH_SIZE, 1]);
    assert.deepEqual(calls.flat(), slugs);
  });

  it('keeps the answers of batches that worked when a later one fails', async () => {
    let call = 0;
    await resolveGifSlugs(['a', 'b', 'c'], async (batch) => {
      call += 1;
      if (call === 2) {
        throw new Error('offline');
      }
      return batch.map(gif);
    }, 1000, 2);
    assert.ok(getResolvedGif('a') && getResolvedGif('a') !== 'missing');
    assert.equal(getResolvedGif('c'), undefined);
  });

  it('while KLIPY is limited: stops, marks nothing failed, and asks again at once when allowed', async () => {
    let limited = true;
    let attempts = 0;
    const fetcher = async (batch: string[]) => {
      attempts += 1;
      if (limited) {
        throw new KlipyLimitedError(Date.now() + 1000);
      }
      return batch.map(gif);
    };
    await resolveGifSlugs(['a', 'b', 'c'], fetcher, 1000, 1);
    assert.equal(attempts, 1);
    assert.equal(getResolvedGif('a'), undefined);
    limited = false;
    // Well inside the 30 second failure wait: a limited answer must not have started it.
    await resolveGifSlugs(['a', 'b', 'c'], fetcher, 1001);
    assert.ok(getResolvedGif('a') && getResolvedGif('a') !== 'missing');
  });
});

describe('queueGifSlugs', () => {
  beforeEach(() => { clearResolvedGifs(); });

  it('collects slugs from several rows into one request', async () => {
    const calls: string[][] = [];
    const fetcher = async (batch: string[]) => { calls.push(batch); return batch.map(gif); };
    queueGifSlugs(['a', 'b'], fetcher, 1000);
    queueGifSlugs(['b', 'c'], fetcher, 1000);
    queueGifSlugs(['a'], fetcher, 1000);
    assert.equal(calls.length, 0);
    await flushQueuedGifSlugs();
    assert.deepEqual(calls, [['a', 'b', 'c']]);
  });

  it('sends after the delay without a manual flush', async () => {
    const calls: string[][] = [];
    queueGifSlugs(['a'], async (batch) => { calls.push(batch); return batch.map(gif); }, 5);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.deepEqual(calls, [['a']]);
  });

  it('never asks again for a slug resolved this session', async () => {
    const calls: string[][] = [];
    const fetcher = async (batch: string[]) => { calls.push(batch); return batch.map(gif); };
    queueGifSlugs(['a'], fetcher, 1000);
    await flushQueuedGifSlugs();
    queueGifSlugs(['a'], fetcher, 1000);
    await flushQueuedGifSlugs();
    assert.equal(calls.length, 1);
  });
});

describe('getSlugsHeldByLimit', () => {
  beforeEach(() => { clearResolvedGifs(); });

  it('is empty when KLIPY is not limited', () => {
    assert.equal(getSlugsHeldByLimit(['a', 'b'], false).size, 0);
  });

  it('holds back slugs nothing has answered yet while limited', () => {
    assert.deepEqual(Array.from(getSlugsHeldByLimit(['a', 'b'], true)), ['a', 'b']);
  });

  it('leaves out GIFs that resolved, and ones KLIPY no longer has', async () => {
    await resolveGifSlugs(['found', 'gone'], async () => [gif('found')]);
    assert.equal(getResolvedGif('gone'), 'missing');
    assert.deepEqual(Array.from(getSlugsHeldByLimit(['found', 'gone', 'new'], true)), ['new']);
  });

  it('leaves out the built-in fixture GIFs, which need no request', () => {
    assert.equal(getSlugsHeldByLimit(['fixture-1'], true).size, 0);
  });
});
