import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildConversationThread } from '../buildConversationThread';
import { isMessageContinuation } from '../messageGrouping';
import type { Message } from '../../../models/types';

const msg = (
  id: string,
  timestamp: number,
  parentId: string | null = null,
  extra: Partial<Message> = {},
): Message => ({ id, authorId: 'a', text: id, timestamp, parentId, reactions: {}, ...extra });

const shape = (messages: Message[]) =>
  buildConversationThread(messages).map((row) => `${row.message.id}@${row.depth}`);

describe('buildConversationThread', () => {
  it('puts replies under their parent, sorted by timestamp', () => {
    const rows = shape([
      msg('r2', 5, 'root'),
      msg('root', 1),
      msg('r1', 3, 'root'),
      msg('rr', 4, 'r1', { rootId: 'root', grandparentId: 'root' }),
      msg('other', 9),
    ]);
    assert.deepEqual(rows, ['root@0', 'r1@1', 'rr@2', 'r2@1', 'other@0']);
  });

  it('breaks timestamp ties by id', () => {
    assert.deepEqual(shape([msg('b', 1), msg('a', 1)]), ['a@0', 'b@0']);
  });

  it('keeps a reply whose parent was deleted, shown as a top-level message', () => {
    const rows = shape([msg('before', 1), msg('reply', 3, 'gone', { rootId: null, grandparentId: null }), msg('after', 4)]);
    assert.deepEqual(rows, ['before@0', 'reply@0', 'after@0']);
  });

  it('keeps a reply sent to an already-deleted parent when no lineage fields are set', () => {
    assert.deepEqual(shape([msg('reply', 3, 'gone')]), ['reply@0']);
  });

  it('shows a reply-to-reply under the root when its parent reply was deleted', () => {
    const rows = shape([
      msg('root', 1),
      msg('rr', 4, 'deleted-reply', { rootId: 'root', grandparentId: 'root' }),
    ]);
    assert.deepEqual(rows, ['root@0', 'rr@1']);
  });

  it('marks the surviving ancestor as having replies', () => {
    const rows = buildConversationThread([
      msg('root', 1),
      msg('rr', 4, 'deleted-reply', { rootId: 'root', grandparentId: 'root' }),
    ]);
    assert.equal(rows[0].hasReplies, true);
    assert.equal(rows[1].hasReplies, false);
  });

  it('shows a reply to a deleted root at the top level with its own replies still under it', () => {
    const rows = shape([
      msg('r1', 2, 'gone-root', { rootId: 'gone-root', grandparentId: null }),
      msg('rr', 3, 'r1', { rootId: 'gone-root', grandparentId: 'gone-root' }),
    ]);
    assert.deepEqual(rows, ['r1@0', 'rr@1']);
  });

  it('orders a promoted reply among top-level messages by timestamp', () => {
    const rows = shape([msg('a', 1), msg('orphan', 2, 'gone'), msg('b', 3)]);
    assert.deepEqual(rows, ['a@0', 'orphan@0', 'b@0']);
  });

  it('keeps thread lines running only while an ancestor still has a reply below', () => {
    const rows = buildConversationThread([msg('root', 1), msg('r1', 2, 'root'), msg('r2', 3, 'root')]);
    assert.deepEqual(rows.map((r) => r.continuationDepths), [[], [0], []]);
  });

  it('does not loop on a message that names itself as its parent', () => {
    assert.deepEqual(shape([msg('x', 1, 'x')]), ['x@0']);
  });

  it('still groups a burst of top-level messages from one person', () => {
    const rows = buildConversationThread([msg('a', 1000), msg('b', 2000), msg('c', 3000)]);
    assert.equal(isMessageContinuation(rows[0].message, rows[1].message), true);
    assert.equal(isMessageContinuation(rows[1].message, rows[2].message), true);
  });

  it('does not fold a promoted reply into the burst around it', () => {
    const rows = buildConversationThread([msg('a', 1000), msg('orphan', 2000, 'gone'), msg('b', 3000)]);
    assert.equal(isMessageContinuation(rows[0].message, rows[1].message), false);
    assert.equal(isMessageContinuation(rows[1].message, rows[2].message), false);
  });
});
