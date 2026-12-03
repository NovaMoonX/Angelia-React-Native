import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MediaItem } from '../../../models/types';
import { toGalleryItems } from '../galleryItems';

const item = (over: Partial<MediaItem>): MediaItem => ({
  type: 'image',
  url: 'https://x/a.jpg',
  title: null,
  caption: null,
  ...over,
});

describe('toGalleryItems', () => {
  it('returns nothing for no media', () => {
    assert.deepEqual(toGalleryItems([]), []);
  });

  it('keeps order and maps every field', () => {
    const items = toGalleryItems([
      item({ url: 'https://x/a.jpg', caption: 'Hi' }),
      item({ type: 'video', url: 'https://x/v.mp4', thumbnailUrl: 'https://x/t.jpg' }),
      item({ type: 'audio', url: 'https://x/c.m4a', title: 'Clip' }),
    ]);
    assert.deepEqual(
      items.map((i) => [i.type, i.uri, i.thumbnailUri, i.title, i.caption]),
      [
        ['image', 'https://x/a.jpg', null, null, 'Hi'],
        ['video', 'https://x/v.mp4', 'https://x/t.jpg', null, null],
        ['audio', 'https://x/c.m4a', null, 'Clip', null],
      ],
    );
  });

  it('marks GIF images from the URL path, not other types', () => {
    const items = toGalleryItems([
      item({ url: 'https://f/o/posts%2Fp%2Fa.gif?alt=media&token=t' }),
      item({ url: 'https://x/a.png' }),
      item({ type: 'video', url: 'https://x/a.gif' }),
    ]);
    assert.deepEqual(items.map((i) => i.mimeType), ['image/gif', null, null]);
  });

  it('gives the same file attached twice distinct, stable keys', () => {
    const a = toGalleryItems([item({}), item({})]);
    const b = toGalleryItems([item({}), item({})]);
    assert.notEqual(a[0].key, a[1].key);
    assert.deepEqual(a.map((i) => i.key), b.map((i) => i.key));
  });
});
