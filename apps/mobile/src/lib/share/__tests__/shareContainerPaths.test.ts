import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SHARE_FILE_MAX_AGE_MS,
  selectStaleShareFiles,
  shareContainerDirOf,
  staleFilesToDelete,
  type ShareContainerEntry,
} from '../shareContainerPaths';

const DIR = 'file:///private/var/mobile/Containers/Shared/AppGroup/ABC-123/';
const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

const entry = (name: string, over: Partial<ShareContainerEntry> = {}): ShareContainerEntry => ({
  name,
  uri: `${DIR}${encodeURIComponent(name)}`,
  isDirectory: false,
  modifiedAtMs: NOW - 48 * HOUR,
  ...over,
});

const names = (entries: ShareContainerEntry[]) => entries.map((e) => e.name);

describe('shareContainerDirOf', () => {
  it('finds the container folder of a shared file', () => {
    assert.equal(shareContainerDirOf(`${DIR}IMG_1.MOV`), DIR);
    assert.equal(shareContainerDirOf(`${DIR}Library/Preferences/x.plist`), DIR);
  });

  it('is null for anything that is not in the share container', () => {
    assert.equal(shareContainerDirOf('file:///var/mobile/Media/DCIM/100APPLE/IMG_1.JPG'), null);
    assert.equal(shareContainerDirOf('content://media/external/images/1'), null);
    assert.equal(shareContainerDirOf('/data/user/0/app/cache/a.jpg'), null);
  });
});

describe('selectStaleShareFiles', () => {
  it('selects files older than 24 hours that nothing refers to', () => {
    const result = selectStaleShareFiles([entry('old.mov')], { nowMs: NOW, referencedUris: [] });
    assert.deepEqual(names(result), ['old.mov']);
  });

  it('keeps files from the last 24 hours, including right at the limit', () => {
    const result = selectStaleShareFiles(
      [
        entry('fresh.mov', { modifiedAtMs: NOW - 2 * HOUR }),
        entry('edge.mov', { modifiedAtMs: NOW - SHARE_FILE_MAX_AGE_MS }),
        entry('just-over.mov', { modifiedAtMs: NOW - SHARE_FILE_MAX_AGE_MS - 1 }),
      ],
      { nowMs: NOW, referencedUris: [] },
    );
    assert.deepEqual(names(result), ['just-over.mov']);
  });

  it('keeps a file that a pending share or a queued post still uses', () => {
    const result = selectStaleShareFiles([entry('held.mov'), entry('queued.mov'), entry('orphan.mov')], {
      nowMs: NOW,
      referencedUris: [`${DIR}held.mov`, `${DIR}queued.mov?x=1`],
    });
    assert.deepEqual(names(result), ['orphan.mov']);
  });

  it('matches a referenced file whose name is percent-encoded in the URI', () => {
    const result = selectStaleShareFiles([entry('my clip.mov'), entry('other.mov')], {
      nowMs: NOW,
      referencedUris: [`${DIR}my%20clip.mov`],
    });
    assert.deepEqual(names(result), ['other.mov']);
  });

  it('never selects folders or hidden files (the group preferences and the container metadata)', () => {
    const result = selectStaleShareFiles(
      [
        entry('Library', { isDirectory: true }),
        entry('.com.apple.mobile_container_manager.metadata.plist'),
        entry('old.mov'),
      ],
      { nowMs: NOW, referencedUris: [] },
    );
    assert.deepEqual(names(result), ['old.mov']);
  });

  it('leaves a file alone when its age is unknown', () => {
    const result = selectStaleShareFiles([entry('mystery.mov', { modifiedAtMs: null })], {
      nowMs: NOW,
      referencedUris: [],
    });
    assert.deepEqual(result, []);
  });

  it('selects nothing from an empty folder', () => {
    assert.deepEqual(selectStaleShareFiles([], { nowMs: NOW, referencedUris: [] }), []);
  });
});

describe('staleFilesToDelete', () => {
  it('selects the old unreferenced files once the references are read', async () => {
    const result = await staleFilesToDelete([entry('held.mov'), entry('orphan.mov')], {
      nowMs: NOW,
      getReferencedUris: async () => [`${DIR}held.mov`],
    });
    assert.deepEqual(names(result), ['orphan.mov']);
  });

  it('selects nothing, and throws, when the references cannot be read (an unreadable queue is not an empty one)', async () => {
    const old = [entry('queued-offline.mov'), entry('orphan.mov')];
    await assert.rejects(
      staleFilesToDelete(old, {
        nowMs: NOW,
        getReferencedUris: async () => {
          throw new Error('The upload queue could not be read');
        },
      }),
      /could not be read/,
    );
  });
});
