import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  shareContainerUris,
  sharedFilesToMediaFiles,
  splitShareContainerFiles,
  withJpegContent,
  type SharedFile,
} from '../sharedFiles';

const file = (over: Partial<SharedFile>): SharedFile => ({
  path: 'file:///cache/a.jpg',
  mimeType: 'image/jpeg',
  fileName: 'a.jpg',
  size: 1000,
  width: 800,
  height: 600,
  duration: null,
  ...over,
});

const NOW = 1_700_000_000_000;

describe('sharedFilesToMediaFiles', () => {
  it('converts one photo into the composer shape', () => {
    const result = sharedFilesToMediaFiles([file({})], { now: NOW });
    assert.deepEqual(result.media, [
      { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg', size: 1000, caption: null },
    ]);
    assert.equal(result.overLimitCount, 0);
    assert.equal(result.tooLargeCount, 0);
    assert.equal(result.unsupportedCount, 0);
  });

  it('keeps a GIF as image/gif', () => {
    const [gif] = sharedFilesToMediaFiles(
      [file({ mimeType: 'image/gif', fileName: 'party.gif', path: 'file:///cache/party.gif' })],
      { now: NOW },
    ).media;
    assert.equal(gif.type, 'image/gif');
    assert.equal(gif.name, 'party.gif');
  });

  it('recognises a GIF from its name when the mime type is missing', () => {
    const [gif] = sharedFilesToMediaFiles(
      [file({ mimeType: null, fileName: 'loop.gif', path: 'file:///cache/loop.gif' })],
      { now: NOW },
    ).media;
    assert.equal(gif.type, 'image/gif');
  });

  it('names a GIF with no file name so its path still ends in .gif', () => {
    const [gif] = sharedFilesToMediaFiles(
      [file({ mimeType: 'image/gif', fileName: null, path: 'file:///cache/blob' })],
      { now: NOW },
    ).media;
    assert.equal(gif.name, `shared-${NOW}-0.gif`);
  });

  it('converts a video and keeps its mime type', () => {
    const [video] = sharedFilesToMediaFiles(
      [file({ mimeType: 'video/quicktime', fileName: 'clip.mov', path: 'file:///cache/clip.mov', duration: 12000 })],
      { now: NOW },
    ).media;
    assert.equal(video.type, 'video/quicktime');
    assert.equal(video.name, 'clip.mov');
    assert.equal(video.caption, null);
  });

  it('treats a video with a generic mime type as mp4 by its extension', () => {
    const [video] = sharedFilesToMediaFiles(
      [file({ mimeType: 'application/octet-stream', fileName: 'clip.mp4', path: 'file:///cache/clip.mp4' })],
      { now: NOW },
    ).media;
    assert.equal(video.type, 'video/mp4');
  });

  it('turns a bare Android path into a file:// URI', () => {
    const [photo] = sharedFilesToMediaFiles([file({ path: '/data/user/0/app/cache/a.jpg' })], { now: NOW }).media;
    assert.equal(photo.uri, 'file:///data/user/0/app/cache/a.jpg');
  });

  it('leaves out files that are not photos or videos and counts them', () => {
    const result = sharedFilesToMediaFiles(
      [
        file({}),
        file({ mimeType: 'application/pdf', fileName: 'doc.pdf', path: 'file:///cache/doc.pdf' }),
        file({ path: null }),
      ],
      { now: NOW },
    );
    assert.equal(result.media.length, 1);
    assert.equal(result.unsupportedCount, 2);
  });

  it('leaves out files over the size limit and counts them', () => {
    const result = sharedFilesToMediaFiles(
      [file({ size: 11 * 1024 * 1024 }), file({ size: 10 * 1024 * 1024 }), file({ size: null })],
      { now: NOW },
    );
    assert.equal(result.media.length, 2);
    assert.equal(result.tooLargeCount, 1);
  });

  it('keeps the first files, in order, when there are more than the limit', () => {
    const files = Array.from({ length: 7 }, (_, i) => file({ fileName: `p${i}.jpg`, path: `file:///cache/p${i}.jpg` }));
    const result = sharedFilesToMediaFiles(files, { limit: 5, now: NOW });
    assert.deepEqual(result.media.map((m) => m.name), ['p0.jpg', 'p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg']);
    assert.equal(result.overLimitCount, 2);
  });

  it('counts only usable files against the limit', () => {
    const files = [
      file({ mimeType: 'application/pdf', fileName: 'a.pdf', path: 'file:///a.pdf' }),
      file({ fileName: 'b.jpg', path: 'file:///b.jpg' }),
      file({ fileName: 'c.jpg', path: 'file:///c.jpg' }),
    ];
    const result = sharedFilesToMediaFiles(files, { limit: 2, now: NOW });
    assert.deepEqual(result.media.map((m) => m.name), ['b.jpg', 'c.jpg']);
    assert.equal(result.overLimitCount, 0);
  });

  it('returns nothing for nothing', () => {
    const result = sharedFilesToMediaFiles([], { now: NOW });
    assert.deepEqual(result, { media: [], overLimitCount: 0, tooLargeCount: 0, unsupportedCount: 0 });
  });
});

describe('withJpegContent', () => {
  const heic = { uri: 'file:///cache/IMG_1.HEIC', name: 'IMG_1.HEIC', type: 'image/heic', caption: null };

  it('follows a re-encoded photo: new uri, image/jpeg, .jpg name', () => {
    assert.deepEqual(withJpegContent(heic, 'file:///cache/out.jpg'), {
      uri: 'file:///cache/out.jpg',
      name: 'IMG_1.jpg',
      type: 'image/jpeg',
      caption: null,
    });
  });

  it('leaves the file alone when compression changed nothing', () => {
    assert.equal(withJpegContent(heic, heic.uri), heic);
  });
});

const IOS = 'file:///private/var/mobile/Containers/Shared/AppGroup/ABC-123';

describe('shareContainerUris', () => {
  it('keeps only copies in the share container, without repeats', () => {
    assert.deepEqual(
      shareContainerUris([
        `${IOS}/a.mov`,
        `${IOS}/a.mov`,
        'file:///private/var/mobile/Containers/Data/Application/XYZ/Library/Caches/b.jpg',
        'content://media/external/images/media/9',
        '/storage/emulated/0/DCIM/c.jpg',
        'https://example.com/d.jpg',
      ]),
      [`${IOS}/a.mov`],
    );
  });
});

describe('splitShareContainerFiles', () => {
  it('holds the files the post uses and releases the rest', () => {
    const files = [
      file({ path: `${IOS}/video.mov`, mimeType: 'video/quicktime' }),
      file({ path: `${IOS}/photo.jpg` }),
      file({ path: `${IOS}/huge.mov`, mimeType: 'video/quicktime' }),
      file({ path: '/storage/emulated/0/DCIM/own.jpg' }),
      file({ path: null }),
    ];
    // The photo was compressed into a cache copy; the video is posted as it arrived.
    const result = splitShareContainerFiles(files, [`${IOS}/video.mov`, 'file:///cache/photo-compressed.jpg']);
    assert.deepEqual(result.held, [`${IOS}/video.mov`]);
    assert.deepEqual(result.unused, [`${IOS}/photo.jpg`, `${IOS}/huge.mov`]);
  });

  it('never lists an Android file, so nothing there can be deleted', () => {
    const result = splitShareContainerFiles([file({ path: '/storage/emulated/0/DCIM/own.jpg' })], []);
    assert.deepEqual(result, { held: [], unused: [] });
  });
});
