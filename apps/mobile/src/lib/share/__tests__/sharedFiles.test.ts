import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  checkSharedVideo,
  shareContainerUris,
  sharedFilesToMediaFiles,
  skippedVideosNotice,
  splitShareContainerFiles,
  unreadableItemsNotice,
  withCompressedContent,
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
        file({ mimeType: 'application/pdf', fileName: 'gone.pdf', path: null }),
      ],
      { now: NOW },
    );
    assert.equal(result.media.length, 1);
    assert.equal(result.unsupportedCount, 2);
    assert.equal(result.unreadableCount, 0);
  });

  it('counts an item with no file and no type as one that could not be opened, not as an unsupported type', () => {
    const result = sharedFilesToMediaFiles(
      [file({}), file({ path: null, mimeType: '', fileName: null }), file({ path: null, mimeType: null, fileName: null })],
      { now: NOW },
    );
    assert.equal(result.media.length, 1);
    assert.equal(result.unreadableCount, 2);
    assert.equal(result.unsupportedCount, 0);
  });

  it('counts an unresolved Android content URI (path falls back to it, no type) as one that could not be opened, whatever its extension', () => {
    const result = sharedFilesToMediaFiles(
      [
        file({ path: 'content://com.example.bogus.provider/missing/item42', mimeType: null, fileName: null }),
        file({ path: 'content://com.example.bogus.provider/missing/1.jpg', mimeType: '', fileName: null }),
        file({ path: 'content://com.example.bogus.provider/missing/2.mp4', mimeType: null, fileName: '2.mp4' }),
      ],
      { now: NOW },
    );
    assert.equal(result.media.length, 0);
    assert.equal(result.unreadableCount, 3);
    assert.equal(result.unsupportedCount, 0);
  });

  it('keeps a readable Android item: one with a type, or one with a file path', () => {
    const result = sharedFilesToMediaFiles(
      [
        file({ path: 'content://media/external/images/media/12', mimeType: 'image/jpeg', fileName: 'IMG_12.jpg' }),
        file({ path: '/data/user/0/app/cache/b.jpg', mimeType: null, fileName: 'b.jpg' }),
        file({ path: 'file:///data/user/0/app/cache/c.jpg', mimeType: '', fileName: 'c.jpg' }),
      ],
      { now: NOW },
    );
    assert.equal(result.media.length, 3);
    assert.equal(result.unreadableCount, 0);
  });

  it('counts a photo or video with no file to open as one that could not be opened', () => {
    const result = sharedFilesToMediaFiles([file({ path: null }), file({ path: null, mimeType: 'video/mp4' })], { now: NOW });
    assert.equal(result.media.length, 0);
    assert.equal(result.unreadableCount, 2);
    assert.equal(result.unsupportedCount, 0);
  });

  it('words the could-not-open notice', () => {
    assert.equal(unreadableItemsNotice(0), null);
    assert.deepEqual(unreadableItemsNotice(1), { title: "Couldn't open 1 of the items you shared." });
    assert.deepEqual(unreadableItemsNotice(3), { title: "Couldn't open 3 of the items you shared." });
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
    assert.deepEqual(result, { media: [], overLimitCount: 0, tooLargeCount: 0, skippedVideos: [], unsupportedCount: 0, unreadableCount: 0 });
  });
});

describe('sharedFilesToMediaFiles: videos', () => {
  const MB = 1024 * 1024;
  const video = (over: Partial<SharedFile> = {}): SharedFile =>
    file({ mimeType: 'video/mp4', fileName: 'clip.mp4', path: 'file:///cache/clip.mp4', size: 20 * MB, duration: 30_000, ...over });

  it('keeps a video well over the photo size limit, as the gallery does', () => {
    const result = sharedFilesToMediaFiles([video({ size: 100 * MB })], { now: NOW });
    assert.equal(result.media.length, 1);
    assert.equal(result.tooLargeCount, 0);
    assert.deepEqual(result.skippedVideos, []);
  });

  it('leaves out a video longer than the limit (60 s, plus the grace) and says why', () => {
    const result = sharedFilesToMediaFiles([video({ duration: 134_000 })], { now: NOW });
    assert.equal(result.media.length, 0);
    assert.equal(result.tooLargeCount, 0);
    assert.equal(result.skippedVideos.length, 1);
    assert.equal(result.skippedVideos[0].problem.kind, 'too_long');
    assert.equal(result.skippedVideos[0].name, 'clip.mp4');
    assert.match(result.skippedVideos[0].problem.message, /2:14/);
    assert.match(result.skippedVideos[0].problem.message, /Trim it in Photos/);
  });

  it('keeps a video of exactly 60 seconds', () => {
    assert.equal(sharedFilesToMediaFiles([video({ duration: 60_000 })], { now: NOW }).media.length, 1);
  });

  it('leaves out a video over 150 MB', () => {
    const result = sharedFilesToMediaFiles([video({ size: 151 * MB })], { now: NOW });
    assert.equal(result.media.length, 0);
    assert.equal(result.skippedVideos[0].problem.kind, 'too_large');
  });

  it('tells a too-big shared video on iPhone to pick it from the gallery, where Angelia makes it smaller', () => {
    const result = sharedFilesToMediaFiles([video({ size: 162 * MB })], { now: NOW, platform: 'ios' });
    assert.match(result.skippedVideos[0].problem.message, /pick it from your gallery instead/);
    assert.doesNotMatch(result.skippedVideos[0].problem.message, /shorter clip/);
  });

  it('keeps "Try a shorter clip" for a too-big shared video on Android', () => {
    const result = sharedFilesToMediaFiles([video({ size: 162 * MB })], { now: NOW, platform: 'android' });
    assert.match(result.skippedVideos[0].problem.message, /Try a shorter clip/);
  });

  it('points Android people to their gallery app when a video is too long', () => {
    const result = sharedFilesToMediaFiles([video({ duration: 90_000 })], { now: NOW, platform: 'android' });
    assert.match(result.skippedVideos[0].problem.message, /gallery app/);
  });

  it('keeps a video whose length the source did not report, to be checked once it is opened', () => {
    const result = sharedFilesToMediaFiles([video({ duration: null })], { now: NOW });
    assert.equal(result.media.length, 1);
    assert.deepEqual(result.skippedVideos, []);
  });

  it('does not name a video by a bare media id', () => {
    const result = sharedFilesToMediaFiles([video({ duration: 90_000, fileName: '1000012345.mp4' })], { now: NOW });
    assert.equal(result.skippedVideos[0].name, null);
  });

  it('does not count a skipped video against the file limit', () => {
    const files = [video({ duration: 90_000 }), file({ fileName: 'b.jpg', path: 'file:///b.jpg' })];
    const result = sharedFilesToMediaFiles(files, { limit: 1, now: NOW });
    assert.deepEqual(result.media.map((m) => m.name), ['b.jpg']);
    assert.equal(result.overLimitCount, 0);
  });
});

