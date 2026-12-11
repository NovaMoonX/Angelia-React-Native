import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSnapshotWithUploading } from '../pendingMessages';
import type { Message } from '../../../models/types';

const msg = (id: string, timestamp: number, storagePath?: string): Message => ({
  id, authorId: 'a', text: '', timestamp, parentId: null, reactions: {},
  ...(storagePath !== undefined ? { images: [{ url: 'file:///x.jpg', storagePath, width: 1, height: 1, mimeType: 'image/jpeg' }] } : {}),
});

describe('mergeSnapshotWithUploading', () => {
  it('keeps a message whose photos are still uploading', () => {
    const merged = mergeSnapshotWithUploading([msg('s1', 1)], [msg('s1', 1), msg('up', 2, '')]);
    assert.deepEqual(merged.map((m) => m.id), ['s1', 'up']);
  });
  it('lets the snapshot win once the message is written', () => {
    const written = msg('up', 2, 'posts/p/messages/a/x.jpg');
    const merged = mergeSnapshotWithUploading([written], [msg('up', 2, '')]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].images?.[0].storagePath, 'posts/p/messages/a/x.jpg');
  });
  it('drops ordinary local messages the snapshot no longer has (e.g. deleted)', () => {
    const merged = mergeSnapshotWithUploading([], [msg('gone', 1)]);
    assert.equal(merged.length, 0);
  });
  it('keeps time order', () => {
    const merged = mergeSnapshotWithUploading([msg('late', 5)], [msg('up', 3, '')]);
    assert.deepEqual(merged.map((m) => m.id), ['up', 'late']);
  });
});