describe('checkSharedVideo', () => {
  const MB = 1024 * 1024;

  it('passes a short, small video', () => {
    assert.equal(checkSharedVideo({ durationMs: 12_000, sizeBytes: 5 * MB }), null);
  });

  it('refuses an opened video with no length as unreadable', () => {
    const problem = checkSharedVideo({
      durationMs: null,
      sizeBytes: 5 * MB,
      opened: { readDurationSeconds: null, thumbnailOk: true },
    });
    assert.equal(problem?.kind, 'unreadable');
  });

  it('uses the length read from the opened file when the source gave none', () => {
    const problem = checkSharedVideo({
      durationMs: null,
      sizeBytes: 5 * MB,
      opened: { readDurationSeconds: 95, thumbnailOk: true },
    });
    assert.equal(problem?.kind, 'too_long');
  });

  it('refuses an opened video with no thumbnail as unreadable', () => {
    const problem = checkSharedVideo({
      durationMs: 10_000,
      sizeBytes: 5 * MB,
      opened: { readDurationSeconds: 10, thumbnailOk: false },
    });
    assert.equal(problem?.kind, 'unreadable');
  });

  it('prefers the length the source reported', () => {
    const problem = checkSharedVideo({
      durationMs: 10_000,
      sizeBytes: 5 * MB,
      opened: { readDurationSeconds: 95, thumbnailOk: true },
    });
    assert.equal(problem, null);
  });
});

describe('skippedVideosNotice', () => {
  const tooLong = { kind: 'too_long' as const, message: 'This video is 2:14. Videos can be up to 1 minute.' };

  it('says nothing when no video was skipped', () => {
    assert.equal(skippedVideosNotice([]), null);
  });

  it('names the one video and what is wrong with it', () => {
    assert.deepEqual(skippedVideosNotice([{ name: 'clip.mp4', problem: tooLong }]), {
      title: 'Video skipped — clip.mp4',
      description: tooLong.message,
    });
  });

  it('leaves the name out when it is not a recognisable one', () => {
    assert.equal(skippedVideosNotice([{ name: null, problem: tooLong }])?.title, 'Video skipped');
  });

  it('counts several and states the limits', () => {
    const notice = skippedVideosNotice([
      { name: 'a.mp4', problem: tooLong },
      { name: null, problem: tooLong },
    ]);
    assert.equal(notice?.title, '2 videos skipped');
    assert.match(notice?.description ?? '', /1.minute/);
    assert.match(notice?.description ?? '', /150.MB/);
  });
});

describe('withCompressedContent', () => {
  const heic = { uri: 'file:///cache/IMG_1.HEIC', name: 'IMG_1.HEIC', type: 'image/heic', caption: null };

  it('follows a photo re-encoded as a JPEG: new uri, image/jpeg, .jpg name', () => {
    assert.deepEqual(withCompressedContent(heic, { uri: 'file:///cache/out.jpg', mimeType: 'image/jpeg' }), {
      uri: 'file:///cache/out.jpg',
      name: 'IMG_1.jpg',
      type: 'image/jpeg',
      caption: null,
    });
  });

  it('keeps a transparent photo a PNG', () => {
    const png = { uri: 'file:///cache/a.png', name: 'a.png', type: 'image/png', caption: null };
    assert.deepEqual(withCompressedContent(png, { uri: 'file:///cache/out.png', mimeType: 'image/png' }), {
      uri: 'file:///cache/out.png',
      name: 'a.png',
      type: 'image/png',
      caption: null,
    });
  });

  it('leaves a GIF exactly as it was (compressImage passes it through)', () => {
    const gif = { uri: 'file:///cache/party.gif', name: 'party.gif', type: 'image/gif', caption: null };
    assert.equal(withCompressedContent(gif, { uri: gif.uri, mimeType: 'image/gif' }), gif);
  });

  it('leaves the file alone when compression changed nothing', () => {
    assert.equal(withCompressedContent(heic, { uri: heic.uri, mimeType: heic.type }), heic);
  });

  it('renames when the file is kept but its real type differs from the declared one', () => {
    const mislabeled = { uri: 'file:///cache/a.jpg', name: 'a.jpg', type: 'image/jpeg', caption: null };
    const result = withCompressedContent(mislabeled, { uri: mislabeled.uri, mimeType: 'image/png' });
    assert.equal(result.type, 'image/png');
    assert.equal(result.name, 'a.png');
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
